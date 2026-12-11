import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { StudioConfig } from './types.js';

export class InputError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown, fallback = '未知错误'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return fallback;
}

export function hasCode(error: unknown, code: string): boolean {
  return isObject(error) && error.code === code;
}

// Project root directory (app/server/src -> app/server -> app -> root)
export const STUDIO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
export const DATA_DIR = join(STUDIO_ROOT, 'data');
export const PROMPT_DIR = join(STUDIO_ROOT, 'prompt');
export const CONFIG_FILE = join(DATA_DIR, 'config.json');
export const JOBS_FILE = join(DATA_DIR, 'jobs.json');
export const KNOTS_FILE = join(DATA_DIR, 'knots.json');
export const POSTER_CACHE_DIR = join(DATA_DIR, 'posters');
export const TRIM_CACHE_DIR = join(DATA_DIR, 'trimmed');
export const TEMP_DIR = join(DATA_DIR, 'tmp');

export const DEFAULT_CONFIG: StudioConfig = {
  telaPath: 'auto',
  modelsDir: join(STUDIO_ROOT, 'models'),
  extraModelDirs: [],
  inputDir: join(STUDIO_ROOT, 'input'),
  outputDir: join(STUDIO_ROOT, 'output'),
  cacheDir: join(DATA_DIR, 'tela-cache'),
  port: Number(process.env.TELA_STUDIO_PORT || 3876),
  servePort: Number(process.env.TELA_SERVE_PORT || 8765),
  serveApiKey: '',
  executionMode: 'cli',
  defaultVramBudget: 'auto',
  defaultDevice: 0,
  comfyFallback: false,
};

/**
 * Automatically locate `tela.exe` inside a sibling `tela-windows-x86_64*` release directory.
 */
export async function resolveTelaBinary(configuredPath: string): Promise<string> {
  const trimmed = configuredPath.trim();
  if (trimmed && trimmed.toLowerCase() !== 'auto') {
    return trimmed;
  }

  try {
    const entries = await readdir(STUDIO_ROOT, { withFileTypes: true });
    const candidates: Array<{ exe: string; mtimeMs: number }> = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/^tela-windows-x86_64/i.test(entry.name)) continue;
      const exe = join(STUDIO_ROOT, entry.name, 'bin', 'tela.exe');
      try {
        const info = await stat(exe);
        if (info.isFile()) {
          candidates.push({ exe, mtimeMs: info.mtimeMs });
        }
      } catch {
        // Ignore folders without bin/tela.exe
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
      return candidates[0]!.exe;
    }
  } catch {
    // Fallback below
  }

  return join(STUDIO_ROOT, 'tela-windows-x86_64-cu134', 'bin', 'tela.exe');
}

export function resolveTelaRootDir(telaExePath: string): string {
  // .../tela-windows-x86_64-cu134/bin/tela.exe -> .../tela-windows-x86_64-cu134
  const binDir = dirname(telaExePath);
  return dirname(binDir);
}

export async function ensureStudioDirs(config: StudioConfig): Promise<void> {
  const dirs = [
    DATA_DIR,
    POSTER_CACHE_DIR,
    TRIM_CACHE_DIR,
    TEMP_DIR,
    config.modelsDir,
    join(config.modelsDir, 'diffusion_models'),
    join(config.modelsDir, 'loras'),
    join(config.modelsDir, 'text_encoders'),
    join(config.modelsDir, 'vae'),
    join(config.modelsDir, 'refmods'),
    join(config.modelsDir, 'dwd_adapters'),
    join(config.modelsDir, 'upscale_models'),
    config.inputDir,
    config.outputDir,
    PROMPT_DIR,
    config.cacheDir,
  ];
  for (const dir of dirs) {
    await mkdir(dir, { recursive: true }).catch(() => undefined);
  }
}

