import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { errorMessage, hasCode, resolveTelaRootDir } from './config.js';
import type {
  ModelAsset,
  ModelCategory,
  ModelDefaults,
  ModelGroup,
  PresetAsset,
  ScannedModels,
} from './types.js';

export const modelCategories: readonly ModelCategory[] = [
  'checkpoints',
  'textEncoders',
  'videoVaes',
  'audioVaes',
  'imageVaes',
  'loras',
  'refmods',
  'dwdAdapters',
  'upscalers',
] as const;

interface FolderSpec {
  subfolders: string[];
  category: (fileName: string, relPath: string) => ModelCategory | undefined;
  group: (fileName: string, relPath: string) => ModelGroup;
  allowAllInPrimaryRoot: boolean;
  extraFilter?: (fileName: string, relPath: string) => boolean;
}

function guessGroup(fileName: string, relPath: string): ModelGroup {
  const combined = `${relPath}/${fileName}`.toLowerCase();
  if (/h3[-_]?image|image[-_]?vae|image[-_]?pruned|t2i/.test(combined)) return 'image';
  return 'video';
}

function classifyVae(fileName: string): ModelCategory {
  const lower = fileName.toLowerCase();
  if (/audio[-_]?vae|vae[-_]?audio/.test(lower)) return 'audioVaes';
  if (/image[-_]?vae|vae[-_]?image/.test(lower)) return 'imageVaes';
  return 'videoVaes';
}

const folderSpecs: FolderSpec[] = [
  {
    subfolders: ['diffusion_models', 'unet', 'checkpoints'],
    category: () => 'checkpoints',
    group: guessGroup,
    allowAllInPrimaryRoot: true,
    extraFilter: (name, rel) => /minimax|h3|tela|viggle|singularity|anyflow/i.test(`${rel}/${name}`),
  },
  {
    subfolders: ['text_encoders', 'clip'],
    category: () => 'textEncoders',
    group: () => 'shared',
    allowAllInPrimaryRoot: true,
    extraFilter: (name, rel) => (/minimax|h3|qwen3[_-]?vl/i.test(`${rel}/${name}`) && !/qwen3[_-]?vl[_-]?(?:4b|8b)/i.test(name)),
  },
  {
    subfolders: ['vae'],
    category: (name) => classifyVae(name),
    group: (name, rel) => classifyVae(name) === 'imageVaes' ? 'image' : guessGroup(name, rel),
    allowAllInPrimaryRoot: true,
    extraFilter: (name, rel) => /minimax|h3/i.test(`${rel}/${name}`),
  },
  {
    subfolders: ['loras'],
    category: () => 'loras',
    group: (name, rel) => {
      const combined = `${rel}/${name}`.toLowerCase();
      if (/h3[-_]?image/.test(combined)) return 'image';
      return 'shared'; // Allow all video/shared LoRAs to be freely picked
    },
    allowAllInPrimaryRoot: true,
    extraFilter: (name, rel) => /(^|[\\/])(h3|minimaxh3|pika_h3|h3-image)([\\/]|$)/i.test(rel) || /minimax|h3|pika|combat|motion_repair|speed_slider/i.test(name),
  },
  {
    subfolders: ['refmods'],
    category: () => 'refmods',
    group: () => 'shared',
    allowAllInPrimaryRoot: true,
  },
  {
    subfolders: ['dwd_adapters', 'adapters'],
    category: () => 'dwdAdapters',
    group: () => 'shared',
    allowAllInPrimaryRoot: true,
  },
  {
    subfolders: ['upscale_models', 'upscalers', 'SEEDVR2', 'seedvr2', 'relayvsr', 'latent_upscale_models'],
    category: () => 'upscalers',
    group: () => 'shared',
    allowAllInPrimaryRoot: true,
  },
];

async function scanRootDirectory(
  rootDir: string,
  isPrimaryRoot: boolean,
  seenAbsPaths: Set<string>,
  models: ScannedModels,
): Promise<void> {
  const base = resolve(rootDir);
  try {
    const info = await stat(base);
    if (!info.isDirectory()) {
      models.warnings.push(`${base}: 模型路径不是文件夹`);
      return;
    }
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) {
      models.warnings.push(`${base}: ${errorMessage(error)}`);
    } else if (isPrimaryRoot) {
      models.warnings.push(`${base}: 目录不存在`);
    }
    return;
  }

  async function walk(directory: string, spec: FolderSpec, visitedDirs: Set<string>, depth = 0): Promise<void> {
    if (depth > 8) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) {
        models.warnings.push(`${directory}: ${errorMessage(error)}`);
      }
      return;
    }

    for (const entry of entries) {
      const absPath = join(directory, entry.name);
      let linkInfo;
      let targetInfo;
      try {
        linkInfo = await lstat(absPath);
        targetInfo = await stat(absPath);
      } catch (error) {
        // Broken symlink or unreadable file
        models.warnings.push(`${absPath}: 无法访问（可能是失效软链）：${errorMessage(error)}`);
        continue;
      }

      if (targetInfo.isDirectory()) {
        const key = `${targetInfo.dev}:${targetInfo.ino}:${absPath.toLowerCase()}`;
        if (!visitedDirs.has(key)) {
          visitedDirs.add(key);
          await walk(absPath, spec, visitedDirs, depth + 1);
        }
        continue;
      }

      if (!targetInfo.isFile()) continue;
      if (!/\.safetensors$/i.test(entry.name)) continue;

      const relPath = relative(base, absPath).split(sep).join('/');
      if (!isPrimaryRoot && spec.extraFilter && !spec.extraFilter(entry.name, relPath)) {
        continue;
      }

      const category = spec.category(entry.name, relPath);
      if (!category) continue;

      const dedupeKey = absPath.toLowerCase();
      if (seenAbsPaths.has(dedupeKey)) continue;
      seenAbsPaths.add(dedupeKey);

      models[category].push({
        absPath,
        displayName: relPath,
        fileName: entry.name,
        sizeBytes: targetInfo.size,
        category,
        group: spec.group(entry.name, relPath),
        sourceRoot: base,
        isSymlink: linkInfo.isSymbolicLink(),
      });
    }
  }

  for (const spec of folderSpecs) {
    for (const subfolder of spec.subfolders) {
      const target = join(base, subfolder);
      try {
        const info = await stat(target);
        if (!info.isDirectory()) continue;
      } catch {
        continue;
      }
      await walk(target, spec, new Set<string>());
    }
  }
}

