import { useState, type FormEvent } from 'react';
import { Check, Copy, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  api,
  errorMessage,
  type DoctorResponse,
  type InputMediaItem,
  type JobRecord,
  type ScannedModels,
  type StudioConfig,
} from '../api/client';
import { useI18n } from '../i18n';
import { Modal, Select } from './Controls';
import { MediaSlot, type SelectedMedia } from './MediaPicker';

export function RefModModal({
  inputLibrary,
  inputDir,
  onRefreshLibrary,
  onCreated,
  onClose,
}: {
  inputLibrary: InputMediaItem[];
  inputDir?: string;
  onRefreshLibrary: () => void;
  onCreated: (job: JobRecord) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [refs, setRefs] = useState<SelectedMedia[]>([]);
  const [mask, setMask] = useState<SelectedMedia[]>([]);
  const [outputName, setOutputName] = useState('character_refmod');
  const [label, setLabel] = useState('');
  const [concept, setConcept] = useState('');
  const [description, setDescription] = useState('');
  const [retention, setRetention] = useState('');
  const [size, setSize] = useState('');
  const [frames, setFrames] = useState('');
  const [maxSeconds, setMaxSeconds] = useState('');
  const [dtype, setDtype] = useState<'bf16' | 'f16' | 'f32'>('bf16');
  const [extraArgs, setExtraArgs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!refs.length) {
      setError(tr('请至少选择 1 个参考素材', 'Please select at least one reference media item'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { job } = await api.buildRefMod({
        refs: refs.map(r => ({ absPath: r.absPath, size: r.size || undefined })),
        outputName,
        label: label || undefined,
        mask: mask[0]?.absPath,
        concept: concept || undefined,
        description: description || undefined,
        retention: retention || undefined,
        size: size || undefined,
        frames: frames ? Number(frames) : undefined,
        maxSeconds: maxSeconds ? Number(maxSeconds) : undefined,
        dtype,
        extraArgs: extraArgs || undefined,
      });
      onCreated(job);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={tr('构建 RefMod 潜空间参考模块 (tela refmod)', 'Build RefMod Latent Module (tela refmod)')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="submit" form="refmod-form" className="primary" disabled={busy}>
            <Play /> {busy ? tr('提交中…', 'Submitting…') : tr('开始构建 RefMod', 'Build RefMod')}
          </button>
        </>
      }
    >
      <form id="refmod-form" className="stack" onSubmit={submit}>
        <p className="muted" style={{ fontSize: 12 }}>
          {tr(
            '将多张参考图/视频/音频通过 VAE 预编码为可复用的 .safetensors 模块，自动保存至 models/refmods/。',
            'Pre-encode reference images, videos, or audio into a reusable .safetensors module under models/refmods/.',
          )}
        </p>

        <MediaSlot
          label={tr('参考素材', 'Reference Media')}
          hint={tr('必填 · 支持多图片/视频/音频', 'Required · Images / Video / Audio')}
          kinds={['image', 'video', 'audio']}
          multiple
          showRefOptions
          items={refs}
          library={inputLibrary}
          inputDir={inputDir}
          onChange={setRefs}
          onRefreshLibrary={onRefreshLibrary}
        />

        <div className="fields three">
          <label className="field">
            <span className="label">{tr('输出名称 (-o)', 'Output Name (-o)')}</span>
            <input required value={outputName} onChange={e => setOutputName(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="label">{tr('标签 (--name)', 'Label (--name)')}</span>
            <input placeholder={tr('可选显示名', 'Optional display label')} value={label} onChange={e => setLabel(e.currentTarget.value)} />
          </label>
          <Select
            label={tr('精度 (--dtype)', 'Dtype (--dtype)')}
            value={dtype}
            onChange={setDtype}
            options={['bf16', 'f16', 'f32']}
          />
        </div>

        <div className="fields three">
          <label className="field">
            <span className="label">{tr('概念类型 (--concept)', 'Concept (--concept)')}</span>
            <input placeholder={tr('如 character / style', 'e.g. character / style')} value={concept} onChange={e => setConcept(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="label">{tr('保留度 (--retention)', 'Retention (--retention)')}</span>
            <input placeholder={tr('0..1 或 preset', '0..1 or preset')} value={retention} onChange={e => setRetention(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="label">{tr('默认尺寸 (--size)', 'Default Size (--size)')}</span>
            <input placeholder={tr('例如 0.5mp', 'e.g. 0.5mp')} value={size} onChange={e => setSize(e.currentTarget.value)} />
          </label>
        </div>

        <div className="fields two">
          <label className="field">
            <span className="label">{tr('最大时长秒 (--max-seconds)', 'Max Seconds (--max-seconds)')}</span>
            <input type="number" step={0.5} placeholder={tr('可选', 'Optional')} value={maxSeconds} onChange={e => setMaxSeconds(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="label">{tr('帧数 (--frames)', 'Frames (--frames)')}</span>
            <input type="number" placeholder={tr('可选', 'Optional')} value={frames} onChange={e => setFrames(e.currentTarget.value)} />
          </label>
        </div>

        <label className="field">
          <span className="label">{tr('描述 (--description)', 'Description (--description)')}</span>
          <input placeholder={tr('可选说明文本', 'Optional metadata description')} value={description} onChange={e => setDescription(e.currentTarget.value)} />
        </label>

        <MediaSlot
          label={tr('可选遮罩 (--mask)', 'Optional Mask (--mask)')}
          kinds={['image']}
          items={mask}
          library={inputLibrary}
          inputDir={inputDir}
          onChange={setMask}
          onRefreshLibrary={onRefreshLibrary}
        />

        <label className="field">
          <span className="label">{tr('附加 CLI 参数', 'Extra CLI Flags')}</span>
          <input className="mono" placeholder={tr('可选原始参数', 'Optional raw CLI flags')} value={extraArgs} onChange={e => setExtraArgs(e.currentTarget.value)} />
        </label>

        {error && <div className="banner error">{error}</div>}
      </form>
    </Modal>
  );
}

export function QuantizeModal({
  models,
  onCreated,
  onClose,
}: {
  models?: ScannedModels;
  onCreated: (job: JobRecord) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [inputCheckpoint, setInputCheckpoint] = useState(models?.checkpoints[0]?.absPath ?? '');
  const [outputName, setOutputName] = useState('minimax_h3_quantized_int4.safetensors');
  const [format, setFormat] = useState<'int4' | 'nvfp4'>('int4');
  const [hadamard, setHadamard] = useState<'none' | '16'>('16');
  const [actScales, setActScales] = useState('');
  const [hessiansDir, setHessiansDir] = useState('');
  const [extraArgs, setExtraArgs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const resolvedInput = inputCheckpoint || models?.checkpoints[0]?.absPath || '';
    if (!resolvedInput) {
      setError(tr('请选择源模型文件', 'Please select a source checkpoint'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { job } = await api.quantize({
        inputCheckpoint: resolvedInput,
        outputName,
        format,
        hadamard,
        actScales: actScales || undefined,
        hessiansDir: hessiansDir || undefined,
        extraArgs: extraArgs || undefined,
      });
      onCreated(job);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={tr('模型量化工具 (tela quantize)', 'Model Quantizer (tela quantize)')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="submit" form="quantize-form" className="primary" disabled={busy}>
            <Play /> {busy ? tr('提交中…', 'Submitting…') : tr('开始量化', 'Start Quantizing')}
          </button>
        </>
      }
    >
      <form id="quantize-form" className="stack" onSubmit={submit}>
        <p className="muted" style={{ fontSize: 12 }}>
          {tr(
            '调用原生 tela quantize 将 DiT 底模转换为 int4（RTX 40 系推荐）或 nvfp4（RTX 50 系 Blackwell），保存至 models/diffusion_models/。',
            'Convert a DiT checkpoint to int4 (RTX 40 Ada recommended) or nvfp4 (RTX 50 Blackwell) under models/diffusion_models/.',
          )}
        </p>

        <Select
          label={tr('源 DiT 模型 (--in)', 'Source DiT Checkpoint (--in)')}
          value={inputCheckpoint || models?.checkpoints[0]?.absPath || ''}
          onChange={setInputCheckpoint}
          options={[
            { value: '', label: tr('请选择源模型…', 'Select source checkpoint…') },
            ...(models?.checkpoints ?? []).map(m => ({ value: m.absPath, label: m.displayName })),
          ]}
        />

        <div className="fields three">
          <label className="field">
            <span className="label">{tr('输出文件名 (-o)', 'Output Filename (-o)')}</span>
            <input required value={outputName} onChange={e => setOutputName(e.currentTarget.value)} />
          </label>
          <Select
            label={tr('目标格式 (--format)', 'Target Format (--format)')}
            value={format}
            onChange={setFormat}
            options={[
              { value: 'int4', label: tr('int4（40系推荐）', 'int4 (RTX 40 Ada)') },
              { value: 'nvfp4', label: tr('nvfp4（50系 Blackwell）', 'nvfp4 (RTX 50 Blackwell)') },
            ]}
          />
          <Select
            label={tr('Hadamard 旋转', 'Hadamard Rotation')}
            value={hadamard}
            onChange={setHadamard}
            options={[
              { value: '16', label: '16' },
              { value: 'none', label: 'none' },
            ]}
          />
        </div>

        <div className="fields two">
          <label className="field">
            <span className="label">Act Scales (--act-scales)</span>
            <input placeholder={tr('可选绝对路径', 'Optional absolute path')} value={actScales} onChange={e => setActScales(e.currentTarget.value)} />
          </label>
          <label className="field">
            <span className="label">{tr('Hessians 目录 (--hessians)', 'Hessians Dir (--hessians)')}</span>
            <input placeholder={tr('可选绝对路径', 'Optional absolute path')} value={hessiansDir} onChange={e => setHessiansDir(e.currentTarget.value)} />
          </label>
        </div>

        <label className="field">
          <span className="label">{tr('附加 CLI 参数', 'Extra CLI Flags')}</span>
          <input className="mono" placeholder={tr('例如 --lora ...', 'e.g. --lora ...')} value={extraArgs} onChange={e => setExtraArgs(e.currentTarget.value)} />
        </label>

        {error && <div className="banner error">{error}</div>}
      </form>
    </Modal>
  );
}

export function DoctorModal({
  doctor,
  onRefresh,
  onClose,
}: {
  doctor?: DoctorResponse;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  return (
    <Modal
      title={tr('Tela 环境诊断 (tela doctor --json)', 'Tela Diagnostics (tela doctor --json)')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onRefresh}><RefreshCw /> {tr('重新检测', 'Re-check')}</button>
          <button type="button" className="primary" onClick={onClose}>{tr('关闭', 'Close')}</button>
        </>
      }
    >
      <div className="stack">
        {doctor?.error && <div className="banner error">{doctor.error}</div>}
        {doctor?.warnings.length ? (
          <div className="banner warning">
            {doctor.warnings.map((w, i) => <div key={i}>• {w}</div>)}
          </div>
        ) : null}
        <div className="field">
          <span className="label">{tr('当前自动解析的 tela.exe 路径', 'Resolved tela.exe Binary Path')}</span>
          <div className="cli-box mono">{doctor?.resolvedTelaPath || tr('未检测到', 'Not detected')}</div>
        </div>
        {doctor?.modelCounts && (
          <div className="fields four">
            {Object.entries(doctor.modelCounts).map(([k, v]) => (
              <div key={k} className="lora-slot" style={{ textAlign: 'center' }}>
                <span className="label">{k}</span>
                <span className="mono" style={{ fontSize: 16, fontWeight: 700, color: v > 0 ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                  {v}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="field">
          <span className="label">{tr('原始 JSON 诊断报告', 'Raw JSON Report')}</span>
          <pre className="cli-box mono" style={{ maxHeight: 320 }}>
            {doctor?.diagnostics ? JSON.stringify(doctor.diagnostics, null, 2) : tr('暂无诊断数据', 'No diagnostic data')}
          </pre>
        </div>
      </div>
    </Modal>
  );
}

export function SettingsModal({
  initial,
  onSave,
  onClose,
}: {
  initial: StudioConfig;
  onSave: (patch: Partial<StudioConfig>) => Promise<void>;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [draft, setDraft] = useState<StudioConfig>(initial);
  const [newExtraDir, setNewExtraDir] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={tr('工作台路径与引擎设置', 'Workbench Paths & Engine Settings')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="submit" form="settings-form" className="primary" disabled={saving}>
            {saving ? tr('保存中…', 'Saving…') : tr('保存设置', 'Save Settings')}
          </button>
        </>
      }
    >
      <form id="settings-form" className="stack" onSubmit={submit}>
        <label className="field">
          <span className="label">
            {tr('tela.exe 路径（填 auto 自动识别根目录下的 tela-windows-x86_64*）', 'tela.exe Path ("auto" detects sibling tela-windows-x86_64* folder)')}
          </span>
          <input value={draft.telaPath} onChange={e => setDraft({ ...draft, telaPath: e.currentTarget.value })} />
        </label>

        <div className="fields two">
          <label className="field">
            <span className="label">{tr('主模型目录 (modelsDir)', 'Primary Models Directory')}</span>
            <input value={draft.modelsDir} onChange={e => setDraft({ ...draft, modelsDir: e.currentTarget.value })} />
          </label>
          <label className="field">
            <span className="label">{tr('缓存目录 (TELA_CACHE)', 'Cache Directory (TELA_CACHE)')}</span>
            <input value={draft.cacheDir} onChange={e => setDraft({ ...draft, cacheDir: e.currentTarget.value })} />
          </label>
        </div>

        <div className="fields two">
          <label className="field">
            <span className="label">{tr('输入素材目录 (inputDir)', 'Input Media Directory')}</span>
            <input value={draft.inputDir} onChange={e => setDraft({ ...draft, inputDir: e.currentTarget.value })} />
          </label>
          <label className="field">
            <span className="label">{tr('成片输出目录 (outputDir)', 'Output Directory')}</span>
            <input value={draft.outputDir} onChange={e => setDraft({ ...draft, outputDir: e.currentTarget.value })} />
          </label>
        </div>

        {/* Optional Extra Read-only Model Scan Directories */}
        <div className="stack-sm" style={{ background: 'var(--bg-inset)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: 10 }}>
          <div className="row-between">
            <span className="label">
              {tr('附加只读模型扫描目录（可选，例如挂载本地 ComfyUI 的 models 目录）', 'Extra Read-Only Model Directories (optional, e.g. local ComfyUI models/)')}
            </span>
          </div>

          {draft.extraModelDirs.map((dir, i) => (
            <div key={dir} className="row-between">
              <code style={{ fontSize: 12 }}>{dir}</code>
              <button
                type="button"
                className="icon-btn small"
                onClick={() => setDraft({ ...draft, extraModelDirs: draft.extraModelDirs.filter((_, idx) => idx !== i) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}

          <div className="compound">
            <input
              placeholder={tr('输入外部模型目录绝对路径（例如本地 ComfyUI 的 models 目录）', 'Enter absolute path to external models directory')}
              value={newExtraDir}
              onChange={e => setNewExtraDir(e.currentTarget.value)}
            />
            <button
              type="button"
              className="small"
              onClick={() => {
                const v = newExtraDir.trim();
                if (v && !draft.extraModelDirs.includes(v)) {
                  setDraft({ ...draft, extraModelDirs: [...draft.extraModelDirs, v] });
                  setNewExtraDir('');
                }
              }}
            >
              <Plus /> {tr('添加', 'Add')}
            </button>
          </div>
        </div>

        <div className="fields three">
          <label className="field">
            <span className="label">{tr('常驻服务端口 (tela serve)', 'Resident Server Port')}</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={draft.servePort}
              onChange={e => setDraft({ ...draft, servePort: Number(e.currentTarget.value) || 8765 })}
            />
          </label>
          <label className="field">
            <span className="label">{tr('GPU 设备号 (--device)', 'GPU Device Index')}</span>
            <input
              type="number"
              min={0}
              max={16}
              value={draft.defaultDevice}
              onChange={e => setDraft({ ...draft, defaultDevice: Number(e.currentTarget.value) || 0 })}
            />
          </label>
          <label className="field">
            <span className="label">{tr('默认显存预算', 'Default VRAM Budget')}</span>
            <input
              value={draft.defaultVramBudget}
              onChange={e => setDraft({ ...draft, defaultVramBudget: e.currentTarget.value })}
            />
          </label>
        </div>

        <label className="field">
          <span className="label">{tr('常驻服务鉴权密钥 (--api-key，本机使用可留空)', 'Resident Server API Key (--api-key, optional for localhost)')}</span>
          <input
            type="password"
            className="mono"
            autoComplete="off"
            placeholder={tr('留空表示不启用鉴权', 'Empty = no auth required')}
            value={draft.serveApiKey ?? ''}
            onChange={e => setDraft({ ...draft, serveApiKey: e.currentTarget.value })}
          />
        </label>

        <label className="row" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={draft.comfyFallback}
            onChange={e => setDraft({ ...draft, comfyFallback: e.currentTarget.checked })}
          />
          <span>
            {tr('允许 Tela 引擎读取系统 COMFYUI_MODELS 环境变量作为回退目录', 'Allow Tela engine to read system COMFYUI_MODELS fallback variable')}
          </span>
        </label>

        {error && <div className="banner error">{error}</div>}
      </form>
    </Modal>
  );
}

export function ParamPreviewModal({
  cliCommand,
  onClose,
}: {
  cliCommand: string;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <Modal
      title={tr('命令预览', 'CLI Command Preview')}
      wide
      onClose={onClose}
      footer={<button type="button" className="primary" onClick={onClose}>{tr('关闭', 'Close')}</button>}
    >
      <div className="stack-sm">
        <div className="row-between">
          <span className="muted" style={{ fontSize: 12 }}>
            {tr('当前页面所有参数汇总生成的完整 tela render 命令：', 'Full native tela render CLI command generated from current settings:')}
          </span>
          <button type="button" className="small primary" onClick={() => void handleCopy()}>
            {copied ? <Check /> : <Copy />} {copied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
          </button>
        </div>
        <textarea
          readOnly
          className="mono"
          rows={12}
          value={cliCommand}
          style={{
            fontSize: 12,
            lineHeight: 1.55,
            background: 'var(--rail-cli-bg)',
            color: 'var(--rail-cli-text)',
            resize: 'vertical',
          }}
          onFocus={e => e.currentTarget.select()}
        />
      </div>
    </Modal>
  );
}