export async function loadConfig(): Promise<StudioConfig> {
  await mkdir(DATA_DIR, { recursive: true });
  let parsed: Record<string, unknown> = {};
  if (existsSync(CONFIG_FILE)) {
    try {
      const raw = await readFile(CONFIG_FILE, 'utf8');
      const data: unknown = JSON.parse(raw);
      if (isObject(data)) parsed = data;
    } catch {
      parsed = {};
    }
  }

  const config: StudioConfig = {
    telaPath: typeof parsed.telaPath === 'string' && parsed.telaPath.trim() ? parsed.telaPath.trim() : DEFAULT_CONFIG.telaPath,
    modelsDir: typeof parsed.modelsDir === 'string' && parsed.modelsDir.trim() ? parsed.modelsDir.trim() : DEFAULT_CONFIG.modelsDir,
    extraModelDirs: Array.isArray(parsed.extraModelDirs)
      ? parsed.extraModelDirs.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(s => s.trim())
      : [],
    inputDir: typeof parsed.inputDir === 'string' && parsed.inputDir.trim() ? parsed.inputDir.trim() : DEFAULT_CONFIG.inputDir,
    outputDir: typeof parsed.outputDir === 'string' && parsed.outputDir.trim() ? parsed.outputDir.trim() : DEFAULT_CONFIG.outputDir,
    cacheDir: typeof parsed.cacheDir === 'string' && parsed.cacheDir.trim() ? parsed.cacheDir.trim() : DEFAULT_CONFIG.cacheDir,
    port: typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port <= 65535
      ? parsed.port : DEFAULT_CONFIG.port,
    servePort: typeof parsed.servePort === 'number' && Number.isInteger(parsed.servePort) && parsed.servePort > 0 && parsed.servePort <= 65535
      ? parsed.servePort : DEFAULT_CONFIG.servePort,
    serveApiKey: typeof parsed.serveApiKey === 'string' ? parsed.serveApiKey.trim() : '',
    executionMode: parsed.executionMode === 'serve' ? 'serve' : 'cli',
    defaultVramBudget: typeof parsed.defaultVramBudget === 'string' && parsed.defaultVramBudget.trim()
      ? parsed.defaultVramBudget.trim() : DEFAULT_CONFIG.defaultVramBudget,
    defaultDevice: typeof parsed.defaultDevice === 'number' && Number.isInteger(parsed.defaultDevice) && parsed.defaultDevice >= 0
      ? parsed.defaultDevice : 0,
    comfyFallback: parsed.comfyFallback === true,
  };

  await ensureStudioDirs(config);
  return config;
}

export async function saveConfig(patch: Partial<StudioConfig>): Promise<StudioConfig> {
  const current = await loadConfig();
  const next: StudioConfig = {
    ...current,
    ...patch,
    telaPath: typeof patch.telaPath === 'string' ? (patch.telaPath.trim() || 'auto') : current.telaPath,
    modelsDir: typeof patch.modelsDir === 'string' && patch.modelsDir.trim() ? resolve(patch.modelsDir.trim()) : current.modelsDir,
    extraModelDirs: Array.isArray(patch.extraModelDirs)
      ? [...new Set(patch.extraModelDirs.map(item => item.trim()).filter(Boolean).map(item => resolve(item)))]
      : current.extraModelDirs,
    inputDir: typeof patch.inputDir === 'string' && patch.inputDir.trim() ? resolve(patch.inputDir.trim()) : current.inputDir,
    outputDir: typeof patch.outputDir === 'string' && patch.outputDir.trim() ? resolve(patch.outputDir.trim()) : current.outputDir,
    cacheDir: typeof patch.cacheDir === 'string' && patch.cacheDir.trim() ? resolve(patch.cacheDir.trim()) : current.cacheDir,
    executionMode: patch.executionMode === 'serve' || patch.executionMode === 'cli' ? patch.executionMode : current.executionMode,
    servePort: typeof patch.servePort === 'number' && Number.isInteger(patch.servePort) && patch.servePort > 0 && patch.servePort <= 65535
      ? patch.servePort : current.servePort,
    serveApiKey: typeof patch.serveApiKey === 'string' ? patch.serveApiKey.trim() : current.serveApiKey,
    defaultDevice: typeof patch.defaultDevice === 'number' && Number.isInteger(patch.defaultDevice) && patch.defaultDevice >= 0
      ? patch.defaultDevice : current.defaultDevice,
    defaultVramBudget: typeof patch.defaultVramBudget === 'string' && patch.defaultVramBudget.trim()
      ? patch.defaultVramBudget.trim() : current.defaultVramBudget,
    comfyFallback: typeof patch.comfyFallback === 'boolean' ? patch.comfyFallback : current.comfyFallback,
  };

  await ensureStudioDirs(next);
  await writeFile(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export interface KnotPreset {
  id: string;
  name: string;
  knots: string;
  createdAt: string;
}

const DEFAULT_KNOT_PRESETS: KnotPreset[] = [
  {
    id: 'builtin-pika-6step',
    name: 'Pika Flex 6步 (官方 default.txt)',
    knots: '1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin-lightx2v-8step',
    name: 'Turbo 8步参考 (LightX2V)',
    knots: '1.0,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0.0',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export async function loadKnotPresets(): Promise<KnotPreset[]> {
  await mkdir(DATA_DIR, { recursive: true });
  if (!existsSync(KNOTS_FILE)) {
    await writeFile(KNOTS_FILE, JSON.stringify(DEFAULT_KNOT_PRESETS, null, 2), 'utf8');
    return [...DEFAULT_KNOT_PRESETS];
  }
  try {
    const raw = await readFile(KNOTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is KnotPreset =>
          isObject(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.knots === 'string',
      );
    }
  } catch {
    // ignore corrupt file
  }
  return [];
}

export async function saveKnotPresets(presets: KnotPreset[]): Promise<KnotPreset[]> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(KNOTS_FILE, JSON.stringify(presets, null, 2), 'utf8');
  return presets;
}
