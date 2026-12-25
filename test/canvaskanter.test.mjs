// Canvas-kanter (Stefs spec 1.0): kantbredden, statusserne, tjekket af den
// udvidede fil, canvas-masteren og eksporten.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, readFileSync, utimesSync, renameSync, copyFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { openDatabase } from '../electron/lib/db.mjs';
import { Catalog } from '../electron/lib/catalog.mjs';
import { Works } from '../electron/lib/works.mjs';
import {
  CanvasKanter, kantPx, mindsteCanvasCm, canvasStoerrelser, inputKant, formatX, filnavne, KANT_CM, eksporterCanvas, eksporterUdenKant, MAPPENAVN,
  kantGigaMaal, kantGigaFiler,
} from '../electron/lib/canvasKanter.mjs';
import { naesteKantFilter, naesteTilGodkendelse } from '../src/kantNav.js';
import { PRISLISTE } from '../electron/lib/prisliste.mjs';

let root;
let db;
let catalog;
let works;
let kanter;
let mappe;
let papirkurv;
const iKurven = () => papirkurv.map((f) => f.split(/[\\/]/).pop()).sort();
const slet = async (sti) => { papirkurv.push(sti); rmSync(sti, { recursive: true }); };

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
  papirkurv = [];
  kanter = new CanvasKanter({ catalog, works, indstillinger: { mappe }, papirkurv: slet });
  // Kun fotografier faar kanter.
  works.save(kanter.oversigt().liste[0].imageId, { category: 'Photography' });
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
    // Rundes op, saa kanten aldrig er for smal: 2560 x 4 / 30 = 341,33.
    expect(kantPx(2560, { bredde: 30, hoejde: 30 }, 4)).toBe(342);
    expect(inputKant({ bredde: 2560, hoejde: 2560 }, '1:1')).toBe(342);
    // Et regnestykke der gaar op, rundes ikke et px op.
    expect(kantPx(1500, { bredde: 30, hoejde: 30 }, 4)).toBe(200);
    expect(formatX('3:2')).toBe('3x2');
    expect(filnavne('Wet Red', '3:2')).toEqual({ input: 'Wet Red 3x2 input.jpg', expanded: 'Wet Red 3x2 expanded.png', canvasGiga: 'Wet Red 3x2 canvas-giga.png' });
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
    expect(kanter.oversigt().antal).toEqual({ missing: 0, ready: 0, review: 1, approved: 0, ask: 0 });
    const vis = await kanter.preview(st.imageId, '3:2');
    expect(vis.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(vis.front.x).toBeCloseTo((228 / 3016) * 100, 5);
    // Panelet faar 1400 px, fanen Canvas 2400 px; mere giver den ikke.
    const lille = await sharp(Buffer.from(vis.url.split(',')[1], 'base64')).metadata();
    expect(lille.width).toBe(1400);
    const stor = await kanter.preview(st.imageId, '3:2', 2400);
    expect((await sharp(Buffer.from(stor.url.split(',')[1], 'base64')).metadata()).width).toBe(2400);
    const maks = await kanter.preview(st.imageId, '3:2', 9999);
    expect((await sharp(Buffer.from(maks.url.split(',')[1], 'base64')).metadata()).width).toBe(2400);
    // Fanen viser et lille billede af beskaeringen.
    expect(st.thumb.fileId).toBeGreaterThan(0);
    expect(st.thumb.mtime).toBeGreaterThan(0);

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
    expect(ex.fil).toBe(join(root, 'Approved', 'Wet Red', 'Print files', 'Wet Red 3x2 60x40cm canvas.jpg'));
    const e = Math.round((200 / 40) * 4);
    expect(ex.kant).toBe(e);
    const em = await sharp(ex.fil).metadata();
    expect([em.format, em.width, em.height, em.depth, em.space]).toEqual(['jpeg', 300 + 2 * e, 200 + 2 * e, 'uchar', 'srgb']);
    expect(ex.kvalitet).toBe(95);
    expect(ex.gammel).toBe(null);
    // En eksport fra foer 0.91.0 (TIFF med samme navn) meldes, saa den kan
    // lægges i papirkurven. Canvas-masteren er stadig en TIFF.
    writeFileSync(ex.fil.replace(/\.jpg$/, '.tif'), 'gammel');
    const ex2 = await kanter.eksporter(st.imageId, '3:2', { bredde: 60, hoejde: 40 });
    expect(ex2.gammel).toBe(ex.fil.replace(/\.jpg$/, '.tif'));
    expect((await sharp(res.fil).metadata()).format).toBe('tiff');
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

describe('en beskaering der er vaek', () => {
  it('sendes ikke til Firefly: filerne i papirkurven, job.json uden den, og den kommer igen forfra', async () => {
    await p3Tiff(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 2-3.tif'), 200, 300);
    catalog.sync();
    expect(await kanter.forbered()).toBe(2);
    const vm = join(mappe, 'Wet Red');
    expect(kanter.laesJob('Wet Red').crops.map((c) => c.format).sort()).toEqual(['2:3', '3:2']);
    const imageId = kanter.oversigt().liste[0].imageId;
    // Intet at rydde, saa laenge begge er med.
    expect(await kanter.ryd()).toEqual([]);

    works.saetFormatFra(imageId, '2:3', true);
    expect(await kanter.ryd()).toEqual([{ titel: 'Wet Red', format: '2:3' }]);
    expect(existsSync(join(vm, 'Wet Red 2x3 input.jpg'))).toBe(false);
    expect(iKurven()).toEqual(['Wet Red 2x3 input.jpg']);
    expect(kanter.laesJob('Wet Red').crops.map((c) => c.format)).toEqual(['3:2']);
    expect(kanter.oversigt().liste.map((x) => x.format)).toEqual(['3:2']);
    expect(await kanter.ryd()).toEqual([]);

    // Slaaet til igen: nyt input, Ready for AI.
    works.saetFormatFra(imageId, '2:3', false);
    expect(await kanter.forbered()).toBe(1);
    expect(kanter.oversigt().liste.find((x) => x.format === '2:3').status).toBe('ready');
    expect(kanter.laesJob('Wet Red').crops.map((c) => c.format).sort()).toEqual(['2:3', '3:2']);

    // Ikke laengere et fotografi: intet slettes, men job.json er vaek.
    works.save(imageId, { category: 'Graphic Design' });
    papirkurv = [];
    expect(await kanter.ryd()).toEqual([]);
    expect(papirkurv).toEqual([]);
    expect(readdirSync(vm).sort()).toEqual(['Wet Red 2x3 input.jpg', 'Wet Red 3x2 input.jpg']);
    works.save(imageId, { category: 'Photography' });
    expect(await kanter.forbered()).toBe(0);
    expect(kanter.laesJob('Wet Red').crops).toHaveLength(2);
  });

  it('en mappe appen ikke kender, roeres ikke', async () => {
    await kanter.forbered();
    const fremmed = join(mappe, 'Gammelt navn');
    mkdirSync(fremmed, { recursive: true });
    writeFileSync(join(fremmed, 'Gammelt navn 3x2 input.jpg'), 'x');
    writeFileSync(join(fremmed, 'job.json'), '{}');
    expect(await kanter.ryd()).toEqual([]);
    expect(readdirSync(fremmed).sort()).toEqual(['Gammelt navn 3x2 input.jpg', 'job.json']);
  });
});

describe('kasserede beskaeringer og papirkurven', () => {
  const to = async () => {
    await p3Tiff(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 2-3.tif'), 200, 300);
    catalog.sync();
    await kanter.forbered();
    const st = kanter.oversigt().liste.find((x) => x.format === '2:3');
    await udvid(st);
    writeFileSync(join(mappe, 'Wet Red', 'Wet Red 2x3 canvas-giga-gigapixel-4x.tif'), 'giga');
    return st;
  };

  it('fjernet i Crop: alle dens filer (ogsaa .tif) i papirkurven, de andre bliver', async () => {
    const st = await to();
    expect(kanter.filer(st.imageId, '2:3')).toHaveLength(3);
    rmSync(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 2-3.tif'));
    kanter.kasser(st.imageId, '2:3');
    catalog.sync();
    expect(await kanter.ryd()).toEqual([{ titel: 'Wet Red', format: '2:3' }]);
    expect(iKurven()).toEqual(['Wet Red 2x3 canvas-giga-gigapixel-4x.tif', 'Wet Red 2x3 expanded.png', 'Wet Red 2x3 input.jpg']);
    expect(readdirSync(join(mappe, 'Wet Red')).sort()).toEqual(['Wet Red 3x2 input.jpg', 'job.json']);
  });

  it('en fil der bare mangler, sletter intet, og den kommer igen med sin status', async () => {
    const st = await to();
    await kanter.tjek();
    const crop = join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 2-3.tif');
    renameSync(crop, join(root, 'vaek.tif'));
    catalog.sync();
    expect(await kanter.ryd()).toEqual([]);
    expect(papirkurv).toEqual([]);
    expect(kanter.laesJob('Wet Red').crops.map((c) => c.format)).toEqual(['3:2']);
    renameSync(join(root, 'vaek.tif'), crop);
    catalog.sync();
    expect(await kanter.forbered()).toBe(0);
    expect(kanter.vaerk(st.imageId).find((x) => x.format === '2:3').status).toBe('review');
  });

  it('kan filerne ikke komme i papirkurven, bliver de liggende, og Reject siger det', async () => {
    const st = await to();
    await kanter.tjek();
    kanter.papirkurv = async () => { throw new Error('nej'); };
    await expect(kanter.afvis(st.imageId, '2:3')).rejects.toThrow(/nothing was rejected/);
    expect(kanter.vaerk(st.imageId).find((x) => x.format === '2:3').status).toBe('review');
    works.saetFormatFra(st.imageId, '2:3', true);
    expect(await kanter.ryd()).toEqual([]);
    kanter.papirkurv = slet;
    expect(await kanter.ryd()).toHaveLength(1);
  });

  it('kasseret vaerk: egen mappe; og gamle rejected/ ryddes', async () => {
    const st = await to();
    mkdirSync(join(mappe, 'Wet Red', 'rejected'));
    writeFileSync(join(mappe, 'Wet Red', 'rejected', 'x.png'), '12345');
    kanter.foelgTitler();
    expect(await kanter.rydRejected()).toEqual({ filer: 1, bytes: 5, ok: true });
    expect(existsSync(join(mappe, 'Wet Red', 'rejected'))).toBe(false);
    const egen = kanter.egenMappeFor(st.imageId);
    expect(egen).toBe(join(mappe, 'Wet Red'));
    expect(await kanter.sletVaerk(st.imageId, egen)).toBe(true);
    expect(existsSync(egen)).toBe(false);
  });
});

describe('et vaerk der faar et nyt navn', () => {
  const gammel = (fil) => { const t = new Date(Date.now() - 60_000); utimesSync(fil, t, t); };
  // Godkendt og forstoerret i Gigapixel.
  const godkendt = async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    await udvid(st);
    await kanter.tjek();
    await kanter.godkend(st.imageId, '3:2');
    const giga = join(mappe, 'Wet Red', 'Wet Red 3x2 canvas-giga-gigapixel.png');
    const m = await sharp(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png')).metadata();
    await sharp(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png')).resize(Math.round(m.width * 1.2)).png().toFile(giga);
    gammel(giga);
    kanter._kantStatus = () => 'ok';
    expect((await kanter.opdaterMastre()).lavet).toHaveLength(1);
    return st.imageId;
  };
  const omdoeb = (id, titel) => { catalog.omdoeb(id, titel); works.save(id, { title: titel }); catalog.sync(); };
  const FILER = (t) => [`${t} 3x2 canvas-giga-gigapixel.png`, `${t} 3x2 expanded.png`, `${t} 3x2 input.jpg`, 'job.json'];
  const uroert = async (navn) => {
    expect(await kanter.forbered()).toBe(0);
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);
    const st = kanter.oversigt().liste[0];
    expect(st.status).toBe('approved');
    expect(st.gigapixel.forstoerret).toBe(true);
    expect(st.canvasMaster).toBeTruthy();
    expect(readdirSync(join(mappe, navn)).sort()).toEqual(FILER(navn).sort());
    expect(kanter.laesJob(navn).title).toBe(navn);
    expect(papirkurv).toEqual([]);
  };

  it('tager kanterne med, godkendt og forstoerret, og tilbage igen', async () => {
    const id = await godkendt();
    omdoeb(id, 'Dry Blue');
    // Ogsaa foer filerne er flyttet, er de fundet.
    expect(kanter.oversigt().liste[0].status).toBe('approved');
    expect(kanter.foelgTitler()).toEqual([{ fra: 'Wet Red', til: 'Dry Blue' }]);
    await uroert('Dry Blue');
    expect(existsSync(join(mappe, 'Wet Red'))).toBe(false);
    expect(kanter.foelgTitler()).toEqual([]);
    omdoeb(id, 'Wet Red');
    kanter.foelgTitler();
    await uroert('Wet Red');
    // Kun titlen, uden filerne i Approved.
    works.save(id, { title: 'Kun titel' });
    kanter.foelgTitler();
    await uroert('Kun titel');
    // Kun store og smaa bogstaver.
    works.save(id, { title: 'KUN TITEL' });
    kanter.foelgTitler();
    await uroert('KUN TITEL');
  }, 60_000);

  it('staar der filer i vejen, overskrives intet, og kanterne bruges hvor de er', async () => {
    const id = await godkendt();
    mkdirSync(join(mappe, 'Dry Blue'));
    writeFileSync(join(mappe, 'Dry Blue', 'Dry Blue 3x2 expanded.png'), 'en anden');
    const log = [];
    kanter.log = (t) => log.push(t);
    omdoeb(id, 'Dry Blue');
    expect(kanter.foelgTitler()).toEqual([]);
    kanter.foelgTitler();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatch(/already there/);
    await uroert('Wet Red');
    expect(readdirSync(join(mappe, 'Dry Blue'))).toEqual(['Dry Blue 3x2 expanded.png']);
    // Er vejen fri, flyttes de naeste gang.
    rmSync(join(mappe, 'Dry Blue', 'Dry Blue 3x2 expanded.png'));
    expect(kanter.foelgTitler()).toHaveLength(1);
    await uroert('Dry Blue');
  }, 60_000);

  // Som 0.94.0: omdoebt, og nye input under det nye navn.
  const ramt = async ({ master = true } = {}) => {
    const id = await godkendt();
    omdoeb(id, 'Dry Blue');
    db.run('DELETE FROM canvas_kanter');
    if (!master) rmSync(join(root, 'Approved', 'Dry Blue', 'Print files', 'Dry Blue 3-2 canvas.tif'));
    expect(await kanter.forbered()).toBe(1);
    expect(kanter.oversigt().liste[0].status).toBe('ready');
  };

  it('et vaerk der allerede er ramt, faar sine kanter tilbage som godkendt', async () => {
    await ramt();
    expect(await kanter.reparer()).toEqual([{ fra: 'Wet Red', til: 'Dry Blue', formater: ['3:2'] }]);
    expect(existsSync(join(mappe, 'Wet Red'))).toBe(false);
    expect(iKurven()).toEqual(['Wet Red 3x2 input.jpg']);
    // Canvas-masteren laves af de samme filer igen (maalene var nulstillet).
    expect((await kanter.opdaterMastre()).lavet).toHaveLength(1);
    papirkurv = [];
    await uroert('Dry Blue');
    expect(await kanter.reparer()).toEqual([]);
  }, 60_000);

  it('uden canvas-master er de Needs review', async () => {
    await ramt({ master: false });
    expect(await kanter.reparer()).toHaveLength(1);
    expect(kanter.oversigt().liste[0].status).toBe('review');
  }, 60_000);

  it('passer billedet til to vaerker, roeres mappen ikke', async () => {
    await ramt();
    writeFileSync(join(root, 'Import', 'Tvilling.cr2'), 'raw2');
    catalog.sync();
    catalog.setRating([raekke('Import/Tvilling.cr2').version_id], 'godkendt');
    const crop = join(root, 'Approved', 'Tvilling', 'Masters', 'Tvilling 3-2.tif');
    mkdirSync(join(crop, '..'), { recursive: true });
    copyFileSync(join(root, 'Approved', 'Dry Blue', 'Masters', 'Dry Blue 3-2.tif'), crop);
    catalog.sync();
    works.save(kanter.oversigt().liste.find((x) => x.titel === 'Tvilling').imageId, { category: 'Photography' });
    expect(await kanter.forbered()).toBe(1);
    expect(await kanter.reparer()).toEqual([]);
    expect(papirkurv).toEqual([]);
    expect(readdirSync(join(mappe, 'Wet Red'))).toHaveLength(4);
  }, 60_000);

  it('et andet billede, og to mapper med faerdige kanter, roeres ikke', async () => {
    await ramt();
    const vr = join(mappe, 'Wet Red');
    const input = join(vr, 'Wet Red 3x2 input.jpg');
    const gemt = readFileSync(input);
    await sharp(gemt).flop().jpeg().toFile(`${input}.x`);
    renameSync(`${input}.x`, input);
    expect(await kanter.reparer()).toEqual([]);
    expect(readdirSync(vr)).toHaveLength(4);
    writeFileSync(input, gemt);
    utimesSync(input, new Date(), new Date(Date.now() + 5000));
    mkdirSync(join(mappe, 'Kopi'));
    for (const n of readdirSync(vr)) copyFileSync(join(vr, n), join(mappe, 'Kopi', n.replace('Wet Red', 'Kopi')));
    expect(await kanter.reparer()).toEqual([]);
    expect(papirkurv).toEqual([]);
    expect(existsSync(join(mappe, 'Kopi', 'Kopi 3x2 expanded.png'))).toBe(true);
    expect(existsSync(join(vr, 'Wet Red 3x2 expanded.png'))).toBe(true);
  }, 60_000);
});

describe('en for stor forstoerrelse', () => {
  it('bruges ikke som forside paa canvas-masteren; en paa maalet goer', async () => {
    const edits = join(root, 'Approved', 'Wet Red', 'Edits');
    mkdirSync(edits, { recursive: true });
    const stor = join(edits, 'Wet Red 3-2-giga.tif');
    await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 10, g: 120, b: 200 } } }).tiff().toFile(stor);
    catalog.sync();
    // Maalet er 450 x 300: forstoerrelsen paa 600 x 400 er for stor.
    catalog._gigaMaalFor = () => ({ bredde: 450, hoejde: 300 });
    for (const f of catalog.gigaUdenMaal()) catalog.gemPixelmaal(f.id, f.mtime, { bredde: 600, hoejde: 400 });
    await kanter.forbered();
    await udvid(kanter.oversigt().liste[0]);
    await kanter.tjek();
    const foer = await kanter.godkend(kanter.oversigt().liste[0].imageId, '3:2');
    // Forsiden er beskaeringen (300 x 200), ikke den for store.
    expect(foer.bredde - 2 * foer.kantX).toBe(300);

    // Gigapixel gemmer den rigtige stoerrelse ved siden af: masteren laves om.
    const ok = join(edits, 'Wet Red 3-2-giga-gigapixel.tif');
    await sharp({ create: { width: 450, height: 300, channels: 3, background: { r: 10, g: 120, b: 200 } } }).tiff().toFile(ok);
    catalog.sync();
    for (const f of catalog.gigaUdenMaal()) catalog.gemPixelmaal(f.id, f.mtime, { bredde: 450, hoejde: 300 });
    const { lavet } = await kanter.opdaterMastre();
    expect(lavet).toHaveLength(1);
    const m = await sharp(foer.fil).metadata();
    expect(m.width).toBeGreaterThan(450);
    expect(m.width).toBeLessThan(600);
  });
});

