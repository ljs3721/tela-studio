import { extname, isAbsolute } from 'node:path';
import { InputError, isObject } from './config.js';
import type {
  LoraSelection,
  MaskOptions,
  MediaKind,
  QuantizeRequest,
  QuantOptions,
  RefModBuildRequest,
  RefModSelection,
  RenderMode,
  RenderReference,
  RenderRequest,
  SamplerName,
  StudioConfig,
  UpscalerOptions,
} from './types.js';

export const RENDER_MODES: readonly RenderMode[] = [
  'T2VA',
  'FL2VA',
  'Ref2VA',
  'H3-Image',
  'Inpaint',
  'Remake',
  'Storyboard',
  'Request',
] as const;

export const SAMPLERS: readonly SamplerName[] = [
  'lcm',
  'euler',
  'piflow',
  'res_multistep',
  'res_2s',
  'er_sde',
  'euler_ancestral',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_3m_sde',
] as const;

const mediaExtensions: Record<string, MediaKind> = {
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.webp': 'image',
  '.bmp': 'image',
  '.gif': 'image',
  '.mp4': 'video',
  '.mov': 'video',
  '.webm': 'video',
  '.mkv': 'video',
  '.avi': 'video',
  '.m4v': 'video',
  '.wav': 'audio',
  '.mp3': 'audio',
  '.flac': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  '.ogg': 'audio',
  '.opus': 'audio',
  '.aiff': 'audio',
  '.json': 'json',
  '.safetensors': 'safetensors',
};

export function detectMediaKind(filePath: string): MediaKind | undefined {
  return mediaExtensions[extname(filePath).toLowerCase()];
}

function assertChoice<const T extends string>(value: unknown, label: string, choices: readonly T[]): T {
  const hit = choices.find(c => c === value);
  if (hit === undefined) throw new InputError(`无效的 ${label}: ${String(value)}`);
  return hit;
}

function assertString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.includes('\0')) throw new InputError(`无效的 ${label}`);
  return value;
}

function assertNumber(value: unknown, label: string, min: number, max = Infinity, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
    throw new InputError(`无效的 ${label}`);
  }
  return value;
}

function assertAbsolute(value: unknown, label: string): string {
  const s = assertString(value, label).trim();
  if (!s || !isAbsolute(s)) throw new InputError(`${label} 必须是绝对路径`);
  return s;
}

/**
 * Safely splits a raw extra CLI arguments string (supporting single/double quotes)
 * without invoking any shell.
 */
export function splitExtraArgs(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && quote === '"' && i + 1 < raw.length && raw[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (quote) throw new InputError('附加 CLI 参数中存在未闭合的引号');
  if (current) tokens.push(current);
  return tokens;
}

function parseLora(value: unknown): LoraSelection {
  if (!isObject(value)) throw new InputError('无效的 LoRA 配置');
  const absPath = assertAbsolute(value.absPath, 'LoRA 路径');
  const strength = value.strength === undefined ? undefined : assertNumber(value.strength, 'LoRA 权重', -10, 10, false);
  const mode = value.mode === undefined ? undefined : assertChoice(value.mode, 'LoRA 模式', ['fold', 'branch', 'ref']);
  return { absPath, strength, mode };
}

function parseRefMod(value: unknown): RefModSelection {
  if (!isObject(value)) throw new InputError('无效的 RefMod 配置');
  const nameOrPath = assertString(value.nameOrPath, 'RefMod 名称或路径').trim();
  if (!nameOrPath) throw new InputError('RefMod 名称或路径不能为空');
  const strength = value.strength === undefined ? undefined : assertNumber(value.strength, 'RefMod 强度', -10, 10, false);
  const copies = value.copies === undefined ? undefined : assertNumber(value.copies, 'RefMod 副本数', 1, 64, true);
  return { nameOrPath, strength, copies };
}

function parseReference(value: unknown): RenderReference {
  if (!isObject(value)) throw new InputError('无效的参考素材');
  const absPath = assertAbsolute(value.absPath, '参考素材路径');
  const detected = detectMediaKind(absPath);
  if (detected !== 'image' && detected !== 'video' && detected !== 'audio') {
    throw new InputError(`不支持的参考素材格式: ${absPath}`);
  }
  const size = value.size === undefined || value.size === '' ? undefined : assertString(value.size, '参考尺寸').trim();
  if (size && detected !== 'audio') {
    if (!/^(?:[1-9]\d*x[1-9]\d*|\d+(?:\.\d+)?mp)$/i.test(size)) {
      throw new InputError(`参考尺寸格式错误 (${size})，示例: 0.5mp 或 768x512`);
    }
  }
  const windowSpec = value.windowSpec === undefined || value.windowSpec === ''
    ? undefined
    : assertString(value.windowSpec, '参考窗口掩码').trim().replace(/^:?w/i, '');
  return { absPath, kind: detected, size: detected === 'audio' ? undefined : size, windowSpec };
}

function parseMask(value: unknown): MaskOptions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) throw new InputError('无效的遮罩配置');
  if (!value.absPath || (typeof value.absPath === 'string' && !value.absPath.trim())) return undefined;
  const absPath = assertAbsolute(value.absPath, '遮罩路径');
  const invert = value.invert === true;
  const grow = value.grow === undefined || value.grow === 0 ? undefined : assertNumber(value.grow, '遮罩扩张像素', -512, 512, true);
  const feather = value.feather === undefined || value.feather === 0 ? undefined : assertNumber(value.feather, '遮罩羽化像素', 0, 512, true);
  return { absPath, invert, grow, feather };
}

