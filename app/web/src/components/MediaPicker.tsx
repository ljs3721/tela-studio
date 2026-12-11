import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardPaste,
  CornerLeftUp,
  FileCode2,
  Film,
  Folder,
  FolderOpen,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Music,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  api,
  errorMessage,
  type BrowseDirResponse,
  type InputMediaItem,
  type RefImageSizeMode,
  type RenderMode,
} from '../api/client';
import {
  computeRefImageEncoderSize,
  computeRefVideoEncoderSize,
  formatBytes,
} from '../lib/math';
import { useI18n } from '../i18n';
import { Modal, Segments } from './Controls';
import { MediaTrimmerModal } from './MediaTrimmerModal';

export type AllowedMediaKind = 'image' | 'video' | 'audio' | 'json' | 'safetensors';

export interface SelectedMedia {
  absPath: string;
  fileName: string;
  kind: AllowedMediaKind;
  width?: number;
  height?: number;
  url?: string;
  posterUrl?: string;
  size?: string; // only used for optional video ref override
  windowSpec?: string;
  trimStart?: number;
  trimEnd?: number;
  trimDuration?: number;
  trimmedAbsPath?: string;
}

function MediaIcon({ kind }: { kind: AllowedMediaKind }) {
  if (kind === 'image') return <ImageIcon />;
  if (kind === 'video') return <Film />;
  if (kind === 'audio') return <Music />;
  return <FileCode2 />;
}