describe('kanterne gennem Gigapixel', () => {
  // Gammel nok til at blive brugt (STILLE_MS).
  const gammel = (fil) => { const t = new Date(Date.now() - 60_000); utimesSync(fil, t, t); };

  it('maalet til Gigapixel giver forsiden 300 DPI ved det stoerste lærred', () => {
    // 2:3: stoerst 100 x 150 cm; forsiden 1707 x 2560 med 228 px kant.
    const m = kantGigaMaal('2:3', { bredde: 1707, hoejde: 2560 }, 228);
    const f = Math.max((100 / 2.54) * 300 / 1707, (150 / 2.54) * 300 / 2560);
    expect(m.bredde).toBe(Math.round((1707 + 456) * f));
    expect(m.hoejde).toBe(Math.round((2560 + 456) * f));
    expect(m.cm).toEqual({ bredde: 100, hoejde: 150 });
  });

  it('godkendte kanter er ikke forstoerret; en Gigapixel-fil laver canvas-masteren om', async () => {
    await kanter.forbered();
    let st = kanter.oversigt().liste[0];
    await udvid(st);
    await kanter.tjek();
    const res = await kanter.godkend(st.imageId, '3:2');
    expect(res.forstoerret).toBe(false);
    st = kanter.oversigt().liste[0];
    expect(st.gigapixel.forstoerret).toBe(false);
    expect(st.gigapixel.sendt).toBe(false);
    expect(st.gigapixel.kantKilde).toBe('Wet Red 3x2 expanded.png');
    expect(st.gigapixel.kantDpi).toBeLessThanOrEqual(st.gigapixel.frontDpi);
    // Intet nyt: intet laves.
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);

    // Til Gigapixel: en kopi i vaerkets mappe, ikke i biblioteket.
    const [ud] = await kanter.tilGigapixel([{ imageId: st.imageId, format: '3:2' }]);
    expect(ud.fil).toBe(join(mappe, 'Wet Red', 'Wet Red 3x2 canvas-giga.png'));
    expect(ud.maal.bredde).toBeGreaterThan(3000);
    // Sendt igen foer den er forstoerret: samme kopi.
    const [igen] = await kanter.tilGigapixel([{ imageId: st.imageId, format: '3:2' }]);
    expect(igen.fil).toBe(ud.fil);
    expect(kanter.oversigt().liste[0].gigapixel.sendt).toBe(true);
    // En kopi der ikke er forstoerret, bruges ikke.
    gammel(ud.fil);
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);
    catalog.sync();
    expect(alle().some((r) => r.rel_path.includes('canvas-giga'))).toBe(false);

    // Gigapixel gemmer ved siden af, fire gange stoerre.
    const m = await sharp(ud.fil).metadata();
    const gp = join(mappe, 'Wet Red', 'Wet Red 3x2 canvas-giga-gigapixel-4x.png');
    await sharp(ud.fil).resize(m.width * 4, m.height * 4).png().toFile(gp);
    // Lige gemt: den ventes paa.
    const vent = await kanter.opdaterMastre();
    expect(vent.lavet).toEqual([]);
    expect(vent.venter).toBe(true);
    gammel(gp);
    const op = await kanter.opdaterMastre();
    expect(op.lavet.map((x) => x.kilde)).toEqual(['Wet Red 3x2 canvas-giga-gigapixel-4x.png']);
    st = kanter.oversigt().liste[0];
    expect(st.status).toBe('approved');
    expect(st.gigapixel.forstoerret).toBe(true);
    expect(st.gigapixel.kantDpi).toBe(st.gigapixel.frontDpi);
    // Forsiden er stadig printmasteren, pixel for pixel.
    const cm = await sharp(res.fil).metadata();
    expect(cm.width).toBe(300 + 2 * res.kantX);
    const forside = await sharp(res.fil).keepIccProfile().extract({ left: res.kantX, top: res.kantY, width: 300, height: 200 })
      .removeAlpha().raw({ depth: 'ushort' }).toBuffer();
    const orig = await sharp(join(root, 'Approved', 'Wet Red', 'Masters', 'Wet Red 3-2.tif')).keepIccProfile()
      .removeAlpha().raw({ depth: 'ushort' }).toBuffer();
    expect(Buffer.compare(forside, orig)).toBe(0);
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);
    // 4 x er mindre end maalet (forsiden ved 300 DPI paa det stoerste lærred).
    expect(st.gigapixel.status).toBe('lille');
    expect(st.gigapixel.kantBredde).toBe(m.width * 4);

    // Stoerre end maalet: bruges ikke, og linjen er roed. (Bredden laegges i
    // cachen; et billede paa 23.000 px er for tungt til en test.)
    const maalB = st.gigapixel.maal.bredde;
    const forStor = join(mappe, 'Wet Red', 'Wet Red 3x2 canvas-giga-gigapixel-8x.png');
    copyFileSync(gp, forStor);
    const t = new Date(Date.now() - 30_000);
    utimesSync(forStor, t, t);
    kanter.breddeCache.set(`${forStor}|${Math.floor(statSync(forStor).mtimeMs)}`, maalB * 2);
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);
    st = kanter.oversigt().liste[0];
    expect(st.gigapixel.status).toBe('stor');
    expect(st.gigapixel.forStor).toEqual({ navn: 'Wet Red 3x2 canvas-giga-gigapixel-8x.png', bredde: maalB * 2 });
    expect(st.gigapixel.kantKilde).toBe('Wet Red 3x2 canvas-giga-gigapixel-4x.png');
    // Paa maalet: den bruges, og linjen er groen.
    const rigtig = join(mappe, 'Wet Red', 'Wet Red 3x2 canvas-giga-gigapixel-6x.png');
    copyFileSync(gp, rigtig);
    const t2 = new Date(Date.now() - 20_000);
    utimesSync(rigtig, t2, t2);
    kanter.breddeCache.set(`${rigtig}|${Math.floor(statSync(rigtig).mtimeMs)}`, maalB);
    expect((await kanter.opdaterMastre()).lavet.map((x) => x.kilde)).toEqual(['Wet Red 3x2 canvas-giga-gigapixel-6x.png']);
    st = kanter.oversigt().liste[0];
    expect(st.gigapixel.status).toBe('ok');
    expect(st.gigapixel.forStor).toBe(null);
    rmSync(forStor);
    rmSync(rigtig);
    await kanter.opdaterMastre();

    // En stoerre -giga af beskaeringen: canvas-masteren laves om i den nye stoerrelse.
    const giga = join(root, 'Approved', 'Wet Red', 'Edits', 'Wet Red 3-2-giga.tif');
    mkdirSync(join(giga, '..'), { recursive: true });
    await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 10, g: 120, b: 200 } } }).tiff().toFile(giga);
    catalog.sync();
    const op2 = await kanter.opdaterMastre();
    expect(op2.lavet).toHaveLength(1);
    const cm2 = await sharp(res.fil).metadata();
    expect(cm2.width).toBeGreaterThan(600);
    expect(kanter.oversigt().liste[0].gigapixel.frontKilde).toBe('Wet Red 3-2-giga.tif');

    // Reject: Gigapixel-filerne gaar ogsaa i papirkurven.
    await kanter.afvis(st.imageId, '3:2');
    expect(kantGigaFiler(join(mappe, 'Wet Red'), 'Wet Red', '3:2')).toEqual([]);
  }, 60_000);

  it('kanter godkendt foer 0.89.0 laves ikke om, saa laenge printmasteren er den samme', async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    await udvid(st);
    await kanter.tjek();
    const res = await kanter.godkend(st.imageId, '3:2');
    // Som foer 0.89.0: kun master_kilde_mtime er gemt.
    db.run('UPDATE canvas_kanter SET master_kilde=NULL, kant_kilde=NULL, kant_kilde_mtime=NULL, kant_dpi=NULL, front_dpi=NULL');
    const foer = existsSync(res.fil) && (await sharp(res.fil).metadata()).width;
    expect((await kanter.opdaterMastre()).lavet).toEqual([]);
    const g = kanter.oversigt().liste[0].gigapixel;
    expect(g.kantKilde).toBe('Wet Red 3x2 expanded.png');
    expect(g.forstoerret).toBe(false);
    expect(g.kantDpi).toBeGreaterThan(0);
    expect((await sharp(res.fil).metadata()).width).toBe(foer);
  }, 60_000);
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

  it('Reject flytter filen i papirkurven, og en ny beskaering laver input igen', async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    await udvid(st);
    await kanter.tjek();
    await kanter.afvis(st.imageId, '3:2');
    expect(existsSync(join(mappe, 'Wet Red', 'Wet Red 3x2 expanded.png'))).toBe(false);
    expect(iKurven()).toEqual(['Wet Red 3x2 expanded.png']);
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
    expect(iKurven()).toEqual(['Wet Red 3x2 expanded.png', 'Wet Red 3x2 expanded.png']);
    expect(existsSync(join(mappe, 'Wet Red', 'rejected'))).toBe(false);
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

describe('eksport med en kant der mangler lidt', () => {
  // En master paa 3000 x 3000 px forside (30 x 30 cm: 100 px/cm, kant 400 px).
  async function master(kant) {
    const fil = join(root, `master-${kant}.tif`);
    const W = 3000 + 2 * kant;
    const raw = Buffer.alloc(W * W * 3);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3;
        raw[i] = x % 256; raw[i + 1] = y % 256; raw[i + 2] = 90;
      }
    }
    await sharp(raw, { raw: { width: W, height: W, channels: 3 } }).tiff({ compression: 'lzw' }).toFile(fil);
    return fil;
  }

  it('hoejst 1 mm fyldes ud med de yderste pixels, mere giver fejlen', async () => {
    const ud = join(root, 'ud', 'x.jpg');
    const fil = await master(395);
    const res = await eksporterCanvas({ master: fil, kantX: 395, kantY: 395, stoerrelse: { bredde: 30, hoejde: 30 }, ud });
    expect([res.bredde, res.hoejde, res.kant, res.udfyldt]).toEqual([3800, 3800, 400, 5]);
    // 100 px/cm er under 300 DPI: ikke skaleret op, men sagt.
    expect(res.lavOpl).toBe(true);
    expect(res.dpi).toBe(254);
    const px = await sharp(ud).removeAlpha().raw().toBuffer();
    const p = (x, y) => [...px.subarray((y * 3800 + x) * 3, (y * 3800 + x) * 3 + 3)];
    // De udfyldte 5 px er kopier af den yderste kolonne og raekke fra
    // masteren (JPEG: et par trin af).
    const naer = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3);
    for (const x of [0, 2, 4]) expect(naer(p(x, 1000), p(5, 1000))).toBe(true);
    for (const y of [3795, 3799]) expect(naer(p(1000, y), p(1000, 3794))).toBe(true);
    // Inde i masteren er det masterens egne pixels: kolonne 5 er masterens 0.
    expect(p(5, 1000)[0]).toBeLessThanOrEqual(3);
    expect(p(30, 1000)[0]).toBeGreaterThanOrEqual(22);

    const smal = await master(389);
    await expect(eksporterCanvas({ master: smal, kantX: 389, kantY: 389, stoerrelse: { bredde: 30, hoejde: 30 }, ud }))
      .rejects.toThrow(/too narrow for 30 × 30 cm/);
  });

  it('en gemt kant (341 fra foer afrundingen op) bruges stadig', async () => {
    await kanter.forbered();
    const st = kanter.oversigt().liste[0];
    kanter._gem(st.imageId, st.format, { kant_px: 227 });
    expect(kanter.oversigt().liste[0].kant).toBe(227);
    await udvid({ ...st, kant: 227 });
    await kanter.tjek();
    const nu = kanter.oversigt().liste[0];
    expect(nu.status).toBe('review');
    expect(nu.fejl).toBeNull();
  });
});