function parseQuant(value: unknown): QuantOptions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) throw new InputError('无效的量化配置');
  const quant: QuantOptions = {};
  if (value.dit !== undefined) quant.dit = assertChoice(value.dit, 'quant.dit', ['auto', 'bf16', 'int8', 'w4a4', 'w4a8', 'nvfp4', 'nvfp4a8']);
  if (value.attn !== undefined) quant.attn = assertChoice(value.attn, 'quant.attn', ['auto', 'fp4', 'fp8', 'int8']);
  if (value.attnDense !== undefined) quant.attnDense = assertChoice(value.attnDense, 'quant.attn-dense', ['auto', 'f16', 'fp4', 'fp8', 'int8']);
  if (value.attnSparse !== undefined) quant.attnSparse = assertChoice(value.attnSparse, 'quant.attn-sparse', ['auto', 'fp4', 'fp8', 'int8']);
  if (value.vaeVideoEnc !== undefined) quant.vaeVideoEnc = assertChoice(value.vaeVideoEnc, 'quant.vae-video-enc', ['auto', 'int8', 'fp16']);
  if (value.vaeVideoDec !== undefined) quant.vaeVideoDec = assertChoice(value.vaeVideoDec, 'quant.vae-video-dec', ['auto', 'int8', 'int8:bf16', 'int4']);
  if (value.text !== undefined) quant.text = assertChoice(value.text, 'quant.text', ['auto', 'int8', 'int4', 'w4a8', 'nvfp4', 'nvfp4a8']);
  return quant;
}

function parseUpscaler(value: unknown): UpscalerOptions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) throw new InputError('无效的超分器配置');
  const model = typeof value.model === 'string' ? value.model.trim() : '';
  if (!model) return undefined;
  const out: UpscalerOptions = { model };
  if (model.toLowerCase() === 'off') return { model: 'off' };
  const cleanOpt = (v: unknown, label: string) =>
    v === undefined || v === null || v === '' ? undefined : assertString(String(v), label).trim() || undefined;
  out.scale = cleanOpt(value.scale, 'upscaler.scale')?.replace(/^x/i, '');
  out.vae = cleanOpt(value.vae, 'upscaler.vae');
  if (value.quant !== undefined && value.quant !== '') {
    out.quant = assertChoice(value.quant, 'upscaler.quant', ['auto', 'int8', 'bf16']);
  }
  out.detail = cleanOpt(value.detail, 'upscaler.detail');
  out.interval = cleanOpt(value.interval, 'upscaler.interval');
  if (value.colorFix !== undefined && value.colorFix !== '') {
    out.colorFix = assertChoice(value.colorFix, 'upscaler.colorFix', ['auto', 'lab', 'wavelet', 'adain', 'off']);
  }
  out.batch = cleanOpt(value.batch, 'upscaler.batch');
  out.overlap = cleanOpt(value.overlap, 'upscaler.overlap');
  out.tile = cleanOpt(value.tile, 'upscaler.tile');
  out.tileOverlap = cleanOpt(value.tileOverlap, 'upscaler.tileOverlap');
  out.noise = cleanOpt(value.noise, 'upscaler.noise');
  out.seed = cleanOpt(value.seed, 'upscaler.seed');
  return out;
}

