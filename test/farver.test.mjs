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
    // blue fjernes; beige laegges kun paa, naar Claude selv foreslaar den.
    expect(ord.map((e) => e.word)).toEqual(['clam', 'shell']);
    expect(retFarver([{ word: 'clam', score: 0.9 }, { word: 'beige', score: 0.4 }], andele).map((e) => e.word)).toEqual(['clam', 'beige']);
  });

  it('en egentlig farve der fylder billedet, kommer paa, ogsaa naar Claude ikke naevnte den', async () => {
    // Som Det Gamle Raadhus 15: et stort groent tag over en graa mur.
    const dir = mkdtempSync(join(tmpdir(), 'farver-'));
    const sti = join(dir, 'raadhus.png');
    const tag = await sharp({ create: { width: 200, height: 80, channels: 3, background: { r: 60, g: 140, b: 90 } } }).png().toBuffer();
    await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 130, g: 130, b: 130 } } })
      .composite([{ input: tag, left: 0, top: 0 }]).png().toFile(sti);
    const andele = await maalFarver(sti);
    const ord = retFarver([{ word: 'building', score: 0.9 }, { word: 'roof', score: 0.8 }], andele);
    expect(ord.map((e) => e.word)).toEqual(['building', 'roof', 'green']);
    // Graa fylder mest, men kommer ikke paa af sig selv.
    expect(ord.map((e) => e.word)).not.toContain('grey');
    // Har Stef fjernet green, kommer den ikke igen.
    expect(retFarver([{ word: 'building', score: 0.9 }], andele, { fravalgt: new Set(['green']) }).map((e) => e.word)).toEqual(['building']);
  });
});
