import { useState } from 'react';
import {
  BookmarkPlus,
  Dices,
  Layers3,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  errorMessage,
  type InputMediaItem,
  type KnotPreset,
  type LoraMode,
  type LoraSelection,
  type ModelDefaults,
  type QuantOptions,
  type RefModSelection,
  type RenderMode,
  type RenderRequest,
  type SamplerName,
  type ScannedModels,
  type UpscalerOptions,
} from '../api/client';
import {
  alignFrames,
  ASPECTS,
  formatCleanSeconds,
  framesToSeconds,
  IMAGE_MP_OPTIONS,
  previewOutputRelPath,
  resolveWindowPreset,
  secondsToAlignedFrames,
  VIDEO_MP_OPTIONS,
  WINDOW_PRESETS,
  type WindowPreset,
} from '../lib/math';
import { useI18n } from '../i18n';
import type { CompositionDraft, MediaMap, MediaSlotKey } from './Composition';
import { Segments, Select } from './Controls';
import { MediaSlot, type SelectedMedia } from './MediaPicker';

export interface AccelerationState {
  quant: QuantOptions;
  swigluQuant: 'auto' | 'on' | 'off';
  vramBudget: string;
  ramBudget: string;
  spillDir: string;
  gpuLimit: string;
  qkvChunk: string;
  preloadCodecs: 'auto' | 'on' | 'off';
  spark: 'auto' | 'on' | 'off';
  stepCache: 'auto' | 'off' | 'reuse' | 'tea' | 'taylor';
  cudaGraph: 'auto' | 'on' | 'off';
  captureHessians: string;
  windowPreset: WindowPreset;
  windowFrames?: number;
  windowOverlap?: number;
  windowRope: 'auto' | 'local' | 'global';
  windowBlend: string;
}

const ALL_MODES: readonly RenderMode[] = [
  'T2VA',
  'FL2VA',
  'Ref2VA',
  'H3-Image',
  'Inpaint',
  'Remake',
  'Storyboard',
  'Request',
];

const MODE_META: Record<RenderMode, { labelZh: string; labelEn: string; pill: string; descZh: string; descEn: string }> = {
  T2VA: { labelZh: 'T2VA 文生视听', labelEn: 'T2VA Text-to-Video', pill: 'T2VA', descZh: '纯文本生成同步视频与音频', descEn: 'Generate synchronized video & audio from text' },
  FL2VA: { labelZh: 'FL2VA 首尾帧', labelEn: 'FL2VA First/Last', pill: 'FL2VA', descZh: '按首帧 / 尾帧图片生成过渡视听', descEn: 'Animate between first and optional last frame' },
  Ref2VA: { labelZh: 'Ref2VA 参考生成', labelEn: 'Ref2VA Reference', pill: 'Ref2VA', descZh: '多图 / 视频 / 音频参考生成视听', descEn: 'Generate from images, videos & audio refs' },
  'H3-Image': { labelZh: 'H3-Image 生图', labelEn: 'H3-Image Still', pill: 'H3-Image', descZh: '单帧高分辨率文生图 / 参考生图', descEn: 'High-res single-frame image generation & editing' },
  Inpaint: { labelZh: 'Inpaint / FaceFix', labelEn: 'Inpaint / FaceFix', pill: 'FaceFix', descZh: '局部遮罩重绘 / 远景高清修脸', descEn: 'Masked inpainting & crop-and-paste FaceFix' },
  Remake: { labelZh: 'Viggle Remake', labelEn: 'Viggle Remake', pill: 'Viggle', descZh: '角色替换与视频元素编辑重绘', descEn: 'Character replacement & pinned video editing' },
  Storyboard: { labelZh: 'Storyboard 分镜', labelEn: 'Storyboard', pill: 'Storyboard', descZh: '多镜头 JSON 连续分镜生成', descEn: 'Multi-shot sequential JSON storyboard' },
  Request: { labelZh: 'Request 潜空间', labelEn: 'Request Latent', pill: 'Request', descZh: '直接执行 .safetensors 原生潜空间请求', descEn: 'Execute raw .safetensors DiT latent requests' },
};

const SAMPLER_OPTIONS: readonly SamplerName[] = [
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
];

const SHIFT_PRESETS = ['', '6/3', '3/3', '12/3', '12/2'] as const;

function shortLabel(fileName: string, displayName: string): string {
  const base = fileName.replace(/\.safetensors$/i, '');
  const dir = displayName.includes('/') ? displayName.slice(0, displayName.lastIndexOf('/')) : '';
  return dir && !/^(diffusion_models|loras|text_encoders|vae|refmods|dwd_adapters)$/i.test(dir)
    ? `${base}  [${dir}]`
    : base;
}

function compactBasename(absPath?: string, fallback = 'Engine Default'): string {
  if (!absPath) return fallback;
  const name = absPath.split(/[\\/]/).pop() ?? absPath;
  return name.replace(/\.safetensors$/i, '');
}

