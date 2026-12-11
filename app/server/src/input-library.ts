import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { InputError, POSTER_CACHE_DIR, TRIM_CACHE_DIR } from './config.js';
import { detectMediaKind } from './tela-args.js';
import type { InputMediaItem, MediaKind } from './types.js';

const execFileAsync = promisify(execFile);
const META_CACHE_FILE = join(POSTER_CACHE_DIR, 'media-meta.json');

interface CachedDims {
  width: number;
  height: number;
}

let dimsCache: Record<string, CachedDims> | null = null;
let dimsCacheDirty = false;

function mediaKey(absPath: string, mtimeMs: number, size: number): string {
  return createHash('sha1').update(`${absPath}|${mtimeMs}|${size}`).digest('hex').slice(0, 16);
}

async function loadDimsCache(): Promise<Record<string, CachedDims>> {
  if (dimsCache) return dimsCache;
  dimsCache = {};
  if (existsSync(META_CACHE_FILE)) {
    try {
      const parsed = JSON.parse(await readFile(META_CACHE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') dimsCache = parsed as Record<string, CachedDims>;
    } catch {
      dimsCache = {};
    }
  }
  return dimsCache;
}

async function flushDimsCache(): Promise<void> {
  if (!dimsCacheDirty || !dimsCache) return;
  dimsCacheDirty = false;
  await mkdir(POSTER_CACHE_DIR, { recursive: true });
  await writeFile(META_CACHE_FILE, JSON.stringify(dimsCache), 'utf8').catch(() => undefined);
}

async function probeDimensions(absPath: string, mtimeMs: number, size: number): Promise<CachedDims | undefined> {
  const cache = await loadDimsCache();
  const key = mediaKey(absPath, mtimeMs, size);
  if (cache[key]) return cache[key];
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height',
        '-of', 'csv=p=0:s=x',
        absPath,
      ],
      { windowsHide: true, timeout: 10_000 },
    );
    const first = stdout.trim().split(/\r?\n/)[0] ?? '';
    const m = /^(\d+)x(\d+)$/.exec(first.trim());
    if (m) {
      const width = Number(m[1]);
      const height = Number(m[2]);
      if (width > 0 && height > 0) {
        cache[key] = { width, height };
        dimsCacheDirty = true;
        return cache[key];
      }
    }
  } catch {
    // ffprobe unavailable or non-visual stream
  }
  return undefined;
}

async function ensureVideoPoster(absPath: string, mtimeMs: number, size: number): Promise<string | undefined> {
  await mkdir(POSTER_CACHE_DIR, { recursive: true });
  const filename = `${mediaKey(absPath, mtimeMs, size)}.jpg`;
  const posterPath = join(POSTER_CACHE_DIR, filename);
  if (existsSync(posterPath)) {
    return `/api/posters/${encodeURIComponent(filename)}`;
  }
  try {
    await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '0.1', '-i', absPath, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', posterPath],
      { windowsHide: true, timeout: 20_000 },
    );
    const info = await stat(posterPath);
    if (info.size > 0) return `/api/posters/${encodeURIComponent(filename)}`;
  } catch {
    // ffmpeg unavailable or video unreadable; UI falls back to icon
  }
  return undefined;
}

export async function listInputMedia(inputDir: string): Promise<InputMediaItem[]> {
  const root = resolve(inputDir);
  await mkdir(root, { recursive: true });
  const items: InputMediaItem[] = [];

  async function walk(dir: string, depth = 0): Promise<void> {
    if (depth > 6) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const absPath = join(dir, entry.name);
      let info;
      try {
        info = await stat(absPath);
      } catch {
        continue;
      }
      if (info.isDirectory()) {
        await walk(absPath, depth + 1);
        continue;
      }
      if (!info.isFile()) continue;
      const kind = detectMediaKind(entry.name);
      if (!kind) continue;

      const relPath = relative(root, absPath).split(sep).join('/');
      const id = createHash('sha1').update(relPath.toLowerCase()).digest('hex').slice(0, 12);
      const url = `/api/input/file/${relPath.split('/').map(encodeURIComponent).join('/')}`;
      let posterUrl: string | undefined;
      let dims: CachedDims | undefined;
      if (kind === 'image' || kind === 'video') {
        dims = await probeDimensions(absPath, info.mtimeMs, info.size);
      }
      if (kind === 'video') {
        posterUrl = await ensureVideoPoster(absPath, info.mtimeMs, info.size);
      }
      items.push({
        id,
        relPath,
        absPath,
        fileName: entry.name,
        kind,
        sizeBytes: info.size,
        mtimeMs: info.mtimeMs,
        width: dims?.width,
        height: dims?.height,
        url,
        posterUrl,
      });
    }
  }

  await walk(root);
  await flushDimsCache();
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items;
}

