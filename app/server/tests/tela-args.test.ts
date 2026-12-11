import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config.js';
import { buildQuantizeArgs, buildRefModArgs, buildRenderArgs, splitExtraArgs, validateRenderRequest } from '../src/tela-args.js';

describe('tela-args', () => {
  it('emits --lora none when no LoRAs are selected and supports 4+ independent LoRAs', () => {
    const emptyReq = validateRenderRequest({
      mode: 'T2VA',
      prompt: 'A cinematic ocean wave',
      width: 1280,
      height: 704,
      frames: 73,
      loras: [{ absPath: 'none' }],
    });
    const emptyArgs = buildRenderArgs(emptyReq, DEFAULT_CONFIG, { outputPath: '/mock/out.mp4', promptFile: '/mock/p.txt' });
    const loraIdx = emptyArgs.indexOf('--lora');
    expect(loraIdx).toBeGreaterThan(-1);
    expect(emptyArgs[loraIdx + 1]).toBe('none');

    const fourLorasReq = validateRenderRequest({
      mode: 'Ref2VA',
      prompt: 'Action scene',
      width: 1280,
      height: 704,
      frames: 73,
      refs: [{ absPath: '/mock/input/hero.png', kind: 'image', size: '0.5mp', windowSpec: '0,1' }],
      loras: [
        { absPath: '/mock/models/l1.safetensors', strength: 0.8, mode: 'fold' },
        { absPath: '/mock/models/l2.safetensors', strength: 1.0, mode: 'branch' },
        { absPath: '/mock/models/l3.safetensors', strength: 0.5, mode: 'ref' },
        { absPath: '/mock/models/l4.safetensors', strength: -0.3, mode: 'fold' },
      ],
    });
    const args = buildRenderArgs(fourLorasReq, DEFAULT_CONFIG, { outputPath: '/mock/out.mp4', promptFile: '/mock/p.txt' });
    const loraFlags = args.reduce<string[]>((acc, item, idx) => (item === '--lora' ? [...acc, args[idx + 1]!] : acc), []);
    expect(loraFlags).toEqual([
      '/mock/models/l1.safetensors:0.8:fold',
      '/mock/models/l2.safetensors:1:branch',
      '/mock/models/l3.safetensors:0.5:ref',
      '/mock/models/l4.safetensors:-0.3:fold',
    ]);
    expect(args).toContain('/mock/input/hero.png:0.5mp:w0,1');
  });

  it('supports full tela features: quant parts, inpaint/facefix, remake, refmod, quantize, extraArgs', () => {
    const req = validateRenderRequest({
      mode: 'Inpaint',
      prompt: 'Fix face lighting',
      width: 1280,
      height: 704,
      frames: 73,
      canvas: '/mock/in/base.mp4',
      mask: { absPath: '/mock/in/mask.png', invert: true, grow: 8, feather: 12 },
      denoise: 0.65,
      diffDiffusion: 'on',
      facefix: true,
      sampler: 'dpmpp_2m_sde',
      knots: '1.0,0.8,0.5,0.0',
      shift: '12/3',
      quant: { dit: 'w4a4', attn: 'fp8', vaeVideoDec: 'int8:bf16', text: 'int8' },
      refmods: [{ nameOrPath: 'hero', strength: 0.9, copies: 2 }],
      extraArgs: '--custom-flag "hello world"',
    });
    const args = buildRenderArgs(req, DEFAULT_CONFIG, { outputPath: '/mock/out.mp4', promptFile: '/mock/p.txt' });
    expect(args).toContain('--facefix');
    expect(args).toContain('/mock/in/mask.png:invert:grow=8:feather=12');
    expect(args).toContain('dit=w4a4');
    expect(args).toContain('attn=fp8');
    expect(args).toContain('vae-video-dec=int8:bf16');
    expect(args).toContain('hero:0.9:2');
    expect(args).toContain('--custom-flag');
    expect(args).toContain('hello world');

    const refmodArgs = buildRefModArgs(
      { refs: [{ absPath: '/mock/in/a.png', size: '0.5mp' }], outputName: 'hero', dtype: 'bf16', retention: '0.8' },
      DEFAULT_CONFIG,
      '/mock/models/refmods/hero.safetensors',
    );
    expect(refmodArgs[0]).toBe('refmod');
    expect(refmodArgs).toContain('--dtype');

    const quantArgs = buildQuantizeArgs(
      { inputCheckpoint: '/mock/models/base.safetensors', outputName: 'q.safetensors', format: 'int4', hadamard: '16' },
      DEFAULT_CONFIG,
      '/mock/models/diffusion_models/q.safetensors',
    );
    expect(quantArgs[0]).toBe('quantize');
    expect(quantArgs).toContain('--hadamard');
    expect(splitExtraArgs('--foo "bar baz" --x=1')).toEqual(['--foo', 'bar baz', '--x=1']);
  });

  it('supports tela 0.5.19 features: res_2s, upscaler, -i input, audio slice, swiglu-quant, plato-key, latent canvas', () => {
    const req = validateRenderRequest({
      mode: 'Ref2VA',
      prompt: '',
      width: 1312,
      height: 736,
      frames: 73,
      inputMedia: '/mock/in/clip.mp4',
      sampler: 'res_2s',
      audio: '/mock/in/bgm.wav',
      audioRange: '5-15',
      swigluQuant: 'off',
      platoKey: '/mock/keys/plato.key',
      canvas: '/mock/in/latent.safetensors',
      upscaler: {
        model: 'seedvr2_7b',
        scale: '2',
        quant: 'int8',
        detail: '0.6',
        colorFix: 'lab',
        batch: '9',
        overlap: '2',
        tile: '512',
        tileOverlap: '64',
        noise: '0.1',
        seed: '42',
      },
    });
    const args = buildRenderArgs(req, DEFAULT_CONFIG, { outputPath: '/mock/out.mp4' });
    expect(args).toContain('-i');
    expect(args).toContain('/mock/in/clip.mp4');
    expect(args).toContain('res_2s');
    expect(args).toContain('/mock/in/bgm.wav:5-15');
    expect(args).toContain('--swiglu-quant');
    expect(args).toContain('off');
    expect(args).toContain('--plato-key');
    expect(args).toContain('/mock/keys/plato.key');
    expect(args).toContain('--upscaler');
    expect(args).toContain(
      'seedvr2_7b:x2:quant=int8:detail=0.6:color-fix=lab:batch=9:overlap=2:tile=512:tile-overlap=64:noise=0.1:seed=42',
    );
  });
});
