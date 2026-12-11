import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  api,
  errorMessage,
  type DoctorResponse,
  type HealthResponse,
  type InputMediaItem,
  type JobRecord,
  type KnotPreset,
  type LlmConfigResponse,
  type LoraSelection,
  type ModelDefaults,
  type RefModSelection,
  type RenderRequest,
  type ScannedModels,
  type StudioConfig,
} from './api/client';
import { useJobStream } from './api/useJobStream';
import { ApiModal, PromptRuleModal } from './components/ApiModal';
import { Composition, type CompositionDraft, type MediaMap, type MediaSlotKey } from './components/Composition';
import { Modal } from './components/Controls';
import { type SelectedMedia } from './components/MediaPicker';
import { ModelRail, type AccelerationState } from './components/ModelRail';
import { isJobActive, Monitor } from './components/Monitor';
import { DoctorModal, ParamPreviewModal, QuantizeModal, RefModModal, SettingsModal } from './components/ToolsModals';
import { UtilityBar } from './components/UtilityBar';
import { useI18n } from './i18n';
import { alignFrames, buildCliPreview, computeGridDimensions, computeRefImageEncoderSize, previewOutputRelPath, resolveWindowPreset } from './lib/math';
import { clearDraftState, loadDraftState, saveDraftState } from './lib/storage';

interface WorkbenchPersisted {
  draft: CompositionDraft;
  media: MediaMap;
  preset: string;
  modelPicks: { video: ModelDefaults; image: ModelDefaults };
  dwdAdapter: string;
  loraSlots: { video: LoraSelection[]; image: LoraSelection[] };
  refmods: RefModSelection[];
  acceleration: AccelerationState;
  executionMode: 'cli' | 'serve';
}

function makeEmptyFourSlots(): LoraSelection[] {
  return [
    { absPath: 'none', strength: 1.0, mode: 'fold' },
    { absPath: 'none', strength: 1.0, mode: 'fold' },
    { absPath: 'none', strength: 1.0, mode: 'fold' },
    { absPath: 'none', strength: 1.0, mode: 'fold' },
  ];
}

const DEFAULT_STATE: WorkbenchPersisted = {
  draft: {
    mode: 'T2VA',
    userPrompt: '',
    prompt: '',
    negativePrompt: '',
    aspect: '16:9',
    mp: '0.92',
    customWidth: 1280,
    customHeight: 704,
    frames: 73,
    sampler: 'lcm',
    steps: '8',
    knots: '',
    cfg: '1',
    shift: '',
    seed: '-1',
    audioMode: 'generate',
    audioStart: '',
    audioEnd: '',
    platoKey: '',
    upscaler: {
      model: '',
      scale: '',
      vae: '',
      quant: 'auto',
      detail: '',
      interval: '',
      colorFix: 'auto',
      batch: '',
      overlap: '',
      tile: '',
      tileOverlap: '',
      noise: '',
      seed: '',
    },
    maskInvert: false,
    maskGrow: '',
    maskFeather: '',
    denoise: '',
    diffDiffusion: 'auto',
    facefix: false,
    remake: 'on',
    pins: '',
    keyframeUntil: '',
    refTokens: '',
    refImageSizeMode: 'match',
    refVlmDrop: 'auto',
    refCache: 'auto',
    crf: '16',
    pixFmt: 'yuv420p',
    preview: 'on',
    namingMode: 'default',
    customFolder: '',
    customName: '',
    extraArgs: '',
    storyboard: {
      useRawJson: false,
      shots: [{ prompt: '', frames: 73, seed: -1 }],
      rawJson: '[\n  { "prompt": "", "frames": 73, "seed": -1 }\n]',
    },
  },
  media: {},
  preset: '',
  modelPicks: { video: {}, image: {} },
  dwdAdapter: '',
  loraSlots: { video: makeEmptyFourSlots(), image: makeEmptyFourSlots() },
  refmods: [],
  acceleration: {
    quant: {
      dit: 'auto',
      attn: 'auto',
      attnDense: 'auto',
      attnSparse: 'auto',
      vaeVideoEnc: 'auto',
      vaeVideoDec: 'auto',
      text: 'auto',
    },
    swigluQuant: 'auto',
    vramBudget: 'auto',
    ramBudget: '',
    spillDir: '',
    gpuLimit: '',
    qkvChunk: '',
    preloadCodecs: 'auto',
    spark: 'on',
    stepCache: 'auto',
    cudaGraph: 'auto',
    captureHessians: '',
    windowPreset: 'auto',
    windowRope: 'auto',
    windowBlend: '',
  },
  executionMode: 'cli',
};