export function formatUpscalerSpec(up?: UpscalerOptions): string | undefined {
  if (!up || !up.model.trim()) return undefined;
  const model = up.model.trim();
  if (model.toLowerCase() === 'off') return 'off';
  const parts: string[] = [model];
  if (up.scale) parts.push(`x${up.scale.replace(/^x/i, '')}`);
  if (up.vae) parts.push(`vae=${up.vae}`);
  if (up.quant && up.quant !== 'auto') parts.push(`quant=${up.quant}`);
  if (up.detail) parts.push(`detail=${up.detail}`);
  if (up.interval) parts.push(`interval=${up.interval}`);
  if (up.colorFix && up.colorFix !== 'auto') parts.push(`color-fix=${up.colorFix}`);
  if (up.batch) parts.push(`batch=${up.batch}`);
  if (up.overlap) parts.push(`overlap=${up.overlap}`);
  if (up.tile) parts.push(`tile=${up.tile}`);
  if (up.tileOverlap) parts.push(`tile-overlap=${up.tileOverlap}`);
  if (up.noise) parts.push(`noise=${up.noise}`);
  if (up.seed) parts.push(`seed=${up.seed}`);
  return parts.join(':');
}

export function validateRenderRequest(value: unknown): RenderRequest {
  if (!isObject(value)) throw new InputError('渲染请求必须是一个对象');
  const mode = assertChoice(value.mode, 'mode', RENDER_MODES);
  const prompt = value.prompt === undefined ? '' : assertString(value.prompt, 'prompt');
  const hasInputMedia = typeof value.inputMedia === 'string' && value.inputMedia.trim().length > 0;

  if (mode !== 'Storyboard' && mode !== 'Request' && !hasInputMedia && !prompt.trim()) {
    throw new InputError('请输入正向提示词');
  }

  let width: number | undefined;
  let height: number | undefined;
  if (value.width !== undefined) {
    width = assertNumber(value.width, 'width', 32, 8192, true);
    if (width % 32 !== 0) throw new InputError('宽度必须是 32 的倍数');
  }
  if (value.height !== undefined) {
    height = assertNumber(value.height, 'height', 32, 8192, true);
    if (height % 32 !== 0) throw new InputError('高度必须是 32 的倍数');
  }
  const sizeExpr = typeof value.sizeExpr === 'string' && value.sizeExpr.trim() ? value.sizeExpr.trim() : undefined;

  const frames = value.frames === undefined
    ? (mode === 'H3-Image' ? 1 : 73)
    : assertNumber(value.frames, 'frames', 1, 2000, true);

  if (mode === 'H3-Image' && frames !== 1) {
    throw new InputError('H3-Image 图像模式帧数必须为 1');
  }
  if ((mode === 'T2VA' || mode === 'FL2VA' || mode === 'Ref2VA') && (frames < 5 || (frames - 5) % 17 !== 0)) {
    throw new InputError('视频帧数必须满足 17k + 5 规律（例如 5, 22, 39, 56, 73, 90, 107, 124...）');
  }

  const req: RenderRequest = {
    mode,
    prompt,
    width,
    height,
    sizeExpr,
    frames,
  };

  if (typeof value.negativePrompt === 'string' && value.negativePrompt.trim()) {
    req.negativePrompt = value.negativePrompt;
  }
  if (typeof value.preset === 'string' && value.preset.trim()) {
    req.preset = value.preset.trim();
  }
  for (const key of ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'dwdAdapter', 'platoKey', 'inputMedia', 'firstFrame', 'lastFrame', 'canvas', 'requestFile'] as const) {
    if (typeof value[key] === 'string' && value[key].trim()) {
      req[key] = assertAbsolute(value[key], key);
    }
  }
  if (typeof value.imageVae === 'string' && value.imageVae.trim()) {
    const v = value.imageVae.trim();
    req.imageVae = v === 'auto' || v === 'off' ? v : assertAbsolute(v, 'imageVae');
  }

  if (Array.isArray(value.loras)) {
    req.loras = value.loras
      .filter((item): item is Record<string, unknown> => isObject(item) && typeof item.absPath === 'string' && item.absPath.trim() !== '' && item.absPath.trim().toLowerCase() !== 'none')
      .map(parseLora);
  }
  if (Array.isArray(value.refmods)) {
    req.refmods = value.refmods
      .filter((item): item is Record<string, unknown> => isObject(item) && typeof item.nameOrPath === 'string' && item.nameOrPath.trim() !== '')
      .map(parseRefMod);
  }
  if (Array.isArray(value.refs)) {
    req.refs = value.refs.map(parseReference);
  }

  req.mask = parseMask(value.mask);

  // Mode-specific required checks (skip when standalone -i inputMedia is provided)
  if (!req.inputMedia) {
    if (mode === 'FL2VA' && !req.firstFrame) {
      throw new InputError('FL2VA 模式必须选择首帧图片');
    }
    if (mode === 'Ref2VA' && !(req.refs?.some(r => r.kind !== 'audio') || req.refmods?.length)) {
      throw new InputError('Ref2VA 模式请至少添加 1 个视觉参考素材（图片/视频）或 RefMod');
    }
    if (mode === 'Inpaint' && !req.canvas) {
      throw new InputError('局部重绘 / FaceFix 模式需要选择画布 (--canvas)');
    }
    if (mode === 'Request' && !req.requestFile) {
      throw new InputError('Request 模式需要选择 request.safetensors 文件');
    }
  }
  if (mode === 'Storyboard') {
    if (!isObject(value.storyboard)) throw new InputError('Storyboard 模式需要提供分镜配置');
    const rawJson = typeof value.storyboard.rawJson === 'string' && value.storyboard.rawJson.trim()
      ? value.storyboard.rawJson.trim()
      : undefined;
    const shots = Array.isArray(value.storyboard.shots) ? value.storyboard.shots : undefined;
    if (!rawJson && (!shots || shots.length === 0)) {
      throw new InputError('Storyboard 模式至少需要 1 个镜头');
    }
    if (rawJson) {
      try {
        JSON.parse(rawJson);
      } catch {
        throw new InputError('Storyboard JSON 格式无效');
      }
    }
    req.storyboard = { rawJson, shots: shots as RenderRequest['storyboard'] extends { shots?: infer S } ? S : never };
  }

  // Optional fields
  if (typeof value.audio === 'string' && value.audio.trim()) {
    const a = value.audio.trim();
    req.audio = a === 'forced' || a === 'generate' || a === 'none' ? a : assertAbsolute(a, 'audio');
  }
  if (typeof value.audioRange === 'string' && value.audioRange.trim()) {
    const r = value.audioRange.trim().replace(/^:/, '');
    if (!/^\d+(?:\.\d+)?-\d+(?:\.\d+)?$/.test(r)) {
      throw new InputError(`外部音频截取区间格式错误 (${r})，示例：5-15 或 0.5-10.5`);
    }
    req.audioRange = r;
  }
  if (value.seed !== undefined && value.seed !== '') req.seed = assertNumber(Number(value.seed), 'seed', -1, Number.MAX_SAFE_INTEGER, true);
  if (value.steps !== undefined && value.steps !== '') req.steps = assertNumber(Number(value.steps), 'steps', 1, 500, true);
  if (typeof value.knots === 'string' && value.knots.trim()) req.knots = value.knots.trim();
  if (value.cfg !== undefined && value.cfg !== '') req.cfg = assertNumber(Number(value.cfg), 'cfg', 0, 100, false);
  if (typeof value.shift === 'string' && value.shift.trim()) req.shift = value.shift.trim();
  if (value.sampler !== undefined && value.sampler !== '') req.sampler = assertChoice(value.sampler, 'sampler', SAMPLERS);

  if (value.denoise !== undefined && value.denoise !== '') req.denoise = assertNumber(Number(value.denoise), 'denoise', 0, 1, false);
  if (value.diffDiffusion !== undefined) req.diffDiffusion = assertChoice(value.diffDiffusion, 'diffDiffusion', ['auto', 'on', 'off']);
  if (value.facefix === true) req.facefix = true;

  if (value.remake !== undefined) req.remake = assertChoice(value.remake, 'remake', ['auto', 'on', 'off']);
  if (typeof value.pins === 'string' && value.pins.trim()) req.pins = value.pins.trim();
  if (value.keyframeUntil !== undefined && value.keyframeUntil !== '') req.keyframeUntil = assertNumber(Number(value.keyframeUntil), 'keyframeUntil', 0, 1, false);

  if (typeof value.refTokens === 'string' && value.refTokens.trim()) req.refTokens = value.refTokens.trim();
  if (typeof value.refMask === 'string' && value.refMask.trim()) {
    req.refMask = value.refMask.trim() === 'off' ? 'off' : assertAbsolute(value.refMask.trim(), 'refMask');
  }
  if (value.refVlmDrop !== undefined) req.refVlmDrop = assertChoice(value.refVlmDrop, 'refVlmDrop', ['auto', 'on', 'off']);
  if (typeof value.refCache === 'string' && value.refCache.trim()) req.refCache = value.refCache.trim();

  req.quant = parseQuant(value.quant);
  if (value.swigluQuant !== undefined) req.swigluQuant = assertChoice(value.swigluQuant, 'swigluQuant', ['auto', 'on', 'off']);
  if (value.spark !== undefined) req.spark = assertChoice(value.spark, 'spark', ['auto', 'on', 'off']);
  if (value.stepCache !== undefined) req.stepCache = assertChoice(value.stepCache, 'stepCache', ['auto', 'off', 'reuse', 'tea', 'taylor']);
  if (value.cudaGraph !== undefined) req.cudaGraph = assertChoice(value.cudaGraph, 'cudaGraph', ['auto', 'on', 'off']);
  if (typeof value.captureHessians === 'string' && value.captureHessians.trim()) req.captureHessians = value.captureHessians.trim();
  req.upscaler = parseUpscaler(value.upscaler);

  if (typeof value.vramBudget === 'string' && value.vramBudget.trim()) req.vramBudget = value.vramBudget.trim();
  if (typeof value.ramBudget === 'string' && value.ramBudget.trim()) req.ramBudget = value.ramBudget.trim();
  if (typeof value.spillDir === 'string' && value.spillDir.trim()) req.spillDir = value.spillDir.trim();
  if (typeof value.gpuLimit === 'string' && value.gpuLimit.trim()) req.gpuLimit = value.gpuLimit.trim();
  if (typeof value.qkvChunk === 'string' && value.qkvChunk.trim()) req.qkvChunk = value.qkvChunk.trim();
  if (value.preloadCodecs !== undefined) req.preloadCodecs = assertChoice(value.preloadCodecs, 'preloadCodecs', ['auto', 'on', 'off']);
  if (value.windowFrames !== undefined && value.windowFrames !== '') req.windowFrames = assertNumber(Number(value.windowFrames), 'windowFrames', 0, 2000, true);
  if (value.windowOverlap !== undefined && value.windowOverlap !== '') req.windowOverlap = assertNumber(Number(value.windowOverlap), 'windowOverlap', 0, 500, true);
  if (value.windowRope !== undefined) req.windowRope = assertChoice(value.windowRope, 'windowRope', ['auto', 'local', 'global']);
  if (typeof value.windowBlend === 'string' && value.windowBlend.trim()) req.windowBlend = value.windowBlend.trim();

  if (value.crf !== undefined && value.crf !== '') req.crf = assertNumber(Number(value.crf), 'crf', 0, 51, true);
  if (value.pixFmt !== undefined) req.pixFmt = assertChoice(value.pixFmt, 'pixFmt', ['yuv420p', 'yuv444p']);
  if (value.preview !== undefined) req.preview = assertChoice(value.preview, 'preview', ['auto', 'on', 'off']);
  if (value.namingMode !== undefined) req.namingMode = assertChoice(value.namingMode, 'namingMode', ['default', 'custom']);
  if (typeof value.customFolder === 'string' && value.customFolder.trim()) {
    req.customFolder = assertString(value.customFolder, 'customFolder').trim();
  }
  if (typeof value.customName === 'string' && value.customName.trim()) {
    req.customName = assertString(value.customName, 'customName').trim();
  }
  if (value.executionMode !== undefined) req.executionMode = assertChoice(value.executionMode, 'executionMode', ['cli', 'serve']);
  if (typeof value.extraArgs === 'string' && value.extraArgs.trim()) {
    splitExtraArgs(value.extraArgs); // validate quotes
    req.extraArgs = value.extraArgs.trim();
  }

  return req;
}