export function InputLibraryModal({
  title,
  kinds,
  multiple,
  items,
  inputDir,
  onRefresh,
  onUploaded,
  onSelect,
  onSelectMany,
  onClose,
}: {
  title?: string;
  kinds?: AllowedMediaKind[];
  multiple?: boolean;
  items: InputMediaItem[];
  inputDir?: string;
  onRefresh: () => void;
  onUploaded?: (items: InputMediaItem[]) => void;
  onSelect?: (item: InputMediaItem) => void;
  onSelectMany?: (items: InputMediaItem[]) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const modalTitle = title ?? tr('选择素材（默认 input，可切换其它文件夹）', 'Select Media (defaults to input/, switch any folder)');
  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState<string>('all');
  const [uploading, setUploading] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<InputMediaItem[]>([]);
  const [browseState, setBrowseState] = useState<BrowseDirResponse | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isExternalDir = Boolean(browseState && !browseState.isInputDir);
  const activeDir = browseState?.dir ?? inputDir ?? 'input/';
  const activeItems = isExternalDir ? (browseState?.items ?? []) : items;
  const subdirs = isExternalDir ? (browseState?.subdirs ?? []) : [];

  useEffect(() => {
    // Keep external view fresh if user refreshes; default view uses `items` from inputDir
  }, [items]);

  async function loadFolder(dir?: string) {
    setBrowsing(true);
    setError('');
    try {
      const res = await api.browseInput(dir);
      setBrowseState(res.isInputDir ? null : res);
      if (res.isInputDir) onRefresh();
    } catch (err) {
      setError(errorMessage(err, '读取文件夹失败'));
    } finally {
      setBrowsing(false);
    }
  }

  async function handlePickOtherFolder() {
    setPickingFolder(true);
    setError('');
    try {
      const res = await api.pickInputFolder(browseState?.dir ?? inputDir);
      if (!res.cancelled && res.dir) {
        await loadFolder(res.dir);
      }
    } catch (err) {
      setError(errorMessage(err, '打开文件夹选择框失败'));
    } finally {
      setPickingFolder(false);
    }
  }

  function isInsideInputDir(absPath: string): boolean {
    if (!inputDir) return !isExternalDir;
    const normRoot = inputDir.replace(/[\\/]+$/, '').toLowerCase();
    const normFile = absPath.toLowerCase();
    return normFile.startsWith(normRoot + '\\') || normFile.startsWith(normRoot + '/');
  }

  const visible = activeItems.filter(item => {
    if (kinds && kinds.length > 0 && !kinds.includes(item.kind)) return false;
    if (filterKind !== 'all' && item.kind !== filterKind) return false;
    if (query.trim() && !item.relPath.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  async function finalizeSelected(chosen: InputMediaItem[]) {
    if (!chosen.length) return;
    const needsImport = chosen.some(item => !isInsideInputDir(item.absPath));
    let resolvedItems = chosen;

    if (needsImport) {
      setImporting(true);
      setError('');
      try {
        const res = await api.importInputPaths(chosen.map(item => item.absPath));
        resolvedItems = res.items;
        onUploaded?.(resolvedItems);
        onRefresh();
      } catch (err) {
        setError(errorMessage(err, '导入素材到 input 失败'));
        setImporting(false);
        return;
      } finally {
        setImporting(false);
      }
    }

    if (onSelectMany) {
      onSelectMany(resolvedItems);
    } else if (onSelect) {
      for (const item of resolvedItems) onSelect(item);
    }
    onClose();
  }

  function toggleCard(item: InputMediaItem) {
    if (importing) return;
    if (multiple && onSelectMany) {
      setSelectedOrder(prev => {
        const exists = prev.some(x => x.absPath === item.absPath);
        return exists ? prev.filter(x => x.absPath !== item.absPath) : [...prev, item];
      });
      return;
    }
    if (onSelect) {
      void finalizeSelected([item]);
    }
  }

  function confirmSelection() {
    if (!selectedOrder.length || importing) return;
    void finalizeSelected(selectedOrder);
  }

  async function handleFiles(files: FileList | null) {
    if (!files || !files.length) return;
    setUploading(true);
    setError('');
    try {
      const uploaded: InputMediaItem[] = [];
      for (const file of Array.from(files)) {
        const { item } = await api.uploadInput(file);
        uploaded.push(item);
      }
      onUploaded?.(uploaded);
      onRefresh();
      if (multiple && onSelectMany) {
        const valid = uploaded.filter(item => !kinds || kinds.length === 0 || kinds.includes(item.kind));
        if (valid.length > 0) {
          setSelectedOrder(prev => {
            const seen = new Set(prev.map(x => x.absPath));
            return [...prev, ...valid.filter(x => !seen.has(x.absPath))];
          });
        }
      }
    } catch (err) {
      setError(errorMessage(err, '上传失败'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <Modal
      title={modalTitle}
      wide
      onClose={onClose}
      footer={
        <div className="row-between" style={{ width: '100%', flexWrap: 'wrap', gap: 8 }}>
          <span className="muted mono" style={{ fontSize: 11 }}>
            {multiple && onSelectMany
              ? selectedOrder.length > 0
                ? tr(
                    `已按点选顺序选中 ${selectedOrder.length} 项：${selectedOrder.map((x, i) => `#${i + 1} ${x.fileName}`).join(' → ')}`,
                    `Selected ${selectedOrder.length} in order: ${selectedOrder.map((x, i) => `#${i + 1} ${x.fileName}`).join(' → ')}`,
                  )
                : tr(
                    '提示：依次点选素材（支持跨文件夹切换），角标序号即为引用顺序 (<Picture 1, 2, 3...>)',
                    'Tip: Click items in order (even across folders); badge numbers match <Picture 1, 2, 3...>',
                  )
              : tr(`当前目录：${activeDir}（共 ${visible.length} 项）`, `Folder: ${activeDir} (${visible.length} items)`)}
          </span>
          <div className="row">
            <button type="button" className="small" onClick={() => void api.openFolder('input')}>
              <FolderOpen /> {tr('打开 input', 'Open input')}
            </button>
            {multiple && onSelectMany && selectedOrder.length > 0 && (
              <button type="button" className="small" disabled={importing} onClick={() => setSelectedOrder([])}>
                {tr('清空选择', 'Clear')}
              </button>
            )}
            {multiple && onSelectMany ? (
              <button
                type="button"
                className="small primary"
                disabled={selectedOrder.length === 0 || importing}
                onClick={confirmSelection}
              >
                <Check /> {importing ? tr('正在按序导入…', 'Importing…') : tr(`按顺序添加 (${selectedOrder.length})`, `Add in Order (${selectedOrder.length})`)}
              </button>
            ) : (
              <button type="button" className="small" onClick={onClose}>{tr('关闭', 'Close')}</button>
            )}
          </div>
        </div>
      }
    >
      <div className="stack">
        {/* Directory Switch Bar */}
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
              title={activeDir}
              style={{
                fontSize: 11.5,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {isExternalDir ? activeDir : `${tr('input 默认目录', 'Default input')} · ${activeDir}`}
            </span>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {isExternalDir && browseState?.parentDir && (
              <button
                type="button"
                className="small"
                disabled={browsing}
                onClick={() => void loadFolder(browseState.parentDir!)}
              >
                <CornerLeftUp /> {tr('上级目录', 'Up')}
              </button>
            )}
            {isExternalDir && (
              <button
                type="button"
                className="small"
                disabled={browsing}
                onClick={() => {
                  setBrowseState(null);
                  onRefresh();
                }}
              >
                <Home /> {tr('回到 input', 'Back to input')}
              </button>
            )}
            <button
              type="button"
              className="small primary"
              disabled={pickingFolder || browsing}
              onClick={() => void handlePickOtherFolder()}
            >
              <Folder /> {pickingFolder ? tr('等待选择…', 'Waiting…') : tr('选择其它文件夹', 'Browse Folder')}
            </button>
          </div>
        </div>

        {/* Filter & Search Row */}
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div className="row" style={{ flex: 1, minWidth: 220 }}>
            <Search />
            <input
              type="search"
              placeholder={tr('搜索当前目录文件名…', 'Filter files in current folder…')}
              value={query}
              onChange={e => setQuery(e.currentTarget.value)}
            />
          </div>
          {!kinds && (
            <select
              style={{ width: 120 }}
              value={filterKind}
              onChange={e => setFilterKind(e.currentTarget.value)}
            >
              <option value="all">{tr('全部类型', 'All Types')}</option>
              <option value="image">{tr('图片', 'Images')}</option>
              <option value="video">{tr('视频', 'Videos')}</option>
              <option value="audio">{tr('音频', 'Audio')}</option>
              <option value="json">{tr('分镜 JSON', 'Storyboard JSON')}</option>
              <option value="safetensors">Safetensors</option>
            </select>
          )}
          <button
            type="button"
            className="small"
            disabled={browsing}
            onClick={() => (isExternalDir ? void loadFolder(browseState?.dir) : onRefresh())}
          >
            <RefreshCw /> {tr('刷新', 'Refresh')}
          </button>
          <button type="button" className="small" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <Upload /> {uploading ? tr('上传中…', 'Uploading…') : tr('上传文件', 'Upload')}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={e => {
              void handleFiles(e.currentTarget.files);
              e.currentTarget.value = '';
            }}
          />
        </div>

        {/* Subfolders quick chips when browsing an external folder */}
        {isExternalDir && subdirs.length > 0 && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className="dim" style={{ fontSize: 11 }}>子文件夹：</span>
            {subdirs.slice(0, 20).map(sub => (
              <button
                key={sub.absPath}
                type="button"
                className="small"
                style={{ minHeight: 24, fontSize: 11.5 }}
                disabled={browsing}
                onClick={() => void loadFolder(sub.absPath)}
              >
                <Folder style={{ width: 12, height: 12 }} /> {sub.name}
              </button>
            ))}
          </div>
        )}

        {error && <div className="banner error">{error}</div>}

        {browsing ? (
          <div className="banner" style={{ textAlign: 'center', padding: 28 }}>
            <p className="muted">正在读取文件夹中的媒体素材…</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="banner" style={{ textAlign: 'center', padding: 28 }}>
            <p className="muted">当前文件夹里暂无匹配的素材。</p>
            <p className="dim" style={{ fontSize: 12, marginTop: 4 }}>
              你可以点击上方「选择其它文件夹」浏览电脑任意目录，或直接将素材放进 {inputDir || 'input/'}。
            </p>
          </div>
        ) : (
          <div className="input-grid">
            {visible.map(item => {
              const orderIdx = selectedOrder.findIndex(x => x.absPath === item.absPath);
              const isSelected = orderIdx >= 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`input-card ${isSelected ? 'selected' : ''}`}
                  title={item.absPath}
                  onClick={() => toggleCard(item)}
                >
                  <div className="input-card-preview">
                    {item.kind === 'image' ? (
                      <img src={item.url} alt={item.fileName} loading="lazy" />
                    ) : item.kind === 'video' && item.posterUrl ? (
                      <img src={item.posterUrl} alt={item.fileName} loading="lazy" />
                    ) : (
                      <MediaIcon kind={item.kind} />
                    )}
                    <span className="badge" style={{ position: 'absolute', top: 5, left: 5, fontSize: 10 }}>
                      {item.kind.toUpperCase()}
                    </span>
                    {isSelected && (
                      <span className="order-badge mono" aria-label={`第 ${orderIdx + 1} 项`}>
                        {orderIdx + 1}
                      </span>
                    )}
                  </div>
                  <div className="input-card-info">
                    <span className="input-card-name">{item.fileName}</span>
                    <span className="dim mono" style={{ fontSize: 10.5 }}>
                      {item.width && item.height ? `${item.width}×${item.height} · ` : ''}
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

export interface RefSizeContext {
  refImageSizeMode: RefImageSizeMode;
  onRefImageSizeModeChange: (mode: RefImageSizeMode) => void;
  outputWidth: number;
  outputHeight: number;
  renderMode: RenderMode;
}

export function MediaSlot({
  label,
  hint,
  accentTitle,
  kinds,
  multiple,
  items,
  library,
  inputDir,
  showRefOptions,
  refSizeContext,
  onChange,
  onRefreshLibrary,
}: {
  label: string;
  hint?: string;
  accentTitle?: boolean;
  kinds: AllowedMediaKind[];
  multiple?: boolean;
  items: SelectedMedia[];
  library: InputMediaItem[];
  inputDir?: string;
  showRefOptions?: boolean;
  refSizeContext?: RefSizeContext;
  onChange: (items: SelectedMedia[]) => void;
  onRefreshLibrary: () => void;
}) {
  const { tr } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [err, setErr] = useState('');
  const [expandedAdv, setExpandedAdv] = useState<Record<number, boolean>>({});
  const [trimmerIdx, setTrimmerIdx] = useState<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  function toSelected(item: InputMediaItem): SelectedMedia {
    return {
      absPath: item.absPath,
      fileName: item.fileName,
      kind: item.kind,
      width: item.width,
      height: item.height,
      url: item.url,
      posterUrl: item.posterUrl,
    };
  }

  function appendItems(selectedList: SelectedMedia[]) {
    if (!selectedList.length) return;
    if (!multiple) {
      onChange([selectedList[0]!]);
    } else {
      onChange([...itemsRef.current, ...selectedList]);
    }
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange(next);
  }

  async function uploadFiles(files: FileList | File[] | null) {
    if (!files || !files.length) return;
    setUploading(true);
    setErr('');
    try {
      const added: SelectedMedia[] = [];
      for (const f of Array.from(files)) {
        const { item } = await api.uploadInput(f);
        if (kinds.includes(item.kind)) {
          added.push(toSelected(item));
        }
      }
      if (added.length > 0) {
        appendItems(added);
      }
      onRefreshLibrary();
    } catch (error) {
      setErr(errorMessage(error, tr('上传素材失败', 'Failed to upload media')));
    } finally {
      setUploading(false);
    }
  }

  async function pasteFromSystemClipboard() {
    if (pasting || uploading) return;
    setPasting(true);
    setErr('');
    try {
      const res = await api.pasteClipboard(kinds);
      const added = res.items.map(toSelected);
      if (added.length > 0) {
        appendItems(added);
        onRefreshLibrary();
      }
    } catch (error) {
      setErr(errorMessage(error, tr('剪贴板粘贴失败', 'Failed to paste from clipboard')));
    } finally {
      setPasting(false);
    }
  }

  // Global Ctrl+V shortcut for primary Reference Media slot when focus is not in a text input
  useEffect(() => {
    if (!refSizeContext) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const clipFiles = e.clipboardData?.files ? Array.from(e.clipboardData.files) : [];
      if (clipFiles.length > 0) {
        e.preventDefault();
        void uploadFiles(clipFiles);
        return;
      }
      // Explorer Ctrl+C (especially multiple files / videos / audio) often leaves clipboardData.files empty -> read native Windows clipboard
      const plainText = e.clipboardData?.getData('text/plain')?.trim() ?? '';
      if (!plainText || /^[A-Za-z]:\\/.test(plainText.replace(/^"/, ''))) {
        e.preventDefault();
        void pasteFromSystemClipboard();
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [refSizeContext, kinds]);

  return (
    <div
      className={`media-slot ${dragOver ? 'drag-over' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        setDragOver(false);
        void uploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div style={{ minWidth: 0, display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 8px' }}>
          <span className={accentTitle ? 'section-accent-title' : 'label'}>{label}</span>
          {refSizeContext ? (
            <span className="dim" style={{ fontSize: 11 }}>
              {refSizeContext.refImageSizeMode === 'match'
                ? tr('全部参考图缩放模式：match（等比缩至输出尺寸，小图不放大）', 'Ref image scaling: match (fit output size, no upscale)')
                : tr('全部参考图缩放模式：max（短边≤2048，小图不放大，超2048缩至2048）', 'Ref image scaling: max (short edge ≤2048, no upscale)')}
            </span>
          ) : hint ? (
            <span className="dim" style={{ fontSize: 11 }}>{hint}</span>
          ) : null}
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {refSizeContext && (
            <div style={{ width: 158 }}>
              <Segments<RefImageSizeMode>
                value={refSizeContext.refImageSizeMode}
                options={['match', 'max']}
                labels={{ match: 'match', max: 'max (≤2048)' }}
                titles={{
                  match: tr('match：全部参考图等比缩至输出尺寸，小图不放大（TELA 默认）', 'match: Fit all reference images to output size without upscaling (Tela default)'),
                  max: tr('max：全部参考图短边 ≤ 2048，小图不放大，超 2048 缩至 2048', 'max: Keep native size up to short edge 2048, downscale larger images'),
                }}
                secondary
                onChange={refSizeContext.onRefImageSizeModeChange}
              />
            </div>
          )}
          <button
            type="button"
            className="small"
            disabled={uploading || pasting}
            title={tr(
              '从外部剪贴板粘贴图片、截图、或资源管理器 Ctrl+C 复制的多个图片/视频/音频文件（主参考区也支持直接 Ctrl+V）',
              'Paste screenshots, web images, or files copied with Ctrl+C in Explorer (also supports Ctrl+V directly)',
            )}
            onClick={() => void pasteFromSystemClipboard()}
          >
            <ClipboardPaste /> {pasting ? tr('粘贴中…', 'Pasting…') : tr('粘贴', 'Paste')}
          </button>
          <button
            type="button"
            className="small"
            disabled={uploading || pasting}
            title={tr(
              '默认打开 input，也可切换其它文件夹，按点击顺序添加素材（也支持直接拖拽文件到此区域）',
              'Opens input/ by default or browse any folder; click in order or drag & drop files here',
            )}
            onClick={() => setPickerOpen(true)}
          >
            <FolderOpen /> {uploading ? tr('导入中…', 'Importing…') : tr('选择素材', 'Select Media')}
          </button>
        </div>
      </div>

      {err && <div className="banner error">{err}</div>}

      {items.length > 0 && (
        <div className={multiple ? 'stack-sm media-items-scroll' : 'stack-sm'}>
          {items.map((item, idx) => {
            const libMatch = library.find(x => x.absPath.toLowerCase() === item.absPath.toLowerCase());
            const srcW = item.width ?? libMatch?.width;
            const srcH = item.height ?? libMatch?.height;

            let sizeTelemetry: string | null = null;
            let isMaxHighlight = false;
            if (refSizeContext && srcW && srcH) {
              if (item.kind === 'image') {
                const enc = computeRefImageEncoderSize(
                  srcW,
                  srcH,
                  refSizeContext.refImageSizeMode,
                  refSizeContext.outputWidth,
                  refSizeContext.outputHeight,
                  refSizeContext.renderMode,
                );
                isMaxHighlight = refSizeContext.refImageSizeMode === 'max';
                sizeTelemetry = enc.vaeW === enc.vlmW && enc.vaeH === enc.vlmH
                  ? `${tr('原', 'Src')} ${srcW}×${srcH} → ${tr('编码', 'Enc')} ${enc.vaeW}×${enc.vaeH}`
                  : `${tr('原', 'Src')} ${srcW}×${srcH} → VAE ${enc.vaeW}×${enc.vaeH} / VLM ${enc.vlmW}×${enc.vlmH}`;
              } else if (item.kind === 'video') {
                const enc = computeRefVideoEncoderSize(
                  srcW,
                  srcH,
                  refSizeContext.outputWidth,
                  refSizeContext.outputHeight,
                  refSizeContext.renderMode,
                  item.size,
                );
                sizeTelemetry = `${tr('原', 'Src')} ${srcW}×${srcH} → ${tr('视频编码', 'Vid Enc')} ${enc.width}×${enc.height} (${enc.note})`;
              }
            } else if (srcW && srcH) {
              sizeTelemetry = `${tr('原图', 'Native')} ${srcW}×${srcH}`;
            }

            const isMediaAv = item.kind === 'video' || item.kind === 'audio';
            const hasTrim = Boolean(
              item.trimmedAbsPath
              && typeof item.trimStart === 'number'
              && typeof item.trimEnd === 'number',
            );
            const hasAdv = Boolean(
              hasTrim
              || item.windowSpec?.trim()
              || (item.kind === 'video' && item.size?.trim()),
            );
            const advOpen = Boolean(expandedAdv[idx]);

            return (
              <div key={`${item.absPath}-${idx}`} className="stack-sm">
                <div className="media-chip">
                  <div className="media-thumb">
                    {item.kind === 'image' && item.url ? (
                      <img src={item.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : item.kind === 'video' && item.posterUrl ? (
                      <img src={item.posterUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <MediaIcon kind={item.kind} />
                    )}
                  </div>
                  <div className="media-chip-meta">
                    <span className="media-chip-name" title={item.trimmedAbsPath || item.absPath}>
                      {showRefOptions ? (
                        <span className="mono" style={{ color: 'var(--accent-primary)', marginRight: 5 }}>
                          &lt;{item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Audio' : 'Picture'} {idx + 1}&gt;
                        </span>
                      ) : null}
                      {item.fileName}
                    </span>
                    <span
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        color: isMaxHighlight ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {sizeTelemetry ?? item.kind.toUpperCase()}
                      {hasTrim ? (
                        <span style={{ color: 'var(--accent-primary)' }}>
                          {` · ${tr('已裁', 'Trim')} ${item.trimStart!.toFixed(2)}s–${item.trimEnd!.toFixed(2)}s (${(item.trimEnd! - item.trimStart!).toFixed(2)}s)`}
                        </span>
                      ) : null}
                      {item.windowSpec?.trim() ? ` · ${tr('时段', 'Win')} ${item.windowSpec.trim()}` : ''}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 3 }}>
                    {(isMediaAv || (showRefOptions && item.kind === 'image')) && (
                      <button
                        type="button"
                        className={`icon-btn small ${hasAdv || (item.kind === 'image' && advOpen) || trimmerIdx === idx ? 'active-pill' : ''}`}
                        title={
                          item.kind === 'video'
                            ? tr('预览视频、波形自由裁剪、设置生效时段与参考视频尺寸', 'Preview video, waveform trim, active windows & ref video size')
                            : item.kind === 'audio'
                              ? tr('预览音频、波形自由裁剪与设置生效时段', 'Preview audio, waveform trim & active windows')
                              : tr('设置此参考图的生效时段（长视频分段限定）', 'Configure active windows (:w) for this reference')
                        }
                        onClick={() => {
                          if (isMediaAv) {
                            setTrimmerIdx(idx);
                          } else {
                            setExpandedAdv(prev => ({ ...prev, [idx]: !prev[idx] }));
                          }
                        }}
                      >
                        <SlidersHorizontal />
                      </button>
                    )}
                    {multiple && items.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="icon-btn small"
                          disabled={idx === 0}
                          title={tr('上移顺序', 'Move up')}
                          aria-label={tr('上移顺序', 'Move up')}
                          onClick={() => moveItem(idx, -1)}
                        >
                          <ArrowUp />
                        </button>
                        <button
                          type="button"
                          className="icon-btn small"
                          disabled={idx === items.length - 1}
                          title={tr('下移顺序', 'Move down')}
                          aria-label={tr('下移顺序', 'Move down')}
                          onClick={() => moveItem(idx, 1)}
                        >
                          <ArrowDown />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label={tr('移除素材', 'Remove media')}
                      onClick={() => {
                        setTrimmerIdx(null);
                        onChange(items.filter((_, i) => i !== idx));
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>

                {showRefOptions && advOpen && item.kind === 'image' && (
                  <div className="field" style={{ paddingLeft: 8 }}>
                    <div className="field">
                      <span className="label tip-wrap">
                        <span>{tr('生效时段（分段限定）', 'Active Windows (:w)')}</span>
                        <HelpCircle style={{ width: 13, height: 13, color: 'var(--accent-primary)' }} />
                        <span className="tip-bubble" role="tooltip">
                          {tr(
                            '生效时段（对应原生 :w 参数）：长视频分段时（约每 6 秒为 1 段，从 0 开始），留空=全程生效；填 0=仅第 1 段；0-1=第 1~2 段；1,2=仅第 2、3 段。用于多镜头长视频防串味。',
                            'Active Windows (native :w flag): For windowed long videos (0-indexed ~6s segments), leave empty for all windows, or specify e.g. 0, 0-1, or 1,2 to scope this reference to specific shots.',
                          )}
                        </span>
                      </span>
                      <input
                        type="text"
                        className="mono"
                        placeholder={tr('留空=全程生效；如 0 或 0-1 或 1,2', 'Empty = all windows; e.g. 0, 0-1, 1,2')}
                        value={item.windowSpec ?? ''}
                        onChange={e => {
                          const val = e.currentTarget.value;
                          onChange(items.map((x, i) => (i === idx ? { ...x, windowSpec: val } : x)));
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {trimmerIdx !== null && items[trimmerIdx] && (
        <MediaTrimmerModal
          item={items[trimmerIdx]!}
          showRefOptions={showRefOptions}
          onSave={patch => {
            onChange(items.map((x, i) => (i === trimmerIdx ? { ...x, ...patch } : x)));
          }}
          onClose={() => setTrimmerIdx(null)}
        />
      )}

      {pickerOpen && (
        <InputLibraryModal
          title={multiple ? tr(`为「${label}」按顺序多选素材`, `Select Media in Order for "${label}"`) : tr(`为「${label}」选择素材`, `Select Media for "${label}"`)}
          kinds={kinds}
          multiple={multiple}
          items={library}
          inputDir={inputDir}
          onRefresh={onRefreshLibrary}
          onSelect={item => appendItems([toSelected(item)])}
          onSelectMany={list => appendItems(list.map(toSelected))}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}
