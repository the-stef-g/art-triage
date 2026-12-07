// Canvas-kanter (Stefs spec 1.0): kantbredden, statusserne, tjekket af den
// udvidede fil, canvas-masteren og eksporten.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { openDatabase } from '../electron/lib/db.mjs';
import { Catalog } from '../electron/lib/catalog.mjs';
import { Works } from '../electron/lib/works.mjs';
import {
  CanvasKanter, kantPx, mindsteCanvasCm, canvasStoerrelser, inputKant, formatX, filnavne, KANT_CM,
} from '../electron/lib/canvasKanter.mjs';
import { PRISLISTE } from '../electron/lib/prisliste.mjs';

let root;
let db;
let catalog;
let works;
let kanter;
let mappe;

const alle = () => catalog.listVersions({ visKasserede: true });
const raekke = (rel) => alle().find((r) => r.rel_path === rel);

// 16-bit TIFF i Display P3 med en gradient, saa hver pixel er forskellig.
async function p3Tiff(abs, width, height) {
  mkdirSync(join(abs, '..'), { recursive: true });
  const raw = new Uint16Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      raw[i] = Math.round((x / width) * 60000);
      raw[i + 1] = Math.round((y / height) * 60000);
      raw[i + 2] = 20000;
    }
  }
  await sharp(raw, { raw: { width, height, channels: 3 } })
    .toColourspace('rgb16').withIccProfile('p3').tiff({ compression: 'lzw' }).toFile(abs);
}

// Som Firefly: input med 'kant' px spejlet paa hver side.
async function udvid(b, { kant = b.kant, skala = 1, flyt = 0 } = {}) {
  const st = kanter.oversigt().liste.find((x) => x.imageId === b.imageId && x.format === b.format);
  const fil = join(mappe, st.titel, filnavne(st.titel, st.format).expanded);
  let img = sharp(join(mappe, st.titel, filnavne(st.titel, st.format).input));
  if (flyt) img = sharp(await img.extract({ left: flyt, top: 0, width: st.input.bredde - flyt, height: st.input.hoejde }).resize(st.input.bredde, st.input.hoejde, { fit: 'fill' }).toBuffer());
  let buf = await img.extend({ top: kant, bottom: kant, left: kant, right: kant, extendWith: 'mirror' }).png().toBuffer();
  if (skala !== 1) {
    const m = await sharp(buf).metadata();
    buf = await sharp(buf).resize(Math.round(m.width * skala), Math.round(m.height * skala), { fit: 'fill' }).png().toBuffer();
  }
  writeFileSync(fil, buf);
  return fil;
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'sga-kanter-'));
  mappe = join(root, 'kanter');
  db = await openDatabase(join(root, '.art-triage', 'katalog.sqlite'));
  catalog = new Catalog(db, root);
  works = new Works(catalog);
  mkdirSync(join(root, 'Import'), { recursive: true });
  writeFileSync(join(root, 'Import', 'Wet Red.cr2'), 'raw');
  catalog.brugMappestruktur();
  catalog.sync();
  catalog.setRating([raekke('Import/Wet Red.cr2').version_id], 'godkendt');
  await p3Tiff(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 3-2.tif'), 300, 200);
  catalog.sync();
  kanter = new CanvasKanter({ catalog, works, indstillinger: { mappe } });
});

afterEach(() => {
  db.close?.();
  rmSync(root, { recursive: true, force: true });
});

describe('kantbredden', () => {
  it('regnes af den mindste canvas-stoerrelse i formatet fra prislisten', () => {
    expect(mindsteCanvasCm('3:2')).toEqual({ bredde: 45, hoejde: 30 });
    expect(kantPx(1707, mindsteCanvasCm('3:2'), 4)).toBe(228);
    expect(inputKant({ bredde: 2560, hoejde: 1707 }, '3:2')).toBe(228);
    expect(KANT_CM).toBe(4);
    // Ingen hardcodede stoerrelser: den mindste er den foerste med canvas i listen.
    for (const f of ['1:1', '2:3', '3:2', '1:2', '2:1']) {
      const grund = PRISLISTE.rotated_formats[f] || f;
      const [b, h] = PRISLISTE.formats[grund].find((r) => r.canvas != null).size_cm.split('x').map(Number);
      const vendt = grund !== f;
      expect(mindsteCanvasCm(f)).toEqual(vendt ? { bredde: h, hoejde: b } : { bredde: b, hoejde: h });
      expect(canvasStoerrelser(f)[0]).toEqual(mindsteCanvasCm(f));
    }
    expect(formatX('3:2')).toBe('3x2');
    expect(filnavne('Wet Red', '3:2')).toEqual({ input: 'Wet Red 3x2 input.jpg', expanded: 'Wet Red 3x2 expanded.png' });
  });
});