export interface RenderBuildFiles {
  outputPath: string;
  promptFile?: string;
  negativePromptFile?: string;
  storyboardFile?: string;
}

export function appendQuantArgs(args: string[], quant?: QuantOptions): void {
  if (!quant) return;
  const mapping: Array<[keyof QuantOptions, string]> = [
    ['dit', 'dit'],
    ['attn', 'attn'],
    ['attnDense', 'attn-dense'],
    ['attnSparse', 'attn-sparse'],
    ['vaeVideoEnc', 'vae-video-enc'],
    ['vaeVideoDec', 'vae-video-dec'],
    ['text', 'text'],
  ];
  for (const [key, cliPart] of mapping) {
    const val = quant[key];
    if (val && val !== 'auto') {
      args.push('--quant', `${cliPart}=${val}`);
    }
  }
}

export function appendLoraArgs(args: string[], loras?: LoraSelection[], emitNoneIfEmpty = true): void {
  if (!loras || loras.length === 0) {
    if (emitNoneIfEmpty) args.push('--lora', 'none');
    return;
  }
  for (const lora of loras) {
    const strength = lora.strength ?? (lora.mode ? 1 : undefined);
    const modeSuffix = lora.mode ? `:${lora.mode}` : '';
    const spec = strength === undefined ? lora.absPath : `${lora.absPath}:${strength}${modeSuffix}`;
    args.push('--lora', spec);
  }
}

