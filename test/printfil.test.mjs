// Fase 4: printfilen til Prodigi. sRGB, 8 bit, 300 DPI, PNG i fuld
// opløsning, og Prodigis profiler kommer ikke i filen.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { openDatabase } from '../electron/lib/db.mjs';
import { Catalog } from '../electron/lib/catalog.mjs';
import { lavPrintfil, gigapixelMaal, forstoerrelseStatus } from '../electron/lib/printfil.mjs';
import { gigapixelMaal as gigapixelMaalUI, forstoerrelseStatus as forstoerrelseStatusUI } from '../src/printmaal.js';

let root;
let db;
let catalog;

const alle = () => catalog.listVersions({ visKasserede: true });
const raekke = (rel) => alle().find((r) => r.rel_path === rel);

// Groen i sRGB (0, 200, 0), regnet om til Display P3 og gemt som 16 bit
// TIFF med P3-profilen i filen.
async function p3Tiff(abs, width = 60, height = 40) {
  mkdirSync(join(abs, '..'), { recursive: true });
  await sharp({ create: { width, height, channels: 3, background: { r: 0, g: 200, b: 0 } } })
    .withIccProfile('p3')
    .toColourspace('rgb16')
    .tiff()
    .toFile(abs);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'sga-print-'));
  db = await openDatabase(join(root, '.art-triage', 'katalog.sqlite'));
  catalog = new Catalog(db, root);
  mkdirSync(join(root, 'Import', 'Ahl'), { recursive: true });
  writeFileSync(join(root, 'Import', 'Ahl', 'Desert.cr2'), 'raw');
  catalog.brugMappestruktur();
  catalog.sync();
  catalog.setRating([raekke('Import/Ahl/Desert.cr2').version_id], 'godkendt');
});

afterEach(() => {
  db.close?.();
  rmSync(root, { recursive: true, force: true });
});