describe('kun fotografier', () => {
  it('andre kategorier er Not needed, taelles ikke og faar ingen filer, og eksporten er uden kant', async () => {
    const id = kanter.oversigt().liste[0].imageId;
    works.save(id, { category: 'Graphic Design' });
    const st = kanter.oversigt().liste[0];
    expect(st.status).toBe('notNeeded');
    expect(kanter.oversigt().antal).toEqual({ missing: 0, ready: 0, review: 0, approved: 0, ask: 0 });
    expect(await kanter.forbered()).toBe(0);
    expect(existsSync(join(mappe, 'Wet Red'))).toBe(false);
    expect(kanter.mangler(id)).toEqual([]);
    expect(kanter.klarListe()).toEqual([]);
    await expect(kanter.afvis(id, '3:2')).rejects.toThrow(/not a photograph/);
    const ex = await kanter.eksporter(id, '3:2', { bredde: 60, hoejde: 40 });
    expect(ex.fil).toBe(join(root, 'Approved', 'Wet Red', 'Print files', 'Wet Red 3x2 60x40cm canvas.jpg'));
    const m = await sharp(ex.fil).metadata();
    expect([m.format, m.width, m.height, m.depth, m.space]).toEqual(['jpeg', 300, 200, 'uchar', 'srgb']);
    expect(ex.kant).toBe(0);
    // Uden kategori spoerger appen, om det er et fotografi; det er ikke
    // Not needed og ikke en manglende kant.
    works.save(id, { category: '' });
    expect(kanter.oversigt().liste[0].status).toBe('ask');
    expect(kanter.oversigt().antal.ask).toBe(1);
    expect(kanter.mangler(id)).toEqual([]);
    expect(await kanter.forbered()).toBe(0);
    expect(kanter.hvorfor(id)).toEqual(['The work has no category yet: is it a photograph?']);
    // Bliver det et fotografi, er det som de andre.
    works.save(id, { category: 'Photography' });
    expect(kanter.oversigt().liste[0].status).toBe('missing');
    expect(await kanter.forbered()).toBe(1);
    expect(kanter.mangler(id)).toEqual(['3:2']);
  });

  it('filer der allerede ligger i mappen, roeres ikke, naar vaerket ikke er et fotografi', async () => {
    const id = kanter.oversigt().liste[0].imageId;
    await kanter.forbered();
    await udvid(kanter.oversigt().liste[0]);
    works.save(id, { category: 'Graphic Design' });
    const foer = readdirSync(join(mappe, 'Wet Red')).sort();
    expect(await kanter.tjek()).toBe(0);
    expect(await kanter.forbered()).toBe(0);
    expect(readdirSync(join(mappe, 'Wet Red')).sort()).toEqual(foer);
  });
});

