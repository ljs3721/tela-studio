import { lstat, mkdir, readdir, readlink, rm, stat, symlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DATA_DIR } from './config.js';
import type { StudioConfig } from './types.js';

export const RUNTIME_MODELS_DIR = join(DATA_DIR, 'runtime-models');

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function hasSafetensors(p: string): Promise<boolean> {
  try {
    const entries = await readdir(p);
    return entries.some(name => /\.safetensors$/i.test(name));
  } catch {
    return false;
  }
}

async function syncJunction(linkPath: string, targetPath: string): Promise<void> {
  const desired = resolve(targetPath);
  try {
    const info = await lstat(linkPath);
    if (info.isSymbolicLink()) {
      const current = resolve(await readlink(linkPath));
      if (current.toLowerCase() === desired.toLowerCase()) return;
    }
    await rm(linkPath, { recursive: true, force: true });
  } catch {
    // Link does not exist yet
  }
  await symlink(desired, linkPath, 'junction');
}

export interface RuntimeModelHints {
  checkpoint?: string;
  textEncoder?: string;
  videoVae?: string;
  audioVae?: string;
  imageVae?: string;
  firstLora?: string;
}

/**
 * Ensures `tela.exe --models <dir>` always sees flat `vae/`, `text_encoders/`,
 * `diffusion_models/`, `loras/`, and `refmods/` folders via non-admin Windows
 * directory junctions, even when models reside in ComfyUI nested subfolders
 * (e.g. `ComfyUI/models/vae/H3/`) or `extraModelDirs`.
 */
export async function prepareRuntimeModelsDir(
  config: StudioConfig,
  hints: RuntimeModelHints = {},
): Promise<string> {
  const roots = [resolve(config.modelsDir), ...config.extraModelDirs.map(d => resolve(d))];

  async function pickFolder(
    hintFile: string | undefined,
    relCandidates: string[],
  ): Promise<string | undefined> {
    if (hintFile && hintFile !== 'auto' && hintFile !== 'off') {
      const dir = dirname(hintFile);
      if (await isDir(dir)) return dir;
    }
    // Prefer any candidate that directly contains .safetensors files
    for (const root of roots) {
      for (const rel of relCandidates) {
        const candidate = join(root, rel);
        if ((await isDir(candidate)) && (await hasSafetensors(candidate))) {
          return candidate;
        }
      }
    }
    // Fallback to first existing directory
    for (const root of roots) {
      for (const rel of relCandidates) {
        const candidate = join(root, rel);
        if (await isDir(candidate)) return candidate;
      }
    }
    return undefined;
  }

  try {
    await mkdir(RUNTIME_MODELS_DIR, { recursive: true });
    const mappings: Array<[string, string | undefined]> = [
      ['vae', await pickFolder(hints.videoVae || hints.audioVae, ['vae', 'vae\\H3', 'vae\\minimax'])],
      ['text_encoders', await pickFolder(hints.textEncoder, ['text_encoders', 'clip'])],
      ['diffusion_models', await pickFolder(hints.checkpoint, ['diffusion_models', 'diffusion_models\\H3', 'diffusion_models\\minimax_h3'])],
      ['loras', await pickFolder(hints.firstLora, ['loras', 'loras\\H3', 'loras\\MiniMaxH3'])],
      ['refmods', await pickFolder(undefined, ['refmods'])],
    ];

    let linkedAny = false;
    for (const [name, target] of mappings) {
      if (target) {
        await syncJunction(join(RUNTIME_MODELS_DIR, name), target);
        linkedAny = true;
      }
    }
    return linkedAny ? RUNTIME_MODELS_DIR : resolve(config.modelsDir);
  } catch {
    return resolve(config.modelsDir);
  }
}
