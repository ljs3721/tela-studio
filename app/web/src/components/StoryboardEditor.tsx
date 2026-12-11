import { useState } from 'react';
import { Code2, LayoutList, Plus, Trash2 } from 'lucide-react';
import type { StoryboardShot } from '../api/client';
import { useI18n } from '../i18n';

export interface StoryboardDraft {
  useRawJson: boolean;
  shots: StoryboardShot[];
  rawJson: string;
}

export function StoryboardEditor({
  value,
  onChange,
}: {
  value: StoryboardDraft;
  onChange: (next: StoryboardDraft) => void;
}) {
  const { tr } = useI18n();
  const [jsonError, setJsonError] = useState('');

  function switchMode(useRaw: boolean) {
    if (useRaw && !value.useRawJson) {
      onChange({ ...value, useRawJson: true, rawJson: JSON.stringify(value.shots, null, 2) });
      setJsonError('');
    } else if (!useRaw && value.useRawJson) {
      try {
        const parsed = JSON.parse(value.rawJson);
        if (Array.isArray(parsed)) {
          onChange({ ...value, useRawJson: false, shots: parsed as StoryboardShot[] });
          setJsonError('');
          return;
        }
        setJsonError(tr('JSON 顶层必须是镜头数组，切回可视化编辑器前请修正，或继续使用 JSON 模式', 'Top-level JSON must be an array of shot objects to switch back to Visual mode'));
      } catch {
        setJsonError(tr('JSON 格式无效，无法切回可视化模式', 'Invalid JSON format; cannot switch back to Visual mode'));
      }
    }
  }

  function updateShot(idx: number, patch: Partial<StoryboardShot>) {
    onChange({
      ...value,
      shots: value.shots.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    });
  }

  return (
    <div className="stack-sm" style={{ background: 'var(--bg-inset)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', padding: 10 }}>
      <div className="row-between">
        <span className="section-accent-title">{tr('多镜头分镜脚本', 'Storyboard Shots')}</span>
        <div className="row">
          <button type="button" className={`small ${!value.useRawJson ? 'active-pill' : ''}`} onClick={() => switchMode(false)}>
            <LayoutList /> {tr('可视化', 'Visual')}
          </button>
          <button type="button" className={`small ${value.useRawJson ? 'active-pill' : ''}`} onClick={() => switchMode(true)}>
            <Code2 /> Raw JSON
          </button>
        </div>
      </div>

      {jsonError && <div className="banner error">{jsonError}</div>}

      {value.useRawJson ? (
        <textarea
          className="mono"
          rows={10}
          style={{ fontSize: 12 }}
          placeholder='[{"prompt": "Shot 1 ...", "frames": 73}, {"prompt": "Shot 2 ...", "frames": 73}]'
          value={value.rawJson}
          onChange={e => onChange({ ...value, rawJson: e.currentTarget.value })}
        />
      ) : (
        <div className="stack-sm">
          {value.shots.map((shot, idx) => (
            <div key={idx} className="lora-slot">
              <div className="row-between">
                <span className="label mono">Shot #{idx + 1}</span>
                {value.shots.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={tr('删除镜头', 'Delete shot')}
                    onClick={() => onChange({ ...value, shots: value.shots.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                placeholder={tr(`描述镜头 #${idx + 1} 的画面、运镜与声音…`, `Describe Shot #${idx + 1} visuals, camera motion & audio…`)}
                value={shot.prompt}
                onChange={e => updateShot(idx, { prompt: e.currentTarget.value })}
              />
              <div className="fields three">
                <label className="field">
                  <span className="label">{tr('帧数 (17k+5)', 'Frames (17k+5)')}</span>
                  <input
                    type="number"
                    min={5}
                    step={17}
                    value={shot.frames ?? 73}
                    onChange={e => updateShot(idx, { frames: Number(e.currentTarget.value) || 73 })}
                  />
                </label>
                <label className="field">
                  <span className="label">Seed</span>
                  <input
                    type="number"
                    value={shot.seed ?? -1}
                    onChange={e => updateShot(idx, { seed: Number(e.currentTarget.value) })}
                  />
                </label>
                <label className="field">
                  <span className="label">{tr('步数 (可选)', 'Steps (opt.)')}</span>
                  <input
                    type="number"
                    min={1}
                    placeholder={tr('默认', 'Default')}
                    value={shot.steps ?? ''}
                    onChange={e => updateShot(idx, { steps: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })}
                  />
                </label>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="small"
            onClick={() => onChange({ ...value, shots: [...value.shots, { prompt: '', frames: 73, seed: -1 }] })}
          >
            <Plus /> {tr('添加新镜头', 'Add Shot')}
          </button>
        </div>
      )}
    </div>
  );
}