describe('naeste til godkendelse', () => {
  const L = [
    { imageId: 1, format: '3:2', status: 'review', versionId: 'a' },
    { imageId: 2, format: '3:2', status: 'approved', versionId: 'b' },
    { imageId: 3, format: '1:1', status: 'review', versionId: 'c' },
    { imageId: 4, format: '2:3', status: 'review', versionId: 'd' },
  ];
  const k = (i, f) => ({ imageId: i, format: f });
  it('frem og tilbage, rundt ved enderne, og uden den aktuelle efter Approve', () => {
    expect(naesteTilGodkendelse(L, k(1, '3:2'), 1).versionId).toBe('c');
    expect(naesteTilGodkendelse(L, k(4, '2:3'), 1).versionId).toBe('a');
    expect(naesteTilGodkendelse(L, k(1, '3:2'), -1).versionId).toBe('d');
    expect(naesteTilGodkendelse(L, k(3, '1:1'), -1).versionId).toBe('a');
    // Fra en der ikke er til godkendelse: den naeste efter dens plads.
    expect(naesteTilGodkendelse(L, k(2, '3:2'), 1).versionId).toBe('c');
    expect(naesteTilGodkendelse(L, k(2, '3:2'), -1).versionId).toBe('a');
    // Den sidste til godkendelse: ingen andre.
    const en = [{ imageId: 1, format: '3:2', status: 'review', versionId: 'a' }];
    expect(naesteTilGodkendelse(en, k(1, '3:2'), 1, true)).toBeNull();
    expect(naesteTilGodkendelse([], k(1, '3:2'), 1)).toBeNull();
    // Ikke i listen overhovedet: den foerste.
    expect(naesteTilGodkendelse(L, k(9, '1:1'), 1).versionId).toBe('a');
  });
});