export interface BrowseDirResult {
  dir: string;
  parentDir: string | null;
  isInputDir: boolean;
  subdirs: Array<{ name: string; absPath: string }>;
  items: InputMediaItem[];
}

export async function browseMediaDir(
  targetDir: string,
  inputDir: string,
): Promise<BrowseDirResult> {
  const root = resolve(targetDir);
  const inputRoot = resolve(inputDir);
  const isInputDir = root.toLowerCase() === inputRoot.toLowerCase();

  if (isInputDir) {
    const items = await listInputMedia(inputRoot);
    const parent = dirname(root);
    return {
      dir: root,
      parentDir: parent && parent.toLowerCase() !== root.toLowerCase() ? parent : null,
      isInputDir: true,
      subdirs: [],
      items,
    };
  }

  let dirStat;
  try {
    dirStat = await stat(root);
  } catch {
    throw new InputError(`目录不存在或无法访问：${root}`);
  }
  if (!dirStat.isDirectory()) {
    throw new InputError(`指定路径不是文件夹：${root}`);
  }

  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    throw new InputError(`无法读取目录内容：${root}`);
  }

  const subdirs: Array<{ name: string; absPath: string }> = [];
  const items: InputMediaItem[] = [];

  for (const entry of entries) {
    const absPath = join(root, entry.name);
    let info;
    try {
      info = await stat(absPath);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      if (!entry.name.startsWith('.') && entry.name !== '$RECYCLE.BIN' && entry.name !== 'System Volume Information') {
        subdirs.push({ name: entry.name, absPath });
      }
      continue;
    }
    if (!info.isFile()) continue;
    const kind = detectMediaKind(entry.name);
    if (!kind) continue;

    const id = createHash('sha1').update(absPath.toLowerCase()).digest('hex').slice(0, 12);
    const url = `/api/input/browse-file?path=${encodeURIComponent(absPath)}`;
    let posterUrl: string | undefined;
    let dims: CachedDims | undefined;
    if (kind === 'image' || kind === 'video') {
      dims = await probeDimensions(absPath, info.mtimeMs, info.size);
    }
    if (kind === 'video') {
      posterUrl = await ensureVideoPoster(absPath, info.mtimeMs, info.size);
    }
    items.push({
      id,
      relPath: entry.name,
      absPath,
      fileName: entry.name,
      kind,
      sizeBytes: info.size,
      mtimeMs: info.mtimeMs,
      width: dims?.width,
      height: dims?.height,
      url,
      posterUrl,
    });
  }

  await flushDimsCache();
  subdirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const parent = dirname(root);
  return {
    dir: root,
    parentDir: parent && parent.toLowerCase() !== root.toLowerCase() ? parent : null,
    isInputDir: false,
    subdirs,
    items,
  };
}