describe('fra input til canvas-master', () => {
  it('input og job.json, Needs review, Approve giver en canvas-master med printmasteren som forside', async () => {
    expect(kanter.oversigt().liste.map((x) => [x.navn, x.status])).toEqual([['Wet Red 3x2', 'missing']]);
    expect(await kanter.forbered()).toBe(1);
    let st = kanter.oversigt().liste[0];
    expect(st.status).toBe('ready');
    expect(st.input).toEqual({ bredde: 2560, hoejde: 1707 });
    expect(st.kant).toBe(228);
    const input = await sharp(join(mappe, 'Wet Red', 'Wet Red 3x2 input.jpg')).metadata();
    expect([input.format, input.width, input.height, input.space]).toEqual(['jpeg', 2560, 1707, 'srgb']);
    const job = kanter.laesJob('Wet Red');
    expect(job.crops[0]).toMatchObject({
      format: '3:2', input: 'Wet Red 3x2 input.jpg', expanded: 'Wet Red 3x2 expanded.png',
      input_px: { width: 2560, height: 1707 }, edge_px: 228, expanded_px: { width: 3016, height: 2163 },
      smallest_canvas_cm: { width: 45, height: 30 }, status: 'Ready for AI',
    });
    expect(kanter.klarListe()).toEqual(['Wet Red 3x2']);
    expect(kanter.mangler(st.imageId)).toEqual(['3:2']);
    // Intet at lave anden gang.
    expect(await kanter.forbered()).toBe(0);

    await udvid(st);
    expect(await kanter.tjek()).toBe(1);
    st = kanter.oversigt().liste[0];
    expect(st.status).toBe('review');
    expect(st.afvigelse).toBeLessThan(2);
    expect(st.flyttet).toBe(false);
    expect(kanter.oversigt().antal).toEqual({ missing: 0, ready: 0, review: 1, approved: 0 });
    const vis = await kanter.preview(st.imageId, '3:2');
    expect(vis.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(vis.front.x).toBeCloseTo((228 / 3016) * 100, 5);

    // Printmasteren er beskaeringen her (ingen -giga): 300 x 200, 16 bit, P3.
    const res = await kanter.godkend(st.imageId, '3:2');
    expect(res.fil).toBe(join(root, 'Approved', 'Wet Red', 'Print files', 'Wet Red 3-2 canvas.tif'));
    expect(res.bit16).toBe(true);
    const kx = Math.round((228 * 300) / 2560);
    const ky = Math.round((228 * 200) / 1707);
    expect([res.kantX, res.kantY]).toEqual([kx, ky]);
    const cm = await sharp(res.fil).metadata();
    const pm = await sharp(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 3-2.tif')).metadata();
    expect([cm.width, cm.height]).toEqual([300 + 2 * kx, 200 + 2 * ky]);
    expect(cm.depth).toBe('ushort');
    expect(Buffer.compare(cm.icc, pm.icc)).toBe(0);
    // Forsiden er printmasteren, pixel for pixel.
    const forside = await sharp(res.fil).keepIccProfile().extract({ left: kx, top: ky, width: 300, height: 200 })
      .removeAlpha().raw({ depth: 'ushort' }).toBuffer();
    const orig = await sharp(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 3-2.tif')).keepIccProfile()
      .removeAlpha().raw({ depth: 'ushort' }).toBuffer();
    expect(forside.length).toBe(orig.length);
    expect(Buffer.compare(forside, orig)).toBe(0);
    st = kanter.oversigt().liste[0];
    expect(st.status).toBe('approved');
    expect(kanter.mangler(st.imageId)).toEqual([]);
    expect(kanter.laesJob('Wet Red').crops[0].status).toBe('Approved');

    // Eksport: forsiden plus 4 cm pr. side ved 60 x 40 cm.
    const ex = await kanter.eksporter(st.imageId, '3:2', { bredde: 60, hoejde: 40 });
    expect(ex.fil).toBe(join(mappe, 'Wet Red', 'print', 'Wet Red 3x2 60x40 canvas.tif'));
    const e = Math.round((200 / 40) * 4);
    expect(ex.kant).toBe(e);
    const em = await sharp(ex.fil).metadata();
    expect([em.width, em.height, em.depth, em.space]).toEqual([300 + 2 * e, 200 + 2 * e, 'uchar', 'srgb']);
    await expect(kanter.eksporter(st.imageId, '3:2', { bredde: 61, hoejde: 40 })).rejects.toThrow(/not a canvas size/);
  });

  it('en 8-bit printmaster giver en 8-bit canvas-master, og den stoerste -giga er printmasteren', async () => {
    const giga = join(root, 'Approved', 'Wet Red', 'Edits', 'Wet Red 3-2-giga.tif');
    mkdirSync(join(giga, '..'), { recursive: true });
    await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 10, g: 120, b: 200 } } }).tiff().toFile(giga);
    catalog.sync();
    await kanter.forbered();
    await udvid(kanter.oversigt().liste[0]);
    await kanter.tjek();
    const res = await kanter.godkend(kanter.oversigt().liste[0].imageId, '3:2');
    expect(res.bit16).toBe(false);
    const cm = await sharp(res.fil).metadata();
    expect(cm.depth).toBe('uchar');
    expect(cm.width).toBe(600 + 2 * res.kantX);
    const forside = await sharp(res.fil).extract({ left: res.kantX, top: res.kantY, width: 600, height: 400 }).removeAlpha().raw().toBuffer();
    const orig = await sharp(giga).removeAlpha().raw().toBuffer();
    expect(Buffer.compare(forside, orig)).toBe(0);
  });
});

