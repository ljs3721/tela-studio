export type RenderMode =
  | 'T2VA'
  | 'FL2VA'
  | 'Ref2VA'
  | 'H3-Image'
  | 'Inpaint'
  | 'Remake'
  | 'Storyboard'
  | 'Request';

export type SamplerName =
  | 'lcm'
  | 'euler'
  | 'piflow'
  | 'res_multistep'
  | 'res_2s'
  | 'er_sde'
  | 'euler_ancestral'
  | 'dpmpp_2m'
  | 'dpmpp_2m_sde'
  | 'dpmpp_3m_sde';

export type LoraMode = 'fold' | 'branch' | 'ref';
export type RefImageSizeMode = 'match' | 'max';

export interface LoraSelection {
  absPath: string; // 'none' or absolute path
  strength: number;
  mode: LoraMode;
}

export interface RefModSelection {
  nameOrPath: string;
  strength?: number;
  copies?: number;
}

export interface RenderReference {
  absPath: string;
  kind: 'image' | 'video' | 'audio';
  size?: string;
  windowSpec?: string;
  fileName?: string;
  url?: string;
  posterUrl?: string;
}

export interface MaskOptions {
  absPath: string;
  invert?: boolean;
  grow?: number;
  feather?: number;
}

export interface UpscalerOptions {
  model: string;
  scale?: string;
  vae?: string;
  quant?: 'auto' | 'int8' | 'bf16';
  detail?: string;
  interval?: string;
  colorFix?: 'auto' | 'lab' | 'wavelet' | 'adain' | 'off';
  batch?: string;
  overlap?: string;
  tile?: string;
  tileOverlap?: string;
  noise?: string;
  seed?: string;
}

export interface QuantOptions {
  dit?: 'auto' | 'bf16' | 'int8' | 'w4a4' | 'w4a8' | 'nvfp4' | 'nvfp4a8';
  attn?: 'auto' | 'fp4' | 'fp8' | 'int8';
  attnDense?: 'auto' | 'f16' | 'fp4' | 'fp8' | 'int8';
  attnSparse?: 'auto' | 'fp4' | 'fp8' | 'int8';
  vaeVideoEnc?: 'auto' | 'int8' | 'fp16';
  vaeVideoDec?: 'auto' | 'int8' | 'int8:bf16' | 'int4';
  text?: 'auto' | 'int8' | 'int4' | 'w4a8' | 'nvfp4' | 'nvfp4a8';
}

export interface StoryboardShot {
  prompt: string;
  prompt_neg?: string;
  frames?: number;
  seed?: number;
  steps?: number;
  cfg?: number;
  refs?: string[];
  first_frame?: string;
  last_frame?: string;
  audio?: string;
}

export interface RenderRequest {
  mode: RenderMode;
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  sizeExpr?: string;
  frames: number;
  seed?: number;
  preset?: string;
  checkpoint?: string;
  textEncoder?: string;
  videoVae?: string;
  audioVae?: string;
  imageVae?: string;
  dwdAdapter?: string;
  platoKey?: string;
  loras?: Array<{ absPath: string; strength?: number; mode?: LoraMode }>;
  refmods?: RefModSelection[];
  inputMedia?: string;
  firstFrame?: string;
  lastFrame?: string;
  refs?: Array<{ absPath: string; kind: 'image' | 'video' | 'audio'; size?: string; windowSpec?: string }>;
  audio?: string;
  audioRange?: string;
  canvas?: string;
  mask?: MaskOptions;
  denoise?: number;
  diffDiffusion?: 'auto' | 'on' | 'off';
  facefix?: boolean;
  remake?: 'auto' | 'on' | 'off';
  pins?: string;
  keyframeUntil?: number;
  storyboard?: { shots?: StoryboardShot[]; rawJson?: string };
  requestFile?: string;
  sampler?: SamplerName;
  steps?: number;
  knots?: string;
  cfg?: number;
  shift?: string;
  refTokens?: string;
  refMask?: string;
  refVlmDrop?: 'auto' | 'on' | 'off';
  refCache?: string;
  quant?: QuantOptions;
  swigluQuant?: 'auto' | 'on' | 'off';
  spark?: 'auto' | 'on' | 'off';
  stepCache?: 'auto' | 'off' | 'reuse' | 'tea' | 'taylor';
  cudaGraph?: 'auto' | 'on' | 'off';
  captureHessians?: string;
  upscaler?: UpscalerOptions;
  vramBudget?: string;
  ramBudget?: string;
  spillDir?: string;
  gpuLimit?: string;
  qkvChunk?: string;
  preloadCodecs?: 'auto' | 'on' | 'off';
  windowFrames?: number;
  windowOverlap?: number;
  windowRope?: 'auto' | 'local' | 'global';
  windowBlend?: string;
  crf?: number;
  pixFmt?: 'yuv420p' | 'yuv444p';
  preview?: 'auto' | 'on' | 'off';
  namingMode?: 'default' | 'custom';
  customFolder?: string;
  customName?: string;
  executionMode?: 'cli' | 'serve';
  extraArgs?: string;
}

