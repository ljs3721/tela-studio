import type { RenderMode, RenderRequest, StudioConfig } from '../api/client';

export const ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'custom'] as const;
export type Aspect = (typeof ASPECTS)[number];

export const VIDEO_MP_OPTIONS = ['0.38', '0.5', '0.75', '0.92', '1.0', '1.5', '2.0'] as const;
export const IMAGE_MP_OPTIONS = ['0.5', '0.75', '1.0', '1.5', '2.0', '4.0', '8.0', '16.0'] as const;

export const WINDOW_PRESETS = ['auto', 'single', 'balanced', 'smooth', 'custom'] as const;
export type WindowPreset = (typeof WINDOW_PRESETS)[number];

export function snap32(value: number): number {
  const n = Math.max(32, Math.round(value / 32) * 32);
  return Math.min(8192, n);
}

function roundTo(value: number, multiple: number): number {
  return Math.max(multiple, Math.round(value / multiple) * multiple);
}

function sizeShortEdge(width: number, height: number, low: number, high: number): { width: number; height: number } {
  const shortEdge = Math.min(width, height);
  const clamped = Math.min(high, Math.max(low, shortEdge));
  const scale = clamped / shortEdge;
  return {
    width: roundTo(width * scale, 32),
    height: roundTo(height * scale, 32),
  };
}

function fitMp(width: number, height: number, megapixels: number, multiple: number): { width: number; height: number } {
  const scale = Math.sqrt((megapixels * 1024 * 1024) / (width * height));
  return {
    width: roundTo(width * scale, multiple),
    height: roundTo(height * scale, multiple),
  };
}

function referenceCanvas(width: number, height: number): { width: number; height: number } {
  const kShort = 768;
  const kMaxPixels = 768 * 1344;
  const ratio = width / height;
  let w = ratio >= 1 ? kShort * ratio : kShort;
  let h = ratio >= 1 ? kShort : kShort / ratio;
  if (w * h > kMaxPixels) {
    const scale = Math.sqrt(kMaxPixels / (w * h));
    w *= scale;
    h *= scale;
  }
  const cw = roundTo(w, 32);
  const ch = roundTo(h, 32);
  if (width * height < cw * ch) {
    return { width: roundTo(width, 32), height: roundTo(height, 32) };
  }
  return { width: cw, height: ch };
}

export interface RefImageEncoderInfo {
  vaeW: number;
  vaeH: number;
  vlmW: number;
  vlmH: number;
  /** Value passed as `--ref path:<cliSize>`, undefined when native engine default (`match`) is used. */
  cliSize?: string;
}

/**
 * Reference image encoder sizing following `sfumato-ai/tela` geometry rules:
 * - `match`: fit within output pixels without upscaling for video;
 *   short-edge [1024, 2048] (VAE) / [1024, 1024] (VLM) for H3-Image; output short-edge for Remake.
 * - `max`: keep original size when short edge <= 2048 (no upscale),
 *   downscale proportionally to short edge = 2048 when > 2048, aligned to 32px.
 */
