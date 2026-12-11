import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { prepareRuntimeModelsDir } from './bridge.js';
import { errorMessage, isObject, resolveTelaBinary, TEMP_DIR } from './config.js';
import { createPreviewStream } from './preview-stream.js';
import { modelCategories, scanModels } from './scanner.js';
import { serveManager } from './serve-manager.js';
import { buildQuantizeArgs, buildRefModArgs, buildRenderArgs, formatCliCommand } from './tela-args.js';
import type {
  DoctorResponse,
  GpuTelemetry,
  JobPreview,
  JobProgress,
  JobRecord,
  ModelCategory,
  StudioConfig,
} from './types.js';

const execFileAsync = promisify(execFile);

export type RunnerEmit = (event:
  | { type: 'log'; line: string; stream: 'stdout' | 'stderr' | 'system' }
  | { type: 'progress'; data: JobProgress }
  | { type: 'preview'; data: JobPreview }
) => void;

interface ProcessOutcome {
  code: number | null;
  signal: NodeJS.Signals | null;
}

function buildTelaEnv(config: StudioConfig, enablePreview: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TELA_MODELS: config.modelsDir,
    TELA_CACHE: config.cacheDir,
    TELA_OUTPUT_DIR: config.outputDir,
  };
  if (enablePreview) {
    env.TELA_PREVIEW_PROTO = 'ansi';
  }
  if (config.extraModelDirs.length > 0) {
    env.COMFYUI_MODELS = config.extraModelDirs[0];
  } else if (!config.comfyFallback) {
    env.COMFYUI_MODELS = 'off';
  }
  return env;
}

function runProcess(
  command: string,
  args: string[],
  signal: AbortSignal,
  env: NodeJS.ProcessEnv,
  onLine: (line: string, stream: 'stdout' | 'stderr') => void,
  onPreview?: (preview: JobPreview) => void,
): Promise<ProcessOutcome> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });

    createInterface({ input: child.stdout }).on('line', line => onLine(line, 'stdout'));
    if (onPreview) {
      const stream = createPreviewStream(line => onLine(line, 'stderr'), onPreview);
      child.stderr.on('data', stream.write);
      child.stderr.once('end', stream.end);
    } else {
      createInterface({ input: child.stderr }).on('line', line => onLine(line, 'stderr'));
    }

    let spawnError: Error | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    const onAbort = () => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        if (child.pid) {
          void execFileAsync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined);
        }
      }, 2000).unref();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    child.on('error', err => { spawnError = err; });
    child.once('close', (code, exitSignal) => {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(killTimer);
      if (signal.aborted || spawnError) reject(signal.aborted ? signal.reason : spawnError);
      else resolve({ code, signal: exitSignal });
    });
  });
}

async function capture(
  command: string,
  args: string[],
  envOverrides?: Record<string, string | undefined>,
  timeoutMs = 15_000,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (envOverrides) {
    for (const [k, v] of Object.entries(envOverrides)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  const outcome = await runProcess(
    command,
    args,
    AbortSignal.timeout(timeoutMs),
    env,
    (line, stream) => (stream === 'stdout' ? stdoutLines : stderrLines).push(line),
  );
  return { code: outcome.code, stdout: stdoutLines.join('\n'), stderr: stderrLines.join('\n') };
}

export async function getTelaVersion(config: StudioConfig): Promise<{ available: boolean; path: string; version: string | null }> {
  const telaPath = await resolveTelaBinary(config.telaPath);
  const available = await stat(telaPath).then(s => s.isFile(), () => false);
  if (!available) return { available: false, path: telaPath, version: null };
  try {
    const res = await capture(telaPath, ['--version']);
    const ver = res.code === 0 ? (res.stdout.trim() || res.stderr.trim() || null) : null;
    return { available: true, path: telaPath, version: ver };
  } catch {
    return { available: true, path: telaPath, version: null };
  }
}

export async function readGpuTelemetry(): Promise<GpuTelemetry> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      [
        '--query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu,temperature.gpu,power.draw,power.limit',
        '--format=csv,noheader,nounits',
      ],
      { windowsHide: true, timeout: 4000 },
    );
    const firstLine = stdout.trim().split(/\r?\n/)[0];
    if (!firstLine) return { available: false };
    const [name, total, used, free, util, temp, power, powerLimit] = firstLine.split(',').map(s => s.trim());
    return {
      available: true,
      name,
      totalMB: Number(total),
      usedMB: Number(used),
      freeMB: Number(free),
      utilization: Number(util),
      temperatureC: Number(temp),
      powerW: Number(power),
      powerLimitW: Number(powerLimit),
    };
  } catch {
    return { available: false };
  }
}

