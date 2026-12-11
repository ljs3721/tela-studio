import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { prepareRuntimeModelsDir } from './bridge.js';
import { errorMessage, isObject, resolveTelaBinary } from './config.js';
import { appendLoraArgs, appendQuantArgs, formatUpscalerSpec, splitExtraArgs } from './tela-args.js';
import type { LoraSelection, QuantOptions, RenderRequest, ServeStatus, StudioConfig } from './types.js';

const execFileAsync = promisify(execFile);

export interface StartServeOptions {
  checkpoint?: string;
  preset?: string;
  textEncoder?: string;
  videoVae?: string;
  audioVae?: string;
  imageVae?: string;
  loras?: LoraSelection[];
  quant?: QuantOptions;
  vramBudget?: string;
  crf?: number;
  pixFmt?: 'yuv420p' | 'yuv444p';
  extraArgs?: string;
}

class ServeManager {
  private proc: ChildProcess | null = null;
  private state: ServeStatus['state'] = 'stopped';
  private port = 8765;
  private apiKey = '';
  private checkpoint?: string;
  private startedAt?: string;
  private lastError?: string;
  private logs: string[] = [];

  private pushLog(line: string) {
    const clean = line.trimEnd();
    if (!clean) return;
    this.logs.push(`[${new Date().toISOString()}] ${clean}`);
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
  }

  getLogs(): string[] {
    return [...this.logs];
  }

  private authHeaders(apiKey?: string): Record<string, string> {
    const key = (apiKey ?? this.apiKey).trim();
    return key ? { Authorization: `Bearer ${key}` } : {};
  }