describe('eksporten i stoerrelsens oploesning', () => {
  it('en master til en stoerre stoerrelse skaleres ned til dpi, og navnet har cm', async () => {
    // Forside 1500 px til 30 x 30 cm = 50 px/cm; ved 100 DPI (39,37 px/cm)
    // skaleres den ned, saa hele filen er (30 + 8) cm ved 100 DPI.
    const fil = join(root, 'stor.tif');
    await sharp({ create: { width: 1900, height: 1900, channels: 3, background: { r: 200, g: 40, b: 40 } } })
      .composite([{ input: { create: { width: 1500, height: 1500, channels: 3, background: { r: 20, g: 90, b: 200 } } }, left: 200, top: 200 }])
      .tiff().toFile(fil);
    const ud = join(root, 'ud', 'Wet Red 1x1 30x30cm canvas.jpg');
    const res = await eksporterCanvas({ master: fil, kantX: 200, kantY: 200, stoerrelse: { bredde: 30, hoejde: 30 }, ud, dpi: 100 });
    const hel = Math.round((38 * 100) / 2.54);
    expect([res.bredde, res.hoejde]).toEqual([hel, hel]);
    expect([res.dpi, res.lavOpl, res.kantCm]).toEqual([100, false, 4]);
    expect(res.cm).toEqual({ bredde: 30, hoejde: 30 });
    const m = await sharp(ud).metadata();
    expect(Math.round(m.density)).toBe(100);
    // Kanten er stadig kanten: en pixel 1 cm inde fra siden er roed, midten blaa.
    const px = await sharp(ud).removeAlpha().raw().toBuffer();
    const p = (x, y) => [...px.subarray((y * hel + x) * 3, (y * hel + x) * 3 + 3)];
    expect(p(39, Math.round(hel / 2))[0]).toBeGreaterThan(150);
    expect(p(Math.round(hel / 2), Math.round(hel / 2))[2]).toBeGreaterThan(150);

    // Uden kant (et grafisk vaerk): forsiden ved 100 DPI.
    const pm = join(root, 'pm.tif');
    await sharp({ create: { width: 1500, height: 1500, channels: 3, background: { r: 20, g: 90, b: 200 } } }).tiff().toFile(pm);
    const u2 = await eksporterUdenKant({ printmaster: { fil: pm, rotation: 0, bredde: 1500, hoejde: 1500 }, stoerrelse: { bredde: 30, hoejde: 30 }, ud: join(root, 'ud', 'g.jpg'), dpi: 100 });
    expect([u2.bredde, u2.hoejde, u2.dpi, u2.lavOpl]).toEqual([Math.round((30 * 100) / 2.54), Math.round((30 * 100) / 2.54), 100, false]);
  });
});

