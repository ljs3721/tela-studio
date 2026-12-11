import { existsSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { RenderMode } from './types.js';

export type OutputMediaType = 'video' | 'image' | 'latent';

const extensions: Record<OutputMediaType, string> = {
  video: '.mp4',
  image: '.png',
  latent: '.safetensors',
};

export const MODE_OUTPUT_NAMES: Record<RenderMode, string> = {
  T2VA: 'T2VA',
  FL2VA: 'FL2VA',
  Ref2VA: 'Ref2VA',
  'H3-Image': 'H3-Image',
  Inpaint: 'FaceFix',
  Remake: 'Viggle-Remake',
  Storyboard: 'Storyboard',
  Request: 'Request',
};

export interface OutputNamingOptions {
  mode: RenderMode;
  namingMode?: 'default' | 'custom';
  customFolder?: string;
  customName?: string;
}

export function formatDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeFolderPath(raw?: string): string {
  if (!raw) return '';
  const segments = raw
    .split(/[\\/]+/)
    .map(seg =>
      seg
        .trim()
        .replace(/[<>:"|?*\x00-\x1f]/g, '_')
        .replace(/\.+$/g, '')
        .trim(),
    )
    .filter(seg => seg.length > 0 && seg !== '.' && seg !== '..');
  return segments.join('/');
}

export function sanitizeBaseName(raw?: string): string {
  if (!raw) return '';
  const stripped = raw
    .trim()
    .replace(/\.(mp4|png|safetensors)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  return stripped.slice(0, 100);
}

/**
 * Generates collision-free output path under outputDir:
 * - Default rule:
 *     output/<ModeDir>/<ModeDir>-YYYYMMDD-0001.<ext>
 *   where ModeDir uses English mode names (T2VA, FL2VA, Ref2VA, H3-Image, FaceFix, Viggle-Remake, Storyboard, Request).
 * - Custom rule:
 *   - customFolder set + customName empty:
 *       output/<customFolder>/<ModeDir>-YYYYMMDD-0001.<ext>
 *   - customFolder empty + customName set:
 *       output/<ModeDir>/<customName>0001.<ext>
 *   - both set:
 *       output/<customFolder>/<customName>0001.<ext>
 * Re-running with identical settings always increments to the next sequence number.
 */
export async function allocateOutputFile(
  outputDir: string,
  type: OutputMediaType,
  options: OutputNamingOptions,
  reservedRelPaths: ReadonlySet<string> = new Set(),
  now = new Date(),
): Promise<{ filename: string; relPath: string; absPath: string; outputUrl: string }> {
  const root = resolve(outputDir);
  const modeName = MODE_OUTPUT_NAMES[options.mode] ?? 'Ref2VA';
  const useCustom = options.namingMode === 'custom';
  const customDir = useCustom ? sanitizeFolderPath(options.customFolder) : '';
  const customBase = useCustom ? sanitizeBaseName(options.customName) : '';

  const relDir = customDir || modeName;
  const targetDir = resolve(root, ...relDir.split('/'));
  if (!targetDir.toLowerCase().startsWith((root + sep).toLowerCase()) && targetDir.toLowerCase() !== root.toLowerCase()) {
    throw new Error('自定义输出目录越界');
  }
  await mkdir(targetDir, { recursive: true });

  const dateStamp = formatDateStamp(now);
  const ext = extensions[type];
  const prefix = customBase ? customBase : `${modeName}-${dateStamp}-`;
  const matcher = new RegExp(`^${escapeRegExp(prefix)}(\\d+)(?:\\.[^.]+)?$`, 'i');

  let maxSeq = 0;
  try {
    const entries = await readdir(targetDir);
    for (const name of entries) {
      const m = matcher.exec(name);
      if (m) {
        const seq = Number(m[1]);
        if (Number.isSafeInteger(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
  } catch {
    // Directory just created or empty
  }

  const relDirLower = relDir.toLowerCase();
  for (const reserved of reservedRelPaths) {
    const normalized = reserved.replace(/\\/g, '/');
    const slash = normalized.lastIndexOf('/');
    const rDir = slash >= 0 ? normalized.slice(0, slash).toLowerCase() : '';
    const rName = slash >= 0 ? normalized.slice(slash + 1) : normalized;
    if (rDir === relDirLower) {
      const m = matcher.exec(rName);
      if (m) {
        const seq = Number(m[1]);
        if (Number.isSafeInteger(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
  }

  let nextSeq = maxSeq + 1;
  let filename = `${prefix}${String(nextSeq).padStart(4, '0')}${ext}`;
  let absPath = join(targetDir, filename);
  while (existsSync(absPath)) {
    nextSeq += 1;
    filename = `${prefix}${String(nextSeq).padStart(4, '0')}${ext}`;
    absPath = join(targetDir, filename);
  }

  const relPath = `${relDir}/${filename}`;
  const outputUrl = `/api/output/${relPath.split('/').map(encodeURIComponent).join('/')}`;

  return {
    filename,
    relPath,
    absPath,
    outputUrl,
  };
}