export function computeRefImageEncoderSize(
  srcW: number,
  srcH: number,
  sizeMode: 'match' | 'max',
  outputW: number,
  outputH: number,
  renderMode: RenderMode,
): RefImageEncoderInfo {
  if (sizeMode === 'max') {
    const shortEdge = Math.min(srcW, srcH);
    const scale = shortEdge > 2048 ? 2048 / shortEdge : 1.0;
    const sw = roundTo(srcW * scale, 32);
    const sh = roundTo(srcH * scale, 32);
    // Compute exact MiB-based megapixel budget matching tela's `mp * 1024 * 1024`
    const mp = (sw * sh) / (1024 * 1024);
    return {
      vaeW: sw,
      vaeH: sh,
      vlmW: sw,
      vlmH: sh,
      cliSize: `${mp.toFixed(4)}mp`,
    };
  }

  // match mode (native engine default: omit `:size`)
  if (renderMode === 'H3-Image') {
    const vae = sizeShortEdge(srcW, srcH, 1024, 2048);
    const vlm = sizeShortEdge(srcW, srcH, 1024, 1024);
    return { vaeW: vae.width, vaeH: vae.height, vlmW: vlm.width, vlmH: vlm.height };
  }
  if (renderMode === 'Remake') {
    const shortOut = Math.min(outputW, outputH);
    const s = sizeShortEdge(srcW, srcH, shortOut, shortOut);
    return { vaeW: s.width, vaeH: s.height, vlmW: s.width, vlmH: s.height };
  }

  const defaultPixels = outputW * outputH;
  const scale = Math.min(1.0, Math.sqrt(defaultPixels / (srcW * srcH)));
  const sw = roundTo(srcW * scale, 32);
  const sh = roundTo(srcH * scale, 32);
  return { vaeW: sw, vaeH: sh, vlmW: sw, vlmH: sh };
}

export interface RefVideoEncoderInfo {
  width: number;
  height: number;
  note: string;
}

/**
 * Reference guide video sizing:
 * - Ref2VA: default `guide_megapixels = 0.23` -> fit_mp(16) -> reference_canvas(32)
 * - Remake: matches output resolution `outputW x outputH` unless explicit `:size` is set.
 */
export function computeRefVideoEncoderSize(
  srcW: number,
  srcH: number,
  outputW: number,
  outputH: number,
  renderMode: RenderMode,
  overrideSize?: string,
): RefVideoEncoderInfo {
  const isRemake = renderMode === 'Remake';
  let customMp: number | undefined;
  if (overrideSize?.trim()) {
    const mpMatch = /^(\d+(?:\.\d+)?)mp$/i.exec(overrideSize.trim());
    const whMatch = /^(\d+)x(\d+)$/i.exec(overrideSize.trim());
    if (mpMatch) customMp = Number(mpMatch[1]);
    else if (whMatch) customMp = (Number(whMatch[1]) * Number(whMatch[2])) / (1024 * 1024);
  }

  if (isRemake) {
    if (customMp && customMp > 0) {
      const f = fitMp(outputW, outputH, customMp, 32);
      return { width: f.width, height: f.height, note: `${customMp.toFixed(2)}MP` };
    }
    return { width: outputW, height: outputH, note: '匹配输出' };
  }

  const mp = customMp && customMp > 0 ? customMp : 0.23;
  const feed = fitMp(srcW, srcH, mp, 16);
  const canvas = referenceCanvas(feed.width, feed.height);
  return { width: canvas.width, height: canvas.height, note: `${mp}MP` };
}

export function computeGridDimensions(aspect: Aspect, mp: number, customW = 1280, customH = 704): { width: number; height: number } {
  if (aspect === 'custom') {
    return { width: snap32(customW || 1280), height: snap32(customH || 704) };
  }
  const [aw, ah] = aspect.split(':').map(Number);
  const ratio = (aw || 16) / (ah || 9);
  // Binary megapixel grid (megapixels * 1024 * 1024) snapped to 32px multiples
  const pixels = Math.max(0.1, mp) * 1024 * 1024;
  const rawW = Math.sqrt(pixels * ratio);
  const rawH = rawW / ratio;
  return { width: snap32(rawW), height: snap32(rawH) };
}

export function alignFrames(frames: number, mode: RenderMode = 'T2VA'): number {
  if (mode === 'H3-Image') return 1;
  const n = Math.max(5, Math.round(frames));
  const k = Math.max(0, Math.round((n - 5) / 17));
  return 17 * k + 5;
}

export function framesToSeconds(frames: number, fps = 24): number {
  if (frames <= 1) return 0;
  return (frames - 1) / fps;
}

export function formatCleanSeconds(frames: number, fps = 24): string {
  const sec = framesToSeconds(frames, fps);
  return Number(sec.toFixed(2)).toString();
}