export async function runDoctor(config: StudioConfig): Promise<DoctorResponse> {
  const resolvedTelaPath = await resolveTelaBinary(config.telaPath);
  const models = await scanModels(config.modelsDir, config.extraModelDirs, { telaExePath: resolvedTelaPath });
  const modelCounts = {} as Record<ModelCategory, number>;
  for (const cat of modelCategories) modelCounts[cat] = models[cat].length;

  const available = await stat(resolvedTelaPath).then(s => s.isFile(), () => false);
  if (!available) {
    return {
      ok: false,
      resolvedTelaPath,
      modelCounts,
      warnings: models.warnings,
      diagnostics: null,
      error: `未找到 tela.exe：${resolvedTelaPath}`,
    };
  }

  try {
    const runtimeModelsDir = await prepareRuntimeModelsDir(config);
    const envOverrides: Record<string, string | undefined> = {
      TELA_MODELS: runtimeModelsDir,
      TELA_CACHE: config.cacheDir,
      COMFYUI_MODELS: config.extraModelDirs[0] ?? (config.comfyFallback ? process.env.COMFYUI_MODELS : 'off'),
    };
    const res = await capture(resolvedTelaPath, ['doctor', '--json', '--models', runtimeModelsDir], envOverrides);
    const out = res.stdout.trim();
    if (out.startsWith('{')) {
      const diagnostics = JSON.parse(out) as Record<string, unknown>;
      const ok = typeof diagnostics.ok === 'boolean' ? diagnostics.ok : res.code === 0;
      return { ok, resolvedTelaPath, modelCounts, warnings: models.warnings, diagnostics };
    }
    // Windows fallback when non-ASCII filename inside modelsDir causes doctor --json UTF-8 error
    if (/invalid UTF-8/i.test(res.stderr)) {
      const fb = await capture(resolvedTelaPath, ['doctor', '--json'], {
        TELA_MODELS: undefined,
        COMFYUI_MODELS: 'off',
      });
      const fbOut = fb.stdout.trim();
      if (fbOut.startsWith('{')) {
        const diagnostics = JSON.parse(fbOut) as Record<string, unknown>;
        const gpuOk = isObject(diagnostics.gpu) && diagnostics.gpu.ok === true;
        const mediaOk = isObject(diagnostics.media) && diagnostics.media.ffmpeg === true;
        const ok = gpuOk && mediaOk && modelCounts.checkpoints > 0;
        diagnostics.ok = ok;
        return {
          ok,
          resolvedTelaPath,
          modelCounts,
          warnings: [...models.warnings, '模型目录中存在中文文件名，doctor 已通过兼容模式完成检测（不影响实际推理）'],
          diagnostics,
        };
      }
    }
    throw new Error(res.stderr.trim() || `tela doctor 退出码 ${res.code}`);
  } catch (error) {
    return {
      ok: false,
      resolvedTelaPath,
      modelCounts,
      warnings: models.warnings,
      diagnostics: null,
      error: errorMessage(error),
    };
  }
}

const renderStages = [
  [/\b(?:evicted\s+text_encoder|dit_stream)\b/i, 10, '准备扩散采样'],
  [/^decode$|\b(?:vae-decode|video_vae)\b/i, 92, 'VAE 解码输出'],
  [/\bmux\b/i, 97, '封装写入成片'],
  [/^encode$|\b(?:text[-_]encoder|text_weights)\b/i, 7, '编码提示词与参考'],
  [/\b(?:dit_load|sfumato\s*-\s*tela)\b/i, 4, '加载模型权重'],
] as const;

