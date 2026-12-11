import { useState, type FormEvent, type MouseEvent } from 'react';
import {
  ArrowDown,
  BookOpen,
  Check,
  Clapperboard,
  ClipboardPaste,
  Copy,
  Eraser,
  Languages,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Undo2,
  Wand2,
} from 'lucide-react';
import {
  api,
  errorMessage,
  type ExpandPromptMediaItem,
  type InputMediaItem,
  type PromptableMode,
  type RefImageSizeMode,
  type RenderMode,
  type RenderRequest,
  type SamplerName,
  type StudioConfig,
  type UpscalerOptions,
} from '../api/client';
import { useI18n } from '../i18n';
import { framesToSeconds, type Aspect } from '../lib/math';
import { Select } from './Controls';
import { MediaSlot, type SelectedMedia } from './MediaPicker';
import { StoryboardEditor, type StoryboardDraft } from './StoryboardEditor';

export type MediaSlotKey = 'inputMedia' | 'first' | 'last' | 'refs' | 'imageRefs' | 'audio' | 'canvas' | 'mask' | 'refMask' | 'requestFile';
export type MediaMap = Partial<Record<MediaSlotKey, SelectedMedia[]>>;

export interface CompositionDraft {
  mode: RenderMode;
  userPrompt: string;
  prompt: string;
  negativePrompt: string;
  aspect: Aspect;
  mp: string;
  customWidth: number;
  customHeight: number;
  frames: number;
  sampler: SamplerName;
  steps: string;
  knots: string;
  cfg: string;
  shift: string;
  seed: string;
  audioMode: 'generate' | 'forced' | 'none' | 'custom';
  audioStart: string;
  audioEnd: string;
  platoKey: string;
  upscaler: UpscalerOptions;
  // Inpaint / FaceFix
  maskInvert: boolean;
  maskGrow: string;
  maskFeather: string;
  denoise: string;
  diffDiffusion: 'auto' | 'on' | 'off';
  facefix: boolean;
  // Remake
  remake: 'auto' | 'on' | 'off';
  pins: string;
  keyframeUntil: string;
  // Ref advanced
  refTokens: string;
  refImageSizeMode: RefImageSizeMode;
  refVlmDrop: 'auto' | 'on' | 'off';
  refCache: string;
  // Encoding, naming & extra
  crf: string;
  pixFmt: 'yuv420p' | 'yuv444p';
  preview: 'on' | 'auto' | 'off';
  namingMode: 'default' | 'custom';
  customFolder: string;
  customName: string;
  extraArgs: string;
  storyboard: StoryboardDraft;
}