export interface ModelAsset {
  absPath: string;
  displayName: string;
  fileName: string;
  sizeBytes: number;
  category: string;
  group: 'video' | 'image' | 'shared';
  sourceRoot: string;
  isSymlink: boolean;
}

export interface PresetAsset {
  name: string;
  absPath: string;
  content: string;
  source: 'official' | 'user';
}

export interface ModelDefaults {
  checkpoint?: string;
  textEncoder?: string;
  videoVae?: string;
  audioVae?: string;
  imageVae?: string;
}

export interface ScannedModels {
  modelsDir: string;
  extraModelDirs: string[];
  checkpoints: ModelAsset[];
  textEncoders: ModelAsset[];
  videoVaes: ModelAsset[];
  audioVaes: ModelAsset[];
  imageVaes: ModelAsset[];
  loras: ModelAsset[];
  refmods: ModelAsset[];
  dwdAdapters: ModelAsset[];
  upscalers: ModelAsset[];
  presets: PresetAsset[];
  defaults: { video: ModelDefaults; image: ModelDefaults };
  warnings: string[];
}

export interface InputMediaItem {
  id: string;
  relPath: string;
  absPath: string;
  fileName: string;
  kind: 'image' | 'video' | 'audio' | 'json' | 'safetensors';
  sizeBytes: number;
  mtimeMs: number;
  width?: number;
  height?: number;
  url: string;
  posterUrl?: string;
}

export interface BrowseDirResponse {
  dir: string;
  parentDir: string | null;
  isInputDir: boolean;
  subdirs: Array<{ name: string; absPath: string }>;
  items: InputMediaItem[];
}

export interface StudioConfig {
  telaPath: string;
  modelsDir: string;
  extraModelDirs: string[];
  inputDir: string;
  outputDir: string;
  cacheDir: string;
  port: number;
  servePort: number;
  serveApiKey?: string;
  executionMode: 'cli' | 'serve';
  defaultVramBudget: string;
  defaultDevice: number;
  comfyFallback: boolean;
}

export interface KnotPreset {
  id: string;
  name: string;
  knots: string;
  createdAt: string;
}

export type LlmProtocol = 'openai' | 'anthropic' | 'gemini';
export type PromptOutputLang = 'en' | 'zh' | 'auto';
export type PromptableMode = Exclude<RenderMode, 'Request'>;

export interface LlmProviderPreset {
  id: string;
  name: string;
  nameEn: string;
  protocol: LlmProtocol;
  baseUrl: string;
  visionCapable: boolean;
  noteZh: string;
  noteEn: string;
}

export interface RemoteLlmModel {
  id: string;
  label?: string;
}

export interface LlmProviderProfile {
  apiKey: string;
  baseUrl: string;
  model: string;
  protocol?: LlmProtocol;
}

export interface LocalPromptFile {
  relPath: string;
  fileName: string;
  sizeBytes: number;
  estTokens: number;
  mtimeMs: number;
}

export interface BaiduTranslateConfig {
  appId: string;
  secretKey: string;
}