async function scanPresets(telaExePath: string | undefined, userPresetsDir: string): Promise<PresetAsset[]> {
  const presets: PresetAsset[] = [];
  const seen = new Set<string>();

  async function scanPresetDir(dir: string, source: 'official' | 'user') {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const absPath = join(dir, entry.name);
        if (!/\.txt$/i.test(entry.name)) continue;
        try {
          const info = await stat(absPath);
          if (!info.isFile()) continue;
          const name = basename(entry.name, '.txt');
          const key = `${source}:${name.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const content = await readFile(absPath, 'utf8');
          presets.push({ name, absPath, content, source });
        } catch {
          // ignore unreadable preset
        }
      }
    } catch {
      // directory missing
    }
  }

  if (telaExePath) {
    const telaRoot = resolveTelaRootDir(telaExePath);
    await scanPresetDir(join(telaRoot, 'presets'), 'official');
  }
  await scanPresetDir(userPresetsDir, 'user');
  presets.sort((a, b) => a.name.localeCompare(b.name));
  return presets;
}

function pickPreferred(assets: ModelAsset[], patterns: RegExp[], groupFilter?: ModelGroup): string | undefined {
  const pool = groupFilter
    ? assets.filter(a => a.group === groupFilter || a.group === 'shared')
    : assets;
  const fallbackPool = pool.length ? pool : assets;
  for (const pattern of patterns) {
    const match = fallbackPool.find(a => pattern.test(a.fileName) || pattern.test(a.displayName));
    if (match) return match.absPath;
  }
  return fallbackPool[0]?.absPath;
}

export async function scanModels(
  modelsDir: string,
  extraModelDirs: string[] = [],
  options: { telaExePath?: string; userPresetsDir?: string } = {},
): Promise<ScannedModels> {
  const primary = resolve(modelsDir);
  const extras = extraModelDirs.map(d => resolve(d)).filter(d => d.toLowerCase() !== primary.toLowerCase());

  const models: ScannedModels = {
    modelsDir: primary,
    extraModelDirs: extras,
    checkpoints: [],
    textEncoders: [],
    videoVaes: [],
    audioVaes: [],
    imageVaes: [],
    loras: [],
    refmods: [],
    dwdAdapters: [],
    upscalers: [],
    presets: [],
    defaults: { video: {}, image: {} },
    warnings: [],
  };

  const seenAbsPaths = new Set<string>();
  await scanRootDirectory(primary, true, seenAbsPaths, models);
  for (const extra of extras) {
    await scanRootDirectory(extra, false, seenAbsPaths, models);
  }

  for (const category of modelCategories) {
    models[category].sort((a, b) => a.fileName.localeCompare(b.fileName, 'zh-CN'));
  }

  models.presets = await scanPresets(
    options.telaExePath,
    options.userPresetsDir ?? join(primary, '..', 'data', 'presets'),
  );

  // Smart defaults (never hardcoded — purely picks best match from whatever exists!)
  models.defaults = {
    video: {
      checkpoint: pickPreferred(models.checkpoints, [/hybrid.*int8/i, /minimax_h3.*int8/i, /int8/i], 'video'),
      textEncoder: pickPreferred(models.textEncoders, [/ultra_uncensored.*int8/i, /qwen3vl.*minimax_h3.*int8/i, /qwen3vl/i]),
      videoVae: pickPreferred(models.videoVaes, [/video_vae.*int8_convrot/i, /video_vae/i]),
      audioVae: pickPreferred(models.audioVaes, [/audio_vae.*fp32/i, /audio_vae/i]),
      imageVae: pickPreferred(models.imageVaes, [/image_vae.*fp16/i, /image_vae/i]),
    },
    image: {
      checkpoint: pickPreferred(models.checkpoints, [/h3.*image.*int8/i, /image.*pruned/i], 'image'),
      textEncoder: pickPreferred(models.textEncoders, [/ultra_uncensored.*int8/i, /qwen3vl.*minimax_h3.*int8/i, /qwen3vl/i]),
      videoVae: pickPreferred(models.videoVaes, [/video_vae.*int8_convrot/i, /video_vae/i]),
      audioVae: pickPreferred(models.audioVaes, [/audio_vae.*fp32/i, /audio_vae/i]),
      imageVae: pickPreferred(models.imageVaes, [/image_vae.*fp16/i, /image_vae/i]),
    },
  };

  return models;
}