function PromptHoverActions({
  value,
  onChange,
  stopDetailsToggle,
}: {
  value: string;
  onChange: (next: string) => void;
  stopDetailsToggle?: boolean;
}) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);

  function guard(e: MouseEvent) {
    if (stopDetailsToggle) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  async function handleCopy(e: MouseEvent) {
    guard(e);
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handlePaste(e: MouseEvent) {
    guard(e);
    try {
      const text = await navigator.clipboard.readText();
      if (text !== undefined) onChange(text);
    } catch {
      // ignore clipboard permission errors
    }
  }

  function handleClear(e: MouseEvent) {
    guard(e);
    onChange('');
  }

  return (
    <span className="prompt-hover-actions" onClick={stopDetailsToggle ? guard : undefined}>
      <button
        type="button"
        className="prompt-hover-btn"
        title={tr('复制内容', 'Copy')}
        disabled={!value}
        onClick={e => void handleCopy(e)}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
      </button>
      <button
        type="button"
        className="prompt-hover-btn"
        title={tr('从剪贴板粘贴', 'Paste from clipboard')}
        onClick={e => void handlePaste(e)}
      >
        <ClipboardPaste />
        {tr('粘贴', 'Paste')}
      </button>
      <button
        type="button"
        className="prompt-hover-btn"
        title={tr('清空内容', 'Clear')}
        disabled={!value}
        onClick={handleClear}
      >
        <Eraser />
        {tr('清除', 'Clear')}
      </button>
    </span>
  );
}

function PromptTranslateDock({
  value,
  onChange,
  onOpenApiSettings,
}: {
  value: string;
  onChange: (next: string) => void;
  onOpenApiSettings: () => void;
}) {
  const { tr } = useI18n();
  const [translating, setTranslating] = useState(false);
  const [undoText, setUndoText] = useState<string | null>(null);
  const [status, setStatus] = useState<{ text: string; err?: boolean; needConfig?: boolean } | null>(null);

  async function handleTranslate() {
    if (translating || !value.trim()) return;
    setTranslating(true);
    setStatus(null);
    const before = value;
    try {
      const res = await api.translatePrompt(before, 'auto');
      setUndoText(before);
      onChange(res.translated);
      setStatus({
        text: res.to === 'en' ? tr('已中→英', 'ZH→EN') : tr('已英→中', 'EN→ZH'),
      });
      window.setTimeout(() => setStatus(prev => (prev?.err ? prev : null)), 2600);
    } catch (error) {
      const msg = errorMessage(error, tr('翻译失败', 'Translation failed'));
      const needConfig = /App ID|Secret Key|百度翻译|未授权|52003|54001/i.test(msg);
      setStatus({ text: msg, err: true, needConfig });
    } finally {
      setTranslating(false);
    }
  }

  return (
    <div
      className={`prompt-translate-dock ${translating ? 'busy' : ''} ${status?.err ? 'has-err' : ''}`}
    >
      {status && (
        <span
          className={status.err ? 'prompt-trans-msg err' : 'prompt-trans-msg ok'}
          title={status.text}
        >
          {status.text}
        </span>
      )}
      {status?.needConfig && (
        <button
          type="button"
          className="prompt-hover-btn"
          style={{ color: 'var(--accent-primary)', borderColor: 'var(--accent-primary)' }}
          onClick={onOpenApiSettings}
        >
          {tr('配置 API', 'Setup')}
        </button>
      )}
      {undoText !== null && !translating && (
        <button
          type="button"
          className="prompt-hover-btn"
          title={tr('撤回翻译，恢复翻译前原文', 'Undo translation and restore original text')}
          onClick={() => {
            onChange(undoText);
            setUndoText(null);
            setStatus(null);
          }}
        >
          <Undo2 />
          {tr('撤回', 'Undo')}
        </button>
      )}
      <button
        type="button"
        className="prompt-translate-btn"
        disabled={translating || !value.trim()}
        title={tr(
          '百度翻译一键中英互译（自动识别中→英 / 英→中，并保留 <Picture N> / <Subject N> 标签）',
          'One-click Baidu Translate (auto ZH⇄EN, preserves <Picture N> / <Subject N> tags)',
        )}
        onClick={() => void handleTranslate()}
      >
        <Languages />
        {translating ? tr('翻译中…', 'Translating…') : tr('中⇄英', 'ZH⇄EN')}
      </button>
    </div>
  );
}

export function Composition({
  draft,
  update,
  request,
  config,
  media,
  setMedia,
  inputLibrary,
  onRefreshLibrary,
  onOpenApiSettings,
  onOpenPromptRule,
  activePromptName,
  active,
  busy,
  error,
  onReset,
  onRender,
  onCancel,
}: {
  draft: CompositionDraft;
  update: (patch: Partial<CompositionDraft>) => void;
  request: RenderRequest;
  config?: StudioConfig;
  media: MediaMap;
  setMedia: (key: MediaSlotKey, items: SelectedMedia[]) => void;
  inputLibrary: InputMediaItem[];
  onRefreshLibrary: () => void;
  onOpenApiSettings: () => void;
  onOpenPromptRule: () => void;
  activePromptName?: string;
  active: boolean;
  busy: boolean;
  error: string;
  onReset: () => void;
  onRender: () => void;
  onCancel: () => void;
}) {
  const { tr } = useI18n();
  const [expanding, setExpanding] = useState(false);
  const [expandStatus, setExpandStatus] = useState<{ text: string; err?: boolean; needApiConfig?: boolean; needRuleConfig?: boolean } | null>(null);

  const activeRefs = draft.mode === 'H3-Image' ? (media.imageRefs ?? []) : (media.refs ?? []);
  const lockedPromptLayout =
    draft.mode === 'T2VA' ||
    draft.mode === 'FL2VA' ||
    draft.mode === 'Ref2VA' ||
    draft.mode === 'H3-Image' ||
    draft.mode === 'Remake';

  function insertRefTag(tag: string) {
    const sep = draft.userPrompt && !draft.userPrompt.endsWith(' ') ? ' ' : '';
    update({ userPrompt: `${draft.userPrompt}${sep}${tag} ` });
  }

  function collectOrderedMediaForLlm(): ExpandPromptMediaItem[] {
    const out: ExpandPromptMediaItem[] = [];
    if (draft.mode === 'FL2VA') {
      const f = media.first?.[0];
      const l = media.last?.[0];
      if (f && (f.kind === 'image' || f.kind === 'video' || f.kind === 'audio')) {
        out.push({ absPath: f.absPath, fileName: f.fileName, kind: f.kind, role: 'First Frame' });
      }
      if (l && (l.kind === 'image' || l.kind === 'video' || l.kind === 'audio')) {
        out.push({ absPath: l.absPath, fileName: l.fileName, kind: l.kind, role: 'Last Frame' });
      }
      return out;
    }
    if (draft.mode === 'Inpaint') {
      const c = media.canvas?.[0];
      const m = media.mask?.[0];
      if (c && (c.kind === 'image' || c.kind === 'video' || c.kind === 'audio')) {
        out.push({ absPath: c.absPath, fileName: c.fileName, kind: c.kind, role: 'Canvas' });
      }
      if (m && (m.kind === 'image' || m.kind === 'video' || m.kind === 'audio')) {
        out.push({ absPath: m.absPath, fileName: m.fileName, kind: m.kind, role: 'Mask' });
      }
      return out;
    }
    const list = draft.mode === 'H3-Image' ? (media.imageRefs ?? []) : (media.refs ?? []);
    list.forEach((item, idx) => {
      if (item.kind !== 'image' && item.kind !== 'video' && item.kind !== 'audio') return;
      const role = `<${item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Audio' : 'Picture'} ${idx + 1}>`;
      out.push({ absPath: item.trimmedAbsPath || item.absPath, fileName: item.fileName, kind: item.kind, role });
    });
    return out;
  }

  async function handleExpandPrompt() {
    if (expanding || draft.mode === 'Request') return;
    const orderedMedia = collectOrderedMediaForLlm();
    if (!draft.userPrompt.trim() && orderedMedia.length === 0) {
      setExpandStatus({
        text: tr('请先在上方输入提示词想法，或添加参考素材后再扩写', 'Enter a prompt idea or attach reference media first'),
        err: true,
      });
      return;
    }
    setExpanding(true);
    setExpandStatus(null);
    try {
      const res = await api.expandPrompt({
        mode: draft.mode as PromptableMode,
        userPrompt: draft.userPrompt,
        aspect: draft.aspect,
        width: request.width ?? 1312,
        height: request.height ?? 736,
        frames: request.frames,
        durationSec: framesToSeconds(request.frames),
        audioMode: draft.audioMode,
        media: orderedMedia,
      });
      update({ prompt: res.expandedPrompt });
      setExpandStatus({
        text: tr(
          `已由 ${res.model} 扩写完成（${res.visionCount > 0 ? `已传 ${res.visionCount} 帧视觉参考` : '纯文本上下文'}）`,
          `Expanded via ${res.model} (${res.visionCount > 0 ? `${res.visionCount} visual frames sent` : 'text context'})`,
        ),
      });
      window.setTimeout(() => setExpandStatus(null), 5000);
    } catch (err) {
      const msg = errorMessage(err, tr('提示词扩写失败', 'Prompt expansion failed'));
      const needRuleConfig = /prompt\/|系统提示词|扩写规则/i.test(msg);
      const needApiConfig = !needRuleConfig && /API Key|供应商|Base URL|模型名称/i.test(msg);
      setExpandStatus({ text: msg, err: true, needApiConfig, needRuleConfig });
    } finally {
      setExpanding(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!active && !busy) onRender();
  }

  return (
    <main className="panel-col" aria-label={tr('创作区', 'Composer')}>
      <div className="panel-head">
        <h2><Clapperboard /> {tr('创作区', 'Composer')}</h2>
        <button type="button" className="small" onClick={onReset} title={tr('重置全部参数', 'Reset all parameters')}>
          <RotateCcw /> {tr('重置参数', 'Reset')}
        </button>
      </div>

      <form className={`panel-scroll composer-scroll ${lockedPromptLayout ? 'locked' : ''}`} id="render-form" onSubmit={handleSubmit}>
        {/* Mode-Specific Media Inputs & Prompts */}
        <section className={`panel-section composer-main ${lockedPromptLayout ? 'locked' : ''}`} style={{ borderBottom: 0 }}>
          {draft.mode === 'FL2VA' && (
            <div className="stack-sm">
              <MediaSlot
                label={tr('首帧', 'First Frame')}
                accentTitle
                hint={tr('必填 · 图片', 'Required · Image')}
                kinds={['image']}
                items={media.first ?? []}
                library={inputLibrary}
                inputDir={config?.inputDir}
                onChange={items => setMedia('first', items)}
                onRefreshLibrary={onRefreshLibrary}
              />
              <MediaSlot
                label={tr('尾帧', 'Last Frame')}
                accentTitle
                hint={tr('可选 · 图片', 'Optional · Image')}
                kinds={['image']}
                items={media.last ?? []}
                library={inputLibrary}
                inputDir={config?.inputDir}
                onChange={items => setMedia('last', items)}
                onRefreshLibrary={onRefreshLibrary}
              />
            </div>
          )}

          {(draft.mode === 'Ref2VA' || draft.mode === 'Remake' || draft.mode === 'Storyboard') && (
            <MediaSlot
              label={tr('参考素材', 'Reference Media')}
              accentTitle
              hint={tr('支持多图 / 视频 / 音频', 'Images / Video / Audio')}
              kinds={['image', 'video', 'audio']}
              multiple
              showRefOptions
              refSizeContext={{
                refImageSizeMode: draft.refImageSizeMode,
                onRefImageSizeModeChange: refImageSizeMode => update({ refImageSizeMode }),
                outputWidth: request.width ?? 1312,
                outputHeight: request.height ?? 736,
                renderMode: draft.mode,
              }}
              items={media.refs ?? []}
              library={inputLibrary}
              inputDir={config?.inputDir}
              onChange={items => setMedia('refs', items)}
              onRefreshLibrary={onRefreshLibrary}
            />
          )}

          {draft.mode === 'H3-Image' && (
            <MediaSlot
              label={tr('图像编辑参考图', 'Reference Images')}
              accentTitle
              hint={tr('可选 · 支持多图参考', 'Optional · Multi-image')}
              kinds={['image']}
              multiple
              showRefOptions
              refSizeContext={{
                refImageSizeMode: draft.refImageSizeMode,
                onRefImageSizeModeChange: refImageSizeMode => update({ refImageSizeMode }),
                outputWidth: request.width ?? 1024,
                outputHeight: request.height ?? 1024,
                renderMode: draft.mode,
              }}
              items={media.imageRefs ?? []}
              library={inputLibrary}
              inputDir={config?.inputDir}
              onChange={items => setMedia('imageRefs', items)}
              onRefreshLibrary={onRefreshLibrary}
            />
          )}

          {draft.mode === 'Inpaint' && (
            <div className="stack">
              <div className="stack-sm">
                <MediaSlot
                  label={tr('原画布', 'Source Canvas')}
                  accentTitle
                  hint={tr('必填 · 视频 / 图片 / 潜空间 (.safetensors)', 'Required · Video / Image / Latent (.safetensors)')}
                  kinds={['video', 'image', 'safetensors']}
                  items={media.canvas ?? []}
                  library={inputLibrary}
                  inputDir={config?.inputDir}
                  onChange={items => setMedia('canvas', items)}
                  onRefreshLibrary={onRefreshLibrary}
                />
                <MediaSlot
                  label={tr('重绘遮罩', 'Inpaint Mask')}
                  accentTitle
                  hint={tr('白=重绘 / 黑=保留 / 灰=柔和过渡', 'White=Edit / Black=Keep / Gray=Blend')}
                  kinds={['image', 'video']}
                  items={media.mask ?? []}
                  library={inputLibrary}
                  inputDir={config?.inputDir}
                  onChange={items => setMedia('mask', items)}
                  onRefreshLibrary={onRefreshLibrary}
                />
              </div>

              <div className="fields two">
                <label className="field">
                  <span className="label">{tr('重绘强度 (--denoise)', 'Denoise Strength')}</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    placeholder={tr('默认 1.0', 'Default 1.0')}
                    value={draft.denoise}
                    onChange={e => update({ denoise: e.currentTarget.value })}
                  />
                </label>
                <Select
                  label={tr('差分扩散 (--diff-diffusion)', 'Differential Diffusion')}
                  value={draft.diffDiffusion}
                  onChange={diffDiffusion => update({ diffDiffusion })}
                  options={[
                    { value: 'auto', label: 'auto' },
                    { value: 'on', label: 'on' },
                    { value: 'off', label: 'off' },
                  ]}
                />
                <label className="field">
                  <span className="label">{tr('遮罩扩张 (grow px)', 'Mask Grow (px)')}</span>
                  <input
                    type="number"
                    step={1}
                    placeholder="0"
                    value={draft.maskGrow}
                    onChange={e => update({ maskGrow: e.currentTarget.value })}
                  />
                </label>
                <label className="field">
                  <span className="label">{tr('遮罩羽化 (feather px)', 'Mask Feather (px)')}</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    placeholder="0"
                    value={draft.maskFeather}
                    onChange={e => update({ maskFeather: e.currentTarget.value })}
                  />
                </label>
              </div>

              <div className="row" style={{ gap: 18 }}>
                <label className="row" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={draft.maskInvert}
                    onChange={e => update({ maskInvert: e.currentTarget.checked })}
                  />
                  <span>{tr('反转遮罩 (:invert)', 'Invert Mask')}</span>
                </label>
                <label className="row" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={draft.facefix}
                    onChange={e => update({ facefix: e.currentTarget.checked })}
                  />
                  <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>
                    <Sparkles style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                    {tr('启用 FaceFix 高清局部修脸', 'Enable FaceFix Crop-and-Paste')}
                  </span>
                </label>
              </div>
            </div>
          )}

          {draft.mode === 'Remake' && (
            <div className="fields three">
              <Select
                label={tr('Remake 开关', 'Remake Mode')}
                value={draft.remake}
                onChange={remake => update({ remake })}
                options={[
                  { value: 'on', label: tr('开启 (on)', 'On') },
                  { value: 'off', label: tr('关闭 (off)', 'Off') },
                  { value: 'auto', label: tr('自动', 'Auto') },
                ]}
              />
              <label className="field">
                <span className="label">{tr('关键帧钉住 (--pins)', 'Keyframe Pins')}</span>
                <input
                  type="text"
                  placeholder={tr('例如 none,0 或 12,190', 'e.g. none,0 or 12,190')}
                  value={draft.pins}
                  onChange={e => update({ pins: e.currentTarget.value })}
                />
              </label>
              <label className="field">
                <span className="label">Keyframe Until (0..1)</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  placeholder={tr('例如 0.9', 'e.g. 0.9')}
                  value={draft.keyframeUntil}
                  onChange={e => update({ keyframeUntil: e.currentTarget.value })}
                />
              </label>
            </div>
          )}

          {draft.mode === 'Storyboard' && (
            <StoryboardEditor
              value={draft.storyboard}
              onChange={storyboard => update({ storyboard })}
            />
          )}

          {draft.mode === 'Request' && (
            <MediaSlot
              label={tr('DiT Request 文件', 'DiT Request File')}
              accentTitle
              hint={tr('必填 · .safetensors 潜空间请求文件', 'Required · .safetensors latent request')}
              kinds={['safetensors']}
              items={media.requestFile ?? []}
              library={inputLibrary}
              inputDir={config?.inputDir}
              onChange={items => setMedia('requestFile', items)}
              onRefreshLibrary={onRefreshLibrary}
            />
          )}

          {/* Prompts */}
          {draft.mode !== 'Request' && (
            <>
              {/* Box 1: User Prompt Idea + Quick Ref Tags + Direct Copy + Prompt Rule + Vision LLM Expand */}
              <div className="field prompt-box user-prompt-box">
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 4 }}>
                  <div className="row" style={{ flexWrap: 'nowrap', gap: 5, minWidth: 0, maxWidth: '100%' }}>
                    <span className="tip-wrap" style={{ flex: 'none' }}>
                      <span className="section-accent-title">
                        {tr('用户提示词', 'Prompt Idea')}
                      </span>
                      <span className="tip-bubble below" style={{ width: 350 }}>
                        {tr(
                          '说明：此处填写你的原始想法或简短描述。若不点击「提示词扩写」（且下方留空），生成时将直接把此处内容与素材、参数一并传给引擎；也可点右上角「不扩写」直接同步到下方框。若点击「提示词扩写」，AI 扩写结果会填入下方「最终正向提示词」并由下方框传给引擎。',
                          'Note: Enter your raw idea or brief shot notes here. If you skip AI expansion (and leave Final Positive Prompt blank), this text is sent directly to the engine with your media & settings — or click "Use As-Is" to copy it below. Clicking "Expand Prompt" writes the AI result into Final Positive Prompt for rendering.',
                        )}
                      </span>
                    </span>
                    {activeRefs.length > 0 && (
                      <div className="ref-tags-strip">
                        <span className="dim" style={{ fontSize: 11, flex: 'none' }}>{tr('快捷插入引用：', 'Insert tag:')}</span>
                        {activeRefs.map((r, i) => {
                          const tag = `<${r.kind === 'video' ? 'Video' : r.kind === 'audio' ? 'Audio' : 'Picture'} ${i + 1}>`;
                          return (
                            <button
                              key={i}
                              type="button"
                              className="small mono"
                              style={{ minHeight: 20, height: 20, padding: '0 5px', fontSize: 10.5, flex: 'none' }}
                              title={tr(`点击插入 ${tag} 到用户提示词`, `Insert ${tag} into Prompt Idea`)}
                              onClick={() => insertRefTag(tag)}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="row" style={{ gap: 4, marginLeft: 'auto', flexWrap: 'nowrap' }}>
                    <PromptHoverActions
                      value={draft.userPrompt}
                      onChange={userPrompt => update({ userPrompt })}
                    />
                    <button
                      type="button"
                      className="prompt-direct-btn"
                      disabled={!draft.userPrompt.trim()}
                      title={tr(
                        '不经 AI 扩写，直接将用户提示词同步到下方「最终正向提示词」框',
                        'Copy Prompt Idea directly into Final Positive Prompt without AI expansion',
                      )}
                      onClick={() => update({ prompt: draft.userPrompt })}
                    >
                      <ArrowDown />
                      {tr('不扩写', 'Use As-Is')}
                    </button>
                    <button
                      type="button"
                      className={`prompt-rule-btn ${activePromptName ? 'has-rule' : ''}`}
                      title={
                        activePromptName
                          ? tr(
                              `当前扩写规则：${activePromptName}（点击切换 prompt/ 目录内的系统提示词）`,
                              `Active rule: ${activePromptName} (click to switch system prompt in prompt/)`,
                            )
                          : tr(
                              '尚未选择扩写规则，点击从 prompt/ 目录选择一份系统提示词',
                              'No rule selected yet — click to pick a system prompt from prompt/',
                            )
                      }
                      onClick={onOpenPromptRule}
                    >
                      <BookOpen />
                      {tr('选择扩写规则', 'Prompt Rule')}
                    </button>
                    <button
                      type="button"
                      className="prompt-expand-btn"
                      disabled={expanding}
                      title={
                        activePromptName
                          ? tr(
                              `当前扩写规则：${activePromptName}（将画幅、时长、按序参考素材与想法发给视觉大模型扩写）`,
                              `Active rule: ${activePromptName} (sends aspect, duration, ordered references & idea to Vision LLM)`,
                            )
                          : tr(
                              '请先点击左侧「选择扩写规则」选择一份系统提示词文件',
                              'Click "Prompt Rule" first to select a system prompt file',
                            )
                      }
                      onClick={() => void handleExpandPrompt()}
                    >
                      <Wand2 />
                      {expanding ? tr('扩写中…', 'Expanding…') : tr('提示词扩写', 'Expand Prompt')}
                    </button>
                  </div>
                </div>
                <div className="prompt-textarea-dock">
                  <textarea
                    className="user-prompt-textarea"
                    rows={4}
                    placeholder={tr(
                      '输入你的简短想法或分镜要点，点「提示词扩写」由外部视觉大模型扩写，或点「不扩写」直接填入下方…',
                      'Write a brief idea or shot notes, click "Expand Prompt" for Vision LLM expansion, or "Use As-Is" to copy below…',
                    )}
                    value={draft.userPrompt}
                    onChange={e => update({ userPrompt: e.currentTarget.value })}
                  />
                  <PromptTranslateDock
                    value={draft.userPrompt}
                    onChange={userPrompt => update({ userPrompt })}
                    onOpenApiSettings={onOpenApiSettings}
                  />
                </div>
                {expandStatus && (
                  <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className={expandStatus.err ? 'banner error' : 'badge ok'} style={{ fontSize: 11, flex: expandStatus.err ? 1 : undefined }}>
                      {expandStatus.text}
                    </span>
                    {expandStatus.needRuleConfig && (
                      <button type="button" className="small primary" onClick={onOpenPromptRule}>
                        {tr('选择扩写规则', 'Select Rule')}
                      </button>
                    )}
                    {expandStatus.needApiConfig && (
                      <button type="button" className="small primary" onClick={onOpenApiSettings}>
                        {tr('前往 API 设置', 'Open API Settings')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Box 2: Final Positive Prompt (sent to engine on render) */}
              <div className="field prompt-box final-prompt-box">
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span className="tip-wrap">
                    <span className="section-accent-title">
                      {tr('最终正向提示词', 'Final Positive Prompt')}
                      {draft.mode === 'Storyboard' ? tr('（全局兜底，可选）', ' (Global Fallback, Optional)') : ''}
                    </span>
                    <span className="tip-bubble below" style={{ width: 350 }}>
                      {tr(
                        '说明：此处为最终传给 TELA 引擎渲染的正向提示词（与参考素材、全部参数一并提交）。点击「提示词扩写」后会自动填入 AI 扩写结果，点击「不扩写」会同步上方原文，也可在此直接编辑；若此处留空，生成时将自动沿用上方「用户提示词」。',
                        'Note: This is the final prompt submitted to the TELA engine alongside your media and parameters. It is auto-filled by "Expand Prompt" or copied via "Use As-Is", and can be edited freely; if left blank, the engine falls back to your Prompt Idea above.',
                      )}
                    </span>
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <PromptHoverActions
                      value={draft.prompt}
                      onChange={prompt => update({ prompt })}
                    />
                    <span className="dim mono" style={{ fontSize: 11 }}>
                      {draft.prompt.length} {tr('字符', 'chars')}
                    </span>
                  </div>
                </div>

                <div className="prompt-textarea-dock final-prompt-dock">
                  <textarea
                    className="final-prompt-textarea"
                    rows={15}
                    placeholder={tr(
                      '最终传给引擎渲染的正向提示词（可由上方「提示词扩写」自动生成、点「不扩写」同步，或直接编辑）…',
                      'Final production prompt sent to the engine (auto-filled by Expand Prompt, Use As-Is, or edited directly)…',
                    )}
                    value={draft.prompt}
                    onChange={e => update({ prompt: e.currentTarget.value })}
                  />
                  <PromptTranslateDock
                    value={draft.prompt}
                    onChange={prompt => update({ prompt })}
                    onOpenApiSettings={onOpenApiSettings}
                  />
                </div>
              </div>

              {/* Box 3: Negative Prompt with hover actions */}
              <details className="sub-disclosure prompt-neg prompt-box">
                <summary>
                  <div className="prompt-neg-summary">
                    <span>
                      {tr('负向提示词', 'Negative Prompt')}
                      {draft.negativePrompt.trim() ? tr(' · 已填写', ' · Set') : ''}
                    </span>
                    <PromptHoverActions
                      value={draft.negativePrompt}
                      onChange={negativePrompt => update({ negativePrompt })}
                      stopDetailsToggle
                    />
                  </div>
                </summary>
                <div className="sub-disclosure-body">
                  <div className="prompt-textarea-dock">
                    <textarea
                      rows={4}
                      placeholder={tr('描述需要规避的画面伪影、变形或元素…', 'Describe visual artifacts, distortions, or unwanted elements to avoid…')}
                      value={draft.negativePrompt}
                      onChange={e => update({ negativePrompt: e.currentTarget.value })}
                    />
                    <PromptTranslateDock
                      value={draft.negativePrompt}
                      onChange={negativePrompt => update({ negativePrompt })}
                      onOpenApiSettings={onOpenApiSettings}
                    />
                  </div>
                </div>
              </details>
            </>
          )}
        </section>
      </form>

      {/* Sticky Action Bar */}
      <div className="action-bar">
        {error && <div className="banner error" role="alert">{error}</div>}
        {active ? (
          <button type="button" className="cta-btn danger" disabled={busy} onClick={onCancel}>
            <Square /> {busy ? tr('正在终止…', 'Stopping…') : tr('停止当前任务', 'Stop Current Job')}
          </button>
        ) : (
          <button type="submit" form="render-form" className="cta-btn primary" disabled={busy}>
            <Play /> {busy ? tr('正在提交…', 'Submitting…') : tr(`开始生成 (${draft.mode})`, `Generate (${draft.mode})`)}
          </button>
        )}
      </div>
    </main>
  );
}
