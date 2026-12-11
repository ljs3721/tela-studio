import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Check,
  HelpCircle,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { api, errorMessage } from '../api/client';
import { useI18n } from '../i18n';
import { Modal } from './Controls';
import type { SelectedMedia } from './MediaPicker';

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0.00s';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m > 0 ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)}s`;
}

export function MediaTrimmerModal({
  item,
  showRefOptions,
  onSave,
  onClose,
}: {
  item: SelectedMedia;
  showRefOptions?: boolean;
  onSave: (patch: Partial<SelectedMedia>) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const isVideo = item.kind === 'video';
  const mediaSrc = item.url || `/api/input/browse-file?path=${encodeURIComponent(item.absPath)}`;

  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  const [duration, setDuration] = useState(0);
  const [fps, setFps] = useState<number | null>(null);
  const [hasAudio, setHasAudio] = useState(true);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [waveLoading, setWaveLoading] = useState(true);

  const [startSec, setStartSec] = useState<number>(item.trimStart ?? 0);
  const [endSec, setEndSec] = useState<number>(item.trimEnd ?? 0);
  const [currentTime, setCurrentTime] = useState<number>(item.trimStart ?? 0);
  const [playing, setPlaying] = useState(false);
  const [loopRange, setLoopRange] = useState(true);
  const [muted, setMuted] = useState(false);

  // Waveform zoom & pan viewport (0..1 normalized)
  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0); // 0 .. (1 - 1/zoom)

  // TELA reference metadata
  const [windowSpec, setWindowSpec] = useState(item.windowSpec ?? '');
  const [refSize, setRefSize] = useState(item.size ?? '');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const viewSpan = 1 / Math.max(1, zoom);
  const maxViewStart = Math.max(0, 1 - viewSpan);
  const clampedViewStart = Math.min(viewStart, maxViewStart);

  // Load waveform + accurate duration via ffprobe/ffmpeg
  useEffect(() => {
    let cancelled = false;
    setWaveLoading(true);
    api.mediaWaveform(item.absPath, 1200)
      .then(res => {
        if (cancelled) return;
        setHasAudio(res.hasAudio);
        setPeaks(res.peaks);
        setFps(res.fps);
        if (res.durationSec > 0) {
          setDuration(res.durationSec);
          const initStart = item.trimStart !== undefined ? Math.min(item.trimStart, Math.max(0, res.durationSec - 0.05)) : 0;
          const initEnd =
            item.trimEnd !== undefined && item.trimEnd > initStart
              ? Math.min(item.trimEnd, res.durationSec)
              : res.durationSec;
          setStartSec(Number(initStart.toFixed(2)));
          setEndSec(Number(initEnd.toFixed(2)));
          setCurrentTime(initStart);
          if (mediaRef.current) {
            mediaRef.current.currentTime = initStart;
          }
        }
      })
      .catch(error => {
        if (!cancelled) setErr(errorMessage(error, tr('读取音视频波形失败', 'Failed to decode waveform')));
      })
      .finally(() => {
        if (!cancelled) setWaveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item.absPath, item.trimStart, item.trimEnd, tr]);

  const seekTo = useCallback((t: number) => {
    const clamped = Math.max(0, Math.min(duration || 0, t));
    setCurrentTime(clamped);
    if (mediaRef.current && Number.isFinite(clamped)) {
      mediaRef.current.currentTime = clamped;
    }
  }, [duration]);

  // Playback loop constrained to [startSec, endSec]
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    let rafId = 0;
    const tick = () => {
      if (!el.paused) {
        const cur = el.currentTime;
        setCurrentTime(cur);
        if (endSec > startSec && cur >= endSec - 0.015) {
          if (loopRange) {
            el.currentTime = startSec;
            setCurrentTime(startSec);
          } else {
            el.pause();
            el.currentTime = endSec;
            setCurrentTime(endSec);
            setPlaying(false);
            return;
          }
        }
        rafId = requestAnimationFrame(tick);
      }
    };
    const onPlay = () => {
      setPlaying(true);
      if (el.currentTime < startSec - 0.02 || el.currentTime >= endSec - 0.02) {
        el.currentTime = startSec;
      }
      rafId = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(rafId);
    };
    const onLoadedMeta = () => {
      if (!duration && Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
        if (endSec <= 0) setEndSec(Number(el.duration.toFixed(2)));
      }
    };
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onPause);
    el.addEventListener('loadedmetadata', onLoadedMeta);
    return () => {
      cancelAnimationFrame(rafId);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onPause);
      el.removeEventListener('loadedmetadata', onLoadedMeta);
    };
  }, [duration, startSec, endSec, loopRange]);

  function togglePlay() {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.currentTime < startSec || el.currentTime >= endSec - 0.03) {
        el.currentTime = startSec;
      }
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  }

  // Draw 132px high-DPI waveform canvas with dimmed out-of-range masks, selection highlight, time ruler & playhead
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width));
    const height = Math.max(100, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#0D1117';
    ctx.fillRect(0, 0, width, height);

    const rulerH = 20;
    const waveTop = rulerH;
    const waveH = height - rulerH;
    const midY = waveTop + waveH / 2;

    // Time ruler background & ticks
    ctx.fillStyle = '#131922';
    ctx.fillRect(0, 0, width, rulerH);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, rulerH);
    ctx.lineTo(width, rulerH);
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    const safeDur = Math.max(0.01, duration);
    const vStartSec = clampedViewStart * safeDur;
    const vEndSec = (clampedViewStart + viewSpan) * safeDur;
    const vDur = Math.max(0.01, vEndSec - vStartSec);

    const timeToX = (t: number) => ((t - vStartSec) / vDur) * width;

    // Draw ruler ticks
    const tickCount = 8;
    ctx.fillStyle = '#8B95A7';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= tickCount; i++) {
      const t = vStartSec + (vDur * i) / tickCount;
      const x = (width * i) / tickCount;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(x, rulerH - 5);
      ctx.lineTo(x, rulerH);
      ctx.stroke();
      const label = fmtTime(t);
      const tx = i === 0 ? 4 : i === tickCount ? x - ctx.measureText(label).width - 4 : x - ctx.measureText(label).width / 2;
      ctx.fillText(label, Math.max(2, tx), rulerH / 2);
    }

    const selX1 = timeToX(startSec);
    const selX2 = timeToX(endSec);

    // Selected range highlight fill
    const clipX1 = Math.max(0, Math.min(width, selX1));
    const clipX2 = Math.max(0, Math.min(width, selX2));
    if (clipX2 > clipX1) {
      ctx.fillStyle = 'rgba(46, 230, 166, 0.12)';
      ctx.fillRect(clipX1, waveTop, clipX2 - clipX1, waveH);
    }

    // Draw waveform peaks (zero-latency viewport slice)
    if (peaks.length > 0 && hasAudio) {
      const startIdx = Math.floor(clampedViewStart * peaks.length);
      const endIdx = Math.min(peaks.length, Math.ceil((clampedViewStart + viewSpan) * peaks.length));
      const visibleCount = Math.max(1, endIdx - startIdx);
      const barW = Math.max(1, width / visibleCount);
      const maxAmp = waveH * 0.44;

      for (let px = 0; px < width; px++) {
        const norm = clampedViewStart + (px / width) * viewSpan;
        const idx = Math.min(peaks.length - 1, Math.max(0, Math.floor(norm * peaks.length)));
        const peak = peaks[idx] ?? 0;
        const t = norm * safeDur;
        const inside = t >= startSec && t <= endSec;
        const barH = Math.max(1.5, peak * maxAmp);
        ctx.fillStyle = inside ? '#2EE6A6' : 'rgba(139, 149, 167, 0.32)';
        ctx.fillRect(px, midY - barH, Math.min(barW, 1.5), barH * 2);
      }
    } else if (!waveLoading) {
      ctx.fillStyle = 'rgba(139, 149, 167, 0.55)';
      ctx.font = '12px sans-serif';
      const msg = hasAudio
        ? tr('正在绘制波形…', 'Rendering waveform…')
        : tr('该视频无音轨（仍可拖动下方起止手柄精确裁剪画面时段）', 'No audio track (drag IN/OUT handles to trim video timeline)');
      const tw = ctx.measureText(msg).width;
      ctx.fillText(msg, Math.max(12, (width - tw) / 2), midY);
    }

    // Dimmed masks outside selected range
    ctx.fillStyle = 'rgba(7, 10, 14, 0.58)';
    if (clipX1 > 0) ctx.fillRect(0, waveTop, clipX1, waveH);
    if (clipX2 < width) ctx.fillRect(clipX2, waveTop, width - clipX2, waveH);

    // Playhead cursor
    const playX = timeToX(currentTime);
    if (playX >= 0 && playX <= width) {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(playX, waveTop);
      ctx.lineTo(playX, height);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }, [peaks, hasAudio, waveLoading, duration, startSec, endSec, currentTime, clampedViewStart, viewSpan, tr]);

  // Dragging handles / selection body / click-to-seek on the waveform timeline
  function handleTimelinePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!timelineRef.current || duration <= 0) return;
    e.preventDefault();
    const rect = timelineRef.current.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const vStartSec = clampedViewStart * duration;
    const vDur = viewSpan * duration;
    const xToTime = (clientX: number) => {
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / width));
      return vStartSec + frac * vDur;
    };
    const timeToX = (t: number) => ((t - vStartSec) / vDur) * width;

    const clickX = e.clientX - rect.left;
    const startX = timeToX(startSec);
    const endX = timeToX(endSec);
    const hitTol = 14;

    let mode: 'start' | 'end' | 'move' | 'seek' = 'seek';
    if (Math.abs(clickX - startX) <= hitTol && Math.abs(clickX - startX) <= Math.abs(clickX - endX)) {
      mode = 'start';
    } else if (Math.abs(clickX - endX) <= hitTol) {
      mode = 'end';
    } else if (e.shiftKey && clickX > startX && clickX < endX) {
      mode = 'move';
    }

    const originTime = xToTime(e.clientX);
    const origStart = startSec;
    const origEnd = endSec;
    const selLen = origEnd - origStart;

    if (mode === 'seek') {
      seekTo(originTime);
    }

    const onMove = (ev: PointerEvent) => {
      const t = xToTime(ev.clientX);
      if (mode === 'start') {
        const nextStart = Number(Math.max(0, Math.min(origEnd - 0.05, t)).toFixed(2));
        setStartSec(nextStart);
        seekTo(nextStart);
      } else if (mode === 'end') {
        const nextEnd = Number(Math.min(duration, Math.max(origStart + 0.05, t)).toFixed(2));
        setEndSec(nextEnd);
        seekTo(nextEnd);
      } else if (mode === 'move') {
        const delta = t - originTime;
        const nextStart = Number(Math.max(0, Math.min(duration - selLen, origStart + delta)).toFixed(2));
        const nextEnd = Number((nextStart + selLen).toFixed(2));
        setStartSec(nextStart);
        setEndSec(nextEnd);
        seekTo(nextStart);
      } else {
        seekTo(t);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  const trimmedDuration = Math.max(0, endSec - startSec);
  const isTrimmed = duration > 0 && (startSec > 0.02 || endSec < duration - 0.02);

  // Convert start/end handle positions in current zoom viewport (0..100%)
  const safeDur = Math.max(0.01, duration);
  const vStartSec = clampedViewStart * safeDur;
  const vDur = Math.max(0.01, viewSpan * safeDur);
  const startPct = ((startSec - vStartSec) / vDur) * 100;
  const endPct = ((endSec - vStartSec) / vDur) * 100;

  async function handleApply() {
    setErr('');
    if (isVideo && refSize.trim() && !/^\d+(?:\.\d+)?mp$/i.test(refSize.trim())) {
      setErr(tr('参考视频尺寸后缀必须为 <数值>mp 格式（例如 0.25mp、0.5mp、0.92mp），不支持 WxH', 'Video ref size must use <float>mp format (e.g. 0.5mp), not WxH'));
      return;
    }

    const cleanWindow = windowSpec.trim().replace(/^:?w/i, '');
    const cleanSize = isVideo ? refSize.trim() : undefined;

    if (!isTrimmed) {
      onSave({
        windowSpec: cleanWindow || undefined,
        size: cleanSize || undefined,
        trimStart: undefined,
        trimEnd: undefined,
        trimDuration: undefined,
        trimmedAbsPath: undefined,
      });
      onClose();
      return;
    }

    setSaving(true);
    try {
      const res = await api.trimMedia(item.absPath, startSec, endSec);
      onSave({
        windowSpec: cleanWindow || undefined,
        size: cleanSize || undefined,
        trimStart: startSec,
        trimEnd: endSec,
        trimDuration: res.durationSec,
        trimmedAbsPath: res.trimmedAbsPath,
      });
      onClose();
    } catch (error) {
      setErr(errorMessage(error, tr('裁剪素材失败', 'Failed to trim media')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`${isVideo ? tr('参考视频裁剪与设置', 'Video Reference Trimmer & Settings') : tr('参考音频波形裁剪与设置', 'Audio Waveform Trimmer & Settings')} · ${item.fileName}`}
      wide
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              if (duration > 0) {
                setStartSec(0);
                setEndSec(Number(duration.toFixed(2)));
                seekTo(0);
              }
            }}
          >
            <RotateCcw /> {tr('重置全长', 'Reset Full')}
          </button>
          <button type="button" onClick={onClose}>{tr('取消', 'Cancel')}</button>
          <button type="button" className="primary" disabled={saving || duration <= 0} onClick={() => void handleApply()}>
            <Check />
            {saving
              ? tr('正在 FFmpeg 精准裁剪…', 'Trimming via FFmpeg…')
              : isTrimmed
                ? tr(`应用裁剪 (${trimmedDuration.toFixed(2)}s) 并保存`, `Apply Trim (${trimmedDuration.toFixed(2)}s)`)
                : tr('保存设置', 'Save Settings')}
          </button>
        </>
      }
    >
      <div className="stack">
        {/* Video or Audio Preview Player */}
        {isVideo ? (
          <div className="trimmer-video-stage">
            <video
              ref={mediaRef}
              src={mediaSrc}
              muted={muted}
              playsInline
              preload="auto"
              onClick={togglePlay}
            />
          </div>
        ) : (
          <audio ref={mediaRef} src={mediaSrc} muted={muted} preload="auto" />
        )}

        {/* Transport Bar */}
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="small primary" onClick={togglePlay}>
              {playing ? <Pause /> : <Play />}
              {playing ? tr('暂停', 'Pause') : tr('试听 / 预览选区', 'Play Selection')}
            </button>
            <button
              type="button"
              className={`small ${loopRange ? 'active-pill' : ''}`}
              title={tr('循环播放选区片段', 'Loop selected range')}
              onClick={() => setLoopRange(v => !v)}
            >
              <Repeat /> {tr('循环选区', 'Loop')}
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={muted ? tr('取消静音', 'Unmute') : tr('静音', 'Mute')}
              onClick={() => setMuted(v => !v)}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
          </div>
          <div className="row mono" style={{ gap: 10, fontSize: 11.5 }}>
            <span className="dim">{tr('当前', 'Now')}: <strong style={{ color: 'var(--accent-warning)' }}>{fmtTime(currentTime)}</strong></span>
            <span className="dim">{tr('总长', 'Total')}: {fmtTime(duration)}{fps ? ` · ${fps}fps` : ''}</span>
            <span className="badge ok">
              <Scissors style={{ width: 11, height: 11 }} />
              {fmtTime(startSec)} – {fmtTime(endSec)} ({trimmedDuration.toFixed(2)}s)
            </span>
          </div>
        </div>

        {/* 132px Interactive Waveform + Dual-Handle Trimmer */}
        <div
          ref={timelineRef}
          className="trimmer-wave-box"
          onPointerDown={handleTimelinePointerDown}
        >
          <canvas ref={canvasRef} className="trimmer-wave-canvas" />
          {startPct >= -2 && startPct <= 102 && (
            <div
              className="trimmer-handle start"
              style={{ left: `${Math.max(0, Math.min(100, startPct))}%` }}
              title={tr('拖动调整起始点 (IN)', 'Drag start handle (IN)')}
            >
              <span>IN</span>
            </div>
          )}
          {endPct >= -2 && endPct <= 102 && (
            <div
              className="trimmer-handle end"
              style={{ left: `${Math.max(0, Math.min(100, endPct))}%` }}
              title={tr('拖动调整结束点 (OUT)', 'Drag end handle (OUT)')}
            >
              <span>OUT</span>
            </div>
          )}
        </div>

        {/* Zoom & Pan Sliders (Zero-Latency Viewport Control) */}
        <div className="fields two" style={{ alignItems: 'center' }}>
          <label className="row" style={{ gap: 8 }}>
            <span className="label" style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ZoomIn style={{ width: 12, height: 12 }} /> {tr('波形缩放', 'Zoom')} ({zoom}x)
            </span>
            <input
              type="range"
              min={1}
              max={40}
              step={1}
              value={zoom}
              style={{ flex: 1 }}
              onChange={e => {
                const nextZoom = Number(e.currentTarget.value);
                const center = clampedViewStart + viewSpan / 2;
                const nextSpan = 1 / nextZoom;
                const nextStart = Math.max(0, Math.min(1 - nextSpan, center - nextSpan / 2));
                setZoom(nextZoom);
                setViewStart(nextStart);
              }}
            />
          </label>
          <div className="row" style={{ gap: 8 }}>
            <span className="label" style={{ whiteSpace: 'nowrap' }}>{tr('视窗位置', 'Pan')}</span>
            <input
              type="range"
              min={0}
              max={Math.max(0.0001, maxViewStart)}
              step={0.001}
              disabled={zoom <= 1}
              value={clampedViewStart}
              style={{ flex: 1 }}
              onChange={e => setViewStart(Number(e.currentTarget.value))}
            />
            <button
              type="button"
              className="small"
              disabled={zoom <= 1}
              onClick={() => { setZoom(1); setViewStart(0); }}
            >
              {tr('全览', '1x')}
            </button>
          </div>
        </div>

        {/* Exact Numeric IN / OUT / Duration Controls */}
        <div className="fields three">
          <div className="field">
            <div className="row-between">
              <span className="label">{tr('起始时间 (秒)', 'Start (s)')}</span>
              <button
                type="button"
                className="small"
                style={{ minHeight: 19, height: 19, fontSize: 10, padding: '0 5px' }}
                onClick={() => {
                  const v = Number(Math.max(0, Math.min(endSec - 0.05, currentTime)).toFixed(2));
                  setStartSec(v);
                }}
              >
                {tr('设当前点', 'Set Now')}
              </button>
            </div>
            <input
              type="number"
              className="mono"
              min={0}
              max={Math.max(0, endSec - 0.05)}
              step={0.05}
              value={startSec}
              onChange={e => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v)) {
                  const clamped = Math.max(0, Math.min(endSec - 0.05, v));
                  setStartSec(clamped);
                  seekTo(clamped);
                }
              }}
            />
          </div>

          <div className="field">
            <div className="row-between">
              <span className="label">{tr('结束时间 (秒)', 'End (s)')}</span>
              <button
                type="button"
                className="small"
                style={{ minHeight: 19, height: 19, fontSize: 10, padding: '0 5px' }}
                onClick={() => {
                  const v = Number(Math.min(duration, Math.max(startSec + 0.05, currentTime)).toFixed(2));
                  setEndSec(v);
                }}
              >
                {tr('设当前点', 'Set Now')}
              </button>
            </div>
            <input
              type="number"
              className="mono"
              min={startSec + 0.05}
              max={duration || 9999}
              step={0.05}
              value={endSec}
              onChange={e => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v)) {
                  const clamped = Math.min(duration || v, Math.max(startSec + 0.05, v));
                  setEndSec(clamped);
                  seekTo(clamped);
                }
              }}
            />
          </div>

          <label className="field">
            <span className="label">{tr('裁剪时长 (秒)', 'Trim Duration (s)')}</span>
            <input
              type="number"
              className="mono"
              min={0.05}
              max={duration || 9999}
              step={0.05}
              value={Number(trimmedDuration.toFixed(2))}
              onChange={e => {
                const d = Number(e.currentTarget.value);
                if (Number.isFinite(d) && d >= 0.05) {
                  setEndSec(Number(Math.min(duration || startSec + d, startSec + d).toFixed(2)));
                }
              }}
            />
          </label>
        </div>

        {/* TELA Reference Options: Active Windows (:w) + Video Ref Size (:mp) */}
        {showRefOptions && (
          <div className={isVideo ? 'fields two' : 'field'} style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
            <label className="field">
              <span className="tip-wrap label">
                <span>{tr('生效时段 (:w，长视频分段限定)', 'Active Windows (:w)')}</span>
                <HelpCircle style={{ width: 12, height: 12, color: 'var(--accent-primary)' }} />
                <span className="tip-bubble">
                  {tr(
                    '长视频分段渲染时（0 开始计数，第 1 段为 0），可限定该参考仅在指定分段生效。示例：0（仅第1段）、0-2（第1~3段）、0,2（第1与第3段）；留空全程生效。',
                    'For multi-window long videos (0-based): 0 = window 1 only, 0-2 = windows 1-3, 0,2 = windows 1 & 3. Empty = all windows.',
                  )}
                </span>
              </span>
              <input
                type="text"
                className="mono"
                placeholder={tr('留空全程生效，如 0 或 0-2', 'Empty = all windows, e.g. 0 or 0-2')}
                value={windowSpec}
                onChange={e => setWindowSpec(e.currentTarget.value)}
              />
            </label>

            {isVideo && (
              <label className="field">
                <span className="tip-wrap label">
                  <span>{tr('参考视频编码像素量 (:mp)', 'Video Ref Size (:mp)')}</span>
                  <HelpCircle style={{ width: 12, height: 12, color: 'var(--accent-primary)' }} />
                  <span className="tip-bubble">
                    {tr(
                      'TELA 默认对 Ref2VA 参考视频按 0.25mp（16:9 约 672×384）编码，不是上限！可填 0.5mp / 0.92mp 提升参考清晰度（必须用 mp 单位，不能写 WxH；越大显存占用越高）。',
                      'Default Ref2VA video ref size is 0.25mp (~672x384 at 16:9), not a hard cap! Enter 0.5mp or 0.92mp for sharper refs (must be <float>mp, not WxH).',
                    )}
                  </span>
                </span>
                <input
                  type="text"
                  className="mono"
                  placeholder={tr('留空默认 0.25mp（可填 0.5mp / 0.92mp）', 'Default 0.25mp (e.g. 0.5mp / 0.92mp)')}
                  value={refSize}
                  onChange={e => setRefSize(e.currentTarget.value)}
                />
              </label>
            )}
          </div>
        )}

        {err && <div className="banner error">{err}</div>}
      </div>
    </Modal>
  );
}
