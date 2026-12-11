import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  errorMessage,
  InputError,
  isObject,
  loadConfig,
  loadKnotPresets,
  POSTER_CACHE_DIR,
  PROMPT_DIR,
  resolveTelaBinary,
  saveConfig,
  saveKnotPresets,
  TRIM_CACHE_DIR,
} from './config.js';
import {
  browseMediaDir,
  extractMediaWaveform,
  importLocalPathsToInput,
  listInputMedia,
  pasteClipboardToInput,
  resolveSafeSubpath,
  saveUploadedInput,
  trimMediaToCache,
} from './input-library.js';
import { jobStore } from './jobs.js';
import {
  expandPromptWithLlm,
  fetchProviderModels,
  listLocalPrompts,
  LLM_PROVIDER_PRESETS,
  loadLlmSettings,
  readLocalPromptContent,
  saveLlmSettings,
  testLlmConnection,
  translateWithBaidu,
  type ExpandPromptRequest,
  type LlmProtocol,
  type LlmSettings,
} from './llm-api.js';
import { getTelaVersion, readGpuTelemetry, runDoctor } from './runner.js';
import { scanModels } from './scanner.js';
import { serveManager, type StartServeOptions } from './serve-manager.js';
import { detectMediaKind, validateQuantizeRequest, validateRefModRequest, validateRenderRequest } from './tela-args.js';
import type { MediaKind, StudioConfig } from './types.js';

const execFileAsync = promisify(execFile);
const authorizedBrowseDirs = new Set<string>();

const MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.json': 'application/json; charset=utf-8',
  '.safetensors': 'application/octet-stream',
};

async function streamMediaFile(req: FastifyRequest, reply: FastifyReply, filePath: string): Promise<FastifyReply> {
  let info;
  try {
    info = await stat(filePath);
    if (!info.isFile()) return reply.code(404).send({ error: '文件不存在' });
  } catch {
    return reply.code(404).send({ error: '文件不存在' });
  }

  const contentType = MIME_MAP[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startRaw, endRaw] = range.replace('bytes=', '').split('-');
    const start = startRaw ? Number(startRaw) : 0;
    const end = endRaw ? Math.min(Number(endRaw), info.size - 1) : info.size - 1;
    if (start >= info.size || start > end) {
      return reply.code(416).header('Content-Range', `bytes */${info.size}`).send();
    }
    return reply
      .code(206)
      .header('Content-Type', contentType)
      .header('Content-Length', String(end - start + 1))
      .header('Content-Range', `bytes ${start}-${end}/${info.size}`)
      .header('Accept-Ranges', 'bytes')
      .send(createReadStream(filePath, { start, end }));
  }

  return reply
    .code(200)
    .header('Content-Type', contentType)
    .header('Content-Length', String(info.size))
    .header('Accept-Ranges', 'bytes')
    .header('Cache-Control', 'no-cache')
    .send(createReadStream(filePath));
}