  async checkHealth(port = this.port, apiKey?: string): Promise<Record<string, unknown> | null> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: this.authHeaders(apiKey),
        signal: AbortSignal.timeout(1500),
      });
      if (!res.ok) return null;
      const data: unknown = await res.json().catch(() => null);
      if (isObject(data)) {
        if (data.ready === true) this.state = 'ready';
        return data;
      }
      return { ok: true };
    } catch {
      return null;
    }
  }

  async getStatus(port?: number): Promise<ServeStatus> {
    const effectivePort = port ?? this.port;
    const health = await this.checkHealth(effectivePort);
    const derivedState: ServeStatus['state'] = health
      ? (health.ready === false ? 'starting' : 'ready')
      : this.proc
        ? (this.state === 'error' ? 'error' : 'starting')
        : this.state === 'error'
          ? 'error'
          : 'stopped';
    return {
      state: derivedState,
      pid: this.proc?.pid ?? null,
      port: effectivePort,
      checkpoint: this.checkpoint,
      startedAt: this.startedAt,
      lastError: this.lastError,
      health,
    };
  }

  async start(config: StudioConfig, opts: StartServeOptions = {}): Promise<ServeStatus> {
    await this.stop();
    const telaExe = await resolveTelaBinary(config.telaPath);
    this.port = config.servePort;
    this.apiKey = (config.serveApiKey ?? '').trim();
    this.checkpoint = opts.checkpoint;
    this.lastError = undefined;
    this.startedAt = new Date().toISOString();
    this.state = 'starting';
    this.logs = [];

    const runtimeModelsDir = await prepareRuntimeModelsDir(config, {
      checkpoint: opts.checkpoint,
      textEncoder: opts.textEncoder,
      videoVae: opts.videoVae,
      audioVae: opts.audioVae,
      imageVae: opts.imageVae,
      firstLora: opts.loras?.[0]?.absPath,
    });

    const args: string[] = [
      'serve',
      '--models', runtimeModelsDir,
      '--listen', `127.0.0.1:${config.servePort}`,
      '--preview', 'off',
    ];
    if (config.defaultDevice > 0) args.push('--device', String(config.defaultDevice));
    if (this.apiKey) args.push('--api-key', this.apiKey);
    if (opts.preset) args.push('--preset', opts.preset);
    if (opts.checkpoint) args.push('--checkpoint', opts.checkpoint);
    if (opts.textEncoder) args.push('--text-encoder', opts.textEncoder);
    if (opts.videoVae) {
      args.push('--video-vae', opts.videoVae);
      args.push('--video-vae-decode', opts.videoVae);
    }
    if (opts.audioVae) args.push('--audio-vae', opts.audioVae);
    if (opts.imageVae) args.push('--image-vae', opts.imageVae);
    if (opts.loras) appendLoraArgs(args, opts.loras, !opts.preset);
    appendQuantArgs(args, opts.quant);
    const vram = opts.vramBudget || config.defaultVramBudget;
    if (vram && vram !== 'auto') args.push('--vram-budget', vram);
    if (opts.crf !== undefined) args.push('--crf', String(opts.crf));
    if (opts.pixFmt) args.push('--pix-fmt', opts.pixFmt);
    if (opts.extraArgs) args.push(...splitExtraArgs(opts.extraArgs));

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TELA_MODELS: runtimeModelsDir,
      TELA_CACHE: config.cacheDir,
      TELA_OUTPUT_DIR: config.outputDir,
      NO_COLOR: '1',
      COMFYUI_MODELS: config.extraModelDirs[0] ?? (config.comfyFallback ? (process.env.COMFYUI_MODELS || '') : 'off'),
    };

    this.pushLog(`启动常驻服务: ${telaExe} ${args.join(' ')}`);
    const proc = spawn(telaExe, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
    this.proc = proc;

    proc.stdout.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) this.pushLog(line);
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) this.pushLog(line);
    });
    proc.on('error', err => {
      this.lastError = err.message;
      this.state = 'error';
      this.pushLog(`error: ${err.message}`);
      if (this.proc === proc) this.proc = null;
    });
    proc.on('exit', (code, signal) => {
      this.pushLog(`tela serve exited (code=${code}, signal=${signal})`);
      if (code !== 0 && !this.lastError) {
        this.lastError = `tela serve 异常退出 (code=${code ?? signal})`;
      }
      if (this.proc === proc) {
        this.proc = null;
        this.state = code === 0 ? 'stopped' : 'error';
      }
    });

    return this.getStatus(config.servePort);
  }

  async stop(): Promise<void> {
    const proc = this.proc;
    this.proc = null;
    if (!proc) {
      this.state = 'stopped';
      return;
    }
    try {
      proc.kill();
    } catch {
      // ignore
    }
    const exited = await Promise.race([
      new Promise<boolean>(resolve => proc.once('exit', () => resolve(true))),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 2500)),
    ]);
    if (!exited && proc.pid) {
      await execFileAsync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined);
    }
    this.state = 'stopped';
    this.startedAt = undefined;
  }

  async freeVram(port = this.port): Promise<{ ok: boolean; freedAt: string | null; message: string }> {
    const health = await this.checkHealth(port);
    if (!health) {
      return { ok: true, freedAt: new Date().toISOString(), message: 'Tela 常驻服务未运行（当前无显存占用）' };
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/free`, {
        method: 'POST',
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { ok: true, freedAt: new Date().toISOString(), message: '已向 Tela 常驻服务发送显存释放指令' };
    } catch (error) {
      return { ok: false, freedAt: null, message: `释放显存失败: ${errorMessage(error)}` };
    }
  }

  async renderViaServe(
    config: StudioConfig,
    request: RenderRequest,
    outputPath: string,
    signal: AbortSignal,
    onLog: (line: string, stream: 'stdout' | 'stderr' | 'system') => void,
  ): Promise<void> {
    const status = await this.getStatus(config.servePort);
    if (status.state !== 'ready') {
      throw new Error('Tela 常驻服务未就绪，请先在顶部栏启动常驻服务，或切换到 CLI 直出模式');
    }

    const options: string[] = [];
    if (request.checkpoint) options.push(`checkpoint=${request.checkpoint}`);
    if (request.textEncoder) options.push(`text-encoder=${request.textEncoder}`);
    if (request.videoVae) {
      options.push(`video-vae=${request.videoVae}`);
      options.push(`video-vae-decode=${request.videoVae}`);
    }
    if (request.audioVae) options.push(`audio-vae=${request.audioVae}`);
    if (request.imageVae) options.push(`image-vae=${request.imageVae}`);
    if (request.sampler) options.push(`sampler=${request.sampler}`);
    if (request.cfg !== undefined) options.push(`cfg=${request.cfg}`);
    if (request.knots) options.push(`knots=${request.knots}`);
    if (request.shift) options.push(`shift=${request.shift}`);
    if (request.spark && request.spark !== 'auto') options.push(`spark=${request.spark}`);
    if (request.stepCache && request.stepCache !== 'auto') options.push(`step-cache=${request.stepCache}`);
    if (request.swigluQuant && request.swigluQuant !== 'auto') options.push(`swiglu-quant=${request.swigluQuant}`);
    if (request.platoKey) options.push(`plato-key=${request.platoKey}`);
    if (request.inputMedia) options.push(`input=${request.inputMedia}`);
    const upscalerSpec = formatUpscalerSpec(request.upscaler);
    if (upscalerSpec) options.push(`upscaler=${upscalerSpec}`);
    if (request.loras && request.loras.length > 0) {
      for (const l of request.loras) {
        const s = l.strength ?? 1;
        const m = l.mode ? `:${l.mode}` : '';
        options.push(`lora=${l.absPath}:${s}${m}`);
      }
    } else if (!request.preset) {
      options.push('lora=none');
    }

    const payload: Record<string, unknown> = {
      prompt: request.prompt,
      prompt_neg: request.negativePrompt || undefined,
      out: outputPath,
      width: request.width,
      height: request.height,
      size: request.sizeExpr || (request.width && request.height ? `${request.width}x${request.height}` : undefined),
      frames: request.frames,
      steps: request.steps,
      seed: request.seed ?? -1,
      audio:
        request.mode === 'H3-Image'
          ? 'none'
          : request.audio &&
              request.audio !== 'forced' &&
              request.audio !== 'generate' &&
              request.audio !== 'none' &&
              request.audioRange
            ? `${request.audio}:${request.audioRange}`
            : (request.audio ?? 'generate'),
      crf: request.crf ?? 16,
      pix_fmt: request.pixFmt ?? 'yuv420p',
      refs: (request.refs ?? []).map(r => {
        let s = r.absPath;
        if (r.size) s += `:${r.size}`;
        if (r.windowSpec) s += `:w${r.windowSpec}`;
        return s;
      }),
      first_frame: request.firstFrame,
      last_frame: request.lastFrame,
      ref_cache: request.refCache && request.refCache !== 'auto' ? request.refCache : undefined,
      vram_budget: request.vramBudget && request.vramBudget !== 'auto' ? request.vramBudget : undefined,
      window_frames: request.windowFrames,
      window_overlap: request.windowOverlap,
      options,
    };
    for (const key of Object.keys(payload)) {
      if (payload[key] === undefined) delete payload[key];
    }

    onLog(`[serve] POST http://127.0.0.1:${config.servePort}/render -> ${outputPath}`, 'system');
    const response = await fetch(`http://127.0.0.1:${config.servePort}/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...this.authHeaders(config.serveApiKey) },
      body: JSON.stringify(payload),
      signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`tela serve 返回错误 (HTTP ${response.status}): ${text.slice(0, 400)}`);
    }
    onLog(`[serve] 渲染完成: ${text.slice(0, 300)}`, 'stdout');
  }
}

export const serveManager = new ServeManager();