export interface LlmSettings {
  activeProvider: string;
  outputLang: PromptOutputLang;
  sendVision: boolean;
  temperature: number;
  providers: Record<string, LlmProviderProfile>;
  selectedPromptPath: string;
  baiduTranslate: BaiduTranslateConfig;
}

export interface LlmConfigResponse {
  settings: LlmSettings;
  providers: LlmProviderPreset[];
  promptDir: string;
  prompts: LocalPromptFile[];
}

export interface ExpandPromptMediaItem {
  absPath: string;
  fileName: string;
  kind: 'image' | 'video' | 'audio';
  role: string;
}

export interface ExpandPromptPayload {
  mode: PromptableMode;
  userPrompt: string;
  aspect: string;
  width: number;
  height: number;
  frames: number;
  durationSec: number;
  audioMode: string;
  media: ExpandPromptMediaItem[];
  overridePromptPath?: string;
}

export interface ExpandPromptResult {
  expandedPrompt: string;
  provider: string;
  model: string;
  promptUsed: string;
  visionCount: number;
}

export interface ServeStatus {
  state: 'stopped' | 'starting' | 'ready' | 'error';
  pid: number | null;
  port: number;
  checkpoint?: string;
  startedAt?: string;
  lastError?: string;
  health?: Record<string, unknown> | null;
}

export interface GpuTelemetry {
  available: boolean;
  name?: string;
  totalMB?: number;
  usedMB?: number;
  freeMB?: number;
  utilization?: number;
  temperatureC?: number;
  powerW?: number;
  powerLimitW?: number;
}

export interface HealthResponse {
  ok: boolean;
  telaAvailable: boolean;
  resolvedTelaPath: string;
  telaVersion: string | null;
  activeJobId: string | null;
  executionMode: 'cli' | 'serve';
  serve: ServeStatus;
  gpu: GpuTelemetry;
}

export interface DoctorResponse {
  ok: boolean;
  resolvedTelaPath: string;
  modelCounts: Record<string, number>;
  warnings: string[];
  diagnostics: Record<string, unknown> | null;
  error?: string;
}

export interface JobProgress {
  progress: number;
  stage?: string;
  step?: number;
  total?: number;
  window?: number;
  totalWindows?: number;
}

export interface JobPreview {
  dataUrl: string;
  width: number;
  height: number;
}

export interface JobLogEntry {
  line: string;
  stream: 'stdout' | 'stderr' | 'system';
  ts: string;
}

export interface JobRecord {
  id: string;
  kind: 'render' | 'refmod' | 'quantize';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  progress: number;
  stage?: string;
  outputPath?: string;
  outputFilename?: string;
  outputUrl?: string;
  outputKind?: 'video' | 'image' | 'safetensors';
  cliCommand?: string;
  error?: string;
  executionMode?: 'cli' | 'serve';
  request?: RenderRequest;
}