describe('arbejdsmappen i biblioteket', () => {
  it('standarden er Canvas edges i biblioteket, og den skannes ikke', () => {
    const k = new CanvasKanter({ catalog, works });
    if (!process.env.ART_TRIAGE_KANTER) expect(k.mappe).toBe(join(root, MAPPENAVN));
    // Et bibliotek uden mappestruktur skanner alt, men ikke Canvas edges.
    const r2 = mkdtempSync(join(tmpdir(), 'sga-kanter-skan-'));
    try {
      mkdirSync(join(r2, MAPPENAVN, 'Wet Red'), { recursive: true });
      writeFileSync(join(r2, MAPPENAVN, 'Wet Red', 'Wet Red 3x2 input.jpg'), 'x');
      writeFileSync(join(r2, 'et billede.jpg'), 'x');
      const c2 = new Catalog(db, r2);
      c2.sync();
      const stier = c2.listVersions({ visKasserede: true }).map((r) => r.rel_path);
      expect(stier).toContain('et billede.jpg');
      expect(stier.some((x) => x.startsWith(MAPPENAVN))).toBe(false);
    } finally {
      rmSync(r2, { recursive: true, force: true });
    }
  });

  it('den gamle mappe flyttes ind: arbejdsfilerne til Canvas edges, eksporterne til Print files', async () => {
    const gammel = join(root, 'gammel-kanter');
    await kanter.forbered();
    await udvid(kanter.oversigt().liste[0]);
    await kanter.tjek();
    // Hele den nuvaerende mappe er "den gamle", og en ny mappe tager over.
    renameSync(mappe, gammel);
    mkdirSync(join(gammel, 'Wet Red', 'print'), { recursive: true });
    writeFileSync(join(gammel, 'Wet Red', 'print', 'Wet Red 3x2 60x40 canvas.tif'), 'gammel eksport');
    mkdirSync(join(gammel, 'Wet Red', 'rejected'), { recursive: true });
    writeFileSync(join(gammel, 'Wet Red', 'rejected', 'x.png'), 'r');
    writeFileSync(join(gammel, 'Ukendt vaerk.txt'), 'u');
    const ny = join(root, MAPPENAVN);
    const k = new CanvasKanter({ catalog, works, indstillinger: { mappe: ny } });
    // En fil der allerede ligger i den nye, bliver i den gamle.
    mkdirSync(join(ny, 'Wet Red'), { recursive: true });
    writeFileSync(join(ny, 'Wet Red', 'job.json'), '{}');
    const res = k.flytFra(gammel);
    expect(res.eksporter).toBe(1);
    expect(res.blev).toBe(1);
    expect(existsSync(join(root, 'Approved', 'Wet Red', 'Print files', 'Wet Red 3x2 60x40 canvas.tif'))).toBe(true);
    expect(readdirSync(join(ny, 'Wet Red')).sort()).toEqual(['Wet Red 3x2 expanded.png', 'Wet Red 3x2 input.jpg', 'job.json', 'rejected']);
    expect(existsSync(join(ny, 'Ukendt vaerk.txt'))).toBe(true);
    expect(readdirSync(join(gammel, 'Wet Red'))).toEqual(['job.json']);
    // Status foelger med: filerne har deres tider, saa den er stadig Needs review.
    expect(k.oversigt().liste[0].status).toBe('review');
    // Anden gang er der intet at flytte.
    expect(k.flytFra(join(root, 'findes-ikke'))).toEqual({ filer: 0, eksporter: 0, blev: 0 });
  });
});

