import { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Settings2,
  Sun,
  Terminal,
  Zap,
} from 'lucide-react';
import { api, errorMessage, type DoctorResponse, type HealthResponse } from '../api/client';
import { useI18n } from '../i18n';

export function UtilityBar({
  health,
  doctor,
  locked,
  theme,
  onToggleTheme,
  apiConfigured,
  executionMode,
  onSwitchToSingleLoad,
  onActivateResident,
  onRefreshAll,
  onOpenParamPreview,
  onOpenApiSettings,
  onOpenDoctor,
  onOpenSettings,
  onRequestExit,
}: {
  health?: HealthResponse;
  doctor?: DoctorResponse;
  locked: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  apiConfigured?: boolean;
  executionMode: 'cli' | 'serve';
  onSwitchToSingleLoad: () => Promise<void>;
  onActivateResident: () => Promise<void>;
  onRefreshAll: () => void;
  onOpenParamPreview: () => void;
  onOpenApiSettings: () => void;
  onOpenDoctor: () => void;
  onOpenSettings: () => void;
  onRequestExit: () => void;
}) {
  const { lang, toggleLang, tr } = useI18n();
  const [freeing, setFreeing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);

  const gpu = health?.gpu;
  const serve = health?.serve;
  const serveState = serve?.state ?? 'stopped';
  const isResidentReady = serveState === 'ready';
  const isResidentLoading = serveState === 'starting' || (switching && executionMode === 'serve' && !isResidentReady);

  useEffect(() => {
    if (isResidentReady) {
      setLoadPct(100);
      return;
    }
    if (!isResidentLoading) {
      setLoadPct(0);
      return;
    }
    setLoadPct(prev => (prev > 8 ? prev : 10));
    const timer = window.setInterval(() => {
      setLoadPct(prev => {
        if (prev >= 92) return 92;
        const step = prev < 40 ? 7 : prev < 75 ? 4 : 1.5;
        return Math.min(92, Number((prev + step).toFixed(1)));
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [isResidentLoading, isResidentReady]);

  useEffect(() => {
    if (serveState === 'error' && serve?.lastError) {
      setToast({ text: serve.lastError, err: true });
      const id = window.setTimeout(() => setToast(null), 5000);
      return () => window.clearTimeout(id);
    }
  }, [serveState, serve?.lastError]);

  const gpuLabel = gpu?.available && gpu.name
    ? `${gpu.name.replace(/^NVIDIA GeForce /i, '')} · ${gpu.usedMB}/${gpu.totalMB} MB`
    : doctor?.ok
      ? tr('GPU 就绪', 'GPU Ready')
      : tr('检查环境…', 'Checking…');

  async function handleFreeVram() {
    setFreeing(true);
    setToast(null);
    try {
      const res = await api.freeVram();
      setToast({ text: res.message, err: !res.ok });
    } catch (err) {
      setToast({ text: errorMessage(err), err: true });
    } finally {
      setFreeing(false);
      window.setTimeout(() => setToast(null), 4000);
    }
  }

  async function handleSingleClick() {
    if (switching || locked) return;
    setSwitching(true);
    setToast(null);
    try {
      await onSwitchToSingleLoad();
      if (isResidentReady || isResidentLoading) {
        setToast({ text: tr('已停止模型常驻，切回单次加载', 'Stopped resident server, switched to Single Run') });
        window.setTimeout(() => setToast(null), 3000);
      }
    } catch (err) {
      setToast({ text: errorMessage(err), err: true });
      window.setTimeout(() => setToast(null), 4000);
    } finally {
      setSwitching(false);
    }
  }

  async function handleResidentClick() {
    if (switching || locked) return;
    setSwitching(true);
    setToast(null);
    try {
      if (isResidentReady || serveState === 'starting') {
        await onSwitchToSingleLoad();
        setToast({ text: tr('已关闭模型常驻并释放显存', 'Resident server stopped and VRAM released') });
        window.setTimeout(() => setToast(null), 3000);
      } else {
        setLoadPct(8);
        await onActivateResident();
      }
    } catch (err) {
      setLoadPct(0);
      setToast({ text: errorMessage(err), err: true });
      window.setTimeout(() => setToast(null), 4500);
    } finally {
      setSwitching(false);
    }
  }

  const singleActive = executionMode === 'cli' && !isResidentLoading && !isResidentReady;

  return (
    <header className="utility-bar">
      <div className="row">
        <div className="brand">
          <Cpu style={{ color: 'var(--accent-primary)' }} />
          TELA <span>STUDIO</span>
        </div>
        {health?.telaVersion ? (
          <span className="badge ok mono" title={health.resolvedTelaPath}>
            {health.telaVersion.replace(/^sfumato\s+/i, '')}
          </span>
        ) : (
          <span className="badge err">{tr('未检测到 tela.exe', 'tela.exe not found')}</span>
        )}
        <button
          type="button"
          className={`small ${doctor && !doctor.ok ? 'warning-outline' : ''}`}
          title={tr('查看 Tela Doctor 环境诊断', 'Open Tela Doctor diagnostics')}
          onClick={onOpenDoctor}
        >
          <Activity />
          <span className="mono">{gpuLabel}</span>
        </button>
      </div>

      <div className="row">
        {toast && (
          <span className={`badge ${toast.err ? 'err' : 'ok'}`}>{toast.text}</span>
        )}

        <button
          type="button"
          className="icon-btn small lang-toggle-btn"
          title={lang === 'zh' ? '当前中文，点击切换英文界面 (Switch to English)' : 'English UI active, click for Chinese (切换中文)'}
          aria-label={lang === 'zh' ? '切换英文界面' : 'Switch to Chinese'}
          onClick={toggleLang}
        >
          {lang === 'zh' ? '中' : 'EN'}
        </button>

        <button
          type="button"
          className="icon-btn small"
          title={theme === 'dark' ? tr('当前深色模式，点击切换浅色', 'Dark mode, click for light') : tr('当前浅色模式，点击切换深色', 'Light mode, click for dark')}
          aria-label={theme === 'dark' ? tr('切换浅色显示', 'Switch to light theme') : tr('切换深色显示', 'Switch to dark theme')}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? <Moon /> : <Sun />}
        </button>

        <div className="exec-switch" role="group" aria-label={tr('模型加载方式', 'Execution mode')}>
          <button
            type="button"
            className={`exec-btn ${singleActive ? 'active' : ''}`}
            disabled={locked || switching}
            title={tr(
              '每次生成按需加载模型，跑完自动释放 100% 显存（支持全模式与实时采样预览）',
              'Load model per job and release 100% VRAM after completion',
            )}
            onClick={() => void handleSingleClick()}
          >
            {tr('单次加载', 'Single')}
          </button>
          <button
            type="button"
            className={`serve-progress-btn ${isResidentReady ? 'ready' : isResidentLoading ? 'loading' : ''}`}
            disabled={locked}
            title={
              isResidentReady
                ? tr('模型常驻已就绪（点击停止并切回单次加载）', 'Resident engine ready (click to stop)')
                : isResidentLoading
                  ? tr('正在加载模型权重到显存…（点击可中止）', 'Loading weights into VRAM… (click to cancel)')
                  : tr('点击启动模型常驻（权重与参考前缀常驻显存，连续生成更快）', 'Start resident server for faster sequential renders')
            }
            onClick={() => void handleResidentClick()}
          >
            {(isResidentLoading || isResidentReady) && (
              <svg
                className="serve-border-svg"
                viewBox="0 0 100 28"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect
                  className="serve-border-progress"
                  x="1"
                  y="1"
                  width="98"
                  height="26"
                  rx="3"
                  ry="3"
                  pathLength={100}
                  strokeDasharray="100"
                  strokeDashoffset={Math.max(0, 100 - loadPct)}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            <span>{tr('模型常驻', 'Resident')}</span>
          </button>
        </div>

        <button type="button" className="small" onClick={onOpenParamPreview}>
          <Terminal /> {tr('命令预览', 'CLI')}
        </button>
        <button
          type="button"
          className={`small ${apiConfigured ? 'active-pill' : ''}`}
          title={tr('配置外部视觉大模型 API 与实时模型列表', 'Configure Vision LLM API & Live Models')}
          onClick={onOpenApiSettings}
        >
          <KeyRound /> API
        </button>
        <button type="button" className="icon-btn small" title={tr('刷新模型、素材与硬件状态', 'Refresh models, assets & GPU')} onClick={onRefreshAll}>
          <RefreshCw />
        </button>
        <button type="button" className="small" onClick={onOpenSettings}>
          <Settings2 /> {tr('设置', 'Settings')}
        </button>
        <button
          type="button"
          className="small warning-outline"
          disabled={freeing || locked}
          title={tr('调用 tela serve POST /free 立即释放显存', 'Release VRAM via tela serve POST /free')}
          onClick={() => void handleFreeVram()}
        >
          <Zap /> {freeing ? tr('释放中…', 'Freeing…') : tr('释放显存', 'Free VRAM')}
        </button>
        <button
          type="button"
          className="small danger-outline"
          title={tr('安全停止 TELA Studio 后台服务并退出', 'Stop TELA Studio server and exit')}
          onClick={onRequestExit}
        >
          <LogOut /> {tr('退出', 'Exit')}
        </button>
      </div>
    </header>
  );
}