export async function importLocalPathsToInput(
  inputDir: string,
  absPaths: string[],
): Promise<InputMediaItem[]> {
  const root = resolve(inputDir);
  await mkdir(root, { recursive: true });
  const results: InputMediaItem[] = [];

  for (const raw of absPaths) {
    const src = resolve(raw);
    let info;
    try {
      info = await stat(src);
    } catch {
      throw new InputError(`找不到素材文件：${src}`);
    }
    if (!info.isFile()) continue;
    const kind = detectMediaKind(basename(src));
    if (!kind) {
      throw new InputError(`不支持的文件格式：${basename(src)}`);
    }

    // Already inside inputDir: return directly without duplicating
    const rootPrefix = (root + sep).toLowerCase();
    if (src.toLowerCase().startsWith(rootPrefix)) {
      const relPath = relative(root, src).split(sep).join('/');
      const dims = kind === 'image' || kind === 'video' ? await probeDimensions(src, info.mtimeMs, info.size) : undefined;
      const posterUrl = kind === 'video' ? await ensureVideoPoster(src, info.mtimeMs, info.size) : undefined;
      results.push({
        id: createHash('sha1').update(relPath.toLowerCase()).digest('hex').slice(0, 12),
        relPath,
        absPath: src,
        fileName: basename(src),
        kind,
        sizeBytes: info.size,
        mtimeMs: info.mtimeMs,
        width: dims?.width,
        height: dims?.height,
        url: `/api/input/file/${relPath.split('/').map(encodeURIComponent).join('/')}`,
        posterUrl,
      });
      continue;
    }

    // Copy external file into inputDir preserving order (reuse if identical size & filename)
    const { base, ext } = sanitizeFilename(basename(src));
    let candidateName = `${base}${ext}`;
    let dest = join(root, candidateName);
    let reused = false;

    if (existsSync(dest)) {
      try {
        const existingStat = await stat(dest);
        if (existingStat.size === info.size) {
          reused = true;
        }
      } catch {
        // ignore
      }
    }

    if (!reused) {
      let counter = 1;
      while (existsSync(dest)) {
        candidateName = `${base}_${String(counter).padStart(2, '0')}${ext}`;
        dest = join(root, candidateName);
        counter++;
      }
      await copyFile(src, dest);
    }

    const destStat = await stat(dest);
    const dims = kind === 'image' || kind === 'video' ? await probeDimensions(dest, destStat.mtimeMs, destStat.size) : undefined;
    const posterUrl = kind === 'video' ? await ensureVideoPoster(dest, destStat.mtimeMs, destStat.size) : undefined;
    results.push({
      id: createHash('sha1').update(candidateName.toLowerCase()).digest('hex').slice(0, 12),
      relPath: candidateName,
      absPath: dest,
      fileName: candidateName,
      kind,
      sizeBytes: destStat.size,
      mtimeMs: destStat.mtimeMs,
      width: dims?.width,
      height: dims?.height,
      url: `/api/input/file/${encodeURIComponent(candidateName)}`,
      posterUrl,
    });
  }

  await flushDimsCache();
  return results;
}

export function resolveSafeSubpath(rootDir: string, relPath: string): string {
  const root = resolve(rootDir);
  const decoded = relPath.split('/').map(seg => {
    const part = decodeURIComponent(seg);
    if (!part || part === '.' || part === '..' || part.includes('\0') || part.includes('\\')) {
      throw new InputError('非法文件路径');
    }
    return part;
  });
  const target = resolve(root, ...decoded);
  if (!target.toLowerCase().startsWith((root + sep).toLowerCase())) {
    throw new InputError('路径越界');
  }
  return target;
}

function sanitizeFilename(original: string): { base: string; ext: string } {
  const cleaned = basename(original).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  const ext = extname(cleaned).toLowerCase();
  const rawBase = basename(cleaned, ext).replace(/\s+/g, '_').slice(0, 80) || 'asset';
  return { base: rawBase, ext };
}

export async function saveUploadedInput(
  inputDir: string,
  originalName: string,
  stream: Readable,
): Promise<InputMediaItem> {
  const root = resolve(inputDir);
  await mkdir(root, { recursive: true });
  const { base, ext } = sanitizeFilename(originalName);
  const kind = detectMediaKind(`file${ext}`);
  if (!kind) {
    throw new InputError(`不支持的文件格式: ${ext || '(无扩展名)'}`);
  }

  let candidateName = `${base}${ext}`;
  let counter = 1;
  while (existsSync(join(root, candidateName))) {
    candidateName = `${base}_${String(counter).padStart(2, '0')}${ext}`;
    counter++;
  }

  const dest = join(root, candidateName);
  await pipeline(stream, createWriteStream(dest, { flags: 'wx' }));
  const info = await stat(dest);
  const relPath = candidateName;
  const dims = kind === 'image' || kind === 'video' ? await probeDimensions(dest, info.mtimeMs, info.size) : undefined;
  await flushDimsCache();
  const posterUrl = kind === 'video' ? await ensureVideoPoster(dest, info.mtimeMs, info.size) : undefined;
  return {
    id: createHash('sha1').update(relPath.toLowerCase()).digest('hex').slice(0, 12),
    relPath,
    absPath: dest,
    fileName: candidateName,
    kind,
    sizeBytes: info.size,
    mtimeMs: info.mtimeMs,
    width: dims?.width,
    height: dims?.height,
    url: `/api/input/file/${encodeURIComponent(candidateName)}`,
    posterUrl,
  };
}

