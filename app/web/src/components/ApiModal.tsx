import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Languages,
  RefreshCw,
  Search,
  Zap,
} from 'lucide-react';
import {
  api,
  errorMessage,
  type LlmConfigResponse,
  type LlmProtocol,
  type LlmSettings,
  type LocalPromptFile,
  type PromptOutputLang,
  type RemoteLlmModel,
} from '../api/client';
import { useI18n } from '../i18n';
import { formatBytes } from '../lib/math';
import { Modal, Select } from './Controls';

function formatTokens(n: number): string {
  return n >= 1000 ? `~${(n / 1000).toFixed(1)}k tok` : `~${n} tok`;
}

export function ApiModal({
  data,
  onSaved,
  onClose,
}: {
  data: LlmConfigResponse;
  onSaved: (settings: LlmSettings, prompts: LocalPromptFile[]) => void;
  onClose: () => void;
}) {
  const { tr, isEn } = useI18n();
  const [draft, setDraft] = useState<LlmSettings>(() => structuredClone(data.settings));
  const [showKey, setShowKey] = useState(false);
  const [showBaiduSecret, setShowBaiduSecret] = useState(false);
  const [testingBaidu, setTestingBaidu] = useState(false);
  const [baiduTestResult, setBaiduTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fetchedModels, setFetchedModels] = useState<Record<string, RemoteLlmModel[]>>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelFetchNote, setModelFetchNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [modelFilter, setModelFilter] = useState('');
  const lastFetchedSig = useRef<Record<string, string>>({});
  const [err, setErr] = useState('');

  const activePreset = data.providers.find(p => p.id === draft.activeProvider) ?? data.providers[0]!;
  const activeProfile = draft.providers[draft.activeProvider] ?? {
    apiKey: '',
    baseUrl: activePreset.baseUrl,
    model: '',
    protocol: activePreset.protocol,
  };

  const currentRemoteModels = fetchedModels[draft.activeProvider] ?? [];
  const filteredRemoteModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return currentRemoteModels;
    return currentRemoteModels.filter(
      m => m.id.toLowerCase().includes(q) || (m.label?.toLowerCase().includes(q) ?? false),
    );
  }, [currentRemoteModels, modelFilter]);

  const fetchModelsForActive = useCallback(
    async (silentIfNoKey = false) => {
      const providerId = draft.activeProvider;
      const preset = data.providers.find(p => p.id === providerId) ?? data.providers[0]!;
      const profile = draft.providers[providerId] ?? {
        apiKey: '',
        baseUrl: preset.baseUrl,
        model: '',
        protocol: preset.protocol,
      };
      const apiKey = profile.apiKey.trim();
      const baseUrl = profile.baseUrl.trim();
      const protocol = profile.protocol ?? preset.protocol;

      if (!baseUrl) {
        if (!silentIfNoKey) {
          setModelFetchNote({ ok: false, text: tr('请先填写 Base URL', 'Enter Base URL first') });
        }
        return;
      }
      if (providerId !== 'custom' && !apiKey) {
        if (!silentIfNoKey) {
          setModelFetchNote({ ok: false, text: tr('请先填写 API Key 再拉取模型', 'Enter API Key first') });
        }
        return;
      }

      const sig = `${providerId}|${protocol}|${baseUrl}|${apiKey}`;
      lastFetchedSig.current[providerId] = sig;
      setFetchingModels(true);
      setModelFetchNote(null);
      try {
        const res = await api.fetchLlmModels({ providerId, baseUrl, apiKey, protocol });
        setFetchedModels(prev => ({ ...prev, [providerId]: res.models }));
        setModelFetchNote({
          ok: true,
          text: tr(`已拉取 ${res.models.length} 个可用模型`, `Fetched ${res.models.length} live models`),
        });
        if (res.models.length > 0) {
          setDraft(prev => {
            const cur = prev.providers[providerId];
            if (!cur || cur.model.trim()) return prev;
            return {
              ...prev,
              providers: {
                ...prev.providers,
                [providerId]: { ...cur, model: res.models[0]!.id },
              },
            };
          });
        }
      } catch (error) {
        setModelFetchNote({
          ok: false,
          text: errorMessage(error, tr('拉取模型列表失败', 'Failed to fetch models')),
        });
      } finally {
        setFetchingModels(false);
      }
    },
    [data.providers, draft.activeProvider, draft.providers, tr],
  );

  useEffect(() => {
    const providerId = draft.activeProvider;
    const preset = data.providers.find(p => p.id === providerId) ?? data.providers[0]!;
    const profile = draft.providers[providerId];
    if (!profile) return;
    const apiKey = profile.apiKey.trim();
    const baseUrl = profile.baseUrl.trim();
    const protocol = profile.protocol ?? preset.protocol;
    if (!baseUrl) return;
    if (providerId !== 'custom' && !apiKey) return;
    const sig = `${providerId}|${protocol}|${baseUrl}|${apiKey}`;
    if (lastFetchedSig.current[providerId] === sig) return;
    const timer = window.setTimeout(() => {
      void fetchModelsForActive(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    draft.activeProvider,
    activeProfile.apiKey,
    activeProfile.baseUrl,
    activeProfile.protocol,
    data.providers,
    draft.providers,
    fetchModelsForActive,
  ]);

  function updateActiveProfile(patch: Partial<typeof activeProfile>) {
    setDraft(prev => ({
      ...prev,
      providers: {
        ...prev.providers,
        [prev.activeProvider]: {
          ...(prev.providers[prev.activeProvider] ?? activeProfile),
          ...patch,
        },
      },
    }));
    setTestResult(null);
  }

  async function handleTest() {
    setTesting(true);
    setErr('');
    setTestResult(null);
    try {
      const res = await api.testLlm({
        providerId: draft.activeProvider,
        baseUrl: activeProfile.baseUrl,
        apiKey: activeProfile.apiKey,
        model: activeProfile.model,
        protocol: activeProfile.protocol ?? activePreset.protocol,
      });
      setTestResult({
        ok: true,
        text: tr(
          `连接成功 · ${res.model} · 延迟 ${res.latencyMs}ms`,
          `Connected · ${res.model} · ${res.latencyMs}ms`,
        ),
      });
    } catch (error) {
      setTestResult({
        ok: false,
        text: errorMessage(error, tr('连接测试失败', 'Connection test failed')),
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleTestBaidu() {
    setTestingBaidu(true);
    setErr('');
    setBaiduTestResult(null);
    try {
      const res = await api.testBaiduTranslate({
        appId: draft.baiduTranslate?.appId ?? '',
        secretKey: draft.baiduTranslate?.secretKey ?? '',
      });
      setBaiduTestResult({
        ok: true,
        text: tr(
          `百度翻译已连通 · 示例「${res.sample}」· ${res.latencyMs}ms`,
          `Connected · "${res.sample}" · ${res.latencyMs}ms`,
        ),
      });
    } catch (error) {
      setBaiduTestResult({
        ok: false,
        text: errorMessage(error, tr('百度翻译测试失败', 'Baidu Translate test failed')),
      });
    } finally {
      setTestingBaidu(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setErr('');
    try {
      const res = await api.saveLlmConfig({
        activeProvider: draft.activeProvider,
        outputLang: draft.outputLang,
        sendVision: draft.sendVision,
        temperature: draft.temperature,
        providers: draft.providers,
        baiduTranslate: draft.baiduTranslate,
      });
      onSaved(res.settings, res.prompts);
      onClose();
    } catch (error) {
      setErr(errorMessage(error, tr('保存 API 设置失败', 'Failed to save API settings')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={tr('外部视觉大模型 API 设置', 'Vision LLM API Settings')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="button" className="primary" disabled={saving} onClick={() => void handleSave()}>
            <Check /> {saving ? tr('保存中…', 'Saving…') : tr('保存配置', 'Save Settings')}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="fields two">
          <Select
            label={tr('选择大模型供应商', 'API Provider')}
            value={draft.activeProvider}
            onChange={id => {
              setDraft(prev => ({ ...prev, activeProvider: id }));
              setTestResult(null);
              setModelFetchNote(null);
              setModelFilter('');
            }}
            options={data.providers.map(p => ({
              value: p.id,
              label: isEn ? p.nameEn : p.name,
            }))}
          />
          {draft.activeProvider === 'custom' ? (
            <Select<LlmProtocol>
              label={tr('接口协议', 'Wire Protocol')}
              value={activeProfile.protocol ?? 'openai'}
              onChange={protocol => updateActiveProfile({ protocol })}
              options={[
                { value: 'openai', label: 'OpenAI Compatible (/chat/completions)' },
                { value: 'anthropic', label: 'Anthropic Messages (/v1/messages)' },
                { value: 'gemini', label: 'Google Gemini (generateContent)' },
              ]}
            />
          ) : (
            <div className="field">
              <span className="label">{tr('视觉多模态能力', 'Vision Capability')}</span>
              <div className="row" style={{ minHeight: 32 }}>
                <span className={`badge ${activePreset.visionCapable ? 'ok' : 'warn'}`}>
                  {activePreset.visionCapable
                    ? tr('支持参考图 / 视频关键帧视觉理解', 'Supports Image & Video Keyframe Vision')
                    : tr('纯文本接口（仅传文字上下文）', 'Text-Only Endpoint')}
                </span>
              </div>
            </div>
          )}
        </div>

        <p className="dim" style={{ fontSize: 11.5 }}>
          {isEn ? activePreset.noteEn : activePreset.noteZh}
        </p>

        <div className="fields two">
          <label className="field">
            <span className="label">Base URL</span>
            <input
              type="text"
              className="mono"
              placeholder="https://api.openai.com/v1"
              value={activeProfile.baseUrl}
              onChange={e => updateActiveProfile({ baseUrl: e.currentTarget.value })}
            />
          </label>

          <label className="field">
            <span className="label">
              API Key ({tr('仅保存在本地 data/ 目录，不上传 Git', 'Stored locally in gitignored data/')})
            </span>
            <div className="compound">
              <input
                type={showKey ? 'text' : 'password'}
                className="mono"
                autoComplete="off"
                placeholder={
                  draft.activeProvider === 'custom'
                    ? tr('本地模型可留空', 'Optional for local models')
                    : draft.activeProvider === 'gemini'
                      ? 'AIza...'
                      : 'sk-...'
                }
                value={activeProfile.apiKey}
                onChange={e => updateActiveProfile({ apiKey: e.currentTarget.value })}
              />
              <button
                type="button"
                className="icon-btn"
                title={showKey ? tr('隐藏 Key', 'Hide Key') : tr('显示 Key', 'Show Key')}
                onClick={() => setShowKey(v => !v)}
              >
                {showKey ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
        </div>

        <div className="stack-sm">
          <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="label">
              {tr('模型选择（自动从供应商实时拉取，无内置过时列表）', 'Model (fetched live from provider, no hardcoded stale presets)')}
            </span>
            <div className="row" style={{ gap: 6 }}>
              {modelFetchNote && (
                <span
                  className={`badge ${modelFetchNote.ok ? 'ok' : 'err'}`}
                  style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}
                  title={modelFetchNote.text}
                >
                  {modelFetchNote.text}
                </span>
              )}
              <button
                type="button"
                className="small"
                disabled={fetchingModels}
                onClick={() => void fetchModelsForActive(false)}
              >
                <RefreshCw />
                {fetchingModels ? tr('拉取中…', 'Fetching…') : tr('拉取模型列表', 'Fetch Models')}
              </button>
            </div>
          </div>

          {currentRemoteModels.length > 0 && (
            <div className={currentRemoteModels.length > 12 ? 'fields two' : 'field'}>
              {currentRemoteModels.length > 12 && (
                <div className="compound">
                  <Search style={{ width: 13, height: 13, color: 'var(--text-dim)', marginLeft: 8, flex: 'none' }} />
                  <input
                    type="text"
                    placeholder={tr(`搜索模型（共 ${currentRemoteModels.length} 个）…`, `Filter ${currentRemoteModels.length} models…`)}
                    value={modelFilter}
                    onChange={e => setModelFilter(e.currentTarget.value)}
                  />
                </div>
              )}
              <select
                className="mono"
                value={
                  filteredRemoteModels.some(m => m.id === activeProfile.model)
                    ? activeProfile.model
                    : ''
                }
                onChange={e => {
                  if (e.currentTarget.value) {
                    updateActiveProfile({ model: e.currentTarget.value });
                  }
                }}
              >
                <option value="">
                  {filteredRemoteModels.length > 0
                    ? tr(`-- 请从已拉取的 ${filteredRemoteModels.length} 个模型中选择 --`, `-- Select from ${filteredRemoteModels.length} live models --`)
                    : tr('-- 无匹配模型 --', '-- No matching models --')}
                </option>
                {filteredRemoteModels.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label || m.id}
                  </option>
                ))}
              </select>
            </div>
          )}

          <input
            type="text"
            className="mono"
            placeholder={tr(
              '填写 API Key 后会自动拉取模型列表；也可在此直接手填任意模型 ID',
              'Models load automatically after entering API Key; or type any model ID manually',
            )}
            value={activeProfile.model}
            onChange={e => updateActiveProfile({ model: e.currentTarget.value })}
          />
        </div>

        <div className="fields three">
          <Select<PromptOutputLang>
            label={tr('扩写输出语言', 'Expanded Prompt Language')}
            value={draft.outputLang}
            onChange={outputLang => setDraft(prev => ({ ...prev, outputLang }))}
            options={[
              { value: 'en', label: tr('英文（H3 推荐）', 'English (H3 Recommended)') },
              { value: 'zh', label: tr('中文', 'Chinese') },
              { value: 'auto', label: tr('跟随用户输入', 'Match User Input') },
            ]}
          />
          <label className="field">
            <span className="label">Temperature (0..2)</span>
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={draft.temperature}
              onChange={e => setDraft(prev => ({ ...prev, temperature: Number(e.currentTarget.value) || 0.7 }))}
            />
          </label>
          <div className="field">
            <span className="label">{tr('视觉参考发送', 'Vision Context')}</span>
            <label className="row" style={{ minHeight: 32, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={draft.sendVision}
                onChange={e => setDraft(prev => ({ ...prev, sendVision: e.currentTarget.checked }))}
              />
              <span style={{ fontSize: 12 }}>
                {tr('附带参考图/视频帧', 'Send ref images/frames')}
              </span>
            </label>
          </div>
        </div>

        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="small" disabled={testing} onClick={() => void handleTest()}>
            <Zap /> {testing ? tr('测试中…', 'Testing…') : tr('测试 API 连接', 'Test Connection')}
          </button>
          {testResult && (
            <span className={`badge ${testResult.ok ? 'ok' : 'err'}`} style={{ maxWidth: 480, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {testResult.text}
            </span>
          )}
        </div>

        {/* Baidu Translate API (Free ZH <-> EN) */}
        <div
          className="stack-sm"
          style={{
            marginTop: 4,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="row section-accent-title" style={{ gap: 6 }}>
              <Languages style={{ width: 14, height: 14 }} />
              {tr('百度翻译 API（免费 · 提示词中英一键互译）', 'Baidu Translate API (Free · ZH ⇄ EN Prompt Translate)')}
            </span>
            <span className="dim" style={{ fontSize: 11 }}>
              {tr('用于三个提示词框右下角隐藏翻译按钮，自动保护 <Picture N> 标签', 'Powers bottom-right translate button on all 3 prompt boxes (preserves <Picture N> tags)')}
            </span>
          </div>
          <div className="fields two">
            <label className="field">
              <span className="label">{tr('百度翻译 App ID', 'Baidu App ID')}</span>
              <input
                type="text"
                className="mono"
                autoComplete="off"
                placeholder={tr('在 fanyi-api.baidu.com 申请的 APP ID', 'APP ID from fanyi-api.baidu.com')}
                value={draft.baiduTranslate?.appId ?? ''}
                onChange={e => {
                  const appId = e.currentTarget.value;
                  setDraft(prev => ({
                    ...prev,
                    baiduTranslate: { ...(prev.baiduTranslate ?? { appId: '', secretKey: '' }), appId },
                  }));
                  setBaiduTestResult(null);
                }}
              />
            </label>
            <label className="field">
              <span className="label">{tr('百度翻译 Secret Key（密钥）', 'Baidu Secret Key')}</span>
              <div className="compound">
                <input
                  type={showBaiduSecret ? 'text' : 'password'}
                  className="mono"
                  autoComplete="off"
                  placeholder={tr('通用文本翻译密钥（仅保存在本地 data/）', 'Secret Key (stored locally in data/)')}
                  value={draft.baiduTranslate?.secretKey ?? ''}
                  onChange={e => {
                    const secretKey = e.currentTarget.value;
                    setDraft(prev => ({
                      ...prev,
                      baiduTranslate: { ...(prev.baiduTranslate ?? { appId: '', secretKey: '' }), secretKey },
                    }));
                    setBaiduTestResult(null);
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={showBaiduSecret ? tr('隐藏密钥', 'Hide Secret') : tr('显示密钥', 'Show Secret')}
                  onClick={() => setShowBaiduSecret(v => !v)}
                >
                  {showBaiduSecret ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>
          </div>
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="small" disabled={testingBaidu} onClick={() => void handleTestBaidu()}>
              <Languages /> {testingBaidu ? tr('测试中…', 'Testing…') : tr('测试百度翻译', 'Test Translate')}
            </button>
            {baiduTestResult && (
              <span className={`badge ${baiduTestResult.ok ? 'ok' : 'err'}`} style={{ maxWidth: 480, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {baiduTestResult.text}
              </span>
            )}
          </div>
        </div>

        {err && <div className="banner error">{err}</div>}
      </div>
    </Modal>
  );
}

export function PromptRuleModal({
  data,
  onSaved,
  onClose,
}: {
  data: LlmConfigResponse;
  onSaved: (settings: LlmSettings, prompts: LocalPromptFile[]) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [selectedPath, setSelectedPath] = useState(data.settings.selectedPromptPath || '');
  const [prompts, setPrompts] = useState<LocalPromptFile[]>(data.prompts);
  const [refreshing, setRefreshing] = useState(false);
  const [previewContent, setPreviewContent] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!selectedPath) {
      setPreviewContent('');
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    api.llmPromptContent(selectedPath)
      .then(res => {
        if (!cancelled) setPreviewContent(res.content);
      })
      .catch(error => {
        if (!cancelled) setPreviewContent(errorMessage(error, tr('读取文件失败', 'Failed to read file')));
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPath, tr]);

  async function handleRefresh() {
    setRefreshing(true);
    setErr('');
    try {
      const fresh = await api.llmConfig();
      setPrompts(fresh.prompts);
    } catch (error) {
      setErr(errorMessage(error, tr('扫描 prompt 目录失败', 'Failed to scan prompt/ folder')));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setErr('');
    try {
      const res = await api.saveLlmConfig({ selectedPromptPath: selectedPath });
      onSaved(res.settings, res.prompts);
      onClose();
    } catch (error) {
      setErr(errorMessage(error, tr('保存扩写规则失败', 'Failed to save prompt rule')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={tr('选择扩写规则（系统提示词）', 'Select Prompt Expansion Rule')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="button" className="primary" disabled={saving} onClick={() => void handleSave()}>
            <Check /> {saving ? tr('保存中…', 'Saving…') : tr('保存规则', 'Save Rule')}
          </button>
        </>
      }
    >
      <div className="stack">
        <div
          className="row-between"
          style={{
            flexWrap: 'wrap',
            gap: 8,
            padding: '7px 10px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div className="row" style={{ minWidth: 0, flex: 1, gap: 6 }}>
            <FolderOpen style={{ width: 14, height: 14, color: 'var(--accent-primary)', flex: 'none' }} />
            <span
              className="mono"
              title={data.promptDir}
              style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {tr('扫描目录：', 'Prompt Folder: ')}{data.promptDir}
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="small"
              onClick={() => {
                setErr('');
                void api.openFolder('prompt').catch(error => {
                  setErr(errorMessage(error, tr('打开 prompt 目录失败', 'Failed to open prompt/ folder')));
                });
              }}
            >
              <FolderOpen /> {tr('打开 prompt 目录', 'Open prompt/')}
            </button>
            <button type="button" className="small" disabled={refreshing} onClick={() => void handleRefresh()}>
              <RefreshCw /> {refreshing ? tr('扫描中…', 'Scanning…') : tr('刷新列表', 'Refresh')}
            </button>
          </div>
        </div>

        <p className="dim" style={{ fontSize: 12 }}>
          {tr(
            '不内置任何提示词，全部由你从 prompt/ 目录中手动选择（支持 .txt / .md），保存后会自动记住你的选择并在每次点击「提示词扩写」时直接读取最新文件内容。',
            'No built-in prompts are hardcoded. Pick any .txt or .md system prompt file from prompt/ below; your selection is saved and read live on every Expand Prompt call.',
          )}
        </p>

        {prompts.length === 0 ? (
          <div className="banner warning" style={{ textAlign: 'center', padding: 20 }}>
            {tr(
              'prompt/ 目录中暂未发现 .txt 或 .md 文件。请将你的系统提示词放进 prompt/ 目录后点击「刷新列表」。',
              'No .txt or .md files found inside prompt/. Place your system prompt files in prompt/ and click Refresh.',
            )}
          </div>
        ) : (
          <div className="stack-sm" style={{ maxHeight: 240, overflowY: 'auto', paddingRight: 2 }}>
            {prompts.map(file => {
              const selected = selectedPath === file.relPath;
              return (
                <button
                  key={file.relPath}
                  type="button"
                  className={`row-between ${selected ? 'active-pill' : ''}`}
                  style={{
                    width: '100%',
                    justifyContent: 'space-between',
                    padding: '7px 10px',
                    minHeight: 34,
                    textAlign: 'left',
                    background: selected ? 'var(--accent-primary-dim)' : 'var(--bg-inset)',
                    borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  }}
                  onClick={() => setSelectedPath(file.relPath)}
                >
                  <span className="row" style={{ minWidth: 0, gap: 7 }}>
                    <FileText style={{ width: 14, height: 14, color: selected ? 'var(--accent-primary)' : 'var(--text-secondary)', flex: 'none' }} />
                    <span
                      className="mono"
                      title={file.relPath}
                      style={{
                        fontSize: 12,
                        color: selected ? 'var(--accent-primary)' : 'var(--text-primary)',
                        fontWeight: selected ? 600 : 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {file.relPath}
                    </span>
                  </span>
                  <span className="row mono" style={{ gap: 6, flex: 'none' }}>
                    <span className="dim" style={{ fontSize: 10.5 }}>{formatBytes(file.sizeBytes)}</span>
                    <span className={`badge ${selected ? 'ok' : ''}`} style={{ fontSize: 10 }}>
                      {formatTokens(file.estTokens)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {selectedPath && (
          <div className="field">
            <div className="row-between">
              <span className="label">
                {tr('当前已选规则预览：', 'Selected Rule Preview: ')}
                <code style={{ marginLeft: 4 }}>{selectedPath}</code>
              </span>
              <button
                type="button"
                className="small"
                style={{ minHeight: 22, fontSize: 11 }}
                onClick={() => setSelectedPath('')}
              >
                {tr('取消选择', 'Clear Selection')}
              </button>
            </div>
            <pre className="cli-box mono" style={{ maxHeight: 170, fontSize: 11, whiteSpace: 'pre-wrap' }}>
              {previewLoading ? tr('正在读取文件内容…', 'Loading file content…') : previewContent}
            </pre>
          </div>
        )}

        {err && <div className="banner error">{err}</div>}
      </div>
    </Modal>
  );
}
