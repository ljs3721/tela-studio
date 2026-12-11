import { describe, expect, it } from 'vitest';
import {
  alignFrames,
  computeGridDimensions,
  computeRefImageEncoderSize,
  computeRefVideoEncoderSize,
  framesToSeconds,
  secondsToAlignedFrames,
} from '../src/lib/math';

describe('math helpers', () => {
  it('snaps video dimensions to 32px multiples using official tela 1024*1024 MP formula', () => {
    const { width, height } = computeGridDimensions('16:9', 0.92);
    expect(width).toBe(1312);
    expect(height).toBe(736);
    expect(width % 32).toBe(0);
    expect(height % 32).toBe(0);
  });

  it('aligns video frames to 17k + 5 (ComfyUI / official Tela ceiling formula) and keeps H3-Image at 1 frame', () => {
    expect(alignFrames(1, 'H3-Image')).toBe(1);
    expect(alignFrames(73, 'T2VA')).toBe(73);
    expect(alignFrames(70, 'T2VA')).toBe(73);
    expect(alignFrames(3, 'T2VA')).toBe(5);
    expect(secondsToAlignedFrames(3)).toBe(73);
    expect(secondsToAlignedFrames(5)).toBe(124);
    expect(secondsToAlignedFrames(6)).toBe(158);
    expect(secondsToAlignedFrames(10)).toBe(243);
    expect(secondsToAlignedFrames(15)).toBe(362);
    expect(framesToSeconds(73)).toBeCloseTo(3, 4);
  });

  it('computes match and max (short edge <= 2048) reference image encoder sizes accurately', () => {
    // match: 4K 16:9 downscales to output 1344x736
    const m4k = computeRefImageEncoderSize(3840, 2160, 'match', 1344, 736, 'Ref2VA');
    expect(m4k.cliSize).toBeUndefined();
    expect(m4k.vaeW).toBe(1312);
    expect(m4k.vaeH).toBe(736);

    // match: smaller image does NOT upscale
    const mSmall = computeRefImageEncoderSize(640, 480, 'match', 1344, 736, 'Ref2VA');
    expect(mSmall.vaeW).toBe(640);
    expect(mSmall.vaeH).toBe(480);

    // max: short edge <= 2048 does NOT upscale (1920x1080 -> 1920x1088)
    const max1080 = computeRefImageEncoderSize(1920, 1080, 'max', 1344, 736, 'Ref2VA');
    expect(max1080.vaeW).toBe(1920);
    expect(max1080.vaeH).toBe(1088);
    expect(max1080.cliSize).toBe('1.9922mp');

    // max: short edge > 2048 downscales short edge to 2048 (3840x2160 -> 3648x2048)
    const max4k = computeRefImageEncoderSize(3840, 2160, 'max', 1344, 736, 'Ref2VA');
    expect(max4k.vaeW).toBe(3648);
    expect(max4k.vaeH).toBe(2048);
    expect(max4k.cliSize).toBe('7.1250mp');

    // video reference default 0.23mp
    const vid = computeRefVideoEncoderSize(1920, 1080, 1344, 736, 'Ref2VA');
    expect(vid.width % 32).toBe(0);
    expect(vid.height % 32).toBe(0);
    expect(vid.width).toBe(672);
    expect(vid.height).toBe(384);
  });
});
