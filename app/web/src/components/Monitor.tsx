import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Box,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Monitor as MonitorIcon,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api, type JobRecord } from '../api/client';
import type { StreamState } from '../api/useJobStream';
import { useI18n } from '../i18n';
import { formatDuration, framesToSeconds } from '../lib/math';

export const isJobActive = (job?: JobRecord) => job?.status === 'queued' || job?.status === 'running';

const clockFmt = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const errPattern = /\b(?:error|failed|fatal|not found|unknown option|exception|out of memory)\b|^tela:/i;

export function Monitor({
  job,
  jobs,
  stream,
  targetWidth,
  targetHeight,
  targetIsImage,
  outputPreviewRelPath,
  onSelect,
  onDelete,
}: {
  job?: JobRecord;
  jobs: JobRecord[];
  stream: StreamState;
  targetWidth: number;
  targetHeight: number;
  targetIsImage: boolean;
  outputPreviewRelPath?: string;
  onSelect: (id: string) => void;
  onDelete: (job: JobRecord) => void;
}) {
  const { tr } = useI18n();
  const running = isJobActive(job);
  const [now, setNow] = useState(Date.now);
  const [follow, setFollow] = useState(true);
  const [hoverLog, setHoverLog] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const statusLabels: Record<JobRecord['status'], string> = {
    queued: tr('排队中', 'Queued'),
    running: tr('生成中', 'Rendering'),
    completed: tr('已完成', 'Completed'),
    failed: tr('已失败', 'Failed'),
    cancelled: tr('已取消', 'Cancelled'),
  };

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running, job?.startedAt]);

  useEffect(() => {
    if (follow && !hoverLog && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [stream.logs, follow, hoverLog]);

  const elapsed = job?.startedAt ? Math.max(0, Math.floor((now - Date.parse(job.startedAt)) / 1000)) : 0;
  const elapsedDone = formatDuration(job?.startedAt, job?.finishedAt);
  const progress = stream.progress?.progress ?? job?.progress ?? 0;
  const stageText = stream.progress?.stage ?? job?.stage ?? (running ? tr('正在推理…', 'Rendering…') : tr('待机', 'Idle'));

  const showOutput = job?.status === 'completed' && job.outputUrl;
  const isImageOut = job?.outputKind === 'image';
  const isSafetensorsOut = job?.outputKind === 'safetensors';

  const dimW = job?.request?.width ?? targetWidth;
  const dimH = job?.request?.height ?? targetHeight;

  return (
    <section className="panel-col monitor-col" aria-label={tr('预览区', 'Preview')}>
      <div className="panel-head">
        <h2><MonitorIcon /> {tr('预览区', 'Preview')}</h2>
        <div className="row">
          <span className={`badge ${running ? 'ok' : job?.status === 'failed' ? 'err' : ''}`}>
            {job ? statusLabels[job.status] : tr('待机', 'Idle')}
          </span>
          <button type="button" className="small" onClick={() => void api.openFolder('output')}>
            <FolderOpen /> {tr('输出目录', 'Output Dir')}
          </button>
        </div>
      </div>

      {job && (
        <div className="preview-head-meta mono">
          {job.outputFilename && <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{job.outputFilename}</span>}
          {job.request && (
            <>
              <span>{job.request.width}×{job.request.height}</span>
              <span>{job.request.frames === 1 ? tr('1 帧', '1 frame') : `${framesToSeconds(job.request.frames).toFixed(2)}s`}</span>
              <span>Seed {job.request.seed === undefined || job.request.seed < 0 ? tr('随机', 'Random') : job.request.seed}</span>
            </>
          )}
          {elapsedDone && <span>{tr('耗时', 'Elapsed')} {elapsedDone}</span>}
        </div>
      )}

      {/* Stage */}
      <div className="monitor-stage">
        {showOutput && isImageOut ? (
          <img
            key={job.id}
            className="stage-media"
            src={job.outputUrl}
            alt={job.outputFilename ?? tr('生成图像', 'Rendered image')}
          />
        ) : showOutput && !isSafetensorsOut ? (
          <video
            key={job.id}
            className="stage-media"
            src={job.outputUrl}
            controls
            loop
            playsInline
            preload="metadata"
          />
        ) : job?.status === 'completed' && isSafetensorsOut ? (
          <div className="banner success" style={{ maxWidth: 420, textAlign: 'center', padding: 18 }}>
            <Box style={{ width: 28, height: 28, margin: '0 auto 8px' }} />
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              {job.kind === 'refmod'
                ? tr('RefMod 潜空间模块构建完成', 'RefMod Module Built')
                : job.kind === 'quantize'
                  ? tr('模型量化完成', 'Model Quantization Complete')
                  : tr('Latent 渲染完成', 'Latent Render Complete')}
            </div>
            <div className="mono" style={{ fontSize: 11.5 }}>{job.outputPath}</div>
          </div>
        ) : running && stream.preview ? (
          <>
            <img
              className="stage-media"
              src={stream.preview.dataUrl}
              width={stream.preview.width}
              height={stream.preview.height}
              alt={tr('实时采样预览', 'Live sampling preview')}
              style={{ imageRendering: 'pixelated', width: '75%' }}
            />
            <span className="badge ok" style={{ position: 'absolute', top: 10, left: 12 }}>
              {tr('实时采样预览', 'Live Preview')}
            </span>
          </>
        ) : (
          <div className="stage-guide" style={{ '--guide-ratio': `${dimW} / ${dimH}` } as CSSProperties}>
            <span className="mono" style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              {dimW} × {dimH}
            </span>
            <span className="dim" style={{ fontSize: 12 }}>
              {job && job.status !== 'completed' ? statusLabels[job.status] : tr('准备就绪', 'Ready')}
            </span>
            <span className="dim mono" style={{ fontSize: 11, textAlign: 'center', padding: '0 8px' }}>
              {tr('输出路径：', 'Output: ')}
              {outputPreviewRelPath ?? (targetIsImage ? 'H3-Image/H3-Image-YYYYMMDD-0001.png' : 'Ref2VA/Ref2VA-YYYYMMDD-0001.mp4')}
            </span>
          </div>
        )}

        {running && (
          <div className="progress-overlay">
            <div className="row-between mono" style={{ fontSize: 12 }}>
              <span>{stageText}</span>
              <span>{progress}% · {tr('已用', 'Elapsed')} {elapsed}s</span>
            </div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${Math.min(100, Math.max(2, progress))}%` }} />
            </div>
          </div>
        )}
      </div>

      {job?.error && (
        <div style={{ padding: '8px 14px 0' }}>
          <div className="banner error">{job.error}</div>
        </div>
      )}

      {/* Live SSE Logs */}
      <details className="disclosure" open={running} style={{ borderTop: '1px solid var(--border-subtle)' }}>
        <summary>
          <span className="row section-accent-title"><Terminal /> {tr('实时引擎日志', 'Live Engine Logs')} ({stream.logs.length})</span>
        </summary>
        <div>
          <div
            className="log-terminal mono"
            ref={logRef}
            onMouseEnter={() => setHoverLog(true)}
            onMouseLeave={() => setHoverLog(false)}
          >
            {stream.logs.length === 0 ? (
              <span className="dim">{running ? tr('正在等待引擎输出…', 'Waiting for engine output…') : tr('暂无日志输出。', 'No engine logs yet.')}</span>
            ) : (
              stream.logs.map((entry, idx) => (
                <div
                  key={idx}
                  className={
                    entry.stream === 'system'
                      ? 'log-line-system'
                      : errPattern.test(entry.line)
                        ? 'log-line-error'
                        : undefined
                  }
                >
                  {entry.line}
                </div>
              ))
            )}
          </div>
          <div className="row-between" style={{ padding: '5px 12px', background: 'var(--bg-panel)', borderTop: '1px solid var(--border-subtle)' }}>
            <label className="row muted" style={{ fontSize: 11.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={follow} onChange={e => setFollow(e.currentTarget.checked)} />
              {tr('自动滚屏（悬停暂停）', 'Auto-scroll (pause on hover)')}
            </label>
            <span className="dim mono" style={{ fontSize: 11 }}>
              {stream.connected ? tr('SSE 已连接', 'SSE Connected') : tr('重连中…', 'Reconnecting…')}
            </span>
          </div>
        </div>
      </details>

      {/* Session-Only Filmstrip History */}
      <div className="filmstrip-wrap">
        <div className="row-between">
          <span className="section-accent-title">{tr('本次成片记录', 'Session Outputs')}</span>
          <span className="dim mono" style={{ fontSize: 11 }}>{jobs.length} {tr('条', 'items')}</span>
        </div>
        <div className="filmstrip">
          {jobs.length === 0 ? (
            <span className="dim" style={{ fontSize: 12, padding: '8px 0' }}>
              {tr('本次启动软件后生成的成片将显示在这里。', 'Outputs generated during this session will appear here.')}
            </span>
          ) : (
            jobs.map((item, idx) => {
              const label = item.kind === 'render' ? (item.request?.mode ?? 'Render') : item.kind.toUpperCase();
              const dur = formatDuration(item.startedAt, item.finishedAt);
              return (
                <div
                  key={item.id}
                  className={`film-card ${job?.id === item.id ? 'selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(item.id)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSelect(item.id); }}
                >
                  <div className="media-thumb">
                    {item.status === 'completed' && item.outputUrl && item.outputKind === 'image' ? (
                      <img src={item.outputUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : item.status === 'completed' && item.outputUrl && item.outputKind === 'video' && idx < 8 ? (
                      <video
                        src={`${item.outputUrl}#t=0.05`}
                        preload="metadata"
                        muted
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : item.outputKind === 'image' ? (
                      <ImageIcon />
                    ) : item.outputKind === 'safetensors' ? (
                      <Box />
                    ) : (
                      <Film />
                    )}
                  </div>
                  <div className="media-chip-meta">
                    <span className="media-chip-name">{item.outputFilename || label}</span>
                    <span className="dim mono" style={{ fontSize: 10.5 }}>
                      {item.status === 'completed' ? clockFmt.format(new Date(item.createdAt)) : statusLabels[item.status]}
                      {dur ? ` · ${dur}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn small"
                    disabled={isJobActive(item)}
                    title={tr('删除记录', 'Delete record')}
                    onClick={e => {
                      e.stopPropagation();
                      onDelete(item);
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
