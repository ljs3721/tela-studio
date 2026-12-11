import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanModels } from '../src/scanner.js';

describe('scanModels', () => {
  it('dynamically scans primary models directory recursively without hardcoding model names', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tela-scan-'));
    try {
      await mkdir(join(root, 'diffusion_models', 'custom_sub'), { recursive: true });
      await mkdir(join(root, 'loras', 'sub'), { recursive: true });
      await mkdir(join(root, 'text_encoders'), { recursive: true });
      await mkdir(join(root, 'vae'), { recursive: true });
      await mkdir(join(root, 'refmods'), { recursive: true });

      await writeFile(join(root, 'diffusion_models', 'minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors'), 'x');
      await writeFile(join(root, 'diffusion_models', 'custom_sub', 'future_h4_model.safetensors'), 'x');
      await writeFile(join(root, 'loras', 'H3_Combat_V2.safetensors'), 'x');
      await writeFile(join(root, 'loras', 'sub', 'brand_new_custom_lora.safetensors'), 'x');
      await writeFile(join(root, 'text_encoders', 'qwen3vl_32b_minimax_h3_ultra_uncensored_heretic_int8_convrot.safetensors'), 'x');
      await writeFile(join(root, 'vae', 'minimax_h3_video_vae_int8_convrot.safetensors'), 'x');
      await writeFile(join(root, 'vae', 'minimax_h3_audio_vae_fp32.safetensors'), 'x');
      await writeFile(join(root, 'vae', 'minimax_h3_image_vae_fp16.safetensors'), 'x');
      await writeFile(join(root, 'refmods', 'hero_char.safetensors'), 'x');

      const result = await scanModels(root);
      expect(result.checkpoints.map(m => m.fileName)).toContain('future_h4_model.safetensors');
      expect(result.checkpoints.map(m => m.fileName)).toContain('minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors');
      expect(result.loras.map(m => m.fileName)).toContain('brand_new_custom_lora.safetensors');
      expect(result.textEncoders).toHaveLength(1);
      expect(result.videoVaes).toHaveLength(1);
      expect(result.audioVaes).toHaveLength(1);
      expect(result.imageVaes).toHaveLength(1);
      expect(result.refmods).toHaveLength(1);
      expect(result.defaults.video.checkpoint).toContain('minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