export default function App() {
  const { tr } = useI18n();
  const [wb, setWb] = useState<WorkbenchPersisted>(() => {
    const loaded = loadDraftState(DEFAULT_STATE);
    return {
      ...DEFAULT_STATE,
      ...loaded,
      draft: { ...DEFAULT_STATE.draft, ...loaded.draft },
      acceleration: {
        ...DEFAULT_STATE.acceleration,
        ...loaded.acceleration,
        quant: { ...DEFAULT_STATE.acceleration.quant, ...(loaded.acceleration?.quant ?? {}) },
      },
      loraSlots: {
        video: loaded.loraSlots?.video?.length >= 4 ? loaded.loraSlots.video : makeEmptyFourSlots(),
        image: loaded.loraSlots?.image?.length >= 4 ? loaded.loraSlots.image : makeEmptyFourSlots(),
      },
    };
  });

  const [health, setHealth] = useState<HealthResponse>();
  const [doctor, setDoctor] = useState<DoctorResponse>();
  const [config, setConfig] = useState<StudioConfig>();
  const [models, setModels] = useState<ScannedModels>();
  const [inputLibrary, setInputLibrary] = useState<InputMediaItem[]>([]);
  const [knotPresets, setKnotPresets] = useState<KnotPreset[]>([]);
  const [llmConfig, setLlmConfig] = useState<LlmConfigResponse>();
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connError, setConnError] = useState('');

  // Modals
  const [showRefModModal, setShowRefModModal] = useState(false);
  const [showQuantizeModal, setShowQuantizeModal] = useState(false);
  const [showParamPreviewModal, setShowParamPreviewModal] = useState(false);
  const [showApiModal, setShowApiModal] = useState(false);
  const [showPromptRuleModal, setShowPromptRuleModal] = useState(false);
  const [showDoctorModal, setShowDoctorModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exited, setExited] = useState(false);
  const [deletingJob, setDeletingJob] = useState<JobRecord>();
  const [deleteFileToo, setDeleteFileToo] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return window.localStorage.getItem('tela-studio-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  // Freely draggable 3-column widths (persisted in localStorage)
  const COL_WIDTHS_KEY = 'tela-studio-col-widths-v1';
  const getDefaultColWidths = useCallback(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const left = 376;
    const right = Math.round(Math.max(380, Math.min(720, (w - left - 10) * 0.505)));
    return { left, right };
  }, []);

  const workbenchRef = useRef<HTMLDivElement>(null);
  const [colWidths, setColWidths] = useState<{ left: number; right: number }>(() => {
    try {
      const raw = window.localStorage.getItem(COL_WIDTHS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { left?: number; right?: number };
        if (
          typeof parsed.left === 'number' &&
          typeof parsed.right === 'number' &&
          parsed.left >= 260 &&
          parsed.right >= 260
        ) {
          return { left: Math.round(parsed.left), right: Math.round(parsed.right) };
        }
      }
    } catch {
      // ignore storage errors
    }
    return getDefaultColWidths();
  });
  const [draggingCol, setDraggingCol] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    const handleResize = () => {
      const totalW = workbenchRef.current?.clientWidth ?? window.innerWidth;
      if (totalW <= 1240) return;
      setColWidths(prev => {
        const maxSideBudget = Math.max(520, totalW - 320 - 10);
        if (prev.left + prev.right <= maxSideBudget) return prev;
        const ratio = maxSideBudget / (prev.left + prev.right);
        return {
          left: Math.max(260, Math.round(prev.left * ratio)),
          right: Math.max(260, Math.round(prev.right * ratio)),
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const startResizeCol = useCallback(
    (which: 'left' | 'right', e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const totalW = workbenchRef.current?.clientWidth ?? window.innerWidth;
      const startX = e.clientX;
      const startLeft = colWidths.left;
      const startRight = colWidths.right;
      let latest = { left: startLeft, right: startRight };

      setDraggingCol(which);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (which === 'left') {
          const maxLeft = Math.max(260, totalW - startRight - 320 - 10);
          const nextLeft = Math.max(260, Math.min(maxLeft, Math.round(startLeft + dx)));
          latest = { left: nextLeft, right: startRight };
        } else {
          const maxRight = Math.max(260, totalW - startLeft - 320 - 10);
          const nextRight = Math.max(260, Math.min(maxRight, Math.round(startRight - dx)));
          latest = { left: startLeft, right: nextRight };
        }
        setColWidths(latest);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDraggingCol(null);
        try {
          window.localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(latest));
        } catch {
          // ignore
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [colWidths.left, colWidths.right],
  );

  const resetColWidths = useCallback(() => {
    const def = getDefaultColWidths();
    setColWidths(def);
    try {
      window.localStorage.removeItem(COL_WIDTHS_KEY);
    } catch {
      // ignore
    }
  }, [getDefaultColWidths]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('tela-studio-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist workbench draft debounced
  useEffect(() => {
    const id = window.setTimeout(() => saveDraftState(wb), 250);
    return () => window.clearTimeout(id);
  }, [wb]);

  const refreshModels = useCallback(async () => {
    try {
      setModels(await api.models());
    } catch (err) {
      setConnError(errorMessage(err));
    }
  }, []);

  const refreshInput = useCallback(async () => {
    try {
      const res = await api.inputList();
      setInputLibrary(res.items);
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setConnError('');
    const results = await Promise.allSettled([
      api.health().then(setHealth),
      api.config().then(setConfig),
      api.models().then(setModels),
      api.inputList().then(res => setInputLibrary(res.items)),
      api.knots().then(res => setKnotPresets(res.presets)),
      api.llmConfig().then(setLlmConfig),
      api.jobs().then(res => setJobs(res.jobs)),
      api.doctor().then(setDoctor),
    ]);
    const failed = results.find(r => r.status === 'rejected');
    if (failed && failed.status === 'rejected') {
      setConnError(errorMessage(failed.reason, tr('无法连接到本地后端服务', 'Cannot connect to local backend server')));
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Periodic light refresh of GPU & serve status (faster polling while resident model is loading)
  const serveStarting = health?.serve?.state === 'starting';
  useEffect(() => {
    const intervalMs = serveStarting ? 800 : 5000;
    const id = window.setInterval(() => {
      void api.health().then(h => {
        setHealth(h);
        if (h.serve?.state === 'error') {
          setWb(prev => (prev.executionMode === 'serve' ? { ...prev, executionMode: 'cli' } : prev));
        }
      }).catch(() => undefined);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [serveStarting]);

  const upsertJob = useCallback((job: JobRecord) => {
    setJobs(prev => (prev.some(j => j.id === job.id) ? prev.map(j => (j.id === job.id ? job : j)) : [job, ...prev]));
    if (job.status === 'completed' && (job.kind === 'refmod' || job.kind === 'quantize')) {
      void refreshModels();
    }
  }, [refreshModels]);

  const activeJob = jobs.find(j => j.status === 'running') ?? jobs.find(isJobActive);
  const displayedJob = jobs.find(j => j.id === selectedJobId) ?? activeJob ?? jobs[0];

  const activeStream = useJobStream(activeJob?.id, upsertJob);
  const viewedStream = useJobStream(displayedJob?.id === activeJob?.id ? undefined : displayedJob?.id, upsertJob);
  const currentStream = displayedJob?.id === activeJob?.id ? activeStream : viewedStream;

  const isImageMode = wb.draft.mode === 'H3-Image';
  const group: 'video' | 'image' = isImageMode ? 'image' : 'video';

  // Resolve effective model selection (user choice -> scanned default -> '')
  const rawPicks = wb.modelPicks[group];
  const defaults = models?.defaults[group];
  const resolvedModels: ModelDefaults = {
    checkpoint: rawPicks.checkpoint !== undefined ? rawPicks.checkpoint : (defaults?.checkpoint ?? ''),
    textEncoder: rawPicks.textEncoder !== undefined ? rawPicks.textEncoder : (defaults?.textEncoder ?? ''),
    videoVae: rawPicks.videoVae !== undefined ? rawPicks.videoVae : (defaults?.videoVae ?? ''),
    audioVae: rawPicks.audioVae !== undefined ? rawPicks.audioVae : (defaults?.audioVae ?? ''),
    imageVae: rawPicks.imageVae !== undefined ? rawPicks.imageVae : (defaults?.imageVae ?? 'auto'),
  };

  const currentLoraSlots = wb.loraSlots[group];
  const activeLoras = currentLoraSlots
    .filter(s => s.absPath && s.absPath !== 'none')
    .map(s => ({ absPath: s.absPath, strength: s.strength, mode: s.mode }));

  const dims = computeGridDimensions(wb.draft.aspect, Number(wb.draft.mp) || 0.92, wb.draft.customWidth, wb.draft.customHeight);
  const frames = wb.draft.mode === 'Inpaint' ? wb.draft.frames : alignFrames(wb.draft.frames, wb.draft.mode);
  const win = isImageMode
    ? { windowFrames: undefined, windowOverlap: undefined }
    : resolveWindowPreset(wb.acceleration.windowPreset, frames, wb.acceleration.windowFrames, wb.acceleration.windowOverlap);

  const rawRefs = isImageMode ? (wb.media.imageRefs ?? []) : (wb.media.refs ?? []);
  const refsPayload = rawRefs
    .filter(r => r.kind === 'image' || r.kind === 'video' || r.kind === 'audio')
    .map(r => {
      let computedSize: string | undefined;
      if (r.kind === 'image') {
        if (wb.draft.refImageSizeMode === 'max') {
          const libMatch = inputLibrary.find(item => item.absPath.toLowerCase() === r.absPath.toLowerCase());
          const srcW = r.width ?? libMatch?.width;
          const srcH = r.height ?? libMatch?.height;
          if (srcW && srcH) {
            computedSize = computeRefImageEncoderSize(srcW, srcH, 'max', dims.width, dims.height, wb.draft.mode).cliSize;
          } else {
            computedSize = '4.0mp';
          }
        }
      } else if (r.kind === 'video') {
        computedSize = r.size?.trim() || undefined;
      }
      return {
        absPath: r.trimmedAbsPath || r.absPath,
        kind: r.kind as 'image' | 'video' | 'audio',
        size: computedSize,
        windowSpec: r.windowSpec?.trim() || undefined,
      };
    });

  const request: RenderRequest = {
    mode: wb.draft.mode,
    prompt: wb.draft.prompt.trim() ? wb.draft.prompt : wb.draft.userPrompt,
    negativePrompt: wb.draft.negativePrompt.trim() || undefined,
    width: dims.width,
    height: dims.height,
    frames,
    seed: wb.draft.seed === '' ? -1 : Number(wb.draft.seed),
    preset: wb.preset || undefined,
    checkpoint: resolvedModels.checkpoint || undefined,
    textEncoder: resolvedModels.textEncoder || undefined,
    videoVae: resolvedModels.videoVae || undefined,
    audioVae: resolvedModels.audioVae || undefined,
    imageVae: resolvedModels.imageVae || undefined,
    dwdAdapter: wb.dwdAdapter || undefined,
    platoKey: wb.draft.platoKey?.trim() || undefined,
    loras: activeLoras,
    refmods: wb.refmods.filter(r => r.nameOrPath.trim()),
    inputMedia: wb.media.inputMedia?.[0]?.trimmedAbsPath || wb.media.inputMedia?.[0]?.absPath || undefined,
    firstFrame: wb.draft.mode === 'FL2VA' ? wb.media.first?.[0]?.absPath : undefined,
    lastFrame: wb.draft.mode === 'FL2VA' ? wb.media.last?.[0]?.absPath : undefined,
    refs: (wb.draft.mode === 'Ref2VA' || wb.draft.mode === 'Remake' || wb.draft.mode === 'Storyboard' || isImageMode) && refsPayload.length > 0
      ? refsPayload
      : undefined,
    audio: isImageMode
      ? undefined
      : wb.draft.audioMode === 'custom'
        ? (wb.media.audio?.[0]?.trimmedAbsPath || wb.media.audio?.[0]?.absPath)
        : wb.draft.audioMode,
    audioRange:
      !isImageMode &&
      wb.draft.audioMode === 'custom' &&
      wb.media.audio?.[0]?.absPath &&
      !wb.media.audio?.[0]?.trimmedAbsPath &&
      wb.draft.audioEnd?.trim()
        ? `${wb.draft.audioStart?.trim() || '0'}-${wb.draft.audioEnd.trim()}`
        : undefined,
    canvas: wb.draft.mode === 'Inpaint' ? (wb.media.canvas?.[0]?.trimmedAbsPath || wb.media.canvas?.[0]?.absPath) : undefined,
    mask: wb.draft.mode === 'Inpaint' && wb.media.mask?.[0]?.absPath
      ? {
          absPath: wb.media.mask[0].absPath,
          invert: wb.draft.maskInvert || undefined,
          grow: wb.draft.maskGrow !== '' ? Number(wb.draft.maskGrow) : undefined,
          feather: wb.draft.maskFeather !== '' ? Number(wb.draft.maskFeather) : undefined,
        }
      : undefined,
    denoise: wb.draft.mode === 'Inpaint' && wb.draft.denoise !== '' ? Number(wb.draft.denoise) : undefined,
    diffDiffusion: wb.draft.mode === 'Inpaint' ? wb.draft.diffDiffusion : undefined,
    facefix: wb.draft.mode === 'Inpaint' ? wb.draft.facefix : undefined,
    remake: wb.draft.mode === 'Remake' ? wb.draft.remake : undefined,
    pins: wb.draft.mode === 'Remake' && wb.draft.pins.trim() ? wb.draft.pins.trim() : undefined,
    keyframeUntil: wb.draft.mode === 'Remake' && wb.draft.keyframeUntil !== '' ? Number(wb.draft.keyframeUntil) : undefined,
    storyboard: wb.draft.mode === 'Storyboard'
      ? (wb.draft.storyboard.useRawJson
          ? { rawJson: wb.draft.storyboard.rawJson }
          : { shots: wb.draft.storyboard.shots })
      : undefined,
    requestFile: wb.draft.mode === 'Request' ? wb.media.requestFile?.[0]?.absPath : undefined,
    sampler: wb.draft.sampler,
    steps: wb.draft.steps !== '' ? Number(wb.draft.steps) : undefined,
    knots: wb.draft.knots.trim() || undefined,
    cfg: wb.draft.cfg !== '' ? Number(wb.draft.cfg) : undefined,
    shift: wb.draft.shift.trim() || undefined,
    refTokens: wb.draft.refTokens.trim() || undefined,
    refMask: wb.media.refMask?.[0]?.absPath,
    refVlmDrop: wb.draft.refVlmDrop,
    refCache: wb.draft.refCache.trim() || undefined,
    quant: wb.acceleration.quant,
    swigluQuant: wb.acceleration.swigluQuant,
    spark: wb.acceleration.spark,
    stepCache: wb.acceleration.stepCache,
    cudaGraph: wb.acceleration.cudaGraph,
    captureHessians: wb.acceleration.captureHessians.trim() || undefined,
    upscaler: wb.draft.upscaler?.model?.trim() ? wb.draft.upscaler : undefined,
    vramBudget: wb.acceleration.vramBudget,
    ramBudget: wb.acceleration.ramBudget.trim() || undefined,
    spillDir: wb.acceleration.spillDir.trim() || undefined,
    gpuLimit: wb.acceleration.gpuLimit.trim() || undefined,
    qkvChunk: wb.acceleration.qkvChunk.trim() || undefined,
    preloadCodecs: wb.acceleration.preloadCodecs,
    windowFrames: win.windowFrames,
    windowOverlap: win.windowOverlap,
    windowRope: wb.acceleration.windowRope,
    windowBlend: wb.acceleration.windowBlend.trim() || undefined,
    crf: wb.draft.crf !== '' ? Number(wb.draft.crf) : 16,
    pixFmt: wb.draft.pixFmt,
    preview: wb.draft.preview,
    namingMode: wb.draft.namingMode,
    customFolder: wb.draft.namingMode === 'custom' && wb.draft.customFolder.trim() ? wb.draft.customFolder.trim() : undefined,
    customName: wb.draft.namingMode === 'custom' && wb.draft.customName.trim() ? wb.draft.customName.trim() : undefined,
    executionMode: wb.executionMode,
    extraArgs: wb.draft.extraArgs.trim() || undefined,
  };

  const cliCommand = buildCliPreview(request, config, health?.resolvedTelaPath);

  async function handleRender() {
    setError('');
    if (!request.inputMedia) {
      if (request.mode !== 'Storyboard' && request.mode !== 'Request' && !request.prompt.trim()) {
        setError(tr('请输入用户提示词或最终正向提示词', 'Please enter a Prompt Idea or Final Positive Prompt'));
        return;
      }
      if (request.mode === 'FL2VA' && !request.firstFrame) {
        setError(tr('FL2VA 模式必须选择首帧图片', 'FL2VA mode requires a First Frame image'));
        return;
      }
      if (request.mode === 'Ref2VA' && !(request.refs?.some(r => r.kind !== 'audio') || request.refmods?.length)) {
        setError(tr('Ref2VA 模式请至少添加 1 个视觉参考素材（图片/视频）或 RefMod', 'Ref2VA requires at least one image/video reference or RefMod'));
        return;
      }
      if (request.mode === 'Inpaint' && !request.canvas) {
        setError(tr('局部重绘模式必须选择原画布', 'Inpaint mode requires a Source Canvas'));
        return;
      }
      if (request.mode === 'Request' && !request.requestFile) {
        setError(tr('Request 模式必须选择 .safetensors 文件', 'Request mode requires a .safetensors file'));
        return;
      }
    }
    if (!isImageMode && wb.draft.audioMode === 'custom' && !request.audio) {
      setError(tr('请选择外部音频文件', 'Please select a custom audio file'));
      return;
    }

    setBusy(true);
    try {
      const { job } = await api.render(request);
      upsertJob(job);
      setSelectedJobId(job.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!activeJob) return;
    setBusy(true);
    try {
      const { job } = await api.cancelJob(activeJob.id);
      upsertJob(job);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteJob() {
    if (!deletingJob) return;
    try {
      await api.deleteJob(deletingJob.id, deleteFileToo);
      setJobs(prev => prev.filter(j => j.id !== deletingJob.id));
      if (selectedJobId === deletingJob.id) setSelectedJobId(undefined);
      setDeletingJob(undefined);
      setDeleteFileToo(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function handleReset() {
    clearDraftState();
    setWb(DEFAULT_STATE);
    setError('');
  }

  async function confirmExit() {
    setExiting(true);
    try {
      await api.shutdown();
    } catch {
      // server may close connection immediately
    }
    setShowExitModal(false);
    setExited(true);
    window.setTimeout(() => {
      try {
        window.close();
      } catch {
        // browsers may block closing non-script-opened tabs
      }
    }, 300);
  }

  if (exited) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div className="rail-card-container" style={{ maxWidth: 420, width: '100%', textAlign: 'center', padding: 28 }}>
          <div className="rail-title" style={{ marginTop: 0 }}>{tr('TELA Studio 已安全退出', 'TELA Studio Stopped Safely')}</div>
          <p className="muted" style={{ fontSize: 13 }}>
            {tr(
              '后台服务、常驻引擎与显存资源已全部关闭释放。你现在可以直接关闭此浏览器标签页；下次使用时双击 start-tela-studio.bat 即可。',
              'Background server, resident engine, and GPU VRAM have been released. You may close this browser tab; launch start-tela-studio.bat whenever you are ready.',
            )}
          </p>
        </div>
      </div>
    );
  }

  const activeLlmProvider = llmConfig?.settings.activeProvider;
  const apiConfigured = Boolean(
    activeLlmProvider &&
    (activeLlmProvider === 'custom'
      ? llmConfig?.settings.providers[activeLlmProvider]?.baseUrl?.trim()
      : llmConfig?.settings.providers[activeLlmProvider]?.apiKey?.trim()),
  );

  return (
    <div className="app-shell">
      <UtilityBar
        health={health}
        doctor={doctor}
        locked={Boolean(activeJob) || busy}
        theme={theme}
        onToggleTheme={() => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'))}
        apiConfigured={apiConfigured}
        executionMode={wb.executionMode}
        onSwitchToSingleLoad={async () => {
          setWb(prev => ({ ...prev, executionMode: 'cli' }));
          if (health?.serve?.state === 'ready' || health?.serve?.state === 'starting') {
            await api.serveStop();
            setHealth(await api.health());
          }
        }}
        onActivateResident={async () => {
          setWb(prev => ({ ...prev, executionMode: 'serve' }));
          await api.serveStart({
            preset: wb.preset || undefined,
            checkpoint: resolvedModels.checkpoint || undefined,
            textEncoder: resolvedModels.textEncoder || undefined,
            videoVae: resolvedModels.videoVae || undefined,
            audioVae: resolvedModels.audioVae || undefined,
            imageVae: resolvedModels.imageVae || undefined,
            loras: activeLoras,
            quant: wb.acceleration.quant,
            vramBudget: wb.acceleration.vramBudget,
            crf: Number(wb.draft.crf) || 16,
            pixFmt: wb.draft.pixFmt,
            extraArgs: wb.draft.extraArgs || undefined,
          });
          setHealth(await api.health());
        }}
        onRefreshAll={() => void refreshAll()}
        onOpenParamPreview={() => setShowParamPreviewModal(true)}
        onOpenApiSettings={() => {
          setShowApiModal(true);
          void api.llmConfig().then(setLlmConfig).catch(() => undefined);
        }}
        onOpenDoctor={() => {
          setShowDoctorModal(true);
          void api.doctor().then(setDoctor).catch(() => undefined);
        }}
        onOpenSettings={() => setShowSettingsModal(true)}
        onRequestExit={() => setShowExitModal(true)}
      />

      {connError && (
        <div style={{ padding: '6px 12px', borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="banner error row-between">
            <span>{tr('后端连接异常：', 'Backend connection error: ')}{connError}</span>
            <button type="button" className="small" onClick={() => void refreshAll()}>{tr('重试', 'Retry')}</button>
          </div>
        </div>
      )}

      <div
        className="workbench"
        ref={workbenchRef}
        style={{
          '--col-left': `${colWidths.left}px`,
          '--col-right': `${colWidths.right}px`,
        } as CSSProperties}
      >
        <ModelRail
          models={models}
          draft={wb.draft}
          updateDraft={patch => {
            setWb(prev => ({ ...prev, draft: { ...prev.draft, ...patch } }));
            setError('');
          }}
          request={request}
          isImageMode={isImageMode}
          frames={frames}
          preset={wb.preset}
          onPresetChange={preset => setWb(prev => ({ ...prev, preset }))}
          selection={resolvedModels}
          onSelectModel={(key, value) =>
            setWb(prev => ({
              ...prev,
              modelPicks: { ...prev.modelPicks, [group]: { ...prev.modelPicks[group], [key]: value } },
            }))
          }
          dwdAdapter={wb.dwdAdapter}
          onDwdAdapterChange={dwdAdapter => setWb(prev => ({ ...prev, dwdAdapter }))}
          loraSlots={currentLoraSlots}
          onLoraSlotsChange={slots =>
            setWb(prev => ({ ...prev, loraSlots: { ...prev.loraSlots, [group]: slots } }))
          }
          refmods={wb.refmods}
          onRefmodsChange={refmods => setWb(prev => ({ ...prev, refmods }))}
          acceleration={wb.acceleration}
          onAccelerationChange={patch =>
            setWb(prev => ({ ...prev, acceleration: { ...prev.acceleration, ...patch } }))
          }
          media={wb.media}
          setMedia={(key: MediaSlotKey, items: SelectedMedia[]) => {
            setWb(prev => ({ ...prev, media: { ...prev.media, [key]: items } }));
            setError('');
          }}
          inputLibrary={inputLibrary}
          inputDir={config?.inputDir}
          onRefreshLibrary={() => void refreshInput()}
          knotPresets={knotPresets}
          onSaveKnotPreset={async (name, knots) => {
            const res = await api.saveKnot(name, knots);
            setKnotPresets(res.presets);
          }}
          onDeleteKnotPreset={async id => {
            const res = await api.deleteKnot(id);
            setKnotPresets(res.presets);
          }}
          onRefreshModels={() => void refreshModels()}
          onOpenRefMod={() => setShowRefModModal(true)}
          onOpenQuantize={() => setShowQuantizeModal(true)}
        />

        <div
          className={`col-splitter ${draggingCol === 'left' ? 'dragging' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={tr('拖动调整参数区与创作区宽度', 'Resize Parameters and Composer panels')}
          title={tr('左右拖动调整列宽 · 双击恢复默认', 'Drag to resize · Double-click to reset')}
          onPointerDown={e => startResizeCol('left', e)}
          onDoubleClick={resetColWidths}
        />

        <Composition
          draft={wb.draft}
          update={patch => {
            setWb(prev => ({ ...prev, draft: { ...prev.draft, ...patch } }));
            setError('');
          }}
          request={request}
          config={config}
          media={wb.media}
          setMedia={(key: MediaSlotKey, items: SelectedMedia[]) => {
            setWb(prev => ({ ...prev, media: { ...prev.media, [key]: items } }));
            setError('');
          }}
          inputLibrary={inputLibrary}
          onRefreshLibrary={() => void refreshInput()}
          onOpenApiSettings={() => {
            setShowApiModal(true);
            void api.llmConfig().then(setLlmConfig).catch(() => undefined);
          }}
          onOpenPromptRule={() => {
            setShowPromptRuleModal(true);
            void api.llmConfig().then(setLlmConfig).catch(() => undefined);
          }}
          activePromptName={llmConfig?.settings.selectedPromptPath || ''}
          active={Boolean(activeJob)}
          busy={busy}
          error={error}
          onReset={handleReset}
          onRender={() => void handleRender()}
          onCancel={() => void handleCancel()}
        />

        <div
          className={`col-splitter ${draggingCol === 'right' ? 'dragging' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={tr('拖动调整创作区与预览区宽度', 'Resize Composer and Preview panels')}
          title={tr('左右拖动调整列宽 · 双击恢复默认', 'Drag to resize · Double-click to reset')}
          onPointerDown={e => startResizeCol('right', e)}
          onDoubleClick={resetColWidths}
        />

        <Monitor
          job={displayedJob}
          jobs={jobs}
          stream={currentStream}
          targetWidth={dims.width}
          targetHeight={dims.height}
          targetIsImage={isImageMode || (wb.draft.mode === 'Inpaint' && frames === 1)}
          outputPreviewRelPath={previewOutputRelPath(
            wb.draft.mode,
            isImageMode || (wb.draft.mode === 'Inpaint' && frames === 1),
            wb.draft.namingMode,
            wb.draft.customFolder,
            wb.draft.customName,
          )}
          onSelect={setSelectedJobId}
          onDelete={job => {
            setDeleteFileToo(false);
            setDeletingJob(job);
          }}
        />
      </div>

      {showRefModModal && (
        <RefModModal
          inputLibrary={inputLibrary}
          inputDir={config?.inputDir}
          onRefreshLibrary={() => void refreshInput()}
          onCreated={job => {
            upsertJob(job);
            setSelectedJobId(job.id);
          }}
          onClose={() => setShowRefModModal(false)}
        />
      )}

      {showQuantizeModal && (
        <QuantizeModal
          models={models}
          onCreated={job => {
            upsertJob(job);
            setSelectedJobId(job.id);
          }}
          onClose={() => setShowQuantizeModal(false)}
        />
      )}

      {showParamPreviewModal && (
        <ParamPreviewModal
          cliCommand={cliCommand}
          onClose={() => setShowParamPreviewModal(false)}
        />
      )}

      {showApiModal && llmConfig && (
        <ApiModal
          data={llmConfig}
          onSaved={(settings, prompts) => setLlmConfig(prev => (prev ? { ...prev, settings, prompts } : prev))}
          onClose={() => setShowApiModal(false)}
        />
      )}

      {showPromptRuleModal && llmConfig && (
        <PromptRuleModal
          data={llmConfig}
          onSaved={(settings, prompts) => setLlmConfig(prev => (prev ? { ...prev, settings, prompts } : prev))}
          onClose={() => setShowPromptRuleModal(false)}
        />
      )}

      {showDoctorModal && (
        <DoctorModal
          doctor={doctor}
          onRefresh={() => void api.doctor().then(setDoctor)}
          onClose={() => setShowDoctorModal(false)}
        />
      )}

      {showSettingsModal && config && (
        <SettingsModal
          initial={config}
          onSave={async patch => {
            const saved = await api.saveConfig(patch);
            setConfig(saved);
            await refreshAll();
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showExitModal && (
        <Modal
          title={tr('退出 TELA Studio', 'Exit TELA Studio')}
          onClose={() => { if (!exiting) setShowExitModal(false); }}
          footer={
            <>
              <button type="button" disabled={exiting} onClick={() => setShowExitModal(false)}>{tr('取消', 'Cancel')}</button>
              <button type="button" className="danger" disabled={exiting} onClick={() => void confirmExit()}>
                {exiting ? tr('正在退出…', 'Exiting…') : tr('确认退出后台', 'Stop Server & Exit')}
              </button>
            </>
          }
        >
          <div className="stack">
            <p>{tr('确定要退出并停止 TELA Studio 后台服务吗？', 'Stop the local TELA Studio background server and exit?')}</p>
            {activeJob && (
              <div className="banner warning">
                {tr('当前有任务正在运行中，退出将会中止该任务并释放显存。', 'A render job is currently running. Exiting will cancel it and release VRAM.')}
              </div>
            )}
          </div>
        </Modal>
      )}

      {deletingJob && (
        <Modal
          title={tr('删除历史记录', 'Delete Output Record')}
          onClose={() => setDeletingJob(undefined)}
          footer={
            <>
              <button type="button" onClick={() => setDeletingJob(undefined)}>{tr('取消', 'Cancel')}</button>
              <button type="button" className="danger" onClick={() => void confirmDeleteJob()}>{tr('确认删除', 'Delete')}</button>
            </>
          }
        >
          <div className="stack">
            <p>
              {tr('确定要移除任务记录 ', 'Remove record ')}
              <code>{deletingJob.outputFilename || deletingJob.id}</code>
              {tr(' 吗？', '?')}
            </p>
            {deletingJob.kind === 'render' && deletingJob.outputPath && (
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={deleteFileToo}
                  onChange={e => setDeleteFileToo(e.currentTarget.checked)}
                />
                <span style={{ color: '#FCA5A5' }}>
                  {tr(`同时从硬盘删除成片文件 (${deletingJob.outputFilename})`, `Also delete media file from disk (${deletingJob.outputFilename})`)}
                </span>
              </label>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