/**
 * Reads files, screenshots/images, or copied local file paths directly from the Windows clipboard
 * and imports matching media into inputDir in exact order.
 */
export async function pasteClipboardToInput(
  inputDir: string,
  allowedKinds?: MediaKind[],
): Promise<{ items: InputMediaItem[]; skippedCount: number }> {
  const root = resolve(inputDir);
  await mkdir(root, { recursive: true });

  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  let imgName = `clipboard-${stamp}.png`;
  let counter = 1;
  while (existsSync(join(root, imgName))) {
    imgName = `clipboard-${stamp}_${String(counter).padStart(2, '0')}.png`;
    counter++;
  }
  const imgDest = join(root, imgName);

  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$out = @{ kind = "empty"; paths = @() }',
    'if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {',
    '  $list = [System.Windows.Forms.Clipboard]::GetFileDropList()',
    '  $arr = @()',
    '  foreach ($p in $list) { if ($p) { $arr += [string]$p } }',
    '  $out = @{ kind = "files"; paths = $arr }',
    '} elseif ([System.Windows.Forms.Clipboard]::ContainsImage()) {',
    '  $img = [System.Windows.Forms.Clipboard]::GetImage()',
    '  if ($null -ne $img) {',
    '    $img.Save($env:TELA_CLIP_IMG, [System.Drawing.Imaging.ImageFormat]::Png)',
    '    $img.Dispose()',
    '    $out = @{ kind = "image"; paths = @($env:TELA_CLIP_IMG) }',
    '  }',
    '} elseif ([System.Windows.Forms.Clipboard]::ContainsText()) {',
    '  $txt = [System.Windows.Forms.Clipboard]::GetText()',
    '  $lines = $txt -split "(`r`n|`n|`r)" | ForEach-Object { $_.Trim().Trim(\'"\') } | Where-Object { $_ -ne "" }',
    '  $existing = @()',
    '  foreach ($l in $lines) { try { if (Test-Path -LiteralPath $l -PathType Leaf) { $existing += $l } } catch {} }',
    '  if ($existing.Count -gt 0) { $out = @{ kind = "files"; paths = $existing } }',
    '}',
    '$out | ConvertTo-Json -Compress',
  ].join('\n');

  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  let stdout = '';
  try {
    const res = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        timeout: 15_000,
        env: { ...process.env, TELA_CLIP_IMG: imgDest },
      },
    );
    stdout = res.stdout.trim();
  } catch (error) {
    throw new InputError(`读取系统剪贴板失败：${error instanceof Error ? error.message : String(error)}`);
  }

  let parsed: { kind?: string; paths?: string[] | string } = {};
  try {
    parsed = JSON.parse(stdout || '{}') as { kind?: string; paths?: string[] | string };
  } catch {
    throw new InputError('无法解析系统剪贴板内容');
  }

  const rawPaths = Array.isArray(parsed.paths)
    ? parsed.paths
    : typeof parsed.paths === 'string' && parsed.paths
      ? [parsed.paths]
      : [];

  if (rawPaths.length === 0 || parsed.kind === 'empty') {
    throw new InputError('剪贴板里没有检测到图片、视频、音频或复制的素材文件');
  }

  const allowed = allowedKinds && allowedKinds.length > 0 ? new Set(allowedKinds) : null;
  const matchedPaths: string[] = [];
  let skippedCount = 0;
  for (const p of rawPaths) {
    const detected = detectMediaKind(basename(p));
    if (!detected || (allowed && !allowed.has(detected))) {
      skippedCount++;
      continue;
    }
    matchedPaths.push(p);
  }

  if (matchedPaths.length === 0) {
    throw new InputError('剪贴板中的文件格式不受当前槽位支持');
  }

  const items = await importLocalPathsToInput(root, matchedPaths);
  return { items, skippedCount };
}