export function buildRenderArgs(request: RenderRequest, config: StudioConfig, files: RenderBuildFiles): string[] {
  const args: string[] = ['render', '--models', config.modelsDir];

  if (config.defaultDevice > 0) {
    args.push('--device', String(config.defaultDevice));
  }

  // Request / Latent direct mode
  if (request.mode === 'Request' && request.requestFile) {
    args.push('--request', request.requestFile, '-o', files.outputPath);
    if (request.checkpoint) args.push('--checkpoint', request.checkpoint);
    appendLoraArgs(args, request.loras, true);
    appendQuantArgs(args, request.quant);
    if (request.vramBudget && request.vramBudget !== 'auto') args.push('--vram-budget', request.vramBudget);
    if (request.extraArgs) args.push(...splitExtraArgs(request.extraArgs));
    return args;
  }

  // Preset
  if (request.preset) args.push('--preset', request.preset);

  // Storyboard shots
  if (request.mode === 'Storyboard' && files.storyboardFile) {
    args.push('--shots', `@${files.storyboardFile}`);
  }

  // Prompts
  if (request.prompt.trim()) {
    args.push('--prompt', files.promptFile ? `@${files.promptFile}` : request.prompt);
  }
  if (request.negativePrompt?.trim()) {
    args.push('--prompt-neg', files.negativePromptFile ? `@${files.negativePromptFile}` : request.negativePrompt);
  }

  // Geometry & frames
  if (request.sizeExpr) {
    args.push('--size', request.sizeExpr);
  } else if (request.width && request.height) {
    args.push('--size', `${request.width}x${request.height}`);
  }
  if (request.mode !== 'Storyboard') {
    args.push('--frames', String(request.frames));
  }
  if (request.seed !== undefined) {
    args.push('--seed', String(request.seed));
  }

  // Core models
  if (request.checkpoint) args.push('--checkpoint', request.checkpoint);
  if (request.textEncoder) args.push('--text-encoder', request.textEncoder);
  if (request.videoVae) {
    args.push('--video-vae', request.videoVae);
    args.push('--video-vae-decode', request.videoVae);
  }
  if (request.audioVae) args.push('--audio-vae', request.audioVae);
  if (request.imageVae) args.push('--image-vae', request.imageVae);
  if (request.dwdAdapter) args.push('--dwd-adapter', request.dwdAdapter);
  if (request.platoKey) args.push('--plato-key', request.platoKey);

  // LoRAs (emit --lora none when unselected so default preset LoRA does not leak in!)
  appendLoraArgs(args, request.loras, !request.preset);

  // RefMods
  for (const rm of request.refmods ?? []) {
    let spec = rm.nameOrPath;
    if (rm.strength !== undefined || rm.copies !== undefined) {
      spec += `:${rm.strength ?? 1}`;
      if (rm.copies !== undefined) spec += `:${rm.copies}`;
    }
    args.push('--refmod', spec);
  }

  // Media inputs
  if (request.inputMedia) args.push('-i', request.inputMedia);
  if (request.firstFrame) args.push('--first-frame', request.firstFrame);
  if (request.lastFrame) args.push('--last-frame', request.lastFrame);
  for (const ref of request.refs ?? []) {
    let spec = ref.absPath;
    if (ref.size) spec += `:${ref.size}`;
    if (ref.windowSpec) spec += `:w${ref.windowSpec}`;
    args.push('--ref', spec);
  }
  if (request.audio && request.mode !== 'H3-Image') {
    const isKeyword = request.audio === 'forced' || request.audio === 'generate' || request.audio === 'none';
    const audioSpec = !isKeyword && request.audioRange ? `${request.audio}:${request.audioRange}` : request.audio;
    args.push('--audio', audioSpec);
  }

  // Inpaint / FaceFix
  if (request.canvas) args.push('--canvas', request.canvas);
  if (request.mask?.absPath) {
    let spec = request.mask.absPath;
    if (request.mask.invert) spec += ':invert';
    if (request.mask.grow !== undefined) spec += `:grow=${request.mask.grow}`;
    if (request.mask.feather !== undefined) spec += `:feather=${request.mask.feather}`;
    args.push('--mask', spec);
  }
  if (request.denoise !== undefined) args.push('--denoise', String(request.denoise));
  if (request.diffDiffusion && request.diffDiffusion !== 'auto') args.push('--diff-diffusion', request.diffDiffusion);
  if (request.facefix) args.push('--facefix');

  // Remake / Pins
  if (request.remake && request.remake !== 'auto') args.push('--remake', request.remake);
  if (request.pins !== undefined && request.pins !== '') args.push('--pins', request.pins);
  if (request.keyframeUntil !== undefined) args.push('--keyframe-until', String(request.keyframeUntil));

  // Sampling
  if (request.sampler) args.push('--sampler', request.sampler);
  if (request.steps !== undefined) args.push('--steps', String(request.steps));
  if (request.knots) args.push('--knots', request.knots);
  if (request.cfg !== undefined) args.push('--cfg', String(request.cfg));
  if (request.shift) args.push('--shift', request.shift);

  // Ref advanced
  if (request.refTokens && request.refTokens !== 'full') args.push('--ref-tokens', request.refTokens);
  if (request.refMask) args.push('--ref-mask', request.refMask);
  if (request.refVlmDrop && request.refVlmDrop !== 'auto') args.push('--ref-vlm-drop', request.refVlmDrop);
  if (request.refCache && request.refCache !== 'auto') args.push('--ref-cache', request.refCache);

  // Quantization & acceleration
  appendQuantArgs(args, request.quant);
  if (request.swigluQuant && request.swigluQuant !== 'auto') args.push('--swiglu-quant', request.swigluQuant);
  if (request.spark && request.spark !== 'auto') args.push('--spark', request.spark);
  if (request.stepCache && request.stepCache !== 'auto') args.push('--step-cache', request.stepCache);
  if (request.cudaGraph && request.cudaGraph !== 'auto') args.push('--cuda-graph', request.cudaGraph);
  if (request.captureHessians) args.push('--capture-hessians', request.captureHessians);
  const upscalerSpec = formatUpscalerSpec(request.upscaler);
  if (upscalerSpec) args.push('--upscaler', upscalerSpec);

  // VRAM & windowing
  const vram = request.vramBudget || config.defaultVramBudget;
  if (vram && vram !== 'auto') args.push('--vram-budget', vram);
  if (request.ramBudget && request.ramBudget !== 'auto') args.push('--ram-budget', request.ramBudget);
  if (request.spillDir) args.push('--spill-dir', request.spillDir);
  if (request.gpuLimit && request.gpuLimit !== 'auto') args.push('--gpu-limit', request.gpuLimit);
  if (request.qkvChunk && request.qkvChunk !== 'auto') args.push('--qkv-chunk', request.qkvChunk);
  if (request.preloadCodecs && request.preloadCodecs !== 'auto') args.push('--preload-codecs', request.preloadCodecs);
  if (request.windowFrames !== undefined && request.windowFrames > 0) args.push('--window-frames', String(request.windowFrames));
  if (request.windowOverlap !== undefined && request.windowOverlap > 0) args.push('--window-overlap', String(request.windowOverlap));
  if (request.windowRope && request.windowRope !== 'auto') args.push('--window-rope', request.windowRope);
  if (request.windowBlend && request.windowBlend !== 'auto') args.push('--window-blend', request.windowBlend);

  // Encoding & Preview
  if (request.crf !== undefined) args.push('--crf', String(request.crf));
  if (request.pixFmt) args.push('--pix-fmt', request.pixFmt);
  args.push('--preview', request.preview ?? 'on');

  // Output path
  args.push('-o', files.outputPath);

  // Extra raw CLI flags for future tela releases
  if (request.extraArgs) {
    args.push(...splitExtraArgs(request.extraArgs));
  }

  return args;
}

