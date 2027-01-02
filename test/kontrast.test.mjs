// Kontrasten mellem en skulptur og sektionsfarven. Klodserne er opdigtede.
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { MIN_KONTRAST, kantLysstyrke, kontrast, lysstyrke, retKontrast } from '../electron/lib/kontrast.mjs';

const dir = mkdtempSync(join(tmpdir(), 'at-kontrast-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// En klods med en kant i én farve og en midte i en anden.
async function klods(navn, kant, midte) {
  const fil = join(dir, `${navn}.png`);
  const flade = (w, h, background) => sharp({ create: { width: w, height: h, channels: 3, background } }).png().toBuffer();
  await sharp({ create: { width: 900, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await flade(400, 400, kant), left: 250, top: 100 }, { input: await flade(300, 300, midte), left: 300, top: 150 }])
    .png().toFile(fil);
  return fil;
}
const tone = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
  return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
};

describe('kontrast', () => {
  it('regner som WCAG', () => {
    expect(kontrast(lysstyrke('#000000'), lysstyrke('#ffffff'))).toBeCloseTo(21, 5);
    expect(kontrast(lysstyrke('#777777'), lysstyrke('#ffffff'))).toBeCloseTo(4.48, 2);
  });

  it('maaler kanten og ikke midten', async () => {
    expect(await kantLysstyrke(await klods('moerk', '#302020', '#ffffff'))).toBeCloseTo(lysstyrke('#302020'), 3);
  });

  it('giver null uden gennemsigtig baggrund', async () => {
    const fil = join(dir, 'fuld.png');
    await sharp({ create: { width: 50, height: 50, channels: 3, background: '#808080' } }).png().toFile(fil);
    expect(await kantLysstyrke(fil)).toBe(null);
  });

  it('retter farven i samme tone, og kun saa meget som der skal til', () => {
    for (const kant of ['#302020', '#808080', '#f0e8d8', '#000000', '#ffffff']) {
      const mod = lysstyrke(kant);
      for (const farve of ['#2a1f1f', '#3a5a40', '#1d3557', '#c86e32', '#f4d35e', '#777777', '#000000']) {
        const ny = retKontrast(farve, mod);
        const k = kontrast(lysstyrke(ny), mod);
        expect(k).toBeGreaterThanOrEqual(MIN_KONTRAST);
        if (kontrast(lysstyrke(farve), mod) >= MIN_KONTRAST) expect(ny).toBe(farve);
        else {
          expect(k).toBeLessThan(MIN_KONTRAST + 0.25);
          if (!['#777777', '#000000'].includes(farve)) {
            const f = Math.abs(tone(ny) - tone(farve));
            expect(Math.min(f, 360 - f)).toBeLessThan(4);
          }
        }
      }
    }
  });

  it('goer farven lysere bag en moerk skulptur og moerkere bag en lys', () => {
    expect(lysstyrke(retKontrast('#2a1f1f', lysstyrke('#302020')))).toBeGreaterThan(lysstyrke('#2a1f1f'));
    expect(lysstyrke(retKontrast('#f4d35e', lysstyrke('#f0e8d8')))).toBeLessThan(lysstyrke('#f4d35e'));
  });
});
