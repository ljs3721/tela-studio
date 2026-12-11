import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allocateOutputFile } from '../src/naming.js';

describe('allocateOutputFile', () => {
  it('routes default outputs into English mode subfolders and increments sequences', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tela-naming-'));
    try {
      const date = new Date(2026, 11, 11, 10, 0, 0); // 2026-12-11

      // Default Ref2VA -> output/Ref2VA/Ref2VA-20261211-0001.mp4
      const r1 = await allocateOutputFile(dir, 'video', { mode: 'Ref2VA' }, new Set(), date);
      expect(r1.relPath).toBe('Ref2VA/Ref2VA-20261211-0001.mp4');
      await writeFile(r1.absPath, 'mock');

      // Re-run with identical settings increments to 0002
      const r2 = await allocateOutputFile(dir, 'video', { mode: 'Ref2VA' }, new Set(), date);
      expect(r2.relPath).toBe('Ref2VA/Ref2VA-20261211-0002.mp4');

      // Reserved in-flight job increments to 0003
      const r3 = await allocateOutputFile(dir, 'video', { mode: 'Ref2VA' }, new Set([r2.relPath]), date);
      expect(r3.relPath).toBe('Ref2VA/Ref2VA-20261211-0003.mp4');

      // Inpaint -> FaceFix folder & prefix
      const ff = await allocateOutputFile(dir, 'video', { mode: 'Inpaint' }, new Set(), date);
      expect(ff.relPath).toBe('FaceFix/FaceFix-20261211-0001.mp4');

      // Remake -> Viggle-Remake folder & prefix
      const rmMode = await allocateOutputFile(dir, 'video', { mode: 'Remake' }, new Set(), date);
      expect(rmMode.relPath).toBe('Viggle-Remake/Viggle-Remake-20261211-0001.mp4');

      // H3-Image -> H3-Image folder & .png
      const img = await allocateOutputFile(dir, 'image', { mode: 'H3-Image' }, new Set(), date);
      expect(img.relPath).toBe('H3-Image/H3-Image-20261211-0001.png');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('supports custom folder only, custom name only, and both together with auto-increment', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tela-naming-custom-'));
    try {
      const date = new Date(2026, 11, 11, 10, 0, 0);

      // Custom folder only -> output/1211项目/Ref2VA-20261211-0001.mp4
      const folderOnly = await allocateOutputFile(
        dir,
        'video',
        { mode: 'Ref2VA', namingMode: 'custom', customFolder: '1211项目' },
        new Set(),
        date,
      );
      expect(folderOnly.relPath).toBe('1211项目/Ref2VA-20261211-0001.mp4');
      await writeFile(folderOnly.absPath, 'mock');

      // Both custom folder + custom name -> output/1211项目/第三场0001.mp4 -> 0002.mp4
      const both1 = await allocateOutputFile(
        dir,
        'video',
        { mode: 'Ref2VA', namingMode: 'custom', customFolder: '1211项目', customName: '第三场' },
        new Set(),
        date,
      );
      expect(both1.relPath).toBe('1211项目/第三场0001.mp4');
      await writeFile(both1.absPath, 'mock');

      const both2 = await allocateOutputFile(
        dir,
        'video',
        { mode: 'Ref2VA', namingMode: 'custom', customFolder: '1211项目', customName: '第三场' },
        new Set(),
        date,
      );
      expect(both2.relPath).toBe('1211项目/第三场0002.mp4');

      // Custom name only -> output/T2VA/开场镜头0001.mp4
      const nameOnly = await allocateOutputFile(
        dir,
        'video',
        { mode: 'T2VA', namingMode: 'custom', customName: '开场镜头' },
        new Set(),
        date,
      );
      expect(nameOnly.relPath).toBe('T2VA/开场镜头0001.mp4');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