export function parseProgressLine(line: string): JobProgress | undefined {
  const windowStep = line.match(/\bwindow=(\d+)\/(\d+)\s+step=(\d+)\/(\d+)\b/i);
  if (windowStep) {
    const window = Number(windowStep[1]);
    const totalWindows = Number(windowStep[2]);
    const step = Number(windowStep[3]);
    const total = Number(windowStep[4]);
    if (window >= 1 && window <= totalWindows && total >= 1 && step <= total) {
      const frac = ((window - 1) * total + step) / (totalWindows * total);
      const stage = totalWindows > 1 ? `分窗 ${window}/${totalWindows} · 采样 ${step}/${total}` : `采样 ${step}/${total}`;
      return { progress: Math.round(10 + 80 * frac), step, total, window, totalWindows, stage };
    }
  }
  const singleStep = line.match(/\b(?:dit[ _-]+)?step\s*[:=]?\s*(\d+)\s*(?:\/|of)\s*(\d+)\b/i);
  if (singleStep) {
    const step = Number(singleStep[1]);
    const total = Number(singleStep[2]);
    if (total > 0 && step <= total) {
      return { progress: Math.round(10 + 80 * (step / total)), step, total, stage: `采样 ${step}/${total}` };
    }
  }
  for (const [pattern, progress, stage] of renderStages) {
    if (pattern.test(line)) return { progress, stage };
  }
  return undefined;
}