describe('kategorien af sig selv', () => {
  it('en raw-original giver Photography, kun naar kategorien er tom, og kun én gang', async () => {
    const id = kanter.oversigt().liste[0].imageId;
    // beforeEach satte Photography i haanden: ingen gaet.
    works.db.run("UPDATE works SET category=NULL, kamera=NULL WHERE image_id=?", id);
    expect(kanter.oversigt().liste[0].status).toBe('ask');
    const sat = works.autoFotografi();
    expect(sat).toEqual([{ imageId: id, titel: 'Wet Red', grund: 'raw original Wet Red.cr2' }]);
    expect(works.get(id).category).toBe('Photography');
    expect(works.get(id).kategoriFra).toBe('raw original Wet Red.cr2');
    expect(works.get(id).technique).toBe('Photography');
    expect(kanter.oversigt().liste[0].status).toBe('missing');
    // Stef vaelger selv: appen gaetter ikke igen, heller ikke naar den toemmes.
    works.save(id, { category: 'Graphic Design' });
    expect(works.get(id).kategoriFra).toBeNull();
    expect(works.autoFotografi()).toEqual([]);
    works.save(id, { category: '' });
    expect(works.autoFotografi()).toEqual([]);
    expect(works.get(id).category).toBeFalsy();
  });

  it('en kategori Stef har valgt, roeres ikke, selv med en raw-original', () => {
    const id = kanter.oversigt().liste[0].imageId;
    works.db.run("UPDATE works SET category='Graphic Design', kamera=NULL WHERE image_id=?", id);
    expect(works.autoFotografi()).toEqual([]);
    expect(works.get(id).category).toBe('Graphic Design');
  });

  it('kameradata i EXIF giver Photography; Software alene goer ikke', async () => {
    const { exifKameraFromBuffer } = await import('../electron/lib/exif.mjs');
    const med = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
      .jpeg().withExif({ IFD0: { Make: 'Canon', Model: 'Canon EOS R5' } }).toBuffer();
    expect(exifKameraFromBuffer(med)).toEqual({ make: 'Canon', model: 'Canon EOS R5', navn: 'Canon EOS R5' });
    const tlf = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
      .jpeg().withExif({ IFD0: { Make: 'Apple', Model: 'iPhone 15 Pro' } }).toBuffer();
    expect(exifKameraFromBuffer(tlf).navn).toBe('Apple iPhone 15 Pro');
    const prog = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
      .jpeg().withExif({ IFD0: { Software: 'Adobe Photoshop 25.0' } }).toBuffer();
    expect(exifKameraFromBuffer(prog)).toBeNull();
    // Et vaerk med en JPEG-original med kameradata.
    mkdirSync(join(root, 'Import'), { recursive: true });
    writeFileSync(join(root, 'Import', 'Leaf.jpg'), med);
    catalog.sync();
    catalog.setRating([raekke('Import/Leaf.jpg').version_id], 'godkendt');
    catalog.sync();
    const sat = works.autoFotografi();
    expect(sat.map((x) => x.grund)).toEqual(['camera data: Canon EOS R5']);
  });

  it('hvorfor: siger hvad der mangler, naar et vaerk ikke faar kanter', () => {
    const id = kanter.oversigt().liste[0].imageId;
    expect(kanter.hvorfor(id)).toEqual([]);
    works.save(id, { category: 'Graphic Design' });
    expect(kanter.hvorfor(id)).toEqual(['The work is Graphic Design, not Photography, so it needs no edges']);
  });
});