export function ModelRail({
  models,
  draft,
  updateDraft,
  request,
  isImageMode,
  frames,
  preset,
  onPresetChange,
  selection,
  onSelectModel,
  dwdAdapter,
  onDwdAdapterChange,
  loraSlots,
  onLoraSlotsChange,
  refmods,
  onRefmodsChange,
  acceleration,
  onAccelerationChange,
  media,
  setMedia,
  inputLibrary,
  inputDir,
  onRefreshLibrary,
  knotPresets,
  onSaveKnotPreset,
  onDeleteKnotPreset,
  onRefreshModels,
  onOpenRefMod,
  onOpenQuantize,
}: {
  models?: ScannedModels;
  draft: CompositionDraft;
  updateDraft: (patch: Partial<CompositionDraft>) => void;
  request: RenderRequest;
  isImageMode: boolean;
  frames: number;
  preset: string;
  onPresetChange: (preset: string) => void;
  selection: ModelDefaults;
  onSelectModel: (key: keyof ModelDefaults, value: string) => void;
  dwdAdapter: string;
  onDwdAdapterChange: (value: string) => void;
  loraSlots: LoraSelection[];
  onLoraSlotsChange: (slots: LoraSelection[]) => void;
  refmods: RefModSelection[];
  onRefmodsChange: (items: RefModSelection[]) => void;
  acceleration: AccelerationState;
  onAccelerationChange: (patch: Partial<AccelerationState>) => void;
  media: MediaMap;
  setMedia: (key: MediaSlotKey, items: SelectedMedia[]) => void;
  inputLibrary: InputMediaItem[];
  inputDir?: string;
  onRefreshLibrary: () => void;
  knotPresets: KnotPreset[];
  onSaveKnotPreset: (name: string, knots: string) => Promise<void>;
  onDeleteKnotPreset: (id: string) => Promise<void>;
  onRefreshModels: () => void;
  onOpenRefMod: () => void;
  onOpenQuantize: () => void;
}) {
  const { tr, isEn } = useI18n();
  const [timingDraft, setTimingDraft] = useState<{ field: 'frames' | 'duration'; text: string } | null>(null);
  const [savedDuration, setSavedDuration] = useState<{ text: string; forFrames: number } | null>(null);
  const [savingKnotOpen, setSavingKnotOpen] = useState(false);
  const [newKnotName, setNewKnotName] = useState('');
  const [knotMsg, setKnotMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [customShiftOpen, setCustomShiftOpen] = useState(
    () => !SHIFT_PRESETS.includes(draft.shift as (typeof SHIFT_PRESETS)[number]),
  );

  const allLoras = models?.loras ?? [];
  const activeLoras = loraSlots.filter(s => s.absPath && s.absPath !== 'none');
  const mpOptions = isImageMode ? IMAGE_MP_OPTIONS : VIDEO_MP_OPTIONS;
  const seconds = framesToSeconds(request.frames).toFixed(2);
  const displayDuration = savedDuration && savedDuration.forFrames === draft.frames
    ? savedDuration.text
    : formatCleanSeconds(request.frames);
  const matchedKnotPreset = knotPresets.find(p => p.knots.trim() === draft.knots.trim());
  const shiftSelectValue = customShiftOpen || !SHIFT_PRESETS.includes(draft.shift as (typeof SHIFT_PRESETS)[number])
    ? '__custom__'
    : draft.shift;

  const win = resolveWindowPreset(
    acceleration.windowPreset,
    frames,
    acceleration.windowFrames,
    acceleration.windowOverlap,
  );

  function updateSlot(index: number, patch: Partial<LoraSelection>) {
    onLoraSlotsChange(loraSlots.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)));
  }

  function addLoraSlot() {
    onLoraSlotsChange([...loraSlots, { absPath: 'none', strength: 1.0, mode: 'fold' }]);
  }

  function removeLoraSlot(index: number) {
    if (loraSlots.length <= 4) {
      updateSlot(index, { absPath: 'none', strength: 1.0, mode: 'fold' });
    } else {
      onLoraSlotsChange(loraSlots.filter((_, i) => i !== index));
    }
  }

  function updateQuant(patch: Partial<QuantOptions>) {
    onAccelerationChange({ quant: { ...acceleration.quant, ...patch } });
  }

  function handleFramesTyping(text: string) {
    setTimingDraft({ field: 'frames', text });
    setSavedDuration(null);
    const trimmed = text.trim();
    if (!trimmed) return;
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 1) {
      updateDraft({ frames: draft.mode === 'Inpaint' ? Math.round(n) : alignFrames(n, draft.mode) });
    }
  }

  function handleDurationTyping(text: string) {
    setTimingDraft({ field: 'duration', text });
    const trimmed = text.trim();
    if (!trimmed) return;
    const sec = Number(trimmed);
    if (Number.isFinite(sec) && sec > 0) {
      const nextFrames = secondsToAlignedFrames(sec);
      setSavedDuration({ text: trimmed, forFrames: nextFrames });
      updateDraft({ frames: nextFrames });
    }
  }

  function commitTimingDraft() {
    if (!timingDraft) return;
    const trimmed = timingDraft.text.trim();
    const num = Number(trimmed);
    if (trimmed && Number.isFinite(num) && num > 0) {
      if (timingDraft.field === 'frames') {
        setSavedDuration(null);
        updateDraft({ frames: draft.mode === 'Inpaint' ? Math.max(1, Math.round(num)) : alignFrames(num, draft.mode) });
      } else {
        const nextFrames = secondsToAlignedFrames(num);
        setSavedDuration({ text: trimmed, forFrames: nextFrames });
        updateDraft({ frames: nextFrames });
      }
    }
    setTimingDraft(null);
  }

  async function saveCurrentKnot() {
    setKnotMsg(null);
    const name = newKnotName.trim();
    const knots = draft.knots.trim();
    if (!name) {
      setKnotMsg({ text: tr('请先输入预设名称', 'Enter a preset name first'), err: true });
      return;
    }
    if (!knots) {
      setKnotMsg({ text: tr('请先在下方输入 Sigma 数值', 'Enter comma-separated sigma values first'), err: true });
      return;
    }
    try {
      await onSaveKnotPreset(name, knots);
      setNewKnotName('');
      setSavingKnotOpen(false);
      setKnotMsg({ text: tr(`已保存「${name}」`, `Saved "${name}"`) });
      window.setTimeout(() => setKnotMsg(null), 2500);
    } catch (err) {
      setKnotMsg({ text: errorMessage(err, tr('保存失败', 'Failed to save')), err: true });
    }
  }

  const windowPresetLabelsLocalized: Record<WindowPreset, string> = {
    auto: tr('引擎自动', 'Engine Auto'),
    single: tr('单段不重复（多镜头推荐）', 'Single Window (No Overlap)'),
    balanced: tr('均衡分段（73帧 / 17重叠）', 'Balanced (73f / 17 overlap)'),
    smooth: tr('丝滑长段（90帧 / 22重叠）', 'Smooth Long (90f / 22 overlap)'),
    custom: tr('自定义数值', 'Custom'),
  };

  const windowShortLabelsLocalized: Record<WindowPreset, string> = {
    auto: tr('引擎自动', 'Auto'),
    single: tr('单段不重复', 'Single'),
    balanced: tr('均衡分段', 'Balanced'),
    smooth: tr('丝滑长段', 'Smooth'),
    custom: tr('自定义', 'Custom'),
  };

  const vramOptionsLocalized = [
    { value: 'auto', label: tr('自动 (auto)', 'Auto') },
    { value: '3gb', label: '3 GB' },
    { value: '4gb', label: '4 GB' },
    { value: '6gb', label: '6 GB' },
    { value: '8gb', label: '8 GB' },
    { value: '12gb', label: tr('12 GB（稳妥防爆）', '12 GB (Safe)') },
    { value: '16gb', label: '16 GB' },
    { value: '24gb', label: '24 GB' },
  ];

  const selectedPresetObj = models?.presets.find(p => p.absPath === preset || p.name === preset);
  const missingModels = Boolean(models && models.checkpoints.length === 0);
  const ckptShort = compactBasename(selection.checkpoint, tr('引擎默认', 'Engine Default'));

  const loraSubtitle = activeLoras.length > 0
    ? activeLoras.map(l => `${compactBasename(l.absPath)} (${l.strength})`).join(' + ')
    : tr('未挂载任何 LoRA · 自动传 --lora none', 'No LoRA mounted · emits --lora none');

  const refmodSubtitle = refmods.length > 0
    ? refmods.map(r => compactBasename(r.nameOrPath)).join(' + ')
    : tr('预编码角色 / 场景 / 音色潜空间模块', 'Pre-encoded subject / scene / voice latent modules');

  const geometrySubtitle = isImageMode
    ? `${request.width}×${request.height} · ${tr('静态 1 帧', '1 frame still')}`
    : `${request.width}×${request.height} · ${request.frames} ${tr('帧', 'f')} (${seconds}s)`;

  const samplerSubtitle = [
    draft.sampler,
    tr(`${draft.steps || '8'}步`, `${draft.steps || '8'} steps`),
    `CFG ${draft.cfg || '1'}`,
    draft.shift ? `Shift ${draft.shift}` : tr('默认Shift', 'Default Shift'),
  ].join(' · ');

  const customAudioName = media.audio?.[0]?.fileName;
  const audioModeSubtitle = isImageMode
    ? tr('图像模式固定静态单帧，无音频轨道', 'Still image mode (no audio track)')
    : draft.audioMode === 'generate'
      ? tr('自动生成同步视听音频 (generate)', 'Generate synchronized audio (generate)')
      : draft.audioMode === 'forced'
        ? tr('强制跟随参考素材音轨 (forced)', 'Force reference audio track (forced)')
        : draft.audioMode === 'custom'
          ? (customAudioName ? `${tr('外部音频：', 'Custom: ')}${customAudioName}` : tr('指定外部音频文件（尚未选择）', 'Custom external audio (not selected)'))
          : tr('静音输出，不生成音频 (none)', 'Silent output, no audio (none)');
  const audioModePill = isImageMode
    ? tr('静帧', 'Still')
    : draft.audioMode === 'custom'
      ? (customAudioName ? tr('外部音频', 'Custom') : tr('待选', 'Pick'))
      : draft.audioMode;
  const audioModeActive = !isImageMode && draft.audioMode !== 'none' && (draft.audioMode !== 'custom' || Boolean(customAudioName));

  const sigmaSubtitle = matchedKnotPreset
    ? matchedKnotPreset.name
    : draft.knots.trim()
      ? draft.knots.trim()
      : tr('留空 · 由引擎按步数 + Shift 自动计算', 'Auto · computed from Steps + Shift');

  const windowShortLabel = windowShortLabelsLocalized[acceleration.windowPreset];
  const windowSubtitle = isImageMode
    ? tr('图像模式固定 1 帧，无需分段', 'Single-frame image mode (no windowing)')
    : win.estimatedWindows
      ? `${windowShortLabel} · ${tr(`预计 ${win.estimatedWindows} 段`, `~${win.estimatedWindows} win`)}`
      : `${windowShortLabel} · RoPE ${acceleration.windowRope === 'auto' ? 'local' : acceleration.windowRope}`;

  const quantCustomList = [
    ...Object.entries(acceleration.quant)
      .filter(([, val]) => val && val !== 'auto')
      .map(([k, val]) => `${k}=${val}`),
    ...(acceleration.swigluQuant && acceleration.swigluQuant !== 'auto' ? [`swiglu=${acceleration.swigluQuant}`] : []),
  ];
  const quantSubtitle = quantCustomList.length > 0
    ? quantCustomList.join(' · ')
    : tr('全项自动匹配（40系推荐）', 'Auto-matched precision kernels');
  const quantPill = acceleration.quant.dit && acceleration.quant.dit !== 'auto'
    ? acceleration.quant.dit.toUpperCase()
    : quantCustomList.length > 0
      ? tr('已设', 'Set')
      : 'AUTO';

  const upscaler: UpscalerOptions = draft.upscaler ?? { model: '' };
  const upscalerInput = media.inputMedia ?? [];
  function updateUpscaler(patch: Partial<UpscalerOptions>) {
    updateDraft({ upscaler: { ...upscaler, ...patch } });
  }
  const upscalerActive = Boolean((upscaler.model && upscaler.model !== 'off') || upscalerInput.length > 0);
  const upscalerSubtitle = upscaler.model === 'off'
    ? tr('显式关闭超分 (--upscaler off)', 'Explicitly disabled (--upscaler off)')
    : upscaler.model
      ? [
          compactBasename(upscaler.model, upscaler.model),
          upscaler.scale ? `x${upscaler.scale.replace(/^x/i, '')}` : null,
          upscalerInput[0] ? `-i ${upscalerInput[0].fileName}` : null,
        ].filter(Boolean).join(' · ')
      : upscalerInput[0]
        ? `${tr('主输入：', 'Input: ')}${upscalerInput[0].fileName}`
        : tr('未启用 · 支持视频/图像原生超分与直通放大', 'Off · native video/image upscaler & -i pass-through');
  const upscalerPill = upscaler.model === 'off'
    ? 'OFF'
    : upscaler.model
      ? (upscaler.scale ? `x${upscaler.scale.replace(/^x/i, '')}` : tr('启用', 'ON'))
      : upscalerInput.length > 0
        ? '-i'
        : tr('未启用', 'Off');

  const vramAccelSubtitle = [
    acceleration.vramBudget === 'auto' ? tr('自动显存', 'Auto VRAM') : `${acceleration.vramBudget.toUpperCase()} VRAM`,
    acceleration.spark === 'on' ? tr('SPARK 开启', 'SPARK On') : acceleration.spark === 'off' ? tr('稠密模式', 'Dense') : tr('SPARK 默认', 'SPARK Auto'),
    acceleration.stepCache !== 'auto' && acceleration.stepCache !== 'off' ? `${tr('缓存', 'Cache')} ${acceleration.stepCache}` : null,
  ].filter(Boolean).join(' · ');

  const refMask = media.refMask ?? [];
  const refAdvActiveCount = [
    draft.refTokens.trim(),
    draft.refVlmDrop !== 'auto' ? draft.refVlmDrop : '',
    draft.refCache.trim() && draft.refCache.trim() !== 'auto' ? draft.refCache.trim() : '',
    refMask.length > 0 ? 'mask' : '',
  ].filter(Boolean).length;
  const refAdvSubtitle = refAdvActiveCount > 0
    ? [
        draft.refTokens.trim() ? `tokens=${draft.refTokens.trim()}` : null,
        draft.refCache.trim() && draft.refCache.trim() !== 'auto' ? `cache=${draft.refCache.trim()}` : null,
        refMask.length > 0 ? tr('已设参考遮罩', 'Ref mask set') : null,
      ].filter(Boolean).join(' · ') || tr('已自定义参考编码项', 'Custom ref encoding')
    : 'Ref Tokens / VLM Drop / Cache / Mask';

  const encodeSubtitle = [
    `CRF ${draft.crf || '16'}`,
    draft.pixFmt,
    `${tr('预览', 'Preview')} ${draft.preview}`,
  ].join(' · ');

  const namingPreviewRel = previewOutputRelPath(
    draft.mode,
    isImageMode || (draft.mode === 'Inpaint' && request.frames === 1),
    draft.namingMode,
    draft.customFolder,
    draft.customName,
  );
  const namingIsCustomActive = draft.namingMode === 'custom' && Boolean(draft.customFolder.trim() || draft.customName.trim());
  const namingSubtitle = `${namingIsCustomActive ? tr('自定义', 'Custom') : tr('默认', 'Default')}${isEn ? ': ' : '：'}${namingPreviewRel}`;

  const extraArgsTrim = draft.extraArgs.trim();
  const extraArgsSubtitle = extraArgsTrim
    ? extraArgsTrim
    : tr('留空 · 可透传原生 CLI 扩展选项', 'Empty · pass-through extra native CLI flags');

  return (
    <aside className="panel-col" aria-label={tr('参数区', 'Parameters')}>
      <div className="panel-head">
        <h2><Layers3 /> {tr('参数区', 'Parameters')}</h2>
        <div className="row" style={{ gap: 6 }}>
          <span className={`badge mono ${missingModels ? 'err' : models ? 'ok' : ''}`}>
            {missingModels ? 'MISSING' : models ? 'READY' : 'SCAN'}
          </span>
          <button type="button" className="icon-btn small" title={tr('重新扫描模型目录', 'Rescan model directories')} onClick={onRefreshModels}>
            <RefreshCw />
          </button>
        </div>
      </div>

      <div className="panel-scroll">
        <div className="rail-shell">
          <div className="rail-card-container">
            {/* 1. 参数预设 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('参数预设', 'Presets')}</span>
                  <span className="route-card-sub">
                    {selectedPresetObj
                      ? tr(`已套用：${selectedPresetObj.name}`, `Active: ${selectedPresetObj.name}`)
                      : tr('不使用预设 · 全部参数由你自定义', 'None · manual parameter control')}
                  </span>
                </div>
                <span className={`route-pill ${selectedPresetObj ? 'ok' : ''}`}>
                  {selectedPresetObj ? selectedPresetObj.name : tr('自定义', 'Custom')}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                <Select
                  label={tr('选择预设', 'Select Preset')}
                  value={preset}
                  onChange={onPresetChange}
                  options={[
                    { value: '', label: tr('不使用预设（完全自定义参数）', 'No Preset (Full Manual Control)') },
                    ...(models?.presets ?? []).map(p => ({
                      value: p.absPath,
                      label: `${p.name} (${p.source === 'official' ? tr('官方', 'Official') : tr('自定义', 'User')})`,
                    })),
                  ]}
                />
                {selectedPresetObj && (
                  <pre className="cli-box" style={{ maxHeight: 84, fontSize: 10.5 }}>
                    {selectedPresetObj.content.trim()}
                  </pre>
                )}
              </div>
            </details>

            {/* 2. 生成类别 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('生成类别', 'Generation Mode')}</span>
                  <span className="route-card-sub">
                    {isEn
                      ? `${MODE_META[draft.mode].labelEn} · ${MODE_META[draft.mode].descEn}`
                      : `${MODE_META[draft.mode].labelZh} · ${MODE_META[draft.mode].descZh}`}
                  </span>
                </div>
                <span className="route-pill mono ok">
                  {MODE_META[draft.mode].pill}
                </span>
              </summary>
              <div className="route-card-body">
                <div className="mode-grid" role="group" aria-label={tr('生成类别', 'Generation Mode')}>
                  {ALL_MODES.map(mode => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={draft.mode === mode}
                      title={isEn ? MODE_META[mode].descEn : MODE_META[mode].descZh}
                      onClick={() => updateDraft({ mode })}
                    >
                      {isEn ? MODE_META[mode].labelEn : MODE_META[mode].labelZh}
                    </button>
                  ))}
                </div>
              </div>
            </details>

            {/* 3. 模型选择 */}
            <details className="route-card" open={missingModels}>
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('模型选择', 'Models')}</span>
                  <span className="route-card-sub" title={ckptShort}>
                    {missingModels ? tr('未扫描到 DiT 模型，点击配置', 'No DiT checkpoint found — click to configure') : ckptShort}
                  </span>
                </div>
                <span className={`route-pill ${missingModels ? 'missing' : 'ok'}`}>
                  {missingModels ? tr('缺模型', 'Missing') : tr('已就绪', 'Ready')}
                </span>
              </summary>
              <div className="route-card-body stack">
                <Select
                  label={tr('DiT 底模', 'DiT Checkpoint')}
                  value={selection.checkpoint ?? ''}
                  onChange={v => onSelectModel('checkpoint', v)}
                  options={[
                    { value: '', label: tr('引擎默认 / 由预设决定', 'Engine Default / Preset') },
                    ...(models?.checkpoints ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                  ]}
                />

                <Select
                  label={tr('CLIP / 文本编码器', 'CLIP / Text Encoder')}
                  value={selection.textEncoder ?? ''}
                  onChange={v => onSelectModel('textEncoder', v)}
                  options={[
                    { value: '', label: tr('引擎默认自动查找', 'Auto-detect') },
                    ...(models?.textEncoders ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                  ]}
                />

                <Select
                  label={tr('视频 VAE', 'Video VAE')}
                  value={selection.videoVae ?? ''}
                  onChange={v => onSelectModel('videoVae', v)}
                  options={[
                    { value: '', label: tr('引擎默认自动查找', 'Auto-detect') },
                    ...(models?.videoVaes ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                  ]}
                />

                <Select
                  label={tr('音频 VAE', 'Audio VAE')}
                  value={selection.audioVae ?? ''}
                  onChange={v => onSelectModel('audioVae', v)}
                  options={[
                    { value: '', label: tr('引擎默认自动查找', 'Auto-detect') },
                    ...(models?.audioVaes ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                  ]}
                />

                <Select
                  label={tr('图像 VAE', 'Image VAE')}
                  value={selection.imageVae ?? 'auto'}
                  onChange={v => onSelectModel('imageVae', v)}
                  options={[
                    { value: 'auto', label: tr('自动', 'Auto') },
                    { value: 'off', label: tr('关闭', 'Off') },
                    ...(models?.imageVaes ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                  ]}
                />

                {(models?.dwdAdapters?.length ?? 0) > 0 && (
                  <Select
                    label="DWD Adapter"
                    value={dwdAdapter}
                    onChange={onDwdAdapterChange}
                    options={[
                      { value: '', label: tr('不使用', 'None') },
                      ...(models?.dwdAdapters ?? []).map(m => ({
                        value: m.absPath,
                        label: shortLabel(m.fileName, m.displayName),
                      })),
                    ]}
                  />
                )}

                <label className="field">
                  <span className="label">{tr('Plato 密钥 (--plato-key，可选)', 'Plato Key (--plato-key, optional)')}</span>
                  <input
                    type="text"
                    className="mono"
                    placeholder={tr('加密模型密钥绝对路径，留空不使用', 'Optional absolute path to Plato key file')}
                    value={draft.platoKey ?? ''}
                    onChange={e => updateDraft({ platoKey: e.currentTarget.value })}
                  />
                </label>

                {missingModels && (
                  <div className="banner warning">
                    {tr(
                      `未在 ${models?.modelsDir} 扫描到 DiT 模型。请放入/软链模型，或在右上角「设置」添加只读模型目录后刷新。`,
                      `No DiT checkpoints found in ${models?.modelsDir}. Place/symlink models or add an extra read-only folder in Settings.`,
                    )}
                  </div>
                )}
              </div>
            </details>

            {/* 4. LoRA 选择 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('LoRA 选择', 'LoRAs')}</span>
                  <span className="route-card-sub" title={loraSubtitle}>{loraSubtitle}</span>
                </div>
                <span className={`route-pill mono ${activeLoras.length > 0 ? 'ok' : ''}`}>
                  {activeLoras.length > 0 ? `${activeLoras.length}/${loraSlots.length} ${tr('启用', 'Active')}` : 'none'}
                </span>
              </summary>
              <div className="route-card-body stack">
                <div className="stack-sm">
                  {loraSlots.map((slot, idx) => {
                    const isSelected = slot.absPath !== 'none' && slot.absPath !== '';
                    return (
                      <div key={idx} className={`lora-slot ${isSelected ? 'active' : ''}`}>
                        <div className="row-between">
                          <span className="label mono">LoRA #{idx + 1}</span>
                          {idx >= 4 ? (
                            <button type="button" className="icon-btn small" title={tr('删除此槽位', 'Remove slot')} onClick={() => removeLoraSlot(idx)}>
                              <Trash2 />
                            </button>
                          ) : isSelected ? (
                            <button
                              type="button"
                              className="small"
                              style={{ minHeight: 22, fontSize: 11 }}
                              onClick={() => updateSlot(idx, { absPath: 'none', strength: 1.0, mode: 'fold' })}
                            >
                              {tr('置为 none', 'Reset')}
                            </button>
                          ) : null}
                        </div>

                        <select
                          aria-label={`LoRA Slot ${idx + 1}`}
                          value={slot.absPath || 'none'}
                          onChange={e => updateSlot(idx, { absPath: e.currentTarget.value })}
                        >
                          <option value="none">{tr('none（不加载）', 'none (disabled)')}</option>
                          {allLoras.map(m => (
                            <option key={m.absPath} value={m.absPath}>
                              {shortLabel(m.fileName, m.displayName)}
                            </option>
                          ))}
                        </select>

                        {isSelected && (
                          <div className="stack-sm">
                            <div className="lora-strength-row">
                              <input
                                type="range"
                                min={-2}
                                max={3}
                                step={0.05}
                                value={Math.min(3, Math.max(-2, slot.strength))}
                                aria-label={`LoRA ${idx + 1} strength`}
                                onChange={e => updateSlot(idx, { strength: e.currentTarget.valueAsNumber })}
                              />
                              <input
                                type="number"
                                min={-5}
                                max={5}
                                step={0.05}
                                value={slot.strength}
                                aria-label={`LoRA ${idx + 1} strength value`}
                                onChange={e => {
                                  const v = Number(e.currentTarget.value);
                                  if (Number.isFinite(v)) updateSlot(idx, { strength: v });
                                }}
                              />
                            </div>
                            <Segments<LoraMode>
                              value={slot.mode}
                              options={['fold', 'branch', 'ref']}
                              labels={{
                                fold: tr('fold 融合', 'fold'),
                                branch: tr('branch 旁路', 'branch'),
                                ref: tr('ref 参考', 'ref'),
                              }}
                              secondary
                              onChange={mode => updateSlot(idx, { mode })}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button type="button" className="small" onClick={addLoraSlot}>
                  <Plus /> {tr(`添加更多 LoRA 槽位（当前 ${loraSlots.length} 个）`, `Add LoRA Slot (${loraSlots.length} total)`)}
                </button>
              </div>
            </details>

            {/* 5. RefMod 选择 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('RefMod 选择', 'RefMods')}</span>
                  <span className="route-card-sub" title={refmodSubtitle}>{refmodSubtitle}</span>
                </div>
                <span className={`route-pill mono ${refmods.length > 0 ? 'ok' : ''}`}>
                  {refmods.length > 0 ? `${refmods.length} ${tr('个', 'active')}` : tr('未挂载', 'None')}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                {refmods.map((rm, idx) => (
                  <div key={idx} className="lora-slot active">
                    <div className="row-between">
                      <span className="label mono">RefMod #{idx + 1}</span>
                      <button
                        type="button"
                        className="icon-btn small"
                        onClick={() => onRefmodsChange(refmods.filter((_, i) => i !== idx))}
                      >
                        <Trash2 />
                      </button>
                    </div>
                    <select
                      value={rm.nameOrPath}
                      onChange={e => onRefmodsChange(refmods.map((item, i) => (i === idx ? { ...item, nameOrPath: e.currentTarget.value } : item)))}
                    >
                      <option value="">{tr('选择已有 RefMod…', 'Select RefMod…')}</option>
                      {(models?.refmods ?? []).map(m => (
                        <option key={m.absPath} value={m.absPath}>{m.fileName}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder={tr('或输入名称 / 绝对路径', 'Or enter name / absolute path')}
                      value={rm.nameOrPath}
                      onChange={e => onRefmodsChange(refmods.map((item, i) => (i === idx ? { ...item, nameOrPath: e.currentTarget.value } : item)))}
                    />
                    <div className="fields two">
                      <label className="field">
                        <span className="label">{tr('强度 strength', 'Strength')}</span>
                        <input
                          type="number"
                          step={0.05}
                          value={rm.strength ?? 1}
                          onChange={e => onRefmodsChange(refmods.map((item, i) => (i === idx ? { ...item, strength: Number(e.currentTarget.value) } : item)))}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('副本 copies', 'Copies')}</span>
                        <input
                          type="number"
                          min={1}
                          max={16}
                          value={rm.copies ?? 1}
                          onChange={e => onRefmodsChange(refmods.map((item, i) => (i === idx ? { ...item, copies: Number(e.currentTarget.value) } : item)))}
                        />
                      </label>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="small"
                  onClick={() => onRefmodsChange([...refmods, { nameOrPath: models?.refmods[0]?.absPath ?? '', strength: 1, copies: 1 }])}
                >
                  <Plus /> {tr('挂载 RefMod', 'Mount RefMod')}
                </button>
              </div>
            </details>

            {/* 6. 画幅与时长 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('画幅与时长', 'Canvas & Duration')}</span>
                  <span className="route-card-sub mono" title={geometrySubtitle}>{geometrySubtitle}</span>
                </div>
                <span className="route-pill mono ok">
                  {draft.aspect === 'custom' ? `${request.width}×${request.height}` : draft.aspect}
                </span>
              </summary>
              <div className="route-card-body stack">
                <div className="fields two">
                  <Select
                    label={tr('画幅比例', 'Aspect Ratio')}
                    value={draft.aspect}
                    onChange={aspect => updateDraft({ aspect })}
                    options={ASPECTS.map(a => ({ value: a, label: a === 'custom' ? tr('自定义 WxH', 'Custom WxH') : a }))}
                  />
                  {draft.aspect !== 'custom' ? (
                    <Select
                      label={tr('像素量 (MP)', 'Megapixels (MP)')}
                      value={mpOptions.includes(draft.mp as never) ? draft.mp : mpOptions[3]!}
                      onChange={mp => updateDraft({ mp })}
                      options={mpOptions.map(v => ({ value: v, label: `${v} MP` }))}
                    />
                  ) : (
                    <div className="field">
                      <span className="label">{tr('对齐分辨率', 'Snapped Size')}</span>
                      <output className="readout mono">{request.width} × {request.height}</output>
                    </div>
                  )}
                </div>

                {draft.aspect === 'custom' ? (
                  <div className="fields two">
                    <label className="field">
                      <span className="label">{tr('自定义宽 (32倍数)', 'Width (×32)')}</span>
                      <input
                        type="number"
                        min={32}
                        step={32}
                        value={draft.customWidth}
                        onChange={e => updateDraft({ customWidth: Number(e.currentTarget.value) || 1280 })}
                      />
                    </label>
                    <label className="field">
                      <span className="label">{tr('自定义高 (32倍数)', 'Height (×32)')}</span>
                      <input
                        type="number"
                        min={32}
                        step={32}
                        value={draft.customHeight}
                        onChange={e => updateDraft({ customHeight: Number(e.currentTarget.value) || 704 })}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="row-between">
                    <span className="label">{tr('输出分辨率 (32px 网格)', 'Output Resolution (32px grid)')}</span>
                    <output className="readout mono" style={{ minHeight: 26, padding: '0 10px' }}>
                      {request.width} × {request.height}
                    </output>
                  </div>
                )}

                {draft.mode !== 'Storyboard' && (
                  <div className="stack-sm">
                    <div className="fields two">
                      <label className="field">
                        <span className="label">{tr('时长 (秒)', 'Duration (s)')}</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          disabled={isImageMode}
                          value={isImageMode ? '' : timingDraft?.field === 'duration' ? timingDraft.text : displayDuration}
                          placeholder={isImageMode ? tr('静态 1 帧', '1 frame still') : tr('如 3 / 5 / 10 / 15', 'e.g. 3 / 5 / 10 / 15')}
                          onFocus={e => {
                            setTimingDraft({ field: 'duration', text: displayDuration });
                            e.currentTarget.select();
                          }}
                          onChange={e => handleDurationTyping(e.currentTarget.value)}
                          onBlur={commitTimingDraft}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitTimingDraft();
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      </label>

                      <div className="field">
                        <span className="label">{tr('总帧数', 'Total Frames')}</span>
                        <div className="compound">
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={isImageMode || draft.frames <= 5}
                            onClick={() => {
                              setTimingDraft(null);
                              setSavedDuration(null);
                              updateDraft({ frames: alignFrames(draft.frames - 17, draft.mode) });
                            }}
                          >
                            <Minus />
                          </button>
                          <input
                            type="text"
                            inputMode="numeric"
                            className="mono"
                            disabled={isImageMode}
                            placeholder={tr('如 73 / 124', 'e.g. 73 / 124')}
                            value={isImageMode ? '1' : timingDraft?.field === 'frames' ? timingDraft.text : String(draft.frames)}
                            onFocus={e => {
                              setTimingDraft({ field: 'frames', text: String(draft.frames) });
                              e.currentTarget.select();
                            }}
                            onChange={e => handleFramesTyping(e.currentTarget.value)}
                            onBlur={commitTimingDraft}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitTimingDraft();
                                e.currentTarget.blur();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={isImageMode}
                            onClick={() => {
                              setTimingDraft(null);
                              setSavedDuration(null);
                              updateDraft({ frames: alignFrames(draft.frames + 17, draft.mode) });
                            }}
                          >
                            <Plus />
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="dim mono" style={{ fontSize: 10.5 }}>
                      {isImageMode
                        ? tr('H3-Image 固定 1 帧静态输出', 'H3-Image outputs a single static frame')
                        : tr(
                            `实际成片：${request.frames} 帧 · 约 ${seconds} 秒（24 FPS · 17k+5 向上对齐）`,
                            `Effective: ${request.frames} frames · ~${seconds}s (24 FPS · 17k+5 ceil)`,
                          )}
                    </div>
                  </div>
                )}
              </div>
            </details>

            {/* 7. 采样器选择 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('采样器选择', 'Sampler')}</span>
                  <span className="route-card-sub mono" title={samplerSubtitle}>{samplerSubtitle}</span>
                </div>
                <span className="route-pill mono ok">{draft.sampler}</span>
              </summary>
              <div className="route-card-body stack">
                <div className="fields three">
                  <Select
                    label={tr('采样器', 'Sampler')}
                    value={draft.sampler}
                    onChange={sampler => updateDraft({ sampler })}
                    options={SAMPLER_OPTIONS}
                  />
                  <label className="field">
                    <span className="label">{tr('步数', 'Steps')}</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={draft.steps}
                      onChange={e => updateDraft({ steps: e.currentTarget.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">CFG</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={draft.cfg}
                      onChange={e => updateDraft({ cfg: e.currentTarget.value })}
                    />
                  </label>
                </div>

                <div className="fields two">
                  <div className="field">
                    <span className="label">{tr('随机种子 (-1随机)', 'Seed (-1 random)')}</span>
                    <div className="compound">
                      <input
                        type="number"
                        min={-1}
                        value={draft.seed}
                        onChange={e => updateDraft({ seed: e.currentTarget.value })}
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        title={tr('生成随机种子', 'Roll random seed')}
                        onClick={() => updateDraft({ seed: String(crypto.getRandomValues(new Uint32Array(1))[0]) })}
                      >
                        <Dices />
                      </button>
                    </div>
                  </div>

                  <Select
                    label="Shift"
                    value={shiftSelectValue}
                    onChange={val => {
                      if (val === '__custom__') {
                        setCustomShiftOpen(true);
                      } else {
                        setCustomShiftOpen(false);
                        updateDraft({ shift: val });
                      }
                    }}
                    options={[
                      { value: '', label: tr('系统默认', 'Engine Default') },
                      { value: '6/3', label: tr('6/3（视频/8步Turbo）', '6/3 (Video / 8-step Turbo)') },
                      { value: '3/3', label: tr('3/3（生图默认）', '3/3 (Image Default)') },
                      { value: '12/3', label: tr('12/3（AnyFlow2/pi-H3）', '12/3 (AnyFlow2 / pi-H3)') },
                      { value: '12/2', label: tr('12/2（DMAD 4步）', '12/2 (DMAD 4-step)') },
                      { value: '__custom__', label: tr('自定义数值…', 'Custom…') },
                    ]}
                  />
                </div>

                {shiftSelectValue === '__custom__' && (
                  <label className="field">
                    <span className="label">{tr('自定义 Shift (视频/音频)', 'Custom Shift (vid/aud)')}</span>
                    <input
                      type="text"
                      className="mono"
                      placeholder={tr('如 12/3、8/3', 'e.g. 12/3, 8/3')}
                      value={draft.shift}
                      onChange={e => updateDraft({ shift: e.currentTarget.value })}
                    />
                  </label>
                )}
              </div>
            </details>

            {/* 8. 音频模式 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('音频模式', 'Audio Mode')}</span>
                  <span className="route-card-sub" title={audioModeSubtitle}>{audioModeSubtitle}</span>
                </div>
                <span className={`route-pill mono ${audioModeActive ? 'ok' : ''}`}>{audioModePill}</span>
              </summary>
              <div className="route-card-body stack">
                {isImageMode ? (
                  <p className="dim" style={{ fontSize: 11.5, margin: 0 }}>
                    {tr('当前为 H3-Image 静态图像模式，不输出音频轨道。', 'H3-Image produces a single static image without audio.')}
                  </p>
                ) : (
                  <>
                    <Select
                      label={tr('选择音频模式', 'Select Audio Mode')}
                      value={draft.audioMode}
                      onChange={audioMode => updateDraft({ audioMode })}
                      options={[
                        { value: 'generate', label: tr('自动生成视听 (generate)', 'Generate Audio (generate)') },
                        { value: 'forced', label: tr('强制参考音轨 (forced)', 'Force Reference Audio (forced)') },
                        { value: 'none', label: tr('静音无音频 (none)', 'Silent / No Audio (none)') },
                        { value: 'custom', label: tr('指定外部音频文件', 'Custom External Audio') },
                      ]}
                    />
                    {draft.audioMode === 'custom' && (
                      <>
                        <MediaSlot
                          label={tr('外部音频文件', 'External Audio File')}
                          hint="WAV / MP3 / FLAC"
                          kinds={['audio']}
                          items={media.audio ?? []}
                          library={inputLibrary}
                          inputDir={inputDir}
                          onChange={items => setMedia('audio', items)}
                          onRefreshLibrary={onRefreshLibrary}
                        />
                        <div className="fields two">
                          <label className="field">
                            <span className="label">{tr('截取起始秒 (可选)', 'Start Sec (opt)')}</span>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              className="mono"
                              placeholder={tr('如 5', 'e.g. 5')}
                              value={draft.audioStart ?? ''}
                              onChange={e => updateDraft({ audioStart: e.currentTarget.value })}
                            />
                          </label>
                          <label className="field">
                            <span className="label">{tr('截取结束秒 (可选)', 'End Sec (opt)')}</span>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              className="mono"
                              placeholder={tr('如 15', 'e.g. 15')}
                              value={draft.audioEnd ?? ''}
                              onChange={e => updateDraft({ audioEnd: e.currentTarget.value })}
                            />
                          </label>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </details>

            {/* 8. 自定义 Sigma */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('自定义 Sigma', 'Custom Sigmas')}</span>
                  <span className="route-card-sub" title={sigmaSubtitle}>{sigmaSubtitle}</span>
                </div>
                <span className={`route-pill ${draft.knots.trim() ? 'ok' : ''}`}>
                  {matchedKnotPreset ? tr('预设', 'Preset') : draft.knots.trim() ? tr('自定义', 'Custom') : tr('自动', 'Auto')}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                <div className="row-between">
                  <span className="label">{tr('已保存 Sigma 预设', 'Saved Sigma Presets')}</span>
                  <div className="row" style={{ gap: 5 }}>
                    <button
                      type="button"
                      className="small"
                      style={{ minHeight: 22, fontSize: 11 }}
                      onClick={() => {
                        setSavingKnotOpen(!savingKnotOpen);
                        setKnotMsg(null);
                      }}
                    >
                      <BookmarkPlus /> {tr('保存当前', 'Save')}
                    </button>
                    {matchedKnotPreset && (
                      <button
                        type="button"
                        className="icon-btn small"
                        style={{ minHeight: 22, width: 24, minWidth: 24 }}
                        title={tr(`删除预设「${matchedKnotPreset.name}」`, `Delete preset "${matchedKnotPreset.name}"`)}
                        onClick={() => {
                          void onDeleteKnotPreset(matchedKnotPreset.id);
                          updateDraft({ knots: '' });
                        }}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                </div>

                <select
                  aria-label={tr('选择已保存的 Sigma 预设', 'Select saved sigma preset')}
                  value={matchedKnotPreset?.id ?? (draft.knots.trim() ? '__custom__' : '')}
                  onChange={e => {
                    const id = e.currentTarget.value;
                    if (!id) {
                      updateDraft({ knots: '' });
                      return;
                    }
                    const found = knotPresets.find(p => p.id === id);
                    if (found) updateDraft({ knots: found.knots });
                  }}
                >
                  <option value="">{tr('留空（由引擎按步数 + Shift 自动计算）', 'Auto (computed from Steps + Shift)')}</option>
                  {draft.knots.trim() && !matchedKnotPreset && (
                    <option value="__custom__">{tr('自定义未保存数值…', 'Unsaved custom values…')}</option>
                  )}
                  {knotPresets.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <textarea
                  rows={3}
                  className="mono"
                  style={{ fontSize: 11.5 }}
                  placeholder={tr('逗号分隔的递减小数（留空走自动），如 1.0,0.8,0.5,0.0', 'Comma-separated descending floats (empty = auto), e.g. 1.0,0.8,0.5,0.0')}
                  value={draft.knots}
                  onChange={e => updateDraft({ knots: e.currentTarget.value })}
                />

                {savingKnotOpen && (
                  <div className="compound">
                    <input
                      type="text"
                      placeholder={tr('给这组 Sigma 起个名字', 'Preset name')}
                      value={newKnotName}
                      onChange={e => setNewKnotName(e.currentTarget.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void saveCurrentKnot();
                        }
                      }}
                    />
                    <button type="button" className="small primary" onClick={() => void saveCurrentKnot()}>
                      {tr('保存', 'Save')}
                    </button>
                  </div>
                )}

                {knotMsg && (
                  <span className={knotMsg.err ? 'banner error' : 'badge ok'} style={{ fontSize: 11 }}>
                    {knotMsg.text}
                  </span>
                )}
              </div>
            </details>

            {/* 9. 长视频分段 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('长视频分段', 'Long-Video Windows')}</span>
                  <span className="route-card-sub" title={windowSubtitle}>{windowSubtitle}</span>
                </div>
                <span className={`route-pill ${!isImageMode && acceleration.windowPreset !== 'auto' ? 'ok' : ''}`}>
                  {isImageMode ? tr('1 帧', '1f') : windowShortLabel}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                {isImageMode ? (
                  <p className="dim" style={{ fontSize: 11.5 }}>{tr('图像模式固定 1 帧，无需分段。', 'Single-frame image mode does not use temporal windows.')}</p>
                ) : (
                  <>
                    <Select
                      label={tr('分段预设 (MultiDiffusion)', 'Window Preset (MultiDiffusion)')}
                      value={acceleration.windowPreset}
                      onChange={windowPreset => onAccelerationChange({ windowPreset })}
                      options={WINDOW_PRESETS.map(v => ({ value: v, label: windowPresetLabelsLocalized[v] }))}
                    />
                    <div className="fields two">
                      <label className="field">
                        <span className="label">{tr('单段帧数', 'Window Frames')}</span>
                        <input
                          type="number"
                          min={0}
                          placeholder={tr('自动', 'Auto')}
                          value={win.windowFrames ?? ''}
                          onChange={e => onAccelerationChange({
                            windowPreset: 'custom',
                            windowFrames: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                          })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('重叠帧数', 'Overlap Frames')}</span>
                        <input
                          type="number"
                          min={0}
                          placeholder={tr('自动', 'Auto')}
                          value={win.windowOverlap ?? ''}
                          onChange={e => onAccelerationChange({
                            windowPreset: 'custom',
                            windowOverlap: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value),
                          })}
                        />
                      </label>
                    </div>
                    <div className="fields two">
                      <Select
                        label={tr('分段 RoPE', 'Window RoPE')}
                        value={acceleration.windowRope}
                        onChange={windowRope => onAccelerationChange({ windowRope })}
                        options={[
                          { value: 'auto', label: tr('默认 (local)', 'Default (local)') },
                          { value: 'local', label: 'local' },
                          { value: 'global', label: 'global' },
                        ]}
                      />
                      <label className="field">
                        <span className="label">{tr('分段融合 (Blend)', 'Window Blend')}</span>
                        <input
                          type="text"
                          placeholder="auto / pin / average"
                          value={acceleration.windowBlend}
                          onChange={e => onAccelerationChange({ windowBlend: e.currentTarget.value })}
                        />
                      </label>
                    </div>
                    <p className="dim mono" style={{ fontSize: 11 }}>
                      {win.estimatedWindows ? tr(`预计 ${win.estimatedWindows} 段 · `, `Est. ${win.estimatedWindows} windows · `) : ''}
                      {isEn ? 'MultiDiffusion temporal windowing control.' : win.hint}
                    </p>
                  </>
                )}
              </div>
            </details>

            {/* 10. 封装质量 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('封装质量', 'Encoding')}</span>
                  <span className="route-card-sub" title={encodeSubtitle}>{encodeSubtitle}</span>
                </div>
                <span className="route-pill mono ok">
                  CRF {draft.crf || '16'}
                </span>
              </summary>
              <div className="route-card-body stack">
                <div className="fields three">
                  <label className="field">
                    <span className="label">CRF (0..51)</span>
                    <input
                      type="number"
                      min={0}
                      max={51}
                      value={draft.crf}
                      onChange={e => updateDraft({ crf: e.currentTarget.value })}
                    />
                  </label>
                  <Select
                    label={tr('像素格式', 'Pixel Format')}
                    value={draft.pixFmt}
                    onChange={pixFmt => updateDraft({ pixFmt })}
                    options={['yuv420p', 'yuv444p']}
                  />
                  <Select
                    label={tr('实时预览', 'Live Preview')}
                    value={draft.preview}
                    onChange={preview => updateDraft({ preview })}
                    options={[
                      { value: 'on', label: tr('开启', 'On') },
                      { value: 'auto', label: tr('自动', 'Auto') },
                      { value: 'off', label: tr('关闭', 'Off') },
                    ]}
                  />
                </div>
              </div>
            </details>

            {/* 11. 超分放大 (tela 0.5.19+) */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('超分放大', 'Upscaler')}</span>
                  <span className="route-card-sub mono" title={upscalerSubtitle}>{upscalerSubtitle}</span>
                </div>
                <span className={`route-pill mono ${upscalerActive ? 'ok' : ''}`}>
                  {upscalerPill}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                <Select
                  label={tr('超分模型 (--upscaler)', 'Upscaler Model (--upscaler)')}
                  value={
                    upscaler.model === '' || upscaler.model === 'off' || (models?.upscalers ?? []).some(m => m.absPath === upscaler.model)
                      ? upscaler.model
                      : '__custom__'
                  }
                  onChange={v => {
                    if (v === '__custom__') return;
                    updateUpscaler({ model: v });
                  }}
                  options={[
                    { value: '', label: tr('未启用（默认不传）', 'Disabled (default)') },
                    { value: 'off', label: tr('显式关闭 (off)', 'Explicitly Off (off)') },
                    ...(models?.upscalers ?? []).map(m => ({
                      value: m.absPath,
                      label: shortLabel(m.fileName, m.displayName),
                    })),
                    ...((upscaler.model && upscaler.model !== 'off' && !(models?.upscalers ?? []).some(m => m.absPath === upscaler.model))
                      ? [{ value: '__custom__', label: `${tr('自定义：', 'Custom: ')}${upscaler.model}` }]
                      : []),
                  ]}
                />

                <label className="field">
                  <span className="label">{tr('或手填超分模型名称 / 路径', 'Or enter upscaler name / path')}</span>
                  <input
                    type="text"
                    className="mono"
                    placeholder={tr('如 seedvr2 / seedvr2-7b / relayvsr 或绝对路径', 'e.g. seedvr2 / seedvr2-7b / relayvsr or path')}
                    value={upscaler.model}
                    onChange={e => updateUpscaler({ model: e.currentTarget.value })}
                  />
                </label>

                <MediaSlot
                  label={tr('独立超分输入 (-i，可选)', 'Standalone Input (-i, optional)')}
                  hint={tr('对已有视频/图片直接超分时选择，无需提示词', 'Optional video/image for direct upscaling without prompt')}
                  kinds={['video', 'image']}
                  items={upscalerInput}
                  library={inputLibrary}
                  inputDir={inputDir}
                  onChange={items => setMedia('inputMedia', items)}
                  onRefreshLibrary={onRefreshLibrary}
                />

                {upscaler.model && upscaler.model !== 'off' && (
                  <>
                    <div className="fields three">
                      <label className="field">
                        <span className="label">{tr('倍率 (:x)', 'Scale (:x)')}</span>
                        <input
                          type="text"
                          className="mono"
                          placeholder="2"
                          value={upscaler.scale ?? ''}
                          onChange={e => updateUpscaler({ scale: e.currentTarget.value })}
                        />
                      </label>
                      <Select
                        label={tr('量化', 'Quant')}
                        value={upscaler.quant ?? 'auto'}
                        onChange={quant => updateUpscaler({ quant })}
                        options={[
                          { value: 'auto', label: tr('自动', 'Auto') },
                          { value: 'int8', label: 'int8' },
                          { value: 'bf16', label: 'bf16' },
                        ]}
                      />
                      <Select
                        label={tr('色彩校正', 'Color Fix')}
                        value={upscaler.colorFix ?? 'auto'}
                        onChange={colorFix => updateUpscaler({ colorFix })}
                        options={[
                          { value: 'auto', label: tr('自动', 'Auto') },
                          { value: 'lab', label: 'lab' },
                          { value: 'wavelet', label: 'wavelet' },
                          { value: 'adain', label: 'adain' },
                          { value: 'off', label: 'off' },
                        ]}
                      />
                    </div>

                    <div className="fields three">
                      <label className="field">
                        <span className="label">{tr('细节 (0..1)', 'Detail')}</span>
                        <input
                          type="text"
                          className="mono"
                          placeholder="0.5"
                          value={upscaler.detail ?? ''}
                          onChange={e => updateUpscaler({ detail: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('批帧 (4k+1)', 'Batch')}</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder="5 / 9"
                          value={upscaler.batch ?? ''}
                          onChange={e => updateUpscaler({ batch: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('帧重叠', 'Overlap')}</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder="1 / 2"
                          value={upscaler.overlap ?? ''}
                          onChange={e => updateUpscaler({ overlap: e.currentTarget.value })}
                        />
                      </label>
                    </div>

                    <div className="fields three">
                      <label className="field">
                        <span className="label">{tr('分块 (px)', 'Tile (px)')}</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder="512"
                          value={upscaler.tile ?? ''}
                          onChange={e => updateUpscaler({ tile: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('分块重叠', 'Tile Ovlp')}</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder="64"
                          value={upscaler.tileOverlap ?? ''}
                          onChange={e => updateUpscaler({ tileOverlap: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('噪声', 'Noise')}</span>
                        <input
                          type="text"
                          className="mono"
                          placeholder="0.0"
                          value={upscaler.noise ?? ''}
                          onChange={e => updateUpscaler({ noise: e.currentTarget.value })}
                        />
                      </label>
                    </div>

                    <div className="fields three">
                      <label className="field">
                        <span className="label">Interval</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder={tr('可选', 'Opt')}
                          value={upscaler.interval ?? ''}
                          onChange={e => updateUpscaler({ interval: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('种子', 'Seed')}</span>
                        <input
                          type="number"
                          className="mono"
                          placeholder={tr('可选', 'Opt')}
                          value={upscaler.seed ?? ''}
                          onChange={e => updateUpscaler({ seed: e.currentTarget.value })}
                        />
                      </label>
                      <label className="field">
                        <span className="label">{tr('专用 VAE', 'Upscaler VAE')}</span>
                        <input
                          type="text"
                          className="mono"
                          placeholder={tr('可选路径', 'Opt path')}
                          value={upscaler.vae ?? ''}
                          onChange={e => updateUpscaler({ vae: e.currentTarget.value })}
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            </details>

            {/* 12. 量化精度 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('量化精度', 'Quantization')}</span>
                  <span className="route-card-sub" title={quantSubtitle}>{quantSubtitle}</span>
                </div>
                <span className={`route-pill mono ${quantCustomList.length > 0 ? 'ok' : ''}`}>
                  {quantPill}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                <p className="dim" style={{ fontSize: 11 }}>
                  {tr('提示：其余保持 auto 将自动启用当前 GPU 最优算子。', 'Tip: Keeping other parts on auto selects optimal kernels for your GPU.')}
                </p>
                <Select
                  label={tr('DiT 量化 (dit=)', 'DiT Quant (dit=)')}
                  value={acceleration.quant.dit ?? 'auto'}
                  onChange={dit => updateQuant({ dit })}
                  options={[
                    { value: 'auto', label: tr('自动 (随底模匹配)', 'Auto (match checkpoint)') },
                    { value: 'int8', label: tr('int8（40系 int8_convrot 推荐）', 'int8 (INT8 ConvRot)') },
                    { value: 'w4a8', label: tr('w4a8（INT4 权重量化）', 'w4a8 (INT4 weights)') },
                    { value: 'w4a4', label: tr('w4a4（Ada sm_89 极速）', 'w4a4 (Ada sm_89 fast)') },
                    { value: 'bf16', label: tr('bf16（全精度）', 'bf16 (full precision)') },
                    { value: 'nvfp4', label: tr('nvfp4（RTX 50 系 Blackwell）', 'nvfp4 (RTX 50 Blackwell)') },
                    { value: 'nvfp4a8', label: tr('nvfp4a8（RTX 50 系 Blackwell）', 'nvfp4a8 (RTX 50 Blackwell)') },
                  ]}
                />
                <div className="fields two">
                  <Select
                    label="Attention (attn=)"
                    value={acceleration.quant.attn ?? 'auto'}
                    onChange={attn => updateQuant({ attn })}
                    options={['auto', 'fp8', 'int8', 'fp4']}
                  />
                  <Select
                    label="Text Encoder (text=)"
                    value={acceleration.quant.text ?? 'auto'}
                    onChange={text => updateQuant({ text })}
                    options={['auto', 'int8', 'int4', 'w4a8', 'nvfp4', 'nvfp4a8']}
                  />
                </div>
                <div className="fields two">
                  <Select
                    label="Dense Attn (attn-dense=)"
                    value={acceleration.quant.attnDense ?? 'auto'}
                    onChange={attnDense => updateQuant({ attnDense })}
                    options={['auto', 'f16', 'fp8', 'int8', 'fp4']}
                  />
                  <Select
                    label="Sparse Attn (attn-sparse=)"
                    value={acceleration.quant.attnSparse ?? 'auto'}
                    onChange={attnSparse => updateQuant({ attnSparse })}
                    options={['auto', 'fp8', 'int8', 'fp4']}
                  />
                </div>
                <div className="fields two">
                  <Select
                    label="Video VAE Enc"
                    value={acceleration.quant.vaeVideoEnc ?? 'auto'}
                    onChange={vaeVideoEnc => updateQuant({ vaeVideoEnc })}
                    options={['auto', 'int8', 'fp16']}
                  />
                  <Select
                    label="Video VAE Dec"
                    value={acceleration.quant.vaeVideoDec ?? 'auto'}
                    onChange={vaeVideoDec => updateQuant({ vaeVideoDec })}
                    options={['auto', 'int8', 'int8:bf16', 'int4']}
                  />
                </div>
                <Select
                  label={tr('SwiGLU 激活量化 (--swiglu-quant)', 'SwiGLU Quant (--swiglu-quant)')}
                  value={acceleration.swigluQuant ?? 'auto'}
                  onChange={swigluQuant => onAccelerationChange({ swigluQuant })}
                  options={[
                    { value: 'auto', label: tr('引擎默认', 'Engine Default') },
                    { value: 'on', label: 'on' },
                    { value: 'off', label: 'off' },
                  ]}
                />
              </div>
            </details>

            {/* 12. 显存与加速 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('显存与加速', 'VRAM & Acceleration')}</span>
                  <span className="route-card-sub" title={vramAccelSubtitle}>{vramAccelSubtitle}</span>
                </div>
                <span className={`route-pill mono ${acceleration.spark === 'on' ? 'ok' : ''}`}>
                  {acceleration.spark === 'on' ? 'SPARK ON' : 'DENSE'}
                </span>
              </summary>
              <div className="route-card-body stack">
                <div className="fields two">
                  <Select
                    label={tr('显存预算', 'VRAM Budget')}
                    value={acceleration.vramBudget}
                    onChange={vramBudget => onAccelerationChange({ vramBudget })}
                    options={vramOptionsLocalized}
                  />
                  <label className="field">
                    <span className="label">{tr('内存预算', 'RAM Budget')}</span>
                    <input
                      type="text"
                      placeholder="auto / 64gb"
                      value={acceleration.ramBudget}
                      onChange={e => onAccelerationChange({ ramBudget: e.currentTarget.value })}
                    />
                  </label>
                </div>

                <div className="fields three">
                  <Select
                    label={tr('Spark 稀疏', 'SPARK Sparse')}
                    value={acceleration.spark}
                    onChange={spark => onAccelerationChange({ spark })}
                    options={[
                      { value: 'on', label: tr('开启 (推荐)', 'On (Rec.)') },
                      { value: 'off', label: tr('关闭 (稠密)', 'Off (Dense)') },
                      { value: 'auto', label: tr('引擎默认', 'Auto') },
                    ]}
                  />
                  <Select
                    label={tr('步间缓存', 'Step Cache')}
                    value={acceleration.stepCache}
                    onChange={stepCache => onAccelerationChange({ stepCache })}
                    options={[
                      { value: 'auto', label: tr('默认', 'Auto') },
                      { value: 'off', label: tr('关闭', 'Off') },
                      { value: 'reuse', label: 'reuse' },
                      { value: 'tea', label: 'tea' },
                      { value: 'taylor', label: 'taylor' },
                    ]}
                  />
                  <Select
                    label="CUDA Graph"
                    value={acceleration.cudaGraph}
                    onChange={cudaGraph => onAccelerationChange({ cudaGraph })}
                    options={[
                      { value: 'auto', label: tr('自动', 'Auto') },
                      { value: 'on', label: tr('开启', 'On') },
                      { value: 'off', label: tr('关闭', 'Off') },
                    ]}
                  />
                </div>

                <div className="fields three">
                  <label className="field">
                    <span className="label">{tr('GPU 限额', 'GPU Limit')}</span>
                    <input
                      type="text"
                      placeholder="auto / 80%"
                      value={acceleration.gpuLimit}
                      onChange={e => onAccelerationChange({ gpuLimit: e.currentTarget.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">QKV Chunk</span>
                    <input
                      type="text"
                      placeholder="auto / off"
                      value={acceleration.qkvChunk}
                      onChange={e => onAccelerationChange({ qkvChunk: e.currentTarget.value })}
                    />
                  </label>
                  <Select
                    label={tr('预载编解码', 'Preload Codecs')}
                    value={acceleration.preloadCodecs}
                    onChange={preloadCodecs => onAccelerationChange({ preloadCodecs })}
                    options={[
                      { value: 'auto', label: tr('默认', 'Auto') },
                      { value: 'on', label: tr('开启', 'On') },
                      { value: 'off', label: tr('关闭', 'Off') },
                    ]}
                  />
                </div>

                <div className="fields two">
                  <label className="field">
                    <span className="label">{tr('Spill 目录', 'Spill Dir')}</span>
                    <input
                      type="text"
                      placeholder={tr('留空禁用磁盘交换', 'Empty = disable disk spill')}
                      value={acceleration.spillDir}
                      onChange={e => onAccelerationChange({ spillDir: e.currentTarget.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">{tr('Hessians 采集', 'Capture Hessians')}</span>
                    <input
                      type="text"
                      placeholder={tr('日常留空', 'Optional dir')}
                      value={acceleration.captureHessians}
                      onChange={e => onAccelerationChange({ captureHessians: e.currentTarget.value })}
                    />
                  </label>
                </div>
              </div>
            </details>

            {/* 13. 自定义命名 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('自定义命名', 'Output Naming')}</span>
                  <span className="route-card-sub mono" title={`output/${namingPreviewRel}`}>{namingSubtitle}</span>
                </div>
                <span className={`route-pill ${namingIsCustomActive ? 'ok' : ''}`}>
                  {draft.namingMode === 'custom' ? tr('自定义', 'Custom') : tr('默认', 'Default')}
                </span>
              </summary>
              <div className="route-card-body stack-sm">
                <Select
                  label={tr('命名规则', 'Naming Rule')}
                  value={draft.namingMode}
                  onChange={namingMode => updateDraft({ namingMode })}
                  options={[
                    { value: 'default', label: tr('默认（按模式英文名分目录 + 日期序号）', 'Default (Mode subfolder + date sequence)') },
                    { value: 'custom', label: tr('自定义（自由指定目录与文件名前缀）', 'Custom (Custom folder & filename prefix)') },
                  ]}
                />
                {draft.namingMode === 'custom' && (
                  <div className="fields two">
                    <label className="field">
                      <span className="label">{tr('自定义文件夹', 'Custom Folder')}</span>
                      <input
                        type="text"
                        placeholder={tr('留空按模式，如 1211项目', 'Empty = mode folder, e.g. proj_a')}
                        value={draft.customFolder}
                        onChange={e => updateDraft({ customFolder: e.currentTarget.value })}
                      />
                    </label>
                    <label className="field">
                      <span className="label">{tr('自定义名字', 'Custom Name')}</span>
                      <input
                        type="text"
                        placeholder={tr('留空按总规则，如 第三场', 'Empty = default name, e.g. scene3')}
                        value={draft.customName}
                        onChange={e => updateDraft({ customName: e.currentTarget.value })}
                      />
                    </label>
                  </div>
                )}
                <div className="dim mono" style={{ fontSize: 10.5, wordBreak: 'break-all' }}>
                  {tr(`输出路径：output/${namingPreviewRel}（重跑自动顺延下一序号）`, `Output: output/${namingPreviewRel} (auto-increments on re-run)`)}
                </div>
              </div>
            </details>

            {/* 14. 参考编码 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('参考编码', 'Reference Encoding')}</span>
                  <span className="route-card-sub" title={refAdvSubtitle}>{refAdvSubtitle}</span>
                </div>
                <span className={`route-pill ${refAdvActiveCount > 0 ? 'ok' : ''}`}>
                  {refAdvActiveCount > 0 ? tr(`${refAdvActiveCount} 项已改`, `${refAdvActiveCount} set`) : tr('默认', 'Default')}
                </span>
              </summary>
              <div className="route-card-body stack">
                <div className="fields two">
                  <label className="field">
                    <span className="label">Ref Tokens</span>
                    <input
                      type="text"
                      placeholder="full / codec / pcrg"
                      value={draft.refTokens}
                      onChange={e => updateDraft({ refTokens: e.currentTarget.value })}
                    />
                  </label>
                  <Select
                    label="Ref VLM Drop"
                    value={draft.refVlmDrop}
                    onChange={refVlmDrop => updateDraft({ refVlmDrop })}
                    options={[
                      { value: 'auto', label: tr('默认', 'Auto') },
                      { value: 'on', label: 'on' },
                      { value: 'off', label: 'off' },
                    ]}
                  />
                </div>
                <label className="field">
                  <span className="label">Ref Cache</span>
                  <input
                    type="text"
                    placeholder="auto / off / dna / dna:0,3"
                    value={draft.refCache}
                    onChange={e => updateDraft({ refCache: e.currentTarget.value })}
                  />
                </label>
                <MediaSlot
                  label={tr('参考遮罩', 'Reference Mask')}
                  hint={tr('可选 · 仅开启 Ref Tokens 剪枝加速时用于保护主体（非局部重绘遮罩）', 'Optional · foreground keep-mask for Ref Tokens pruning (not for Inpaint)')}
                  kinds={['image']}
                  items={refMask}
                  library={inputLibrary}
                  inputDir={inputDir}
                  onChange={items => setMedia('refMask', items)}
                  onRefreshLibrary={onRefreshLibrary}
                />
              </div>
            </details>

            {/* 16. 扩展参数 */}
            <details className="route-card">
              <summary>
                <div className="route-card-text">
                  <span className="route-card-title">{tr('扩展参数', 'Extra CLI Flags')}</span>
                  <span className="route-card-sub" title={extraArgsSubtitle}>{extraArgsSubtitle}</span>
                </div>
                <span className={`route-pill mono ${extraArgsTrim ? 'ok' : ''}`}>
                  {extraArgsTrim ? tr('已填', 'Set') : tr('留空', 'Empty')}
                </span>
              </summary>
              <div className="route-card-body stack">
                <label className="field">
                  <span className="label">{tr('透传原生 CLI 参数', 'Pass-Through Native CLI Flags')}</span>
                  <input
                    type="text"
                    className="mono"
                    placeholder={tr('如 --sheet-megapixels 1.5', 'e.g. --sheet-megapixels 1.5')}
                    value={draft.extraArgs}
                    onChange={e => updateDraft({ extraArgs: e.currentTarget.value })}
                  />
                </label>
                <p className="dim" style={{ fontSize: 11, margin: 0 }}>
                  {tr(
                    '会直接追加到 tela render 命令末尾，方便调用新版引擎新增或冷门参数。',
                    'Appended verbatim to the tela render command for upstream or experimental flags.',
                  )}
                </p>
              </div>
            </details>

            {/* 17. 构建 RefMod (弹出窗口) */}
            <button
              type="button"
              className="route-card route-action-card"
              onClick={onOpenRefMod}
            >
              <div className="route-card-text">
                <span className="route-card-title">{tr('构建 RefMod', 'Build RefMod')}</span>
                <span className="route-card-sub">
                  {tr('点击弹出构建窗口 · 预编码潜空间参考模块', 'Open builder modal · pre-encode latent ref module')}
                </span>
              </div>
              <span className="route-pill mono">refmod ↗</span>
            </button>

            {/* 18. 量化工具 (弹出窗口) */}
            <button
              type="button"
              className="route-card route-action-card"
              onClick={onOpenQuantize}
            >
              <div className="route-card-text">
                <span className="route-card-title">{tr('量化工具', 'Quantizer')}</span>
                <span className="route-card-sub">
                  {tr('点击弹出量化窗口 · 转换为 int4 / nvfp4 权重', 'Open quantizer modal · convert to int4 / nvfp4')}
                </span>
              </div>
              <span className="route-pill mono">quantize ↗</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