export function validateRefModRequest(value: unknown): RefModBuildRequest {
  if (!isObject(value)) throw new InputError('RefMod 请求必须是一个对象');
  if (!Array.isArray(value.refs) || value.refs.length === 0) {
    throw new InputError('请至少选择 1 个参考素材来构建 RefMod');
  }
  const refs = value.refs.map(item => {
    if (!isObject(item)) throw new InputError('无效的 RefMod 参考素材');
    const absPath = assertAbsolute(item.absPath, '参考素材路径');
    const size = typeof item.size === 'string' && item.size.trim() ? item.size.trim() : undefined;
    return { absPath, size };
  });
  const outputName = assertString(value.outputName, '输出名称').trim();
  if (!outputName) throw new InputError('请输入 RefMod 输出名称');
  const req: RefModBuildRequest = { refs, outputName };
  if (typeof value.label === 'string' && value.label.trim()) req.label = value.label.trim();
  if (typeof value.mask === 'string' && value.mask.trim()) req.mask = assertAbsolute(value.mask, '遮罩路径');
  if (typeof value.concept === 'string' && value.concept.trim()) req.concept = value.concept.trim();
  if (typeof value.description === 'string' && value.description.trim()) req.description = value.description.trim();
  if (typeof value.retention === 'string' && value.retention.trim()) req.retention = value.retention.trim();
  if (value.maxSeconds !== undefined && value.maxSeconds !== '') req.maxSeconds = assertNumber(Number(value.maxSeconds), '最大时长', 0.1, 600, false);
  if (value.frames !== undefined && value.frames !== '') req.frames = assertNumber(Number(value.frames), '帧数', 1, 2000, true);
  if (typeof value.size === 'string' && value.size.trim()) req.size = value.size.trim();
  if (value.dtype !== undefined) req.dtype = assertChoice(value.dtype, 'dtype', ['f32', 'f16', 'bf16']);
  if (value.device !== undefined && value.device !== '') req.device = assertNumber(Number(value.device), 'device', 0, 16, true);
  if (typeof value.extraArgs === 'string' && value.extraArgs.trim()) {
    splitExtraArgs(value.extraArgs);
    req.extraArgs = value.extraArgs.trim();
  }
  return req;
}