describe('naesteKantFilter: listen i Canvas skifter selv', () => {
  const x = (imageId, status) => ({ imageId, format: '1:1', status });
  const trin = (t, ...l) => naesteKantFilter(t, l);
  it('vaelger ved aabning Needs review, saa Ready for AI, saa All', () => {
    expect(trin(null, x(1, 'ready'), x(2, 'review')).filter).toBe('review');
    expect(trin(null, x(1, 'ready'), x(2, 'approved')).filter).toBe('ready');
    expect(trin(null, x(2, 'approved')).filter).toBe('all');
    expect(trin(null).filter).toBe('all');
  });
  it('skifter til Needs review, naar der kommer nye, og viser den foerste nye', () => {
    const t = trin(null, x(1, 'ready'), x(2, 'ready'));
    const ny = trin(t, x(1, 'ready'), x(2, 'review'));
    expect([ny.filter, ny.valg.imageId]).toEqual(['review', 2]);
    // Er man der allerede, vaelges der ikke en anden.
    const flere = trin(ny, x(1, 'review'), x(2, 'review'));
    expect([flere.filter, flere.valg]).toEqual(['review', null]);
  });
  it('gaar tilbage til Ready for AI efter den sidste, ellers staar der, at alt er gjort', () => {
    const t = trin(null, x(1, 'review'), x(2, 'ready'));
    expect(trin(t, x(1, 'approved'), x(2, 'ready')).filter).toBe('ready');
    const faerdig = trin(trin(null, x(1, 'review')), x(1, 'approved'));
    expect(faerdig.filter).toBe('review');
    expect(trin(faerdig, x(1, 'approved'), x(2, 'ready')).filter).toBe('ready');
  });
  it('lader et eget valg staa, til der kommer nye', () => {
    const eget = { ...trin(null, x(1, 'ready')), filter: 'approved', auto: false };
    const t = trin(eget, x(1, 'ready'), x(2, 'ready'));
    expect(t.filter).toBe('approved');
    expect(trin(t, x(1, 'review'), x(2, 'ready')).filter).toBe('review');
    const tom = { ...trin(null, x(1, 'ready')), filter: 'review', auto: false };
    expect(trin(tom, x(1, 'ready')).filter).toBe('review');
  });
  it('Open in Canvas bliver staaende i All, og ens data skifter intet', () => {
    const t = trin({ filter: 'all', auto: false, review: null }, x(1, 'review'), x(2, 'ready'));
    expect(t.filter).toBe('all');
    expect(trin(t, x(1, 'review'), x(2, 'ready'))).toBe(t);
    const auto = trin(null, x(1, 'approved'));
    expect(trin(auto, x(1, 'approved'), x(2, 'ready')).filter).toBe('ready');
  });
});