/**
 * Aligns duration in seconds to MiniMax-H3 video VAE temporal stride (17k + 5 ceiling at 24 FPS).
 */
export function secondsToAlignedFrames(seconds: number, fps = 24): number {
  const base = Math.max(5, Math.round(seconds * fps));
  const rem = (((5 - (base % 17)) % 17) + 17) % 17;
  return base + rem;
}

export function resolveWindowPreset(
  preset: WindowPreset,
  frames: number,
  customFrames?: number,
  customOverlap?: number,
): { windowFrames?: number; windowOverlap?: number; estimatedWindows?: number; hint: string } {
  if (preset === 'auto') {
    return { hint: '由 Tela 引擎根据帧数与显存预算自动决定是否分段。' };
  }
  if (preset === 'single') {
    return {
      windowFrames: frames,
      windowOverlap: 0,
      estimatedWindows: 1,
      hint: '单段直出，无分段接缝（适合 3~5 秒单/多镜头，显存占用较高）。',
    };
  }
  if (preset === 'balanced') {
    const wf = Math.min(frames, 73);
    const wo = wf < frames ? 17 : 0;
    const est = wo >= wf ? 1 : Math.max(1, Math.ceil((frames - wo) / Math.max(1, wf - wo)));
    return { windowFrames: wf, windowOverlap: wo, estimatedWindows: est, hint: '73 帧均衡分段 + 17 帧重叠，显著降低长视频显存峰值。' };
  }
  if (preset === 'smooth') {
    const wf = Math.min(frames, 90);
    const wo = wf < frames ? 22 : 0;
    const est = wo >= wf ? 1 : Math.max(1, Math.ceil((frames - wo) / Math.max(1, wf - wo)));
    return { windowFrames: wf, windowOverlap: wo, estimatedWindows: est, hint: '90 帧长段 + 22 帧重叠，转场更平滑。' };
  }
  const wf = customFrames && customFrames > 0 ? customFrames : undefined;
  const wo = customOverlap !== undefined && customOverlap >= 0 ? customOverlap : undefined;
  const est = wf && wf < frames && (wo ?? 0) < wf
    ? Math.max(1, Math.ceil((frames - (wo ?? 0)) / Math.max(1, wf - (wo ?? 0))))
    : wf ? 1 : undefined;
  return { windowFrames: wf, windowOverlap: wo, estimatedWindows: est, hint: '使用自定义分段帧数与重叠帧数。' };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDuration(startedAt?: string, finishedAt?: string): string | undefined {
  if (!startedAt || !finishedAt) return undefined;
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

export const MODE_OUTPUT_NAMES: Record<RenderMode, string> = {
  T2VA: 'T2VA',
  FL2VA: 'FL2VA',
  Ref2VA: 'Ref2VA',
  'H3-Image': 'H3-Image',
  Inpaint: 'FaceFix',
  Remake: 'Viggle-Remake',
  Storyboard: 'Storyboard',
  Request: 'Request',
};

export function previewOutputRelPath(
  mode: RenderMode,
  isImage: boolean,
  namingMode?: 'default' | 'custom',
  customFolder?: string,
  customName?: string,
): string {
  const modeDir = MODE_OUTPUT_NAMES[mode] ?? 'Ref2VA';
  const ext = mode === 'Request' ? '.safetensors' : isImage ? '.png' : '.mp4';
  const useCustom = namingMode === 'custom';
  const cleanDir = useCustom
    ? (customFolder ?? '')
        .split(/[\\/]+/)
        .map(s => s.trim().replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/\.+$/g, '').trim())
        .filter(s => s && s !== '.' && s !== '..')
        .join('/')
    : '';
  const cleanBase = useCustom
    ? (customName ?? '')
        .trim()
        .replace(/\.(mp4|png|safetensors)$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim()
    : '';

  const folder = cleanDir || modeDir;
  const filename = cleanBase ? `${cleanBase}0001${ext}` : `${modeDir}-YYYYMMDD-0001${ext}`;
  return `${folder}/${filename}`;
}

export function buildCliPreview(request: RenderRequest, config?: StudioConfig, resolvedTelaPath?: string): string {
  const quote = (s: string) => (/[\s"&|<>^()]/.test(s) ? `"${s.replaceAll('"', '\\"')}"` : s);
  const exe = resolvedTelaPath || 'tela.exe';
  const args: string[] = ['render'];
  if (config?.modelsDir) args.push('--models', config.modelsDir);

  const isImg = request.mode === 'H3-Image' || (request.mode === 'Inpaint' && request.frames === 1);
  const relPreview = previewOutputRelPath(
    request.mode,
    isImg,
    request.namingMode,
    request.customFolder,
    request.customName,
  );
  const outSample = `${config?.outputDir ?? 'output'}\\${relPreview.replace(/\//g, '\\')}`;

  if (request.mode === 'Request' && request.requestFile) {
    args.push('--request', request.requestFile, '-o', outSample);
    if (request.extraArgs) args.push(request.extraArgs);
    return [quote(exe), ...args.map(quote)].join(' ');
  }

  if (request.preset) args.push('--preset', request.preset);
  if (request.mode === 'Storyboard') args.push('--shots', '@storyboard.json');
  if (request.prompt.trim()) args.push('--prompt', request.prompt.length > 64 ? `"${request.prompt.slice(0, 61)}..."` : request.prompt);
  if (request.negativePrompt?.trim()) args.push('--prompt-neg', '...');
  if (request.sizeExpr) args.push('--size', request.sizeExpr);
  else if (request.width && request.height) args.push('--size', `${request.width}x${request.height}`);
  if (request.mode !== 'Storyboard') args.push('--frames', String(request.frames));
  if (request.seed !== undefined) args.push('--seed', String(request.seed));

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

  const activeLoras = (request.loras ?? []).filter(l => l.absPath && l.absPath !== 'none');
  if (activeLoras.length === 0 && !request.preset) {
    args.push('--lora', 'none');
  } else {
    for (const l of activeLoras) {
      args.push('--lora', `${l.absPath}:${l.strength ?? 1}:${l.mode ?? 'fold'}`);
    }
  }
  for (const rm of request.refmods ?? []) {
    if (!rm.nameOrPath) continue;
    let s = rm.nameOrPath;
    if (rm.strength !== undefined || rm.copies !== undefined) {
      s += `:${rm.strength ?? 1}`;
      if (rm.copies !== undefined) s += `:${rm.copies}`;
    }
    args.push('--refmod', s);
  }

  if (request.inputMedia) args.push('-i', request.inputMedia);
  if (request.firstFrame) args.push('--first-frame', request.firstFrame);
  if (request.lastFrame) args.push('--last-frame', request.lastFrame);
  for (const ref of request.refs ?? []) {
    let s = ref.absPath;
    if (ref.size) s += `:${ref.size}`;
    if (ref.windowSpec) s += `:w${ref.windowSpec}`;
    args.push('--ref', s);
  }
  if (request.audio && request.mode !== 'H3-Image') {
    const isKw = request.audio === 'forced' || request.audio === 'generate' || request.audio === 'none';
    args.push('--audio', !isKw && request.audioRange ? `${request.audio}:${request.audioRange}` : request.audio);
  }

  if (request.canvas) args.push('--canvas', request.canvas);
  if (request.mask?.absPath) {
    let s = request.mask.absPath;
    if (request.mask.invert) s += ':invert';
    if (request.mask.grow) s += `:grow=${request.mask.grow}`;
    if (request.mask.feather) s += `:feather=${request.mask.feather}`;
    args.push('--mask', s);
  }
  if (request.denoise !== undefined) args.push('--denoise', String(request.denoise));
  if (request.diffDiffusion && request.diffDiffusion !== 'auto') args.push('--diff-diffusion', request.diffDiffusion);
  if (request.facefix) args.push('--facefix');
  if (request.remake && request.remake !== 'auto') args.push('--remake', request.remake);
  if (request.pins) args.push('--pins', request.pins);
  if (request.keyframeUntil !== undefined) args.push('--keyframe-until', String(request.keyframeUntil));

  if (request.sampler) args.push('--sampler', request.sampler);
  if (request.steps !== undefined) args.push('--steps', String(request.steps));
  if (request.knots) args.push('--knots', request.knots);
  if (request.cfg !== undefined) args.push('--cfg', String(request.cfg));
  if (request.shift) args.push('--shift', request.shift);

  if (request.quant) {
    const map: Array<[keyof NonNullable<RenderRequest['quant']>, string]> = [
      ['dit', 'dit'], ['attn', 'attn'], ['attnDense', 'attn-dense'], ['attnSparse', 'attn-sparse'],
      ['vaeVideoEnc', 'vae-video-enc'], ['vaeVideoDec', 'vae-video-dec'], ['text', 'text'],
    ];
    for (const [k, part] of map) {
      const v = request.quant[k];
      if (v && v !== 'auto') args.push('--quant', `${part}=${v}`);
    }
  }
  if (request.swigluQuant && request.swigluQuant !== 'auto') args.push('--swiglu-quant', request.swigluQuant);
  if (request.spark && request.spark !== 'auto') args.push('--spark', request.spark);
  if (request.stepCache && request.stepCache !== 'auto') args.push('--step-cache', request.stepCache);
  if (request.cudaGraph && request.cudaGraph !== 'auto') args.push('--cuda-graph', request.cudaGraph);
  if (request.upscaler?.model?.trim()) {
    const u = request.upscaler;
    const m = u.model.trim();
    if (m.toLowerCase() === 'off') {
      args.push('--upscaler', 'off');
    } else {
      const parts = [m];
      if (u.scale?.trim()) parts.push(`x${u.scale.trim().replace(/^x/i, '')}`);
      if (u.vae?.trim()) parts.push(`vae=${u.vae.trim()}`);
      if (u.quant && u.quant !== 'auto') parts.push(`quant=${u.quant}`);
      if (u.detail?.trim()) parts.push(`detail=${u.detail.trim()}`);
      if (u.interval?.trim()) parts.push(`interval=${u.interval.trim()}`);
      if (u.colorFix && u.colorFix !== 'auto') parts.push(`color-fix=${u.colorFix}`);
      if (u.batch?.trim()) parts.push(`batch=${u.batch.trim()}`);
      if (u.overlap?.trim()) parts.push(`overlap=${u.overlap.trim()}`);
      if (u.tile?.trim()) parts.push(`tile=${u.tile.trim()}`);
      if (u.tileOverlap?.trim()) parts.push(`tile-overlap=${u.tileOverlap.trim()}`);
      if (u.noise?.trim()) parts.push(`noise=${u.noise.trim()}`);
      if (u.seed?.trim()) parts.push(`seed=${u.seed.trim()}`);
      args.push('--upscaler', parts.join(':'));
    }
  }
  if (request.vramBudget && request.vramBudget !== 'auto') args.push('--vram-budget', request.vramBudget);
  if (request.windowFrames) args.push('--window-frames', String(request.windowFrames));
  if (request.windowOverlap) args.push('--window-overlap', String(request.windowOverlap));
  if (request.crf !== undefined) args.push('--crf', String(request.crf));
  if (request.pixFmt) args.push('--pix-fmt', request.pixFmt);

  args.push('-o', outSample);
  if (request.extraArgs?.trim()) args.push(request.extraArgs.trim());

  return [quote(exe), ...args.map(quote)].join(' ');
}