describe('lavPrintfil', () => {
  it('laver en 8 bit sRGB JPEG paa 300 DPI i fuld stoerrelse, med farverne regnet om', async () => {
    const kilde = join(root, 'k.tif');
    await p3Tiff(kilde, 60, 40);
    const res = await lavPrintfil({ kilde, mappe: join(root, 'Print files'), base: 'Desert', token: '3-2' });
    expect(res.path).toBe(join(root, 'Print files', 'Desert 3-2.jpg'));
    const m = await sharp(res.path).metadata();
    expect(m.format).toBe('jpeg');
    expect(m.chromaSubsampling).toBe('4:4:4');
    expect(res.kvalitet).toBe(95);
    expect([m.width, m.height]).toEqual([60, 40]);
    expect(m.depth).toBe('uchar');
    expect(m.space).toBe('srgb');
    expect(m.density).toBe(300);
    expect(m.icc).toBeTruthy();
    const px = await sharp(res.path).raw().toBuffer();
    // Tilbage i sRGB er det den samme groenne, ikke P3-tallene.
    expect(Math.abs(px[0] - 0)).toBeLessThanOrEqual(2);
    expect(Math.abs(px[1] - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(px[2] - 0)).toBeLessThanOrEqual(2);
  });

  it('er altid praecis i formatet: en pixel for meget skaeres af, mere end 1 % afvises', async () => {
    const mappe = join(root, 'Print files');
    const lidt = join(root, 'lidt.tif');
    await p3Tiff(lidt, 301, 200);
    const res = await lavPrintfil({ kilde: lidt, mappe, base: 'a', token: '3-2' });
    expect([res.bredde, res.hoejde]).toEqual([300, 200]);
    const m = await sharp(res.path).metadata();
    expect([m.width, m.height]).toEqual([300, 200]);
    const skaev = join(root, 'skaev.tif');
    await p3Tiff(skaev, 80, 40);
    await expect(lavPrintfil({ kilde: skaev, mappe, base: 'b', token: '3-2' })).rejects.toThrow(/not 3:2/);
  });

  it('bruger den stoerste forstoerrelse, og lægger brugerens drejning paa beskaeringen', async () => {
    const mappe = join(root, 'Print files');
    const kilde = join(root, 'k.tif');
    await p3Tiff(kilde, 60, 40);
    const giga = join(root, 'k-giga.tif');
    await p3Tiff(giga, 240, 160);
    const res = await lavPrintfil({ kilde, mappe, base: 'x', token: '3-2', forstoerrelser: [giga] });
    expect(res.kilde).toBe(giga);
    expect([res.bredde, res.hoejde]).toEqual([240, 160]);
    // Uden forstoerrelse: beskaeringen, drejet som den vises.
    const drejet = await lavPrintfil({ kilde, mappe, base: 'y', token: '2-3', rotation: 90 });
    expect(drejet.kilde).toBe(kilde);
    expect([drejet.bredde, drejet.hoejde]).toEqual([40, 60]);
  });

  it('saenker kvaliteten, hvis filen er over graensen, og siger nej, hvis den stadig er', async () => {
    const mappe = join(root, 'Print files');
    const kilde = join(root, 'stoej.png');
    const stoej = Buffer.alloc(300 * 200 * 3);
    for (let i = 0; i < stoej.length; i += 1) stoej[i] = (i * 2654435761) % 251;
    await sharp(stoej, { raw: { width: 300, height: 200, channels: 3 } }).png().toFile(kilde);
    const fuld = await lavPrintfil({ kilde, mappe, base: 's', token: '3-2' });
    const lavere = await lavPrintfil({ kilde, mappe, base: 't', token: '3-2', maksBytes: fuld.bytes - 1 });
    expect(lavere.kvalitet).toBeLessThan(95);
    expect(lavere.bytes).toBeLessThan(fuld.bytes);
    await expect(lavPrintfil({ kilde, mappe, base: 'u', token: '3-2', maksBytes: 100 })).rejects.toThrow(/over 0 MB/);
  });

  it('melder en gammel PNG-printfil med samme navn, saa den kan fjernes', async () => {
    const mappe = join(root, 'Print files');
    const kilde = join(root, 'k.tif');
    await p3Tiff(kilde, 60, 40);
    mkdirSync(mappe, { recursive: true });
    writeFileSync(join(mappe, 'Desert 3-2.png'), 'gammel');
    const res = await lavPrintfil({ kilde, mappe, base: 'Desert', token: '3-2' });
    expect(res.gammel).toBe(join(mappe, 'Desert 3-2.png'));
  });

  it('kun de fem printformater', async () => {
    const kilde = join(root, 'k.tif');
    await p3Tiff(kilde, 60, 40);
    await expect(lavPrintfil({ kilde, mappe: root, base: 'x', token: null })).rejects.toThrow(/five print formats/);
  });

  it('forstoerrelsen skal ramme maalet: inden for 1 % er rigtig, under er for lille, over er for stor', () => {
    const maal = { bredde: 11811, hoejde: 17717 };
    for (const f of [forstoerrelseStatus, forstoerrelseStatusUI]) {
      expect(f({ bredde: 11811, hoejde: 17717 }, maal)).toBe('ok');
      expect(f({ bredde: 11810, hoejde: 17715 }, maal)).toBe('ok');
      expect(f({ bredde: 11870, hoejde: 17805 }, maal)).toBe('ok'); // 0,5 % over
      expect(f({ bredde: 11574, hoejde: 17362 }, maal)).toBe('lille'); // 2 % under
      expect(f({ bredde: 12047, hoejde: 18071 }, maal)).toBe('stor'); // 2 % over
      expect(f({ bredde: 23622, hoejde: 35434 }, maal)).toBe('stor');
      expect(f({ bredde: 100, hoejde: 150 }, null)).toBe(null);
    }
  });

  it('laver ingen printfil af en forstoerrelse der er stoerre end maalet', async () => {
    const kilde = join(root, 'Desert 2-3-giga.tif');
    await p3Tiff(kilde, 80, 120);
    await expect(lavPrintfil({ kilde, mappe: join(root, 'Print files'), base: 'Desert', token: '2-3', maalPx: { bredde: 40, hoejde: 60 } }))
      .rejects.toThrow(/is 80 × 120 pixels; the target is 40 × 60\. Enlarge it again in Gigapixel to 40 px wide/);
    expect(existsSync(join(root, 'Print files', 'Desert 2-3.jpg'))).toBe(false);
    const ok = await lavPrintfil({ kilde, mappe: join(root, 'Print files'), base: 'Desert', token: '2-3', maalPx: { bredde: 80, hoejde: 120 } });
    expect(ok.bredde).toBe(80);
  });
});

describe('printfiler i kataloget', () => {
  it('fase 4 viser beskaeringen og dens -giga-fil, og printfilen laves af -giga-filen', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 2-3.tif'), 40, 60);
    catalog.sync();
    let liste = catalog.listVersions({ fase: 4 });
    expect(liste.map((r) => r.rel_path)).toEqual(['Approved/Desert/Masters/Desert 2-3.tif']);
    const krop = liste[0];
    expect(krop.printfil).toBe(null);
    expect(krop.giga).toBe(false);
    // Beskaeringen selv bliver ikke til en printfil.
    expect(() => catalog.printMaal(krop.version_id)).toThrow(/-giga/);

    // Forstoerrelsen fra Gigapixel i Edits kommer med i fase 4.
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 2-3-Giga.tif'), 120, 180);
    catalog.sync();
    liste = catalog.listVersions({ fase: 4 });
    expect(liste.map((r) => r.rel_path).sort()).toEqual([
      'Approved/Desert/Edits/Desert 2-3-Giga.tif',
      'Approved/Desert/Masters/Desert 2-3.tif',
    ]);
    expect(liste.find((r) => !r.giga).forstoerrelse).toBe('Approved/Desert/Edits/Desert 2-3-Giga.tif');
    const giga = liste.find((r) => r.giga);
    expect(giga.giga).toBe(true);
    // Samme beskaeringsmaerke som beskaeringen i Master.
    expect(giga.crop).toBe('2:3');

    const maal = catalog.printMaal(giga.version_id);
    expect(maal.kilde).toBe(join(root, 'Approved', 'Desert', 'Edits', 'Desert 2-3-Giga.tif'));
    expect(maal.mappe).toBe(join(root, 'Approved', 'Desert', 'Print files'));
    expect(maal.base).toBe('Desert');
    expect(maal.token).toBe('2-3');
    expect(maal.beskaering).toBe(join(root, 'Approved', 'Desert', 'Masters', 'Desert 2-3.tif'));
    const res = await lavPrintfil(maal);
    expect([res.bredde, res.hoejde]).toEqual([120, 180]);

    liste = catalog.listVersions({ fase: 4 });
    for (const r of liste) expect(r.printfil.rel).toBe('Approved/Desert/Print files/Desert 2-3.jpg');
    // Print files skannes ikke: printfilen bliver ikke en version af vaerket.
    catalog.sync();
    expect(alle().some((x) => x.rel_path.includes('Print files'))).toBe(false);
  });

  it('det Gigapixel selv kalder filen, kan ogsaa bruges', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga-gigapixel-standard-4x.tif'), 240, 160);
    catalog.sync();
    const giga = catalog.listVersions({ fase: 4 }).find((r) => r.giga);
    expect(giga.rel_path).toBe('Approved/Desert/Edits/Desert 3-2-giga-gigapixel-standard-4x.tif');
    const res = await lavPrintfil(catalog.printMaal(giga.version_id));
    expect(res.path).toBe(join(root, 'Approved', 'Desert', 'Print files', 'Desert 3-2.jpg'));
  });

  it('cropKaede: beskaeringen, dens -giga-filer og dens printfil, ikke de andre formaters', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 2-3.tif'), 40, 60);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'), 240, 160);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 2-3-giga.tif'), 160, 240);
    catalog.sync();
    const giga = catalog.listVersions({ fase: 4 }).find((r) => r.giga && r.crop === '3:2');
    await lavPrintfil(catalog.printMaal(giga.version_id));
    const krop = catalog.listVersions({ fase: 3 }).find((r) => r.crop === '3:2');
    expect(catalog.cropKaede(krop.version_id)).toEqual([
      { rel: 'Approved/Desert/Masters/Desert 3-2.tif', art: 'crop' },
      { rel: 'Approved/Desert/Edits/Desert 3-2-giga.tif', art: 'giga' },
      { rel: 'Approved/Desert/Print files/Desert 3-2.jpg', art: 'print' },
    ]);
  });

  it('-giga-kopier der aldrig blev forstoerret: genbruges, og ryddes efter et doegn', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    catalog.sync();
    const krop = catalog.listVersions({ fase: 4 }).find((r) => r.rel_path.endsWith('Desert 3-2.tif'));
    const foerste = catalog.kopiTilEdits(krop.version_id, 'giga');
    expect(foerste).toBe(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'));
    // Sendt igen uden at Gigapixel gemte: den samme kopi, ingen "-giga 2".
    expect(catalog.kopiTilEdits(krop.version_id, 'giga')).toBe(foerste);
    catalog.sync();
    const nu = Date.now();
    expect(catalog.uforstoerredeGiga(24 * 3600 * 1000, nu)).toEqual([]);
    expect(catalog.uforstoerredeGiga(24 * 3600 * 1000, nu + 25 * 3600 * 1000)).toEqual([foerste]);
    // En rigtig forstoerrelse bliver.
    await p3Tiff(foerste, 240, 160);
    catalog.sync();
    expect(catalog.uforstoerredeGiga(24 * 3600 * 1000, nu + 25 * 3600 * 1000)).toEqual([]);
    // Og den genbruges ikke: en ny kopi faar sit eget navn.
    expect(catalog.kopiTilEdits(krop.version_id, 'giga')).not.toBe(foerste);
  });

  it('autoPrintKandidater: -giga-filer uden en nyere printfil', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'), 240, 160);
    catalog.sync();
    const k = catalog.autoPrintKandidater();
    expect(k.map((x) => x.rel)).toEqual(['Approved/Desert/Edits/Desert 3-2-giga.tif']);
    await lavPrintfil(catalog.printMaal(k[0].versionId));
    expect(catalog.autoPrintKandidater()).toEqual([]);
  });

  it('for store forstoerrelser maales bagud: vises i Print, bruges ikke, og den rigtige vinder', async () => {
    // Maalet i testen: 3:2 skal vaere 240 x 160.
    catalog._gigaMaalFor = (token) => (token === '3-2' ? { bredde: 240, hoejde: 160 } : null);
    const edits = join(root, 'Approved', 'Desert', 'Edits');
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(edits, 'Desert 3-2-giga.tif'), 360, 240);
    catalog.sync();
    // Foer maalingen ved kataloget det ikke.
    expect(catalog.gigaUdenMaal().map((f) => f.rel_path)).toEqual(['Approved/Desert/Edits/Desert 3-2-giga.tif']);
    expect(catalog.forStoreForstoerrelser()).toEqual([]);
    for (const f of catalog.gigaUdenMaal()) catalog.gemPixelmaal(f.id, f.mtime, { bredde: 360, hoejde: 240 });
    expect(catalog.gigaUdenMaal()).toEqual([]);

    const forStore = catalog.forStoreForstoerrelser();
    expect(forStore.map((x) => [x.rel, x.giga])).toEqual([
      ['Approved/Desert/Masters/Desert 3-2.tif', 'Approved/Desert/Edits/Desert 3-2-giga.tif'],
    ]);
    expect(forStore[0].bytes).toBeGreaterThan(0);
    const krop = catalog.listVersions({ fase: 4 }).find((r) => !r.giga);
    expect(krop.for_stor).toBe(true);
    expect(catalog.erForStorGiga(join(edits, 'Desert 3-2-giga.tif'))).toBe(true);
    // Den bliver aldrig til en printfil.
    expect(catalog.autoPrintKandidater()).toEqual([]);
    const giga = catalog.listVersions({ fase: 4 }).find((r) => r.giga);
    expect(() => catalog.printMaal(giga.version_id)).toThrow(/larger than the target/);
    // Sendt igen: den for store i papirkurven, den nye kopi faar det rene navn.
    expect(catalog.forStoreGigaerFor(krop.version_id)).toEqual([join(edits, 'Desert 3-2-giga.tif')]);
    rmSync(join(edits, 'Desert 3-2-giga.tif'));
    catalog.sync();
    expect(catalog.kopiTilEdits(krop.version_id, 'giga')).toBe(join(edits, 'Desert 3-2-giga.tif'));
    // Gigapixel gemmer den rigtige stoerrelse.
    await p3Tiff(join(edits, 'Desert 3-2-giga-gigapixel.tif'), 240, 160);
    catalog.sync();
    for (const f of catalog.gigaUdenMaal()) {
      const m = await sharp(catalog.abs(f.rel_path)).metadata();
      catalog.gemPixelmaal(f.id, f.mtime, { bredde: m.width, hoejde: m.height });
    }
    expect(catalog.forStoreForstoerrelser()).toEqual([]);
    expect(catalog.listVersions({ fase: 4 }).find((r) => !r.giga).for_stor).toBe(false);
    const ny = catalog.listVersions({ fase: 4 }).find((r) => r.giga);
    expect(catalog.printMaal(ny.version_id).kilde).toBe(join(edits, 'Desert 3-2-giga-gigapixel.tif'));
  });

  it('et vaerk i shoppen med en for stor forstoerrelse kommer tilbage i fase 4', async () => {
    catalog._gigaMaalFor = () => ({ bredde: 240, hoejde: 160 });
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'), 240, 160);
    catalog.sync();
    for (const f of catalog.gigaUdenMaal()) catalog.gemPixelmaal(f.id, f.mtime, { bredde: 240, hoejde: 160 });
    const giga = catalog.listVersions({ fase: 4 }).find((r) => r.giga);
    await lavPrintfil(catalog.printMaal(giga.version_id));
    const imageId = giga.image_id;
    db.run('INSERT OR IGNORE INTO works(image_id, updated_at) VALUES(?, 0)', imageId);
    db.run("UPDATE works SET woo_product_id=7, woo_status='publish' WHERE image_id=?", imageId);
    // I shoppen med printfil og en forstoerrelse paa maalet: ikke i fase 4.
    expect(catalog.forStoreForstoerrelser()).toEqual([]);
    expect(catalog.listVersions({ fase: 4 }).filter((r) => !r.giga)).toEqual([]);
    // Prislisten aendres (maalet halveres): nu er den for stor og staar i Print.
    catalog._gigaMaalFor = () => ({ bredde: 120, hoejde: 80 });
    expect(catalog.forStoreForstoerrelser()).toHaveLength(1);
    const krop = catalog.listVersions({ fase: 4 }).filter((r) => !r.giga);
    expect(krop.map((r) => [r.rel_path, r.for_stor])).toEqual([['Approved/Desert/Masters/Desert 3-2.tif', true]]);
    // Maalingen gemmes: ved naeste skanning skal intet maales igen.
    catalog.sync();
    expect(catalog.gigaUdenMaal()).toEqual([]);
  });

  it('pixeltallet til Gigapixel: den lange side i cm ved 300 DPI, og formatet', () => {
    expect(gigapixelMaal('2-3', 100)).toEqual({ bredde: 7874, hoejde: 11811 });
    expect(gigapixelMaal('3-2', 100)).toEqual({ bredde: 11811, hoejde: 7874 });
    expect(gigapixelMaal('1-1', 50)).toEqual({ bredde: 5906, hoejde: 5906 });
    expect(gigapixelMaal('2-1', 120)).toEqual({ bredde: 14173, hoejde: 7087 });
    expect(gigapixelMaal('2-3', null)).toBe(null);
    // Brugerfladen regner det samme.
    for (const t of ['1-1', '2-3', '3-2', '1-2', '2-1']) expect(gigapixelMaalUI(t, 87)).toEqual(gigapixelMaal(t, 87));
  });

  it('printfilen til en beskaering laves af dens stoerste -giga-fil', async () => {
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'), 240, 160);
    catalog.sync();
    const krop = catalog.listVersions({ fase: 4 }).find((r) => !r.giga);
    expect(krop.giga_fil.rel).toBe('Approved/Desert/Edits/Desert 3-2-giga.tif');
    const maal = catalog.printMaal(krop.version_id);
    expect(maal.kilde).toBe(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'));
  });

  it('kaeden: en beskaering af en gammel master, en gammel -giga og en gammel printfil ses', async () => {
    const tid = (rel, s) => { const t = new Date(s * 1000); utimesSync(join(root, rel), t, t); };
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Masters', 'Desert 3-2.tif'), 60, 40);
    await p3Tiff(join(root, 'Approved', 'Desert', 'Edits', 'Desert 3-2-giga.tif'), 240, 160);
    tid('Approved/Desert/Masters/Desert.tif', 1000);
    tid('Approved/Desert/Masters/Desert 3-2.tif', 2000);
    tid('Approved/Desert/Edits/Desert 3-2-giga.tif', 3000);
    catalog.sync();
    const krop = () => catalog.listVersions({ fase: 4 }).find((r) => r.rel_path.endsWith('Desert 3-2.tif'));
    expect(krop().foraeldet).toBe(null);
    await lavPrintfil(catalog.printMaal(krop().version_id));
    tid('Approved/Desert/Print files/Desert 3-2.jpg', 4000);
    expect(krop().foraeldet).toBe(null);

    // Masteren gemmes igen: beskaeringen er lavet af en gammel udgave.
    tid('Approved/Desert/Masters/Desert.tif', 5000);
    catalog.sync();
    expect(krop().foraeldet.led).toEqual(['master']);
    expect(catalog.listVersions({ fase: 3 }).find((r) => r.rel_path.endsWith('Desert 3-2.tif')).foraeldet.led).toEqual(['master']);

    // Beskaeringen laves igen: nu er -giga-filen og printfilen de gamle.
    tid('Approved/Desert/Masters/Desert 3-2.tif', 6000);
    catalog.sync();
    expect(krop().foraeldet.led).toEqual(['giga', 'print']);
  });

  it('kun en -giga-fil kan blive til en printfil', () => {
    const orig = alle().find((x) => x.rel_path.startsWith('Approved/Desert/Original/'));
    expect(() => catalog.printMaal(orig.version_id)).toThrow(/-giga/);
  });
});