export interface MediaWaveformResult {
  durationSec: number;
  fps: number | null;
  hasAudio: boolean;
  peaks: number[]; // normalized 0..1 peak amplitudes per bucket
}

const waveformMemoryCache = new Map<string, MediaWaveformResult>();

async function probeMediaTiming(absPath: string): Promise<{ durationSec: number; fps: number | null; hasAudio: boolean }> {
  let durationSec = 0;
  let fps: number | null = null;
  let hasAudio = false;
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        absPath,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    const info = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        duration?: string;
        avg_frame_rate?: string;
        r_frame_rate?: string;
      }>;
    };
    const fmtDur = Number(info.format?.duration);
    if (Number.isFinite(fmtDur) && fmtDur > 0) durationSec = fmtDur;
    for (const s of info.streams ?? []) {
      if (s.codec_type === 'audio') {
        hasAudio = true;
        if (!durationSec) {
          const sd = Number(s.duration);
          if (Number.isFinite(sd) && sd > 0) durationSec = sd;
        }
      }
      if (s.codec_type === 'video') {
        if (!durationSec) {
          const sd = Number(s.duration);
          if (Number.isFinite(sd) && sd > 0) durationSec = sd;
        }
        const rateStr = s.avg_frame_rate && s.avg_frame_rate !== '0/0' ? s.avg_frame_rate : s.r_frame_rate;
        if (rateStr && rateStr.includes('/')) {
          const [num, den] = rateStr.split('/').map(Number);
          if (num && den && den > 0) {
            const f = num / den;
            if (Number.isFinite(f) && f > 0 && f <= 240) fps = Number(f.toFixed(3));
          }
        }
      }
    }
  } catch {
    // fallback zeros
  }
  return { durationSec, fps, hasAudio };
}

export async function extractMediaWaveform(absPath: string, bucketCount = 1200): Promise<MediaWaveformResult> {
  const src = resolve(absPath);
  let info;
  try {
    info = await stat(src);
    if (!info.isFile()) throw new InputError('素材文件不存在');
  } catch {
    throw new InputError(`找不到素材文件：${src}`);
  }

  const buckets = Math.max(120, Math.min(2400, Math.round(bucketCount)));
  const cacheKey = `${src.toLowerCase()}|${info.mtimeMs}|${info.size}|${buckets}`;
  const cached = waveformMemoryCache.get(cacheKey);
  if (cached) return cached;

  const timing = await probeMediaTiming(src);
  if (!timing.hasAudio || timing.durationSec <= 0) {
    const empty: MediaWaveformResult = {
      durationSec: timing.durationSec,
      fps: timing.fps,
      hasAudio: false,
      peaks: [],
    };
    waveformMemoryCache.set(cacheKey, empty);
    return empty;
  }

  const sampleRate = 8000;
  const totalExpectedSamples = Math.max(buckets, Math.ceil(timing.durationSec * sampleRate));
  const samplesPerBucket = totalExpectedSamples / buckets;
  const peaks = new Float32Array(buckets);

  await new Promise<void>(resolvePromise => {
    const child = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-i', src,
        '-vn',
        '-ac', '1',
        '-ar', String(sampleRate),
        '-f', 's16le',
        'pipe:1',
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );

    let sampleIndex = 0;
    let leftover: Buffer | null = null;
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
    }, 30_000);

    child.stdout.on('data', (chunk: Buffer) => {
      const buf = leftover ? Buffer.concat([leftover, chunk]) : chunk;
      const evenLen = buf.length - (buf.length % 2);
      leftover = evenLen < buf.length ? buf.subarray(evenLen) : null;
      for (let off = 0; off < evenLen; off += 2) {
        const val = Math.abs(buf.readInt16LE(off)) / 32768;
        const bIdx = Math.min(buckets - 1, Math.floor(sampleIndex / samplesPerBucket));
        if (val > peaks[bIdx]!) peaks[bIdx] = val;
        sampleIndex++;
      }
    });

    child.on('error', () => {
      clearTimeout(timer);
      resolvePromise();
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolvePromise();
    });
  });

  // Normalize slightly if peak is non-zero so quiet speech stays clearly legible
  let maxPeak = 0;
  for (let i = 0; i < peaks.length; i++) {
    if (peaks[i]! > maxPeak) maxPeak = peaks[i]!;
  }
  const scale = maxPeak > 0.02 ? Math.min(1.6, 0.96 / maxPeak) : 1;
  const outPeaks = Array.from(peaks, v => Number(Math.min(1, v * scale).toFixed(4)));

  const result: MediaWaveformResult = {
    durationSec: timing.durationSec,
    fps: timing.fps,
    hasAudio: true,
    peaks: outPeaks,
  };
  if (waveformMemoryCache.size > 60) {
    const firstKey = waveformMemoryCache.keys().next().value;
    if (firstKey) waveformMemoryCache.delete(firstKey);
  }
  waveformMemoryCache.set(cacheKey, result);
  return result;
}

