import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { DATA_DIR, errorMessage, InputError, JOBS_FILE, loadConfig } from './config.js';
import { allocateOutputFile, type OutputMediaType } from './naming.js';
import { executeJob } from './runner.js';
import { detectMediaKind } from './tela-args.js';
import type {
  JobLogEntry,
  JobPreview,
  JobRecord,
  QuantizeRequest,
  RefModBuildRequest,
  RenderRequest,
  SseEvent,
} from './types.js';

type Listener = (event: SseEvent) => void;

const MAX_JOBS = 150;
const MAX_LOGS_PER_JOB = 1500;

class JobStore {
  private jobs: JobRecord[] = [];
  private sessionStartedAt = new Date().toISOString();
  private sessionJobIds = new Set<string>();
  private logs = new Map<string, JobLogEntry[]>();
  private previews = new Map<string, JobPreview>();
  private listeners = new Map<string, Set<Listener>>();
  private controllers = new Map<string, AbortController>();
  private queue: string[] = [];
  private processing = false;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await mkdir(DATA_DIR, { recursive: true });
    if (existsSync(JOBS_FILE)) {
      try {
        const raw = await readFile(JOBS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.jobs = parsed.map((job: JobRecord) => {
            if (job.status === 'running' || job.status === 'queued') {
              return {
                ...job,
                status: 'cancelled',
                finishedAt: job.finishedAt ?? new Date().toISOString(),
                error: job.error ?? '服务重启，未完成任务已中止',
              };
            }
            return job;
          });
        }
      } catch {
        this.jobs = [];
      }
    }
    await this.persist();
  }

  private async persist(): Promise<void> {
    if (this.jobs.length > MAX_JOBS) {
      const removed = this.jobs.splice(MAX_JOBS);
      for (const old of removed) {
        this.logs.delete(old.id);
        this.previews.delete(old.id);
      }
    }
    await writeFile(JOBS_FILE, JSON.stringify(this.jobs, null, 2), 'utf8').catch(() => undefined);
  }

  getSessionStartedAt(): string {
    return this.sessionStartedAt;
  }

  list(sessionOnly = true): JobRecord[] {
    if (!sessionOnly) return [...this.jobs];
    return this.jobs.filter(j => this.sessionJobIds.has(j.id));
  }

  async cancelAllActive(): Promise<void> {
    this.queue = [];
    for (const [id, ctrl] of this.controllers.entries()) {
      ctrl.abort(new Error('Studio shutting down'));
      const job = this.get(id);
      if (job && (job.status === 'running' || job.status === 'queued')) {
        job.status = 'cancelled';
        job.finishedAt = new Date().toISOString();
        job.error = '软件已退出';
      }
    }
    await this.persist();
  }

  get(id: string): JobRecord | undefined {
    return this.jobs.find(j => j.id === id);
  }

  activeJobId(): string | null {
    return this.jobs.find(j => j.status === 'running' || j.status === 'queued')?.id ?? null;
  }

  private emit(jobId: string, event: SseEvent): void {
    const subs = this.listeners.get(jobId);
    if (!subs) return;
    for (const fn of subs) {
      try {
        fn(event);
      } catch {
        // ignore broken subscriber
      }
    }
  }

  subscribe(jobId: string, listener: Listener): () => void {
    let set = this.listeners.get(jobId);
    if (!set) {
      set = new Set();
      this.listeners.set(jobId, set);
    }
    set.add(listener);
    const job = this.get(jobId);
    if (job) {
      listener({
        type: 'snapshot',
        data: {
          job,
          logs: this.logs.get(jobId) ?? [],
          preview: this.previews.get(jobId),
        },
      });
    }
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.listeners.delete(jobId);
    };
  }

  private reservedOutputRelPaths(): Set<string> {
    const set = new Set<string>();
    for (const job of this.jobs) {
      if ((job.status === 'queued' || job.status === 'running') && job.outputFilename) {
        set.add(job.outputFilename);
      }
    }
    return set;
  }

  async enqueueRender(request: RenderRequest): Promise<JobRecord> {
    await this.init();
    const config = await loadConfig();
    const inputIsImage = request.inputMedia ? detectMediaKind(request.inputMedia) === 'image' : false;
    const outType: OutputMediaType =
      request.mode === 'Request'
        ? 'latent'
        : request.mode === 'H3-Image' || (request.mode === 'Inpaint' && request.frames === 1) || inputIsImage
          ? 'image'
          : 'video';
    const { relPath, absPath, outputUrl } = await allocateOutputFile(
      config.outputDir,
      outType,
      {
        mode: request.mode,
        namingMode: request.namingMode,
        customFolder: request.customFolder,
        customName: request.customName,
      },
      this.reservedOutputRelPaths(),
    );

    const job: JobRecord = {
      id: randomUUID(),
      kind: 'render',
      status: 'queued',
      createdAt: new Date().toISOString(),
      progress: 0,
      stage: '排队等待',
      outputPath: absPath,
      outputFilename: relPath,
      outputUrl,
      outputKind: outType === 'latent' ? 'safetensors' : outType,
      executionMode: request.executionMode ?? config.executionMode,
      request,
    };

    this.jobs.unshift(job);
    this.sessionJobIds.add(job.id);
    this.logs.set(job.id, []);
    this.queue.push(job.id);
    await this.persist();
    void this.drain();
    return job;
  }

  async enqueueRefMod(refmodRequest: RefModBuildRequest): Promise<JobRecord> {
    await this.init();
    const config = await loadConfig();
    let outputPath = refmodRequest.outputName.trim();
    if (!isAbsolute(outputPath)) {
      const safe = outputPath.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const withExt = safe.endsWith('.safetensors') ? safe : `${safe}.safetensors`;
      outputPath = join(config.modelsDir, 'refmods', withExt);
    }

    const job: JobRecord = {
      id: randomUUID(),
      kind: 'refmod',
      status: 'queued',
      createdAt: new Date().toISOString(),
      progress: 0,
      stage: '排队构建 RefMod',
      outputPath,
      outputFilename: basename(outputPath),
      outputKind: 'safetensors',
      refmodRequest,
    };

    this.jobs.unshift(job);
    this.sessionJobIds.add(job.id);
    this.logs.set(job.id, []);
    this.queue.push(job.id);
    await this.persist();
    void this.drain();
    return job;
  }

  async enqueueQuantize(quantizeRequest: QuantizeRequest): Promise<JobRecord> {
    await this.init();
    const config = await loadConfig();
    let outputPath = quantizeRequest.outputName.trim();
    if (!isAbsolute(outputPath)) {
      const safe = outputPath.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const withExt = safe.endsWith('.safetensors') ? safe : `${safe}.safetensors`;
      outputPath = join(config.modelsDir, 'diffusion_models', withExt);
    }

    const job: JobRecord = {
      id: randomUUID(),
      kind: 'quantize',
      status: 'queued',
      createdAt: new Date().toISOString(),
      progress: 0,
      stage: '排队量化模型',
      outputPath,
      outputFilename: basename(outputPath),
      outputKind: 'safetensors',
      quantizeRequest,
    };

    this.jobs.unshift(job);
    this.sessionJobIds.add(job.id);
    this.logs.set(job.id, []);
    this.queue.push(job.id);
    await this.persist();
    void this.drain();
    return job;
  }

  private async drain(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const jobId = this.queue.shift()!;
        const job = this.get(jobId);
        if (!job || job.status !== 'queued') continue;

        const controller = new AbortController();
        this.controllers.set(job.id, controller);
        job.status = 'running';
        job.startedAt = new Date().toISOString();
        job.progress = 2;
        job.stage = '正在启动引擎';
        await this.persist();
        this.emit(job.id, { type: 'status', data: { ...job } });

        try {
          const config = await loadConfig();
          await executeJob(config, job, controller.signal, ev => {
            if (ev.type === 'log') {
              const entry: JobLogEntry = { line: ev.line, stream: ev.stream, ts: new Date().toISOString() };
              let arr = this.logs.get(job.id);
              if (!arr) {
                arr = [];
                this.logs.set(job.id, arr);
              }
              arr.push(entry);
              if (arr.length > MAX_LOGS_PER_JOB) arr.splice(0, arr.length - MAX_LOGS_PER_JOB);
              this.emit(job.id, { type: 'log', data: entry });
            } else if (ev.type === 'progress') {
              job.progress = ev.data.progress;
              if (ev.data.stage) job.stage = ev.data.stage;
              this.emit(job.id, { type: 'progress', data: ev.data });
            } else if (ev.type === 'preview') {
              this.previews.set(job.id, ev.data);
              this.emit(job.id, { type: 'preview', data: ev.data });
            }
          });

          job.status = 'completed';
          job.progress = 100;
          job.stage = '已完成';
          job.finishedAt = new Date().toISOString();
          await this.persist();
          this.emit(job.id, { type: 'done', data: { ...job } });
        } catch (error) {
          const cancelled = controller.signal.aborted;
          job.status = cancelled ? 'cancelled' : 'failed';
          job.finishedAt = new Date().toISOString();
          job.error = cancelled ? '任务已手动取消' : errorMessage(error);
          job.stage = cancelled ? '已取消' : '执行失败';
          await this.persist();
          this.emit(job.id, { type: 'error', data: { message: job.error, job: { ...job } } });
        } finally {
          this.controllers.delete(job.id);
        }
      }
    } finally {
      this.processing = false;
    }
  }

  async cancel(jobId: string): Promise<JobRecord> {
    await this.init();
    const job = this.get(jobId);
    if (!job) throw new InputError('未找到该任务');
    if (job.status === 'queued') {
      this.queue = this.queue.filter(id => id !== jobId);
      job.status = 'cancelled';
      job.finishedAt = new Date().toISOString();
      job.error = '任务已取消';
      job.stage = '已取消';
      await this.persist();
      this.emit(job.id, { type: 'error', data: { message: job.error, job: { ...job } } });
      return job;
    }
    if (job.status === 'running') {
      this.controllers.get(jobId)?.abort(new Error('Cancelled by user'));
      return job;
    }
    return job;
  }

  async delete(jobId: string, deleteFile = false): Promise<void> {
    await this.init();
    const index = this.jobs.findIndex(j => j.id === jobId);
    if (index === -1) throw new InputError('未找到该任务');
    const job = this.jobs[index]!;
    if (job.status === 'running' || job.status === 'queued') {
      throw new InputError('无法删除运行中或排队中的任务，请先取消');
    }
    this.jobs.splice(index, 1);
    this.logs.delete(jobId);
    this.previews.delete(jobId);
    if (deleteFile && job.outputPath && job.kind === 'render') {
      await rm(job.outputPath, { force: true }).catch(() => undefined);
    }
    await this.persist();
  }
}

export const jobStore = new JobStore();