describe('kontrollen af den udvidede fil', () => {
  it('samme forhold skaleres, forkert forhold afvises, og en flyttet forside giver en advarsel', async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    await udvid(st, { skala: 0.5 });
    await kanter.tjek();
    expect(kanter.oversigt().liste[0].status).toBe('review');

    await udvid(st, { kant: 100 });
    utimesSync(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png'), new Date(), new Date(Date.now() + 5000));
    await kanter.tjek();
    const fejl = kanter.oversigt().liste[0];
    expect(fejl.status).toBe('ready');
    expect(fejl.fejl).toMatch(/should be 3016 × 2163/);
    expect(kanter.klarListe()).toEqual([]);

    await udvid(st, { flyt: 1200 });
    utimesSync(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png'), new Date(), new Date(Date.now() + 10000));
    await kanter.tjek();
    const flyttet = kanter.oversigt().liste[0];
    expect(flyttet.status).toBe('review');
    expect(flyttet.afvigelse).toBeGreaterThan(10);
    expect(flyttet.flyttet).toBe(true);
  });

  it('Reject flytter filen til rejected/, og en ny beskaering laver input igen', async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    await udvid(st);
    await kanter.tjek();
    kanter.afvis(st.imageId, '3:2');
    expect(existsSync(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png'))).toBe(false);
    expect(readdirSync(join(mappe, 'Wet Red', 'rejected'))).toHaveLength(1);
    expect(kanter.oversigt().liste[0].status).toBe('ready');

    await udvid(st);
    await kanter.tjek();
    // Beskaeret om: filen i Masters er nyere end input.
    const krop = join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 3-2.tif');
    await p3Tiff(krop, 330, 220);
    utimesSync(krop, new Date(), new Date(Date.now() + 60000));
    catalog.sync();
    expect(kanter.oversigt().liste[0].status).toBe('missing');
    expect(await kanter.forbered()).toBe(1);
    expect(kanter.oversigt().liste[0].status).toBe('ready');
    expect(readdirSync(join(mappe, 'Wet Red', 'rejected'))).toHaveLength(2);
  });

  it('kun vaerker med print og formater der ikke er slaaet fra', async () => {
    const id = kanter.oversigt().liste[0].imageId;
    works.saetFormatFra(id, '3:2', true);
    expect(kanter.oversigt().liste).toEqual([]);
    works.saetFormatFra(id, '3:2', false);
    works.save(id, { category: 'Paintings' });
    expect(kanter.oversigt().liste).toEqual([]);
  });
});