export async function registerRoutes(app: FastifyInstance, onShutdown?: () => Promise<void>): Promise<void> {
  app.setErrorHandler((err, _req, reply) => {
    const status = err instanceof InputError ? err.statusCode : (isObject(err) && typeof err.statusCode === 'number' ? err.statusCode : 500);
    reply.code(status).send({ error: errorMessage(err) });
  });

  app.get('/api/health', async () => {
    const config = await loadConfig();
    const [tela, serve, gpu] = await Promise.all([
      getTelaVersion(config),
      serveManager.getStatus(config.servePort),
      readGpuTelemetry(),
    ]);
    return {
      ok: tela.available,
      telaAvailable: tela.available,
      resolvedTelaPath: tela.path,
      telaVersion: tela.version,
      activeJobId: jobStore.activeJobId(),
      sessionStartedAt: jobStore.getSessionStartedAt(),
      executionMode: config.executionMode,
      serve,
      gpu,
    };
  });

  app.get('/api/gpu', async () => readGpuTelemetry());

  app.get('/api/doctor', async () => {
    const config = await loadConfig();
    return runDoctor(config);
  });

  app.get('/api/config', async () => loadConfig());

  app.put('/api/config', async req => {
    if (!isObject(req.body)) throw new InputError('配置必须为 JSON 对象');
    return saveConfig(req.body as Partial<StudioConfig>);
  });

  // Saved custom Knots presets
  app.get('/api/knots', async () => ({ presets: await loadKnotPresets() }));

  app.post('/api/knots', async req => {
    if (!isObject(req.body)) throw new InputError('请求体必须是 JSON 对象');
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const knots = typeof req.body.knots === 'string' ? req.body.knots.trim() : '';
    if (!name) throw new InputError('请为 Knots 预设起一个名字');
    if (!knots) throw new InputError('Knots 数值不能为空');
    const parts = knots.split(',').map(s => Number(s.trim()));
    if (parts.length < 2 || parts.some(n => !Number.isFinite(n))) {
      throw new InputError('Knots 至少需要 2 个逗号分隔的有效数字（如 1.0,0.8,0.5,0.0）');
    }
    const existing = await loadKnotPresets();
    const sameIdx = existing.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
    if (sameIdx >= 0) {
      existing[sameIdx] = { ...existing[sameIdx]!, name, knots };
    } else {
      existing.unshift({ id: randomUUID(), name, knots, createdAt: new Date().toISOString() });
    }
    const saved = await saveKnotPresets(existing);
    return { presets: saved };
  });

  app.delete('/api/knots/:id', async req => {
    const { id } = req.params as { id: string };
    const existing = await loadKnotPresets();
    const next = existing.filter(p => p.id !== id);
    const saved = await saveKnotPresets(next);
    return { presets: saved };
  });

  // External Vision LLM API settings, prompt/ scanner, connectivity test, and prompt expansion
  app.get('/api/llm/config', async () => ({
    settings: await loadLlmSettings(),
    providers: LLM_PROVIDER_PRESETS,
    promptDir: PROMPT_DIR,
    prompts: await listLocalPrompts(),
  }));

  app.get('/api/llm/prompt-content', async req => {
    const query = req.query as { path?: string };
    if (!query.path || !query.path.trim()) {
      throw new InputError('缺少提示词文件路径');
    }
    return readLocalPromptContent(query.path);
  });

  app.put('/api/llm/config', async req => {
    if (!isObject(req.body)) throw new InputError('请求体必须为 JSON 对象');
    const settings = await saveLlmSettings(req.body as Partial<LlmSettings>);
    return { settings, prompts: await listLocalPrompts() };
  });

  app.post('/api/llm/models', async req => {
    const body = isObject(req.body) ? req.body : {};
    return fetchProviderModels({
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      protocol:
        body.protocol === 'openai' || body.protocol === 'anthropic' || body.protocol === 'gemini'
          ? (body.protocol as LlmProtocol)
          : undefined,
    });
  });

  app.post('/api/llm/test', async req => {
    const body = isObject(req.body) ? req.body : {};
    return testLlmConnection({
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
      protocol:
        body.protocol === 'openai' || body.protocol === 'anthropic' || body.protocol === 'gemini'
          ? (body.protocol as LlmProtocol)
          : undefined,
    });
  });

  app.post('/api/llm/translate', async req => {
    if (!isObject(req.body)) throw new InputError('请求体必须为 JSON 对象');
    const text = typeof req.body.text === 'string' ? req.body.text : '';
    const to = req.body.to === 'zh' || req.body.to === 'en' ? req.body.to : 'auto';
    return translateWithBaidu({ text, to });
  });

  app.post('/api/llm/translate/test', async req => {
    const body = isObject(req.body) ? req.body : {};
    const started = Date.now();
    const res = await translateWithBaidu({
      text: '你好，世界',
      to: 'en',
      appId: typeof body.appId === 'string' ? body.appId : undefined,
      secretKey: typeof body.secretKey === 'string' ? body.secretKey : undefined,
    });
    return { ok: true, latencyMs: Date.now() - started, sample: res.translated };
  });

  app.post('/api/llm/expand', async req => {
    if (!isObject(req.body)) throw new InputError('请求体必须为 JSON 对象');
    const body = req.body as Partial<ExpandPromptRequest>;
    const validModes = ['T2VA', 'FL2VA', 'Ref2VA', 'H3-Image', 'Inpaint', 'Remake', 'Storyboard'] as const;
    const mode = validModes.find(m => m === body.mode);
    if (!mode) throw new InputError('当前模式不支持提示词扩写');
    const media = Array.isArray(body.media)
      ? body.media.filter(
          (m): m is ExpandPromptRequest['media'][number] =>
            Boolean(
              m &&
              typeof m === 'object' &&
              typeof m.absPath === 'string' &&
              typeof m.fileName === 'string' &&
              (m.kind === 'image' || m.kind === 'video' || m.kind === 'audio') &&
              typeof m.role === 'string',
            ),
        )
      : [];
    return expandPromptWithLlm({
      mode,
      userPrompt: typeof body.userPrompt === 'string' ? body.userPrompt : '',
      aspect: typeof body.aspect === 'string' ? body.aspect : '16:9',
      width: typeof body.width === 'number' && Number.isFinite(body.width) ? body.width : 1312,
      height: typeof body.height === 'number' && Number.isFinite(body.height) ? body.height : 736,
      frames: typeof body.frames === 'number' && Number.isFinite(body.frames) ? body.frames : 73,
      durationSec: typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) ? body.durationSec : 3,
      audioMode: typeof body.audioMode === 'string' ? body.audioMode : 'generate',
      media,
      overridePromptPath: typeof body.overridePromptPath === 'string' ? body.overridePromptPath : undefined,
    });
  });

  app.get('/api/models', async () => {
    const config = await loadConfig();
    const resolvedTelaPath = await resolveTelaBinary(config.telaPath);
    return scanModels(config.modelsDir, config.extraModelDirs, { telaExePath: resolvedTelaPath });
  });

  // Input library & multi-folder media browser endpoints
  app.get('/api/input', async () => {
    const config = await loadConfig();
    authorizedBrowseDirs.add(resolve(config.inputDir).toLowerCase());
    const items = await listInputMedia(config.inputDir);
    return { inputDir: config.inputDir, items };
  });

  app.get('/api/input/browse', async req => {
    const config = await loadConfig();
    const query = req.query as { dir?: string };
    const targetDir = query.dir && query.dir.trim() ? query.dir.trim() : config.inputDir;
    const result = await browseMediaDir(targetDir, config.inputDir);
    authorizedBrowseDirs.add(resolve(result.dir).toLowerCase());
    return result;
  });

  app.get('/api/input/browse-file', async (req, reply) => {
    const config = await loadConfig();
    const query = req.query as { path?: string };
    const rawPath = query.path?.trim();
    if (!rawPath) throw new InputError('缺少文件路径');
    const target = resolve(rawPath);
    if (!detectMediaKind(basename(target))) {
      throw new InputError('仅支持预览媒体素材文件');
    }
    const parentLower = dirname(target).toLowerCase();
    const inputRootLower = resolve(config.inputDir).toLowerCase();
    const allowed =
      authorizedBrowseDirs.has(parentLower) ||
      parentLower === inputRootLower ||
      parentLower.startsWith(inputRootLower + '\\') ||
      parentLower.startsWith(inputRootLower + '/');
    if (!allowed) {
      throw new InputError('该目录尚未在素材浏览器中打开');
    }
    return streamMediaFile(req, reply, target);
  });

  app.post('/api/input/pick-folder', async req => {
    const config = await loadConfig();
    const initialDir =
      isObject(req.body) && typeof req.body.initialDir === 'string' && req.body.initialDir.trim()
        ? resolve(req.body.initialDir.trim())
        : resolve(config.inputDir);

    const psLines = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
      '$owner.Opacity = 0',
      '$owner.ShowInTaskbar = $false',
      '$owner.Size = New-Object System.Drawing.Size(1, 1)',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
      '$dlg.Title = "选择素材文件夹（进入目标目录后直接点打开）"',
      '$dlg.ValidateNames = $false',
      '$dlg.CheckFileExists = $false',
      '$dlg.CheckPathExists = $true',
      '$dlg.FileName = "选择此文件夹"',
      'if ($env:TELA_PICK_INIT -and (Test-Path -LiteralPath $env:TELA_PICK_INIT)) { $dlg.InitialDirectory = $env:TELA_PICK_INIT }',
      '$owner.Show()',
      '$owner.Activate()',
      '$res = $dlg.ShowDialog($owner)',
      '$owner.Close()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) {',
      '  $picked = [System.IO.Path]::GetDirectoryName($dlg.FileName)',
      '  if ($picked) { [Console]::WriteLine($picked) }',
      '}',
    ].join('\n');

    const encoded = Buffer.from(psLines, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        timeout: 180_000,
        env: { ...process.env, TELA_PICK_INIT: initialDir },
      },
    );
    const chosen = stdout.trim().split(/\r?\n/).find(line => line.trim().length > 0)?.trim();
    if (!chosen) return { cancelled: true as const };
    const resolvedDir = resolve(chosen);
    authorizedBrowseDirs.add(resolvedDir.toLowerCase());
    return { cancelled: false as const, dir: resolvedDir };
  });

  app.post('/api/input/import', async req => {
    const config = await loadConfig();
    if (!isObject(req.body) || !Array.isArray(req.body.paths)) {
      throw new InputError('请提供要导入的素材路径列表');
    }
    const paths = req.body.paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    if (paths.length === 0) throw new InputError('素材路径列表为空');
    const items = await importLocalPathsToInput(config.inputDir, paths);
    return { items };
  });

  app.post('/api/input/paste-clipboard', async req => {
    const config = await loadConfig();
    const validKinds: readonly MediaKind[] = ['image', 'video', 'audio', 'json', 'safetensors'];
    const kinds = isObject(req.body) && Array.isArray(req.body.kinds)
      ? req.body.kinds.filter((k): k is MediaKind => typeof k === 'string' && validKinds.includes(k as MediaKind))
      : undefined;
    return pasteClipboardToInput(config.inputDir, kinds);
  });

  app.get('/api/input/waveform', async req => {
    const query = req.query as { path?: string; buckets?: string };
    const absPath = typeof query.path === 'string' ? query.path.trim() : '';
    if (!absPath) throw new InputError('缺少素材路径');
    const buckets = query.buckets ? Number(query.buckets) : 1200;
    return extractMediaWaveform(absPath, Number.isFinite(buckets) ? buckets : 1200);
  });

  app.post('/api/input/trim', async req => {
    if (!isObject(req.body)) throw new InputError('请求体必须为 JSON 对象');
    const absPath = typeof req.body.absPath === 'string' ? req.body.absPath.trim() : '';
    const startSec = Number(req.body.startSec);
    const endSec = Number(req.body.endSec);
    if (!absPath) throw new InputError('缺少源素材路径');
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
      throw new InputError('起止时间无效（结束时间必须大于起始时间）');
    }
    return trimMediaToCache(absPath, startSec, endSec);
  });

  app.get('/api/trimmed/:filename', async (req, reply) => {
    const { filename } = req.params as { filename: string };
    const target = resolveSafeSubpath(TRIM_CACHE_DIR, filename);
    return streamMediaFile(req, reply, target);
  });

  app.post('/api/input/upload', async req => {
    const config = await loadConfig();
    const data = await req.file();
    if (!data) throw new InputError('未接收到上传文件');
    const item = await saveUploadedInput(config.inputDir, data.filename, data.file);
    return { item };
  });

  app.get('/api/input/file/*', async (req, reply) => {
    const config = await loadConfig();
    const wildcard = (req.params as { '*': string })['*'];
    const target = resolveSafeSubpath(config.inputDir, wildcard);
    return streamMediaFile(req, reply, target);
  });

  app.get('/api/posters/:filename', async (req, reply) => {
    const { filename } = req.params as { filename: string };
    const target = resolveSafeSubpath(POSTER_CACHE_DIR, filename);
    return streamMediaFile(req, reply, target);
  });

  app.get('/api/output/*', async (req, reply) => {
    const config = await loadConfig();
    const wildcard = (req.params as { '*': string })['*'];
    const target = resolveSafeSubpath(config.outputDir, wildcard);
    return streamMediaFile(req, reply, target);
  });

  // Job endpoints (session-scoped by default: only shows outputs created during this launch)
  app.get('/api/jobs', async req => {
    await jobStore.init();
    const query = req.query as { all?: string };
    const sessionOnly = !(query.all === '1' || query.all === 'true');
    return { jobs: jobStore.list(sessionOnly), sessionStartedAt: jobStore.getSessionStartedAt() };
  });

  app.get('/api/jobs/:id', async (req, reply) => {
    await jobStore.init();
    const { id } = req.params as { id: string };
    const job = jobStore.get(id);
    if (!job) return reply.code(404).send({ error: '任务不存在' });
    return { job };
  });

  app.post('/api/jobs', async (req, reply) => {
    const validated = validateRenderRequest(req.body);
    const job = await jobStore.enqueueRender(validated);
    return reply.code(201).send({ job });
  });

  app.post('/api/refmod', async (req, reply) => {
    const validated = validateRefModRequest(req.body);
    const job = await jobStore.enqueueRefMod(validated);
    return reply.code(201).send({ job });
  });

  app.post('/api/quantize', async (req, reply) => {
    const validated = validateQuantizeRequest(req.body);
    const job = await jobStore.enqueueQuantize(validated);
    return reply.code(201).send({ job });
  });

  app.post('/api/jobs/:id/cancel', async req => {
    const { id } = req.params as { id: string };
    const job = await jobStore.cancel(id);
    return { job };
  });

  app.delete('/api/jobs/:id', async req => {
    const { id } = req.params as { id: string };
    const query = req.query as { deleteFile?: string };
    await jobStore.delete(id, query.deleteFile === '1' || query.deleteFile === 'true');
    return { ok: true };
  });

  // SSE stream for a job
  app.get('/api/jobs/:id/stream', async (req, reply) => {
    await jobStore.init();
    const { id } = req.params as { id: string };
    const job = jobStore.get(id);
    if (!job) return reply.code(404).send({ error: '任务不存在' });

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const writeEvent = (event: string, data: unknown) => {
      if (reply.raw.writableEnded) return;
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const unsubscribe = jobStore.subscribe(id, ev => {
      writeEvent(ev.type, ev.data);
    });

    const heartbeat = setInterval(() => {
      if (!reply.raw.writableEnded) reply.raw.write(': keepalive\n\n');
    }, 15_000).unref();

    req.raw.once('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!reply.raw.writableEnded) reply.raw.end();
    });
  });

  // Warm tela serve management
  app.get('/api/serve/status', async () => {
    const config = await loadConfig();
    return { status: await serveManager.getStatus(config.servePort), logs: serveManager.getLogs() };
  });

  app.post('/api/serve/start', async req => {
    const config = await loadConfig();
    const opts = isObject(req.body) ? (req.body as StartServeOptions) : {};
    const status = await serveManager.start(config, opts);
    return { status };
  });

  app.post('/api/serve/stop', async () => {
    const config = await loadConfig();
    await serveManager.stop();
    return { status: await serveManager.getStatus(config.servePort) };
  });

  app.post('/api/vram/free', async () => {
    const config = await loadConfig();
    return serveManager.freeVram(config.servePort);
  });

  // Open local studio folder in Explorer and bring window to foreground topmost
  app.post('/api/open-folder', async req => {
    const config = await loadConfig();
    const targetKey = isObject(req.body) && typeof req.body.target === 'string' ? req.body.target : 'output';
    const folderMap: Record<string, string> = {
      output: config.outputDir,
      input: config.inputDir,
      prompt: PROMPT_DIR,
      models: config.modelsDir,
      diffusion_models: join(config.modelsDir, 'diffusion_models'),
      loras: join(config.modelsDir, 'loras'),
      text_encoders: join(config.modelsDir, 'text_encoders'),
      vae: join(config.modelsDir, 'vae'),
      refmods: join(config.modelsDir, 'refmods'),
    };
    const dir = folderMap[targetKey];
    if (!dir) throw new InputError('未知目录标识');
    await mkdir(dir, { recursive: true }).catch(() => undefined);

    // Launch Explorer immediately on the desktop for instant response
    spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();

    // Bring matching Explorer window/tab to foreground topmost above browser (handles Windows 11 Foreground Lock & background tabs)
    const psScript = [
      '$TargetDir = $env:TELA_OPEN_DIR',
      '$norm = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd("\\").ToLowerInvariant()',
      '$shell = New-Object -ComObject Shell.Application',
      'function Find-Win {',
      '  foreach ($w in $shell.Windows()) {',
      '    try {',
      '      $p = $w.Document.Folder.Self.Path',
      '      if (-not $p -and $w.LocationURL -and $w.LocationURL.StartsWith("file:///")) {',
      '        $p = [System.Uri]::UnescapeDataString($w.LocationURL.Substring(8)).Replace("/", "\\")',
      '      }',
      '      if ($p -and ([System.IO.Path]::GetFullPath($p).TrimEnd("\\").ToLowerInvariant() -eq $norm)) { return [IntPtr]$w.HWND }',
      '    } catch {}',
      '  }',
      '  return [IntPtr]::Zero',
      '}',
      '$h = [IntPtr]::Zero',
      'for ($i = 0; $i -lt 40; $i++) {',
      '  Start-Sleep -Milliseconds 80',
      '  $h = Find-Win',
      '  if ($h -ne [IntPtr]::Zero) { break }',
      '}',
      'if ($h -eq [IntPtr]::Zero) { exit 0 }',
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Threading;',
      'using System.Runtime.InteropServices;',
      'public static class WinTop {',
      '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
      '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
      '  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();',
      '  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);',
      '  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
      '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);',
      '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hAfter, int X, int Y, int cx, int cy, uint flags);',
      '  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);',
      '  public static void Pop(IntPtr h) {',
      '    IntPtr fg = GetForegroundWindow();',
      '    uint pid;',
      '    uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid) : 0;',
      '    uint curThread = GetCurrentThreadId();',
      '    uint targetThread = GetWindowThreadProcessId(h, out pid);',
      '    bool a1 = fgThread != 0 && fgThread != curThread && AttachThreadInput(curThread, fgThread, true);',
      '    bool a2 = targetThread != 0 && targetThread != curThread && AttachThreadInput(curThread, targetThread, true);',
      '    try {',
      '      AllowSetForegroundWindow(-1);',
      '      if (IsIconic(h)) ShowWindow(h, 9);',
      '      else ShowWindow(h, 5);',
      '      SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0043);',
      '      Thread.Sleep(80);',
      '      keybd_event(0x12, 0, 0x0001, UIntPtr.Zero);',
      '      try {',
      '        BringWindowToTop(h);',
      '        SetForegroundWindow(h);',
      '        SwitchToThisWindow(h, true);',
      '      } finally {',
      '        keybd_event(0x12, 0, 0x0003, UIntPtr.Zero);',
      '      }',
      '      Thread.Sleep(40);',
      '      SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0043);',
      '    } finally {',
      '      if (a2) AttachThreadInput(curThread, targetThread, false);',
      '      if (a1) AttachThreadInput(curThread, fgThread, false);',
      '    }',
      '  }',
      '}',
      '"@',
      '[WinTop]::Pop($h)',
    ].join('\n');

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    spawn(
      'powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, TELA_OPEN_DIR: dir } },
    ).unref();
    return { ok: true, dir };
  });

  // Gracefully shut down TELA Studio server
  app.post('/api/shutdown', async () => {
    if (onShutdown) {
      setTimeout(() => {
        void onShutdown();
      }, 150).unref();
    }
    return { ok: true, message: 'TELA Studio 正在安全退出…' };
  });
}