export function errorMessage(error: unknown, fallback = '操作失败'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return fallback;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const msg = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error
      : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  health: () => requestJson<HealthResponse>('/api/health'),
  doctor: () => requestJson<DoctorResponse>('/api/doctor'),
  gpu: () => requestJson<GpuTelemetry>('/api/gpu'),
  config: () => requestJson<StudioConfig>('/api/config'),
  saveConfig: (patch: Partial<StudioConfig>) =>
    requestJson<StudioConfig>('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  knots: () => requestJson<{ presets: KnotPreset[] }>('/api/knots'),
  saveKnot: (name: string, knots: string) =>
    requestJson<{ presets: KnotPreset[] }>('/api/knots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, knots }),
    }),
  deleteKnot: (id: string) =>
    requestJson<{ presets: KnotPreset[] }>(`/api/knots/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  llmConfig: () => requestJson<LlmConfigResponse>('/api/llm/config'),
  llmPromptContent: (relPath: string) =>
    requestJson<{ relPath: string; content: string; estTokens: number }>(
      `/api/llm/prompt-content?path=${encodeURIComponent(relPath)}`,
    ),
  saveLlmConfig: (settings: Partial<LlmSettings>) =>
    requestJson<{ settings: LlmSettings; prompts: LocalPromptFile[] }>('/api/llm/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),
  fetchLlmModels: (payload: {
    providerId?: string;
    baseUrl?: string;
    apiKey?: string;
    protocol?: LlmProtocol;
  }) =>
    requestJson<{ models: RemoteLlmModel[]; provider: string; protocol: LlmProtocol }>('/api/llm/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  testLlm: (payload: {
    providerId?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    protocol?: LlmProtocol;
  }) =>
    requestJson<{ ok: boolean; latencyMs: number; reply: string; model: string }>('/api/llm/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  expandPrompt: (payload: ExpandPromptPayload) =>
    requestJson<ExpandPromptResult>('/api/llm/expand', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  translatePrompt: (text: string, to: 'zh' | 'en' | 'auto' = 'auto') =>
    requestJson<{ translated: string; from: 'zh' | 'en'; to: 'zh' | 'en' }>('/api/llm/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, to }),
    }),
  testBaiduTranslate: (payload: { appId?: string; secretKey?: string }) =>
    requestJson<{ ok: boolean; latencyMs: number; sample: string }>('/api/llm/translate/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  models: () => requestJson<ScannedModels>('/api/models'),
  inputList: () => requestJson<{ inputDir: string; items: InputMediaItem[] }>('/api/input'),
  browseInput: (dir?: string) =>
    requestJson<BrowseDirResponse>(dir ? `/api/input/browse?dir=${encodeURIComponent(dir)}` : '/api/input/browse'),
  pickInputFolder: (initialDir?: string) =>
    requestJson<{ cancelled: boolean; dir?: string }>('/api/input/pick-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initialDir }),
    }),
  importInputPaths: (paths: string[]) =>
    requestJson<{ items: InputMediaItem[] }>('/api/input/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    }),
  pasteClipboard: (kinds?: string[]) =>
    requestJson<{ items: InputMediaItem[]; skippedCount: number }>('/api/input/paste-clipboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kinds }),
    }),
  mediaWaveform: (absPath: string, buckets = 1200) =>
    requestJson<{ durationSec: number; fps: number | null; hasAudio: boolean; peaks: number[] }>(
      `/api/input/waveform?path=${encodeURIComponent(absPath)}&buckets=${buckets}`,
    ),
  trimMedia: (absPath: string, startSec: number, endSec: number) =>
    requestJson<{
      trimmedAbsPath: string;
      trimmedUrl: string;
      fileName: string;
      durationSec: number;
      width?: number;
      height?: number;
    }>('/api/input/trim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ absPath, startSec, endSec }),
    }),
  uploadInput: async (file: File): Promise<{ item: InputMediaItem }> => {
    const form = new FormData();
    form.append('file', file);
    return requestJson<{ item: InputMediaItem }>('/api/input/upload', { method: 'POST', body: form });
  },
  jobs: () => requestJson<{ jobs: JobRecord[] }>('/api/jobs'),
  render: (payload: RenderRequest) =>
    requestJson<{ job: JobRecord }>('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  buildRefMod: (payload: Record<string, unknown>) =>
    requestJson<{ job: JobRecord }>('/api/refmod', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  quantize: (payload: Record<string, unknown>) =>
    requestJson<{ job: JobRecord }>('/api/quantize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  cancelJob: (id: string) => requestJson<{ job: JobRecord }>(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  deleteJob: (id: string, deleteFile = false) =>
    requestJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}?deleteFile=${deleteFile ? '1' : '0'}`, { method: 'DELETE' }),
  serveStatus: () => requestJson<{ status: ServeStatus; logs: string[] }>('/api/serve/status'),
  serveStart: (opts: Record<string, unknown>) =>
    requestJson<{ status: ServeStatus }>('/api/serve/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    }),
  serveStop: () => requestJson<{ status: ServeStatus }>('/api/serve/stop', { method: 'POST' }),
  freeVram: () => requestJson<{ ok: boolean; freedAt: string | null; message: string }>('/api/vram/free', { method: 'POST' }),
  openFolder: (target: string) =>
    requestJson<{ ok: boolean; dir: string }>('/api/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    }),
  shutdown: () => requestJson<{ ok: boolean; message: string }>('/api/shutdown', { method: 'POST' }),
};