export function buildRefModArgs(request: RefModBuildRequest, config: StudioConfig, outputPath: string): string[] {
  const args: string[] = ['refmod', '--models', config.modelsDir];
  for (const ref of request.refs) {
    args.push('--ref', ref.size ? `${ref.absPath}:${ref.size}` : ref.absPath);
  }
  args.push('-o', outputPath);
  if (request.label) args.push('--name', request.label);
  if (request.mask) args.push('--mask', request.mask);
  if (request.concept) args.push('--concept', request.concept);
  if (request.description) args.push('--description', request.description);
  if (request.retention) args.push('--retention', request.retention);
  if (request.maxSeconds !== undefined) args.push('--max-seconds', String(request.maxSeconds));
  if (request.frames !== undefined) args.push('--frames', String(request.frames));
  if (request.size) args.push('--size', request.size);
  if (request.dtype) args.push('--dtype', request.dtype);
  if (request.device !== undefined) args.push('--device', String(request.device));
  if (request.extraArgs) args.push(...splitExtraArgs(request.extraArgs));
  return args;
}

export function validateQuantizeRequest(value: unknown): QuantizeRequest {
  if (!isObject(value)) throw new InputError('量化请求必须是一个对象');
  const inputCheckpoint = assertAbsolute(value.inputCheckpoint, '源模型路径');
  const outputName = assertString(value.outputName, '输出文件名').trim();
  if (!outputName) throw new InputError('请输入量化输出文件名');
  const format = assertChoice(value.format, 'format', ['int4', 'nvfp4']);
  const req: QuantizeRequest = { inputCheckpoint, outputName, format };
  if (typeof value.actScales === 'string' && value.actScales.trim()) req.actScales = assertAbsolute(value.actScales, 'act-scales 路径');
  if (typeof value.hessiansDir === 'string' && value.hessiansDir.trim()) req.hessiansDir = assertAbsolute(value.hessiansDir, 'hessians 目录');
  if (value.hadamard !== undefined) req.hadamard = assertChoice(value.hadamard, 'hadamard', ['none', '16']);
  if (Array.isArray(value.loras)) {
    req.loras = value.loras
      .filter((item): item is Record<string, unknown> => isObject(item) && typeof item.absPath === 'string' && item.absPath.trim() !== '')
      .map(parseLora);
  }
  if (value.device !== undefined && value.device !== '') req.device = assertNumber(Number(value.device), 'device', 0, 16, true);
  if (typeof value.extraArgs === 'string' && value.extraArgs.trim()) {
    splitExtraArgs(value.extraArgs);
    req.extraArgs = value.extraArgs.trim();
  }
  return req;
}

export function buildQuantizeArgs(request: QuantizeRequest, config: StudioConfig, outputPath: string): string[] {
  const args: string[] = [
    'quantize',
    '--in', request.inputCheckpoint,
    '-o', outputPath,
    '--format', request.format,
    '--models', config.modelsDir,
  ];
  if (request.actScales) args.push('--act-scales', request.actScales);
  if (request.hessiansDir) args.push('--hessians', request.hessiansDir);
  if (request.hadamard) args.push('--hadamard', request.hadamard);
  appendLoraArgs(args, request.loras, false);
  if (request.device !== undefined) args.push('--device', String(request.device));
  if (request.extraArgs) args.push(...splitExtraArgs(request.extraArgs));
  return args;
}

export function formatCliCommand(exe: string, args: string[]): string {
  const quote = (s: string) => (/[\s"&|<>^()]/.test(s) ? `"${s.replaceAll('"', '\\"')}"` : s);
  return [quote(exe), ...args.map(quote)].join(' ');
}