export async function executeJob(
  config: StudioConfig,
  job: JobRecord,
  signal: AbortSignal,
  emit: RunnerEmit,
): Promise<void> {
  const telaExe = await resolveTelaBinary(config.telaPath);
  const exists = await stat(telaExe).then(s => s.isFile(), () => false);
  if (!exists) {
    throw new Error(`未找到 tela.exe：${telaExe}。请确认项目根目录下的 tela-windows-x86_64* 文件夹完整。`);
  }

  if (job.kind === 'render' && job.request) {
    const req = job.request;
    const outputPath = job.outputPath!;
    await mkdir(dirname(outputPath), { recursive: true });

    const useServe = (req.executionMode ?? config.executionMode) === 'serve'
      && req.mode !== 'Storyboard'
      && req.mode !== 'Request'
      && req.mode !== 'Inpaint'
      && req.mode !== 'Remake';

    if (useServe) {
      const serveStatus = await serveManager.getStatus(config.servePort);
      if (serveStatus.state === 'ready') {
        emit({ type: 'progress', data: { progress: 15, stage: '常驻服务推理中' } });
        await serveManager.renderViaServe(config, req, outputPath, signal, (line, stream) => {
          emit({ type: 'log', line, stream });
        });
        emit({ type: 'progress', data: { progress: 100, stage: '已完成' } });
        const outStat = await stat(outputPath);
        if (!outStat.isFile() || outStat.size === 0) throw new Error('常驻服务未生成有效的输出文件');
        return;
      }
      emit({ type: 'log', line: '[system] 常驻服务未启动，自动回退为 CLI 直出模式运行', stream: 'system' });
    }

    await mkdir(TEMP_DIR, { recursive: true });
    const tempDir = await mkdtemp(join(TEMP_DIR, 'job-'));
    try {
      let promptFile: string | undefined;
      let negativePromptFile: string | undefined;
      let storyboardFile: string | undefined;

      if (req.prompt.trim()) {
        promptFile = join(tempDir, 'prompt.txt');
        await writeFile(promptFile, req.prompt, 'utf8');
      }
      if (req.negativePrompt?.trim()) {
        negativePromptFile = join(tempDir, 'prompt_neg.txt');
        await writeFile(negativePromptFile, req.negativePrompt, 'utf8');
      }
      if (req.mode === 'Storyboard' && req.storyboard) {
        storyboardFile = join(tempDir, 'storyboard.json');
        const jsonContent = req.storyboard.rawJson?.trim()
          ? req.storyboard.rawJson.trim()
          : JSON.stringify(req.storyboard.shots ?? [], null, 2);
        await writeFile(storyboardFile, jsonContent, 'utf8');
      }

      const runtimeModelsDir = await prepareRuntimeModelsDir(config, {
        checkpoint: req.checkpoint,
        textEncoder: req.textEncoder,
        videoVae: req.videoVae,
        audioVae: req.audioVae,
        imageVae: req.imageVae,
        firstLora: req.loras?.[0]?.absPath,
      });

      const args = buildRenderArgs(req, { ...config, modelsDir: runtimeModelsDir }, {
        outputPath,
        promptFile,
        negativePromptFile,
        storyboardFile,
      });
      job.cliCommand = formatCliCommand(telaExe, args);
      emit({ type: 'log', line: `$ ${job.cliCommand}`, stream: 'system' });

      const enablePreview = req.preview !== 'off';
      let lastStderr = '';
      let lastErrorLine = '';
      let lastProgress = 0;
      let windowed = false;

      const outcome = await runProcess(
        telaExe,
        args,
        signal,
        buildTelaEnv(config, enablePreview),
        (line, stream) => {
          emit({ type: 'log', line, stream });
          if (stream === 'stderr') {
            const trimmed = line.trim();
            if (trimmed) lastStderr = trimmed;
            if (/tela:|error|fatal/i.test(trimmed)) lastErrorLine = trimmed;
          }
          const prog = parseProgressLine(line);
          if (!prog) return;
          if ((prog.totalWindows ?? 0) > 1) windowed = true;
          if (windowed && prog.step !== undefined && prog.window === undefined) return;
          if (prog.progress < lastProgress) return;
          lastProgress = prog.progress;
          emit({ type: 'progress', data: prog });
        },
        enablePreview ? preview => emit({ type: 'preview', data: preview }) : undefined,
      );

      if (outcome.code !== 0) {
        const detail = lastErrorLine || lastStderr;
        throw new Error(detail ? `Tela 退出码 ${outcome.code ?? outcome.signal}: ${detail}` : `Tela 退出码 ${outcome.code ?? outcome.signal}`);
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }

    const outStat = await stat(outputPath);
    if (!outStat.isFile() || outStat.size === 0) {
      throw new Error('渲染结束但未生成输出文件');
    }
    return;
  }

  if (job.kind === 'refmod' && job.refmodRequest) {
    const outputPath = job.outputPath!;
    await mkdir(dirname(outputPath), { recursive: true });
    const args = buildRefModArgs(job.refmodRequest, config, outputPath);
    job.cliCommand = formatCliCommand(telaExe, args);
    emit({ type: 'log', line: `$ ${job.cliCommand}`, stream: 'system' });
    emit({ type: 'progress', data: { progress: 15, stage: '正在编码 RefMod 潜空间' } });

    let lastErr = '';
    const outcome = await runProcess(
      telaExe,
      args,
      signal,
      buildTelaEnv(config, false),
      (line, stream) => {
        emit({ type: 'log', line, stream });
        if (stream === 'stderr' && line.trim()) lastErr = line.trim();
      },
    );
    if (outcome.code !== 0) {
      throw new Error(lastErr ? `RefMod 构建失败: ${lastErr}` : `tela refmod 退出码 ${outcome.code ?? outcome.signal}`);
    }
    emit({ type: 'progress', data: { progress: 100, stage: 'RefMod 构建完成' } });
    return;
  }

  if (job.kind === 'quantize' && job.quantizeRequest) {
    const outputPath = job.outputPath!;
    await mkdir(dirname(outputPath), { recursive: true });
    const args = buildQuantizeArgs(job.quantizeRequest, config, outputPath);
    job.cliCommand = formatCliCommand(telaExe, args);
    emit({ type: 'log', line: `$ ${job.cliCommand}`, stream: 'system' });
    emit({ type: 'progress', data: { progress: 10, stage: '正在量化权重' } });

    let lastErr = '';
    const outcome = await runProcess(
      telaExe,
      args,
      signal,
      buildTelaEnv(config, false),
      (line, stream) => {
        emit({ type: 'log', line, stream });
        if (stream === 'stderr' && line.trim()) lastErr = line.trim();
      },
    );
    if (outcome.code !== 0) {
      throw new Error(lastErr ? `模型量化失败: ${lastErr}` : `tela quantize 退出码 ${outcome.code ?? outcome.signal}`);
    }
    emit({ type: 'progress', data: { progress: 100, stage: '量化完成' } });
  }
}
