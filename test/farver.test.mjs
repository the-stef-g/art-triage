import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { farveFor, maalFarver, retFarver } from '../electron/lib/farver.mjs';

describe('farverne maales i billedet', () => {
  it('kender de almindelige farver', () => {
    expect(farveFor(30, 80, 220)).toBe('blue');
    expect(farveFor(40, 200, 200)).toBe('turquoise');
    expect(farveFor(220, 40, 30)).toBe('red');
    expect(farveFor(110, 70, 30)).toBe('brown');
    expect(farveFor(230, 215, 185)).toBe('beige');
    expect(farveFor(128, 128, 128)).toBe('grey');
    expect(farveFor(250, 250, 250)).toBe('white');
    expect(farveFor(10, 10, 10)).toBe('black');
  });

  it('en farve der kun fylder lidt fjernes, og den der fylder, kommer paa', async () => {
    // Som Clam: et beige billede med en lille blaa plet.
    const dir = mkdtempSync(join(tmpdir(), 'farver-'));
    const sti = join(dir, 'clam.png');
    const plet = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 30, g: 80, b: 220 } } }).png().toBuffer();
    await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 230, g: 215, b: 185 } } })
      .composite([{ input: plet, left: 10, top: 10 }]).png().toFile(sti);
    const andele = await maalFarver(sti);
    expect(andele.beige).toBeGreaterThan(0.9);
    const ord = retFarver([{ word: 'clam', score: 0.9 }, { word: 'shell', score: 0.8 }, { word: 'blue', score: 0.5 }], andele);
    expect(ord.map((e) => e.word)).toEqual(['clam', 'shell', 'beige']);
    // Uden farve fra Claude kommer der ingen paa.
    expect(retFarver([{ word: 'clam', score: 0.9 }], andele).map((e) => e.word)).toEqual(['clam']);
  });
});