export async function trimMediaToCache(
  absPath: string,
  startSec: number,
  endSec: number,
): Promise<{
  trimmedAbsPath: string;
  trimmedUrl: string;
  fileName: string;
  durationSec: number;
  width?: number;
  height?: number;
}> {
  const src = resolve(absPath);
  let info;
  try {
    info = await stat(src);
    if (!info.isFile()) throw new InputError('源文件不存在');
  } catch {
    throw new InputError(`找不到要裁剪的素材：${src}`);
  }
  const kind = detectMediaKind(basename(src));
  if (kind !== 'video' && kind !== 'audio') {
    throw new InputError('仅支持裁剪视频或音频素材');
  }

  const start = Math.max(0, Number(startSec.toFixed(3)));
  const end = Math.max(start + 0.05, Number(endSec.toFixed(3)));
  const dur = Number((end - start).toFixed(3));
  if (!Number.isFinite(dur) || dur < 0.05) {
    throw new InputError('裁剪片段时长至少需 0.05 秒');
  }

  await mkdir(TRIM_CACHE_DIR, { recursive: true });
  const hash = createHash('sha1')
    .update(`${src.toLowerCase()}|${info.mtimeMs}|${info.size}|${start}|${end}`)
    .digest('hex')
    .slice(0, 12);
  const { base } = sanitizeFilename(basename(src));
  const outExt = kind === 'audio' ? '.wav' : '.mp4';
  const fileName = `${base.slice(0, 40)}_trim_${start.toFixed(2)}-${end.toFixed(2)}_${hash}${outExt}`;
  const outPath = join(TRIM_CACHE_DIR, fileName);

  if (!existsSync(outPath)) {
    const args =
      kind === 'audio'
        ? [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-ss', String(start),
            '-i', src,
            '-t', String(dur),
            '-vn',
            '-c:a', 'pcm_s16le',
            outPath,
          ]
        : [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-ss', String(start),
            '-i', src,
            '-t', String(dur),
            '-map', '0:v:0',
            '-map', '0:a?',
            '-c:v', 'libx264',
            '-preset', 'veryfast',
            '-crf', '14',
            '-pix_fmt', 'yuv420p',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-movflags', '+faststart',
            outPath,
          ];
    try {
      await execFileAsync('ffmpeg', args, { windowsHide: true, timeout: 120_000 });
    } catch (error) {
      throw new InputError(`FFmpeg 裁剪失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const outStat = await stat(outPath);
  const dims = kind === 'video' ? await probeDimensions(outPath, outStat.mtimeMs, outStat.size) : undefined;
  await flushDimsCache();

  return {
    trimmedAbsPath: outPath,
    trimmedUrl: `/api/trimmed/${encodeURIComponent(fileName)}`,
    fileName,
    durationSec: dur,
    width: dims?.width,
    height: dims?.height,
  };
}
