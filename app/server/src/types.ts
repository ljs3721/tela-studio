export type RenderMode =
  | 'T2VA'
  | 'FL2VA'
  | 'Ref2VA'
  | 'H3-Image'
  | 'Inpaint'
  | 'Remake'
  | 'Storyboard'
  | 'Request';

export type MediaKind = 'image' | 'video' | 'audio' | 'json' | 'safetensors';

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

export interface LoraSelection {
  absPath: string;
  strength?: number;
  mode?: LoraMode;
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
  windowSpec?: string; // e.g. "0,1" -> emits :w0,1
}

export interface MaskOptions {
  absPath: string;
  invert?: boolean;
  grow?: number;
  feather?: number;
}

export interface UpscalerOptions {
  model: string; // '' (unset) | 'off' | model name or absPath
  scale?: string; // e.g. '2' -> :x2
  vae?: string; // optional upscaler VAE path/name
  quant?: 'auto' | 'int8' | 'bf16';
  detail?: string; // 0..1
  interval?: string; // integer
  colorFix?: 'auto' | 'lab' | 'wavelet' | 'adain' | 'off';
  batch?: string; // 4k+1
  overlap?: string; // integer
  tile?: string; // px
  tileOverlap?: string; // px
  noise?: string; // float
  seed?: string; // integer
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
  [key: string]: unknown;
}

export interface StoryboardSpec {
  shots?: StoryboardShot[];
  rawJson?: string;
}

export interface RenderRequest {
  mode: RenderMode;
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  sizeExpr?: string; // optional raw --size override like "0.92mp"
  frames: number;
  seed?: number;
  // Models & presets
  preset?: string;
  checkpoint?: string;
  textEncoder?: string;
  videoVae?: string;
  audioVae?: string;
  imageVae?: string; // 'auto' | 'off' | absPath
  dwdAdapter?: string;
  platoKey?: string;
  loras?: LoraSelection[];
  refmods?: RefModSelection[];
  // Media inputs
  inputMedia?: string; // -i / --input <path> (e.g. standalone upscale or pass-through)
  firstFrame?: string;
  lastFrame?: string;
  refs?: RenderReference[];
  audio?: string; // 'generate' | 'forced' | 'none' | absPath | absPath:start-end
  audioRange?: string; // optional "start-end" slice for external audio file
  // Inpaint / FaceFix
  canvas?: string;
  mask?: MaskOptions;
  denoise?: number;
  diffDiffusion?: 'auto' | 'on' | 'off';
  facefix?: boolean;
  // Remake / Pins
  remake?: 'auto' | 'on' | 'off';
  pins?: string;
  keyframeUntil?: number;
  // Storyboard / Request
  storyboard?: StoryboardSpec;
  requestFile?: string;
  // Sampling
  sampler?: SamplerName;
  steps?: number;
  knots?: string;
  cfg?: number;
  shift?: string;
  // Reference advanced
  refTokens?: string; // full | codec[:drop] | pcrg[:drop[:sigma]]
  refMask?: string; // 'off' | absPath
  refVlmDrop?: 'auto' | 'on' | 'off';
  refCache?: string; // off | auto | dna | dna:<steps>
  // Quantization & acceleration
  quant?: QuantOptions;
  swigluQuant?: 'auto' | 'on' | 'off';
  spark?: 'auto' | 'on' | 'off';
  stepCache?: 'auto' | 'off' | 'reuse' | 'tea' | 'taylor';
  cudaGraph?: 'auto' | 'on' | 'off';
  captureHessians?: string;
  // Upscaler (tela 0.5.19+)
  upscaler?: UpscalerOptions;
  // VRAM & Windowing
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
  // Encoding & Preview
  crf?: number;
  pixFmt?: 'yuv420p' | 'yuv444p';
  preview?: 'auto' | 'on' | 'off';
  // Output naming
  namingMode?: 'default' | 'custom';
  customFolder?: string;
  customName?: string;
  // Execution & Future-proofing
  executionMode?: 'cli' | 'serve';
  extraArgs?: string;
}

export interface RefModBuildRequest {
  refs: Array<{ absPath: string; size?: string }>;
  outputName: string; // saved to models/refmods/<name>.safetensors or absolute path
  label?: string;
  mask?: string;
  concept?: string;
  description?: string;
  retention?: string;
  maxSeconds?: number;
  frames?: number;
  size?: string;
  dtype?: 'f32' | 'f16' | 'bf16';
  device?: number;
  extraArgs?: string;
}

export interface QuantizeRequest {
  inputCheckpoint: string;
  outputName: string;
  format: 'int4' | 'nvfp4';
  actScales?: string;
  hessiansDir?: string;
  hadamard?: 'none' | '16';
  loras?: LoraSelection[];
  device?: number;
  extraArgs?: string;
}

export type JobKind = 'render' | 'refmod' | 'quantize';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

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
  kind: JobKind;
  status: JobStatus;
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
  refmodRequest?: RefModBuildRequest;
  quantizeRequest?: QuantizeRequest;
}

export type SseEvent =
  | { type: 'snapshot'; data: { job: JobRecord; logs: JobLogEntry[]; preview?: JobPreview } }
  | { type: 'log'; data: JobLogEntry }
  | { type: 'progress'; data: JobProgress }
  | { type: 'preview'; data: JobPreview }
  | { type: 'status'; data: JobRecord }
  | { type: 'done'; data: JobRecord }
  | { type: 'error'; data: { message: string; job: JobRecord } };

export type ModelCategory =
  | 'checkpoints'
  | 'textEncoders'
  | 'videoVaes'
  | 'audioVaes'
  | 'imageVaes'
  | 'loras'
  | 'refmods'
  | 'dwdAdapters'
  | 'upscalers';

export type ModelGroup = 'video' | 'image' | 'shared';

export interface ModelAsset {
  absPath: string;
  displayName: string;
  fileName: string;
  sizeBytes: number;
  category: ModelCategory;
  group: ModelGroup;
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
  defaults: {
    video: ModelDefaults;
    image: ModelDefaults;
  };
  warnings: string[];
}

export interface InputMediaItem {
  id: string;
  relPath: string;
  absPath: string;
  fileName: string;
  kind: MediaKind;
  sizeBytes: number;
  mtimeMs: number;
  width?: number;
  height?: number;
  url: string;
  posterUrl?: string;
}

export interface StudioConfig {
  telaPath: string; // empty or 'auto' auto-detects tela-windows-x86_64*/bin/tela.exe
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
  comfyFallback: boolean; // whether to allow COMFYUI_MODELS fallback env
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
  sessionStartedAt: string;
  executionMode: 'cli' | 'serve';
  serve: ServeStatus;
  gpu: GpuTelemetry;
}

export interface DoctorResponse {
  ok: boolean;
  resolvedTelaPath: string;
  modelCounts: Record<ModelCategory, number>;
  warnings: string[];
  diagnostics: Record<string, unknown> | null;
  error?: string;
}
