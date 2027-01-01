// De seks faser: Sort, Edit, Crops, Print, Product og Shop. Fasen er ikke en status
// man saetter, den foelger af mapperne, og det er det testene holder oeje med.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, utimesSync, renameSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../electron/lib/db.mjs';
import { Catalog } from '../electron/lib/catalog.mjs';
import { editorFraSti, udenEditorSuffiks, masterNavn, walkImages, vaerkNavnFra } from '../electron/lib/util.mjs';
import { exifTidFromBuffer } from '../electron/lib/exif.mjs';
import { lavMaster } from '../electron/lib/master.mjs';
import { Works, serieNavnFraTitel } from '../electron/lib/works.mjs';

let root;
let db;
let catalog;

function skriv(rel, indhold = rel) {
  const abs = join(root, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, indhold);
}
const alle = () => catalog.listVersions({ visKasserede: true });
const raekke = (rel) => alle().find((r) => r.rel_path === rel);
const fase = (n) => catalog.listVersions({ fase: n }).map((r) => r.rel_path).sort();

// En minimal JPEG med DateTimeOriginal (og evt. SubSecTimeOriginal).
function jpegMedTid(dato, subsec = null) {
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const text = Buffer.from(`${dato}\0`, 'latin1');
  const sub = subsec === null ? null : Buffer.from(`${subsec}\0`, 'latin1');
  const n = sub ? 2 : 1;
  const exifAt = 8 + 18;
  const exifSize = 2 + 12 * n + 4;
  const textAt = exifAt + exifSize;
  const subAt = textAt + text.length;
  const felter = [Buffer.concat([u16(0x9003), u16(2), u32(text.length), u32(textAt)])];
  if (sub) felter.push(Buffer.concat([u16(0x9291), u16(2), u32(sub.length), sub.length > 4 ? u32(subAt) : Buffer.concat([sub, Buffer.alloc(4 - sub.length)])]));
  const tiff = Buffer.concat([
    Buffer.from('II', 'latin1'), u16(42), u32(8),
    u16(1), u16(0x8769), u16(4), u32(1), u32(exifAt), u32(0),
    u16(n), ...felter, u32(0),
    text, ...(sub && sub.length > 4 ? [sub] : []),
  ]);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(app1.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xd9])]);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'sga-faser-'));
  db = await openDatabase(join(root, '.art-triage', 'katalog.sqlite'));
  catalog = new Catalog(db, root);
  skriv('Import/Ahl/x.cr2', 'x');
  skriv('Import/Ahl/y.cr2', 'y');
  skriv('Import/Ahl/z.cr2', 'z');
  catalog.brugMappestruktur();
  catalog.sync();
});

afterEach(() => {
  try { db.close(); } catch { /* lukket */ }
  rmSync(root, { recursive: true, force: true });
});

describe('fasen foelger af mapperne', () => {
  it('Sort, Edit, Crops, Print og Product', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    catalog.setRating([raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    catalog.setRating([raekke('Import/Ahl/z.cr2').version_id], 'kandidat');
    skriv('Approved/x/Edits/x-neo.tif', 'e');
    skriv('Approved/y/Masters/y.tif', 'm');
    skriv('Approved/y/Masters/y 2-3.tif', 'c');
    // Et vaerk med en master er ude af Edit, ogsaa med sine filer i Edits.
    skriv('Approved/y/Edits/y-denoise.tif', 'd');
    catalog.sync();

    expect(fase(1)).toEqual(['Candidate/Ahl/z.cr2']);
    // Kandidaten staar ogsaa i Edit, saa den kan redigeres.
    expect(fase(2)).toEqual(['Approved/x/Edits/x-neo.tif', 'Approved/x/Original/x.cr2', 'Candidate/Ahl/z.cr2']);
    expect(catalog.editVaerker()).toEqual(['x']);
    // Product foerst naar Crop og Print er faerdige: fire formater mangler.
    expect(fase(5)).toEqual([]);
    expect(fase(3)).toEqual(['Approved/y/Masters/y 2-3.tif', 'Approved/y/Masters/y.tif']);
    expect(fase(4)).toEqual(['Approved/y/Masters/y 2-3.tif']);
    expect(catalog.faseTal()).toEqual({ 1: 1, 2: 2, 3: 1, 4: 1, 5: 0, 6: 0 });
  });

  it('en kandidat redigeres ved siden af sig selv, og redigeringerne foelger med, naar den godkendes', () => {
    const z = raekke('Import/Ahl/z.cr2').version_id;
    catalog.setRating([z], 'kandidat');
    // Topaz og Photoshop: kopien ligger ved siden af kandidaten.
    const kopi = catalog.kopiTilEdits(z, 'tp');
    expect(kopi).toBe(join(root, 'Candidate/Ahl/z-tp.cr2'));
    skriv('Candidate/Ahl/z-neo.tif', 'neo-eksport');
    catalog.sync();
    expect(raekke('Candidate/Ahl/z-tp.cr2').rating).toBe('kandidat');
    expect(raekke('Candidate/Ahl/z-neo.tif').rating).toBe('kandidat');
    expect(fase(2)).toEqual(['Candidate/Ahl/z-neo.tif', 'Candidate/Ahl/z-tp.cr2', 'Candidate/Ahl/z.cr2']);
    // En redigering kan slettes for sig, kandidaten selv kan ikke.
    expect(catalog.editTilSletning(raekke('Candidate/Ahl/z-tp.cr2').version_id)).toEqual({ rel: 'Candidate/Ahl/z-tp.cr2' });
    expect(() => catalog.editTilSletning(z)).toThrow(/Only an edit/);
    // Kan ikke blive master foer den er godkendt.
    expect(() => catalog.masterMaal(raekke('Candidate/Ahl/z-neo.tif').version_id)).toThrow();
    // Godkendt: et vaerk med redigeringerne i Edits.
    const ids = catalog.medKandidatRedigeringer([z]);
    expect(ids).toHaveLength(3);
    catalog.setRating(ids, 'godkendt');
    catalog.sync();
    expect(existsSync(join(root, 'Approved/z/Original/z.cr2'))).toBe(true);
    expect(existsSync(join(root, 'Approved/z/Edits/z-tp.cr2'))).toBe(true);
    expect(existsSync(join(root, 'Approved/z/Edits/z-neo.tif'))).toBe(true);
    // Godkendt: en fil i Edits kan slettes for sig, originalen kan ikke.
    expect(catalog.editTilSletning(raekke('Approved/z/Edits/z-neo.tif').version_id)).toEqual({ rel: 'Approved/z/Edits/z-neo.tif' });
    expect(() => catalog.editTilSletning(raekke('Approved/z/Original/z.cr2').version_id)).toThrow(/Only an edit/);
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/z/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(fase(2).filter((x) => x.startsWith('Candidate/'))).toEqual([]);
  });

  it('en kasseret kandidat tager sine redigeringer med til Discarded', () => {
    const z = raekke('Import/Ahl/z.cr2').version_id;
    catalog.setRating([z], 'kandidat');
    skriv('Candidate/Ahl/z-neo.tif', 'neo-eksport');
    catalog.sync();
    catalog.setRating(catalog.medKandidatRedigeringer([z]), 'kasseret');
    catalog.sync();
    expect(existsSync(join(root, 'Discarded/Ahl/z.cr2'))).toBe(true);
    expect(existsSync(join(root, 'Discarded/Ahl/z-neo.tif'))).toBe(true);
  });

  it('Product: foerst naar alle formater er beskaaret eller slaaet fra, og hver beskaering har sin printfil', () => {
    catalog.setRating([raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    skriv('Approved/y/Masters/y.tif', 'm');
    skriv('Approved/y/Masters/y 2-3.tif', 'c');
    skriv('Approved/y/Masters/y 1-1.tif', 'c1');
    catalog.sync();
    const imageId = raekke('Approved/y/Masters/y.tif').image_id;
    db.run('INSERT OR IGNORE INTO works(image_id, updated_at) VALUES(?, 0)', imageId);
    const grunde = () => catalog.hvorforIkkeProduct(imageId).grunde;
    expect(grunde()).toEqual([
      '3:2 is neither cropped nor turned off (Crop)',
      '2:1 is neither cropped nor turned off (Crop)',
      '1:2 is neither cropped nor turned off (Crop)',
      '1:1 has no print file yet',
      '2:3 has no print file yet',
    ]);
    db.run('UPDATE works SET formater_fra=? WHERE image_id=?', JSON.stringify(['3:2', '2:1', '1:2']), imageId);
    expect(fase(5)).toEqual([]); // ingen printfiler endnu
    skriv('Approved/y/Print files/y 2-3.jpg', 'p');
    expect(fase(5)).toEqual([]); // 1:1 mangler sin
    expect(grunde()).toEqual(['1:1 has no print file yet']);
    skriv('Approved/y/Print files/y 1-1.jpg', 'p1');
    expect(fase(5)).toEqual(['Approved/y/Masters/y.tif']);
    expect(catalog.hvorforIkkeProduct(imageId)).toEqual({ klar: true, iShoppen: false, grunde: [] });
    expect(catalog.listVersions({ fase: 4 }).every((r) => r.klar_product)).toBe(true);
    // En printfil der er aeldre end sin forstoerrelse, er foraeldet.
    skriv('Approved/y/Edits/y 1-1-giga.tif', 'g');
    const gammel = new Date(Date.now() - 60_000);
    utimesSync(join(root, 'Approved/y/Print files/y 1-1.jpg'), gammel, gammel);
    catalog.sync();
    expect(fase(5)).toEqual([]);
    expect(grunde()).toEqual(['The 1:1 print file is older than y 1-1-giga.tif: make the print file again']);
    // Aeldre end beskaeringen.
    utimesSync(join(root, 'Approved/y/Edits/y 1-1-giga.tif'), new Date(Date.now() - 180_000), new Date(Date.now() - 180_000));
    utimesSync(join(root, 'Approved/y/Print files/y 1-1.jpg'), new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
    catalog.sync();
    expect(grunde()).toEqual(['The 1:1 print file is older than the crop: make the print file again']);
    // En ny master: beskaeringerne er foraeldede.
    const senere = new Date(Date.now() + 60_000);
    utimesSync(join(root, 'Approved/y/Masters/y.tif'), senere, senere);
    catalog.sync();
    expect(grunde()).toEqual([
      'The 1:1 crop is older than the master: crop it again (Crop)',
      'The 2:3 crop is older than the master: crop it again (Crop)',
    ]);
    const nu = new Date();
    utimesSync(join(root, 'Approved/y/Masters/y.tif'), nu, nu);
    catalog.sync();
    // Et unikt vaerk (Paintings) skal kun have sin beskaering.
    db.run("UPDATE works SET category='Paintings' WHERE image_id=?", imageId);
    expect(fase(5)).toEqual(['Approved/y/Masters/y.tif']);
  });

  it('et publiceret vaerk staar i 6 Shop og ikke i 3 til 5, til en ny beskaering mangler sin printfil', () => {
    catalog.setRating([raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    skriv('Approved/y/Masters/y.tif', 'm');
    skriv('Approved/y/Masters/y 2-3.tif', 'c');
    catalog.sync();
    const imageId = raekke('Approved/y/Masters/y.tif').image_id;
    db.run("INSERT OR IGNORE INTO works(image_id, updated_at) VALUES(?, 0)", imageId);
    db.run("UPDATE works SET woo_product_id=7, woo_status='draft' WHERE image_id=?", imageId);
    // Et udkast er stadig i arbejde (og Crop og Print er ikke faerdige).
    expect(fase(5)).toEqual([]);
    expect(fase(6)).toEqual([]);

    db.run("UPDATE works SET woo_status='publish' WHERE image_id=?", imageId);
    expect(fase(5)).toEqual([]);
    expect(fase(3)).toEqual([]);
    expect(fase(4)).toEqual(['Approved/y/Masters/y 2-3.tif']); // mangler sin printfil
    expect(fase(6)).toEqual(['Approved/y/Masters/y.tif']);
    expect(catalog.faseTal()).toEqual({ 1: 2, 2: 0, 3: 0, 4: 0, 5: 0, 6: 1 });

    skriv('Approved/y/Print files/y 2-3.jpg', 'p');
    expect(fase(4)).toEqual([]);
  });

  it('i Product vises en beskaering, hvis vaerket kun har beskaerne mastere', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x 1-1.tif', 'c');
    catalog.sync();
    // Et unikt vaerk skal kun have sin beskaering for at komme i Product.
    const imageId = raekke('Approved/x/Masters/x 1-1.tif').image_id;
    db.run("INSERT OR IGNORE INTO works(image_id, category, updated_at) VALUES(?, 'Paintings', 0)", imageId);
    db.run("UPDATE works SET category='Paintings' WHERE image_id=?", imageId);
    expect(fase(5)).toEqual(['Approved/x/Masters/x 1-1.tif']);
  });
});

describe('programmet staar i filnavnet', () => {
  it('den sidste endelse er det seneste program, og kun i Edits', () => {
    expect(editorFraSti('Approved/w/Edits/a-neo.tif')).toBe('Luminar Neo');
    expect(editorFraSti('Approved/w/Edits/a-neo-tp.tif')).toBe('Topaz Photo AI');
    expect(editorFraSti('Approved/w/Edits/a-neo-Edit.jpg')).toBe('Luminar Neo');
    expect(editorFraSti('Approved/w/Edits/a-ps 1.psd')).toBe('Photoshop');
    expect(editorFraSti('Approved/w/Edits/neon.tif')).toBe(null);
    expect(editorFraSti('Approved/w/Masters/a-neo.tif')).toBe(null);
    expect(udenEditorSuffiks('Desert-neo-tp')).toBe('Desert');
    // Vaerkets navn stopper ved foerste bindestreg, men en dato beholdes.
    expect(vaerkNavnFra('Blue Sky Sunset-Pano-denoise')).toBe('Blue Sky Sunset');
    expect(vaerkNavnFra('IMG_1234-Denoise')).toBe('IMG_1234');
    expect(vaerkNavnFra('2023-05-01 Strand')).toBe('2023-05-01 Strand');
    expect(vaerkNavnFra('Desert Canyon 04')).toBe('Desert Canyon 04');
    // Masterens navn: vaerkets navn naar redigeringen begynder med det,
    // ellers uden de kendte endelser, uanset store og smaa bogstaver og
    // med eller uden bindestreg.
    expect(masterNavn('IMG_1234-Denoise-paint-tp', 'IMG_1234')).toBe('IMG_1234');
    expect(masterNavn('img_1234denoise', 'IMG_1234')).toBe('IMG_1234');
    expect(masterNavn('Desert Canyon-denoise', 'IMG_9')).toBe('Desert Canyon');
    expect(masterNavn('Desert Canyon Sketch_PS', 'IMG_9')).toBe('Desert Canyon');
    expect(masterNavn('Desert Canyonpano', 'IMG_9')).toBe('Desert Canyon');
    expect(masterNavn('Lamps', 'IMG_9')).toBe('Lamps');
    expect(masterNavn('Lamps-ps', 'IMG_9')).toBe('Lamps');
    expect(masterNavn('Paint', 'IMG_9')).toBe('Paint');
    // Gigapixel: "-giga" er programmet og en endelse.
    expect(editorFraSti('Approved/w/Edits/Desert 3-2-giga.tif')).toBe('Topaz Gigapixel');
    expect(masterNavn('Desert Canyon-Giga', 'IMG_9')).toBe('Desert Canyon');
    expect(udenEditorSuffiks('Desert-neo-Edit')).toBe('Desert-Edit');
  });

  it('vises som Edits-status paa flisen', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Edits/x-ps.psd', 'e');
    catalog.sync();
    expect(raekke('Approved/x/Edits/x-ps.psd')).toMatchObject({ editor: 'Photoshop', edited: 1 });
  });
});

describe('fase 2', () => {
  beforeEach(() => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
  });

  it('en kopi til et program faar endelsen og ligger i Edits', () => {
    const id = raekke('Approved/x/Original/x.cr2').version_id;
    const a = catalog.kopiTilEdits(id, 'neo');
    expect(a).toBe(join(root, 'Approved/x/Edits/x-neo.cr2'));
    expect(readFileSync(a, 'utf8')).toBe('x');
    const b = catalog.kopiTilEdits(id, 'neo');
    expect(b).not.toBe(a); // overskriver aldrig
    catalog.sync();
    const kopi = raekke('Approved/x/Edits/x-neo.cr2');
    expect(kopi.editor).toBe('Luminar Neo');
    // Videre fra en redigering: endelserne kaedes.
    expect(catalog.kopiTilEdits(kopi.version_id, 'tp')).toBe(join(root, 'Approved/x/Edits/x-neo-tp.cr2'));
    expect(() => catalog.kopiTilEdits(raekke('Import/Ahl/y.cr2').version_id, 'neo')).toThrow(/Approved/);
  });

  it('en master laves af redigeringen og hedder som vaerket', async () => {
    skriv('Approved/x/Edits/x-neo-tp.tif', 'redigeret');
    catalog.sync();
    const maal = catalog.masterMaal(raekke('Approved/x/Edits/x-neo-tp.tif').version_id);
    const res = await lavMaster(maal);
    expect(res.path).toBe(join(root, 'Approved/x/Masters/x.tif'));
    expect(res.konverteret).toBe(false);
    catalog.sync();
    expect(fase(2)).toEqual([]);
    expect(fase(3)).toEqual(['Approved/x/Masters/x.tif']);
    expect(raekke('Approved/x/Original/x.cr2').finished).toBe(1);
  });

  it('en RAW kan ikke vaere master, og en PSD kraever macOS', async () => {
    const raw = catalog.masterMaal(raekke('Approved/x/Original/x.cr2').version_id);
    await expect(lavMaster(raw)).rejects.toThrow(/RAW/);
    skriv('Approved/x/Edits/x-ps.psd', 'psd');
    catalog.sync();
    const psd = catalog.masterMaal(raekke('Approved/x/Edits/x-ps.psd').version_id);
    await expect(lavMaster({ ...psd, platform: 'linux' })).rejects.toThrow(/macOS/);
    const kald = [];
    const res = await lavMaster({
      ...psd, platform: 'darwin',
      runner: async (cmd, args) => { kald.push(args); writeFileSync(args[args.indexOf('--out') + 1], 'tiff'); },
    });
    expect(res.path).toBe(join(root, 'Approved/x/Masters/x.tif'));
    expect(kald[0].slice(0, 3)).toEqual(['-s', 'format', 'tiff']);
  });

  it('kassér: originalen til Discarded, redigeringerne ud af kataloget', () => {
    skriv('Approved/x/Edits/x-neo.tif', 'e');
    catalog.sync();
    const { filer, arbejdsmappe } = catalog.kasserVaerk(raekke('Approved/x/Edits/x-neo.tif').version_id);
    expect(filer).toEqual([join(root, 'Approved/x/Edits/x-neo.tif')]);
    expect(arbejdsmappe).toBe(join(root, 'Approved/x'));
    expect(existsSync(join(root, 'Discarded/x/x.cr2'))).toBe(true);
    expect(raekke('Discarded/x/x.cr2').rating).toBe('kasseret');
    expect(raekke('Approved/x/Edits/x-neo.tif')).toBeUndefined();
    expect(fase(2)).toEqual([]);
  });

  it('et vaerk med en master kan ogsaa kasseres, fra masteren eller en beskaering', () => {
    skriv('Approved/x/Edits/x-neo.tif', 'e');
    skriv('Approved/x/Masters/x.tif', 'm');
    skriv('Approved/x/Masters/x 2-3.tif', 'c');
    skriv('Approved/x/Print files/x 2-3.jpg', 'p');
    catalog.sync();
    const crop = raekke('Approved/x/Masters/x 2-3.tif').version_id;
    // Planen viser originalen og det der gaar i papirkurven; intet roeres.
    const plan = catalog.kasserPlan(crop);
    expect(plan.original).toBe('Approved/x/Original/x.cr2');
    expect(plan.mappe).toBe('Approved/x');
    expect(plan.tilPapirkurv).toEqual([
      'Approved/x/Edits/x-neo.tif', 'Approved/x/Masters/x 2-3.tif', 'Approved/x/Masters/x.tif', 'Approved/x/Print files/x 2-3.jpg',
    ]);
    expect(existsSync(join(root, 'Approved/x/Masters/x.tif'))).toBe(true);
    const { arbejdsmappe } = catalog.kasserVaerk(crop);
    expect(arbejdsmappe).toBe(join(root, 'Approved/x'));
    expect(raekke('Discarded/x/x.cr2').rating).toBe('kasseret');
    for (const n of [2, 3, 4, 5]) expect(fase(n).filter((r) => r.startsWith('Approved/x/'))).toEqual([]);
  });
});

describe('filer man selv lægger i Edits', () => {
  it('en fil der allerede var i kataloget og flyttes ind i Edits, bliver en del af vaerket', () => {
    skriv('Import/Ahl/andet.tif', 'tif');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    renameSync(join(root, 'Import/Ahl/andet.tif'), join(root, 'Approved/x/Edits/andet.tif'));
    catalog.sync();
    const r = raekke('Approved/x/Edits/andet.tif');
    expect(r.rating).toBe('godkendt');
    expect(r.image_id).toBe(raekke('Approved/x/Original/x.cr2').image_id);
    expect(fase(2)).toContain('Approved/x/Edits/andet.tif');
    expect(fase(1)).not.toContain('Approved/x/Edits/andet.tif');
    // Og det sker kun én gang.
    expect(catalog._tilknytArbejdsmapper()).toBe(0);
  });
});

describe('nyt vaerk', () => {
  it('melder ny-master naar en ny fil lander i Master, saa teksterne kan skrives', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    const meldt = [];
    catalog.on('ny-master', (id) => meldt.push(id));
    skriv('Approved/x/Edits/x-denoise.tif', 'e');
    catalog.sync();
    expect(meldt).toEqual([]);
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    expect(meldt).toEqual([raekke('Approved/x/Original/x.cr2').image_id]);
    // En skanning mere melder ikke igen.
    catalog.sync();
    expect(meldt.length).toBe(1);
  });
});

describe('noegleord kun til masterne', () => {
  it('koeen rummer kun filer i Master, ikke originaler og redigeringer', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Edits/x-neo.tif', 'e');
    catalog.sync();
    expect(catalog.keywordQueueSize()).toBe(0);
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    expect(catalog.filesNeedingKeywords().map((f) => f.rel_path)).toEqual(['Approved/x/Masters/x.tif']);
    expect(catalog.masterFil(raekke('Approved/x/Original/x.cr2').image_id).rel_path).toBe('Approved/x/Masters/x.tif');
  });
});

describe('serier og print af sig selv', () => {
  it('finder seriens navn i titlen, men ikke i kameranavne', () => {
    expect(serieNavnFraTitel('Desert Canyon 04')).toBe('Desert Canyon');
    expect(serieNavnFraTitel('Desert Canyon 4')).toBe(null); // kun 01-04 med nul foran
    expect(serieNavnFraTitel('Ild 27')).toBe(null); // kameraets numre er ikke serier
    expect(serieNavnFraTitel('Desert Canyon 05')).toBe(null);
    expect(serieNavnFraTitel('Desert Canyon')).toBe(null);
    expect(serieNavnFraTitel('IMG_1234')).toBe(null);
    expect(serieNavnFraTitel('DSC 0123')).toBe(null);
    expect(serieNavnFraTitel('2019 2020')).toBe(null);
  });

  it('samler vaerker med master i en serie, og en serie der ikke passer til titlen, forsvinder', () => {
    for (const n of ['Desert Canyon 01', 'Desert Canyon 02', 'Ild 03']) {
      skriv(`Import/Ahl/${n}.tif`, n);
    }
    catalog.sync();
    for (const n of ['Desert Canyon 01', 'Desert Canyon 02', 'Ild 03']) {
      catalog.setRating([raekke(`Import/Ahl/${n}.tif`).version_id], 'godkendt');
      skriv(`Approved/${n}/Masters/${n}.tif`, `m${n}`);
    }
    catalog.sync();
    const egen = catalog.createSeries('Ild og vand');
    catalog.assignSeries([raekke('Approved/Ild 03/Original/Ild 03.tif').image_id], egen);
    const works = new Works(catalog);
    expect(works.autoSerier()).toBe(2);
    const serie = (n) => raekke(`Approved/${n}/Original/${n}.tif`).series_name;
    expect(serie('Desert Canyon 01')).toBe('Desert Canyon');
    expect(serie('Desert Canyon 02')).toBe('Desert Canyon');
    // Serier kommer kun fra titlen (0.74.0): en serie Stef valgte foer,
    // som titlen ikke passer til, tages vaerket ud af, og den tomme serie
    // er vaek. Loggen faar at vide hvilke.
    expect(serie('Ild 03')).toBe(null);
    expect(works.udtaget).toEqual([{ titel: 'Ild 03', serie: 'Ild og vand' }]);
    expect(catalog.listSeries().map((s) => s.name)).toEqual(['Desert Canyon']);
    // Én gang er nok.
    expect(works.autoSerier()).toBe(0);
  });

  it('laver ikke en serie til ét vaerk, og fjerner en automatisk serie paa ét vaerk', () => {
    for (const n of ['Mur 02', 'Sand 01', 'Sand 02']) {
      skriv(`Import/Ahl/${n}.tif`, n);
    }
    catalog.sync();
    for (const n of ['Mur 02', 'Sand 01', 'Sand 02']) {
      catalog.setRating([raekke(`Import/Ahl/${n}.tif`).version_id], 'godkendt');
      skriv(`Approved/${n}/Masters/${n}.tif`, `m${n}`);
    }
    catalog.sync();
    const works = new Works(catalog);
    expect(works.autoSerier()).toBe(2);
    const serie = (n) => raekke(`Approved/${n}/Original/${n}.tif`).series_name;
    expect(serie('Mur 02')).toBe(null);
    expect(serie('Sand 01')).toBe('Sand');
    // En gammel automatisk serie paa ét vaerk (som Mur foer) ryddes op.
    const mur = catalog.createSeries('Mur', { auto: true });
    catalog.assignSeries([raekke('Approved/Mur 02/Original/Mur 02.tif').image_id], mur);
    works.autoSerier();
    expect(serie('Mur 02')).toBe(null);
    expect(catalog.listSeries().map((s) => s.name)).toEqual(['Sand']);
    // En serie til ét vaerk er ingen serie, heller ikke en Stef lavede
    // foer 0.74.0.
    const egen = catalog.createSeries('Mur');
    catalog.assignSeries([raekke('Approved/Mur 02/Original/Mur 02.tif').image_id], egen);
    works.autoSerier();
    expect(serie('Mur 02')).toBe(null);
    // Et nyt vaerk kan komme ind i en serie der findes, ogsaa alene.
    skriv('Import/Ahl/Sand 03.tif', 'Sand 03');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/Sand 03.tif').version_id], 'godkendt');
    skriv('Approved/Sand 03/Masters/Sand 03.tif', 'mSand 3');
    catalog.sync();
    expect(works.autoSerier()).toBe(1);
    expect(serie('Sand 03')).toBe('Sand');
  });

  it('vaerker hvis tekster ikke er skrevet til deres serie, skal skrives om; rettede ikke', () => {
    for (const n of ['Sol 01', 'Sol 02']) {
      skriv(`Import/Ahl/${n}.tif`, n);
    }
    catalog.sync();
    for (const n of ['Sol 01', 'Sol 02']) {
      catalog.setRating([raekke(`Import/Ahl/${n}.tif`).version_id], 'godkendt');
      skriv(`Approved/${n}/Masters/${n}.tif`, `m${n}`);
    }
    catalog.sync();
    const works = new Works(catalog);
    const a = raekke('Approved/Sol 01/Original/Sol 01.tif').image_id;
    const b = raekke('Approved/Sol 02/Original/Sol 02.tif').image_id;
    // Teksterne skrevet foer serien fandtes.
    works.saveGeneratedTexts(a, { description: 'Warm light.', short_text: 'Light.', alt_text: 'A sun.' });
    works.saveGeneratedTexts(b, { description: 'Warm light.', short_text: 'Light.', alt_text: 'A sun.' });
    expect(works.get(a).textsSeries).toBe('');
    works.autoSerier();
    // Stef har rettet i b: den skrives ikke om, men faar en note.
    works.save(b, { description: 'My own words.' });
    expect(works.tekstUdenSerie()).toEqual([a]);
    expect(works.get(b).serieIkkeITekst).toBe(true);
    // Skrevet om til serien: ikke mere.
    works.saveGeneratedTexts(a, { description: 'Warm light, part of the series Sol.' });
    expect(works.get(a).textsSeries).toBe('Sol');
    expect(works.get(a).serieIkkeITekst).toBe(false);
    expect(works.tekstUdenSerie()).toEqual([]);
    // Forlader a serien (ny titel), skrives teksterne om uden den.
    works.save(a, { title: 'Morgen' });
    works.autoSerier();
    expect(works.get(a).seriesName).toBe(null);
    expect(works.tekstUdenSerie()).toContain(a);
    works.saveGeneratedTexts(a, { description: 'Warm light.' });
    expect(works.get(a).textsSeries).toBe('');
    expect(works.tekstUdenSerie()).not.toContain(a);
    // En tekst der naevner en serie, som vaerket ikke er i (Claude fandt paa
    // "the series Genus"), skrives om, og vaerket faar en note.
    works.saveGeneratedTexts(a, { description: 'Buds, part of the series Genus.' });
    expect(works.get(a).serieUdenSerie).toBe(true);
    expect(works.tekstUdenSerie()).toContain(a);
  });

  it('serier med tom intro og mindst to vaerker med tekster; tom skabelon bliver wall', () => {
    for (const n of ['Sol 01', 'Sol 02']) {
      skriv(`Import/Ahl/${n}.tif`, n);
    }
    catalog.sync();
    for (const n of ['Sol 01', 'Sol 02']) {
      catalog.setRating([raekke(`Import/Ahl/${n}.tif`).version_id], 'godkendt');
      skriv(`Approved/${n}/Masters/${n}.tif`, `m${n}`);
    }
    catalog.sync();
    const works = new Works(catalog);
    works.autoSerier();
    const a = raekke('Approved/Sol 01/Original/Sol 01.tif').image_id;
    const b = raekke('Approved/Sol 02/Original/Sol 02.tif').image_id;
    const serieId = catalog.listSeries()[0].id;
    expect(() => works.serieTilIntro(serieId)).toThrow(/texts of a work/);
    works.saveGeneratedTexts(a, { description: 'Warm light, part of the series Sol.' });
    expect(works.serierUdenIntro()).toEqual([]); // kun ét vaerk med tekst
    // Write intro virker allerede med ét vaerk, og ogsaa naar der er en intro.
    expect(works.serieTilIntro(serieId).vaerker).toHaveLength(1);
    works.saveGeneratedTexts(b, { description: 'Cold light, part of the series Sol.' });
    works.save(b, { section_colour: '#112233' });
    const [sol] = works.serierUdenIntro();
    expect(sol.navn).toBe('Sol');
    expect(sol.vaerker.map((v) => v.farve)).toEqual([null, '#112233']);
    expect(works.standardSkabelon()).toBe(1);
    expect(catalog.listSeries()[0].template).toBe('wall');
    catalog.setSeriesShop(sol.id, { intro: 'The sun.' });
    expect(works.serierUdenIntro()).toEqual([]);
    expect(works.serieTilIntro(sol.id)).toMatchObject({ navn: 'Sol', intro: 'The sun.' });
    expect(works.serieTilIntro(sol.id).vaerker).toHaveLength(2);
  });

  it('kategorien foelger serien', () => {
    for (const n of ['Sol 01', 'Sol 02', 'Sol 03']) {
      skriv(`Import/Ahl/${n}.tif`, n);
    }
    catalog.sync();
    for (const n of ['Sol 01', 'Sol 02', 'Sol 03']) {
      catalog.setRating([raekke(`Import/Ahl/${n}.tif`).version_id], 'godkendt');
      skriv(`Approved/${n}/Masters/${n}.tif`, `m${n}`);
    }
    catalog.sync();
    const works = new Works(catalog);
    works.autoSerier();
    const id = (n) => raekke(`Approved/${n}/Original/${n}.tif`).image_id;
    works.save(id('Sol 01'), { category: 'Photography' });
    expect([1, 2, 3].map((i) => works.get(id(`Sol 0${i}`)).category)).toEqual(['Photography', 'Photography', 'Photography']);
    // Et vaerk der kommer ind i serien uden kategori, faar seriens.
    catalog.db.run('UPDATE works SET category=NULL WHERE image_id=?', id('Sol 03'));
    expect(works.synkSerieKategori()).toBe(1);
    expect(works.get(id('Sol 03')).category).toBe('Photography');
  });

  it('alle vaerker saelges som print, undtagen malerier og skulpturer', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    const works = new Works(catalog);
    const id = raekke('Approved/x/Original/x.cr2').image_id;
    expect(works.get(id).prints).toBe(true);
    works.save(id, { category: 'Paintings' });
    expect(works.get(id).prints).toBe(false);
    works.save(id, { category: 'Photography' });
    expect(works.get(id).prints).toBe(true);
  });
});

describe('tomme mapper i Import', () => {
  it('slettes ved en skanning, naar de har staaet tomme et stykke tid', () => {
    mkdirSync(join(root, 'Import', 'Gammel', 'Under'), { recursive: true });
    mkdirSync(join(root, 'Import', 'Ny'), { recursive: true });
    const gammel = new Date(Date.now() - 60 * 60 * 1000);
    utimesSync(join(root, 'Import', 'Gammel', 'Under'), gammel, gammel);
    utimesSync(join(root, 'Import', 'Gammel'), gammel, gammel);
    catalog.sync();
    expect(existsSync(join(root, 'Import', 'Gammel'))).toBe(false);
    // En mappe man lige har lavet, faar lov at staa.
    expect(existsSync(join(root, 'Import', 'Ny'))).toBe(true);
    expect(existsSync(join(root, 'Import'))).toBe(true);
  });
});

describe('ét vaerk pr. navn', () => {
  const tid = (rel, sek) => { const t = new Date(sek * 1000); utimesSync(join(root, rel), t, t); };

  it('en PNG og en PSD med samme navn bliver ét vaerk: den aeldste er originalen', () => {
    skriv('Import/Allura/Allura 02.png', 'ai');
    skriv('Import/Allura/Allura 02.psd', 'photoshop');
    tid('Import/Allura/Allura 02.png', 1_700_000_000);
    tid('Import/Allura/Allura 02.psd', 1_720_000_000);
    catalog.sync();
    // Begge godkendes på én gang, PSD'en foerst.
    const ids = ['Import/Allura/Allura 02.psd', 'Import/Allura/Allura 02.png'].map((r) => raekke(r).version_id);
    catalog.setRating(ids, 'godkendt');
    catalog.sync();
    expect(existsSync(join(root, 'Approved', 'Allura 02', 'Original', 'Allura 02.png'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Allura 02', 'Edits', 'Allura 02.psd'))).toBe(true);
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/Allura 02/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(r.every((x) => x.rating === 'godkendt')).toBe(true);
    // I Edit, og ikke i Sort.
    expect(fase(1).some((x) => x.includes('Allura'))).toBe(false);
    expect(fase(2)).toContain('Approved/Allura 02/Edits/Allura 02.psd');
    // Masteren goer vaerket faerdigt: det forlader Edit og staar i Crop.
    skriv('Approved/Allura 02/Masters/Allura 02.tif', 'm');
    catalog.sync();
    expect(fase(2).some((x) => x.includes('Allura'))).toBe(false);
    expect(fase(3)).toEqual(['Approved/Allura 02/Masters/Allura 02.tif']);
  });

  it('rydder op i en vaerkmappe med to originaler, som Allura 02 fra 0.46', () => {
    skriv('Import/Allura/Allura 03.png', 'ai');
    skriv('Import/Allura/Allura 03.psd', 'photoshop');
    tid('Import/Allura/Allura 03.png', 1_700_000_000);
    tid('Import/Allura/Allura 03.psd', 1_720_000_000);
    catalog.sync();
    // Som foer: hver fil sit eget billede, begge i Original.
    catalog.mappestyring = false;
    for (const n of ['png', 'psd']) {
      catalog.moveFiles([raekke(`Import/Allura/Allura 03.${n}`).file_id], 'Approved/Allura 03/Original');
    }
    catalog.setRating([raekke('Approved/Allura 03/Original/Allura 03.psd').version_id], 'godkendt');
    skriv('Approved/Allura 03/Masters/Allura 03.tif', 'm');
    catalog.sync();
    catalog.mappestyring = true;
    expect(new Set(alle().filter((x) => x.rel_path.startsWith('Approved/Allura 03/')).map((x) => x.image_id)).size).toBe(2);

    expect(catalog.rydDobbelteOriginaler()).toBe(1);
    catalog.sync();
    expect(existsSync(join(root, 'Approved', 'Allura 03', 'Edits', 'Allura 03.psd'))).toBe(true);
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/Allura 03/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(r.every((x) => x.rating === 'godkendt')).toBe(true);
    expect(fase(1).some((x) => x.includes('Allura'))).toBe(false);
    expect(fase(2).some((x) => x.includes('Allura'))).toBe(false);
    expect(fase(3)).toEqual(['Approved/Allura 03/Masters/Allura 03.tif']);
    // Én gang er nok.
    expect(catalog.rydDobbelteOriginaler()).toBe(0);
  });

  it('en PSD med vaerkets navn plus flere ord er en redigering af vaerket', () => {
    skriv('Import/A/Fishy Fish.png', 'ai');
    skriv('Import/B/Fishy Fish sketch+pencil.psd', 'photoshop');
    skriv('Import/C/Fishy Fish 2.psd', 'et andet vaerk');
    skriv('Import/D/Fishy Fish blue.png', 'samme filtype');
    catalog.sync();
    catalog.setRating([raekke('Import/A/Fishy Fish.png').version_id], 'godkendt');
    catalog.sync();
    for (const r of ['Import/B/Fishy Fish sketch+pencil.psd', 'Import/C/Fishy Fish 2.psd', 'Import/D/Fishy Fish blue.png']) {
      catalog.setRating([raekke(r).version_id], 'godkendt');
      catalog.sync();
    }
    expect(existsSync(join(root, 'Approved', 'Fishy Fish', 'Edits', 'Fishy Fish sketch+pencil.psd'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Fishy Fish sketch+pencil'))).toBe(false);
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/Fishy Fish/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(fase(2)).toContain('Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd');
    // Et tal er et nyt vaerk, og samme filtype er et andet billede.
    expect(existsSync(join(root, 'Approved', 'Fishy Fish 2', 'Original', 'Fishy Fish 2.psd'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Fishy Fish blue', 'Original', 'Fishy Fish blue.png'))).toBe(true);
  });

  it('kendte redigeringsendelser er redigeringer, ogsaa med samme filtype og i vilkaarlig raekkefoelge', () => {
    skriv('Import/A/Desert.tif', 'original');
    skriv('Import/A/Desert-denoise.tif', 'denoise');
    skriv('Import/A/Desert-Pano.tif', 'pano');
    skriv('Import/A/Desert_edit-tp.tif', 'edit');
    skriv('Import/A/Desert 02.tif', 'et andet vaerk');
    skriv('Import/A/Desert-wide.tif', 'ogsaa en endelse: alt efter bindestregen');
    catalog.sync();
    // Redigeringen godkendes foer originalen.
    for (const n of ['Desert-denoise', 'Desert', 'Desert-Pano', 'Desert_edit-tp', 'Desert 02', 'Desert-wide']) {
      catalog.setRating([raekke(`Import/A/${n}.tif`).version_id], 'godkendt');
      catalog.sync();
    }
    for (const n of ['Desert-denoise', 'Desert-Pano', 'Desert_edit-tp', 'Desert-wide']) {
      expect(existsSync(join(root, 'Approved', 'Desert', 'Edits', `${n}.tif`))).toBe(true);
      expect(existsSync(join(root, 'Approved', n))).toBe(false);
    }
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/Desert/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(existsSync(join(root, 'Approved', 'Desert', 'Original', 'Desert.tif'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Desert 02', 'Original', 'Desert 02.tif'))).toBe(true);
    // Den flettede fil hedder straks efter sin endelse, ikke Original.
    expect(raekke('Approved/Desert/Edits/Desert-denoise.tif').version_name).toBe('denoise');
  });

  it('vaerkets navn stopper ved foerste bindestreg; filerne beholder deres navne', () => {
    skriv('Import/A/Sky-Pano.dng', 'original');
    skriv('Import/A/Sky-Pano-denoise.tif', 'denoise');
    skriv('Import/A/Sky-Pano-denoise-neo.tif', 'neo');
    catalog.sync();
    for (const n of ['Sky-Pano-denoise-neo.tif', 'Sky-Pano-denoise.tif', 'Sky-Pano.dng']) {
      catalog.setRating([raekke(`Import/A/${n}`).version_id], 'godkendt');
      catalog.sync();
    }
    expect(existsSync(join(root, 'Approved', 'Sky', 'Original', 'Sky-Pano.dng'))).toBe(true);
    for (const n of ['Sky-Pano-denoise', 'Sky-Pano-denoise-neo']) {
      expect(existsSync(join(root, 'Approved', 'Sky', 'Edits', `${n}.tif`))).toBe(true);
    }
    expect(readdirSync(join(root, 'Approved')).sort()).toEqual(['Sky']);
    const r = alle().filter((x) => x.rel_path.startsWith('Approved/Sky/'));
    expect(new Set(r.map((x) => x.image_id)).size).toBe(1);
    expect(raekke('Approved/Sky/Edits/Sky-Pano-denoise-neo.tif').version_name).toBe('denoise-neo');
    expect(new Works(catalog).get(raekke('Approved/Sky/Original/Sky-Pano.dng').image_id).effective.title).toBe('Sky');
  });

  it('et vaerk fra foer med bindestreg i navnet faar det korte navn ved skanningen', () => {
    skriv('Import/A/Sky-Pano.dng', 'original');
    skriv('Import/B/Mur-Pano.tif', 'har en master');
    catalog.sync();
    // Som i 0.59: mappen hed hele filnavnet.
    catalog.mappestyring = false;
    catalog.moveFiles([raekke('Import/A/Sky-Pano.dng').file_id], 'Approved/Sky-Pano/Original');
    catalog.moveFiles([raekke('Import/B/Mur-Pano.tif').file_id], 'Approved/Mur-Pano/Original');
    skriv('Approved/Mur-Pano/Masters/Mur-Pano.tif', 'master');
    catalog.sync();
    catalog.setRating(alle().filter((x) => x.rel_path.startsWith('Approved/')).map((x) => x.version_id), 'godkendt');
    catalog.mappestyring = true;
    catalog.rydDobbelteOriginaler();
    catalog.sync();
    expect(existsSync(join(root, 'Approved', 'Sky', 'Original', 'Sky-Pano.dng'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Sky-Pano'))).toBe(false);
    // Et vaerk med en master roeres ikke.
    expect(existsSync(join(root, 'Approved', 'Mur-Pano', 'Original', 'Mur-Pano.tif'))).toBe(true);
  });

  it('fletter to vaerker der allerede er delt, og kan skille dem ad igen', () => {
    skriv('Import/A/Fishy Fish.png', 'ai');
    skriv('Import/B/Fishy Fish sketch+pencil.psd', 'photoshop');
    catalog.sync();
    // Som i 0.47: hver sit vaerk.
    catalog.mappestyring = false;
    catalog.moveFiles([raekke('Import/A/Fishy Fish.png').file_id], 'Approved/Fishy Fish/Original');
    catalog.moveFiles([raekke('Import/B/Fishy Fish sketch+pencil.psd').file_id], 'Approved/Fishy Fish sketch+pencil/Original');
    catalog.sync();
    catalog.setRating(alle().filter((x) => x.rel_path.startsWith('Approved/')).map((x) => x.version_id), 'godkendt');
    catalog.mappestyring = true;
    expect(catalog.rydDobbelteOriginaler()).toBe(1);
    catalog.sync();
    const psd = 'Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd';
    expect(raekke(psd).image_id).toBe(raekke('Approved/Fishy Fish/Original/Fishy Fish.png').image_id);
    expect(existsSync(join(root, 'Approved', 'Fishy Fish sketch+pencil'))).toBe(false);

    // Gaettede reglen forkert, skilles den ud, og den flettes ikke igen.
    expect(catalog.egetVaerk(raekke(psd).version_id)).toEqual({ work: 'Fishy Fish sketch+pencil' });
    catalog.sync();
    const ny = 'Approved/Fishy Fish sketch+pencil/Original/Fishy Fish sketch+pencil.psd';
    expect(raekke(ny).image_id).not.toBe(raekke('Approved/Fishy Fish/Original/Fishy Fish.png').image_id);
    expect(raekke(ny).rating).toBe('godkendt');
    expect(catalog.rydDobbelteOriginaler()).toBe(0);
    catalog.sync();
    expect(existsSync(join(root, ny))).toBe(true);

    // Og flyttes tilbage med Move to work.
    expect(catalog.vaerkNavne()).toEqual(['Fishy Fish', 'Fishy Fish sketch+pencil']);
    catalog.flytTilVaerk(raekke(ny).version_id, 'Fishy Fish');
    catalog.sync();
    expect(raekke(psd).image_id).toBe(raekke('Approved/Fishy Fish/Original/Fishy Fish.png').image_id);
    expect(existsSync(join(root, 'Approved', 'Fishy Fish sketch+pencil'))).toBe(false);
  });

  it('Move to work laegger en redigering i et andet vaerks Edits', () => {
    skriv('Import/A/Roofs.png', 'a');
    skriv('Import/B/Church.png', 'b');
    catalog.sync();
    catalog.setRating([raekke('Import/A/Roofs.png').version_id], 'godkendt');
    catalog.setRating([raekke('Import/B/Church.png').version_id], 'godkendt');
    catalog.sync();
    skriv('Approved/Roofs/Edits/Roofs-ps.psd', 'forkert vaerk');
    catalog.sync();
    catalog.flytTilVaerk(raekke('Approved/Roofs/Edits/Roofs-ps.psd').version_id, 'Church');
    catalog.sync();
    const flyttet = raekke('Approved/Church/Edits/Roofs-ps.psd');
    expect(flyttet.image_id).toBe(raekke('Approved/Church/Original/Church.png').image_id);
    expect(flyttet.rating).toBe('godkendt');
    // En master kan ikke flyttes.
    skriv('Approved/Roofs/Masters/Roofs.tif', 'm');
    catalog.sync();
    expect(() => catalog.flytTilVaerk(raekke('Approved/Roofs/Masters/Roofs.tif').version_id, 'Church')).toThrow(/master/);
  });
});

describe('ny titel', () => {
  it('i Sort og for en kandidat: filerne i billedets egen mappe omdoebes, og godkendt hedder vaerket det samme', () => {
    // Et ubedoemt billede i Import: filnavnet til foerste bindestreg.
    skriv('Import/Ahl/x-denoise.tif', 'xd');
    skriv('Import/Ahl/xylofon.cr2', 'et andet ord');
    catalog.sync();
    const x = raekke('Import/Ahl/x.cr2').image_id;
    const plan = catalog.omdoebPlan(x, 'Ahl Beach');
    expect(plan.dir).toBe('Import/Ahl');
    expect(plan.mappe).toBe(null);
    expect(plan.problemer).toEqual([]);
    expect(plan.filer.map((f) => f.til).sort()).toEqual(['Ahl Beach-denoise.tif', 'Ahl Beach.cr2']);
    catalog.omdoeb(x, 'Ahl Beach');
    expect(existsSync(join(root, 'Import/Ahl/Ahl Beach.cr2'))).toBe(true);
    expect(existsSync(join(root, 'Import/Ahl/xylofon.cr2'))).toBe(true);
    catalog.sync();
    const r = raekke('Import/Ahl/Ahl Beach.cr2');
    expect(r.image_id).toBe(x);
    // Godkendt bliver mappen opkaldt efter titlen.
    catalog.setRating([r.version_id], 'godkendt');
    catalog.sync();
    expect(raekke('Approved/Ahl Beach/Original/Ahl Beach.cr2').image_id).toBe(x);

    // En kandidat i Candidate, med en redigering ved siden af.
    const z = raekke('Import/Ahl/z.cr2').version_id;
    catalog.setRating([z], 'kandidat');
    catalog.sync();
    skriv('Candidate/Ahl/z-tp.tif', 'tp');
    catalog.sync();
    const zId = raekke('Candidate/Ahl/z.cr2').image_id;
    // Et navn der findes i forvejen, omdoeber intet.
    skriv('Candidate/Ahl/Clam.cr2', 'c');
    expect(catalog.omdoebPlan(zId, 'Clam').problemer).toEqual(['Candidate/Ahl/Clam.cr2 already exists']);
    expect(() => catalog.omdoeb(zId, 'Clam')).toThrow(/already exists/);
    catalog.omdoeb(zId, 'Sea Shell');
    catalog.sync();
    expect(raekke('Candidate/Ahl/Sea Shell.cr2').image_id).toBe(zId);
    expect(raekke('Candidate/Ahl/Sea Shell-tp.tif').rating).toBe('kandidat');
    // Et kasseret billede har ingen titel at omdoebe.
    const y = raekke('Import/Ahl/y.cr2');
    catalog.setRating([y.version_id], 'kasseret');
    catalog.sync();
    const yk = alle().find((v) => v.image_id === y.image_id);
    expect(catalog.omdoebPlan(yk.image_id, 'Noget')).toBe(null);
  });

  it('omdoeber vaerkmappen og de filer, der hedder som vaerket, og kataloget foelger med', () => {
    skriv('Import/Ahl/Desert 01.tif', 'o');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/Desert 01.tif').version_id], 'godkendt');
    skriv('Approved/Desert 01/Masters/Desert 01.tif', 'm');
    skriv('Approved/Desert 01/Masters/Desert 01 2-3.tif', 'k');
    skriv('Approved/Desert 01/Edits/Desert 01 2-3-giga.tif', 'g');
    skriv('Approved/Desert 01/Edits/andet.tif', 'a');
    mkdirSync(join(root, 'Approved', 'Desert 01', 'Print files'), { recursive: true });
    writeFileSync(join(root, 'Approved', 'Desert 01', 'Print files', 'Desert 01 2-3.jpg'), 'p');
    catalog.sync();
    const id = raekke('Approved/Desert 01/Original/Desert 01.tif').image_id;
    const plan = catalog.omdoebPlan(id, 'Red Canyon 01');
    expect(plan.til).toBe('Red Canyon 01');
    expect(plan.problemer).toEqual([]);
    expect(plan.filer.map((f) => f.til).sort()).toEqual([
      'Edits/Red Canyon 01 2-3-giga.tif', 'Masters/Red Canyon 01 2-3.tif', 'Masters/Red Canyon 01.tif',
      'Original/Red Canyon 01.tif', 'Print files/Red Canyon 01 2-3.jpg',
    ]);
    catalog.omdoeb(id, 'Red Canyon 01');
    const nu = join(root, 'Approved', 'Red Canyon 01');
    expect(existsSync(join(root, 'Approved', 'Desert 01'))).toBe(false);
    expect(existsSync(join(nu, 'Masters', 'Red Canyon 01 2-3.tif'))).toBe(true);
    expect(existsSync(join(nu, 'Edits', 'andet.tif'))).toBe(true);
    expect(existsSync(join(nu, 'Print files', 'Red Canyon 01 2-3.jpg'))).toBe(true);
    // Samme billede og bedoemmelse i kataloget, ogsaa efter en skanning.
    catalog.sync();
    expect(raekke('Approved/Red Canyon 01/Original/Red Canyon 01.tif').image_id).toBe(id);
    expect(raekke('Approved/Red Canyon 01/Original/Red Canyon 01.tif').rating).toBe('godkendt');
    expect(raekke('Approved/Red Canyon 01/Masters/Red Canyon 01 2-3.tif').crop).toBe('2:3');
    // Findes navnet allerede, omdoebes intet.
    skriv('Import/Ahl/Sand.tif', 's');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/Sand.tif').version_id], 'godkendt');
    catalog.sync();
    const sand = raekke('Approved/Sand/Original/Sand.tif').image_id;
    expect(catalog.omdoebPlan(sand, 'Red Canyon 01').problemer).toEqual(['A work folder named Red Canyon 01 already exists']);
    expect(() => catalog.omdoeb(sand, 'Red Canyon 01')).toThrow(/already exists/);
    expect(existsSync(join(root, 'Approved', 'Sand', 'Original', 'Sand.tif'))).toBe(true);
  });

  it('titel og filnavn er det samme: ogsaa filer med originalens eller den gamle titels navn, og mappen kan allerede hedde det', () => {
    skriv('Import/Ahl/Desert.tif', 'o');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/Desert.tif').version_id], 'godkendt');
    catalog.sync();
    // Mappen er omdoebt i Finder; filerne hedder stadig Desert.
    renameSync(join(root, 'Approved', 'Desert'), join(root, 'Approved', 'Dune'));
    skriv('Approved/Dune/Edits/Desert-denoise.tif', 'd');
    skriv('Approved/Dune/Edits/Desertscape.tif', 'et andet ord');
    skriv('Approved/Dune/Masters/Dune.tif', 'm');
    catalog.sync();
    const id = raekke('Approved/Dune/Original/Desert.tif').image_id;
    const plan = catalog.omdoebPlan(id, 'Dune');
    expect(plan.fra).toBe('Dune');
    expect(plan.problemer).toEqual([]);
    expect(plan.filer.map((f) => f.til).sort()).toEqual(['Edits/Dune-denoise.tif', 'Original/Dune.tif']);
    catalog.omdoeb(id, 'Dune');
    catalog.sync();
    expect(raekke('Approved/Dune/Original/Dune.tif').image_id).toBe(id);
    expect(existsSync(join(root, 'Approved', 'Dune', 'Edits', 'Dune-denoise.tif'))).toBe(true);
    expect(existsSync(join(root, 'Approved', 'Dune', 'Edits', 'Desertscape.tif'))).toBe(true);
    // Nu er der intet at rette.
    expect(catalog.omdoebPlan(id, 'Dune').filer).toEqual([]);
  });

  it('masterens navn er et gammelt navn: masteren og beskaeringerne faar titlen ved skanningen', () => {
    skriv('Import/Ahl/Ahl 23.tif', 'o');
    catalog.sync();
    catalog.setRating([raekke('Import/Ahl/Ahl 23.tif').version_id], 'godkendt');
    skriv('Approved/Ahl 23/Masters/Ahl 23.tiff', 'm');
    skriv('Approved/Ahl 23/Masters/Ahl 23 2-3.tiff', 'k');
    skriv('Approved/Ahl 23/Edits/Ahl 23 2-3-giga.tif', 'g');
    mkdirSync(join(root, 'Approved', 'Ahl 23', 'Print files'), { recursive: true });
    writeFileSync(join(root, 'Approved', 'Ahl 23', 'Print files', 'Ahl 23 2-3.jpg'), 'p');
    catalog.sync();
    // Som hos Stef: mappen og originalen hedder allerede Orange Sunset.
    renameSync(join(root, 'Approved', 'Ahl 23'), join(root, 'Approved', 'Orange Sunset'));
    renameSync(join(root, 'Approved', 'Orange Sunset', 'Original', 'Ahl 23.tif'), join(root, 'Approved', 'Orange Sunset', 'Original', 'Orange Sunset.tif'));
    catalog.sync();
    const id = raekke('Approved/Orange Sunset/Original/Orange Sunset.tif').image_id;
    expect(catalog.omdoebPlan(id, 'Orange Sunset').filer.map((f) => f.til).sort()).toEqual([
      'Edits/Orange Sunset 2-3-giga.tif', 'Masters/Orange Sunset 2-3.tiff', 'Masters/Orange Sunset.tiff', 'Print files/Orange Sunset 2-3.jpg',
    ]);
    expect(catalog.retFilnavne()).toBe(4);
    catalog.sync();
    const nu = join(root, 'Approved', 'Orange Sunset');
    expect(existsSync(join(nu, 'Masters', 'Orange Sunset.tiff'))).toBe(true);
    expect(existsSync(join(nu, 'Masters', 'Orange Sunset 2-3.tiff'))).toBe(true);
    expect(raekke('Approved/Orange Sunset/Masters/Orange Sunset 2-3.tiff').crop).toBe('2:3');
    expect(catalog.retFilnavne()).toBe(0);
  });
});

describe('gamle mappenavne', () => {
  it('omdoeber Originals til Original og Master til Masters og beholder bedoemmelsen', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    // Som et bibliotek fra foer 0.16 (Originals) og fra 0.16 til 0.44 (Master).
    const nu = join(root, 'Approved', 'x');
    rmSync(join(nu, 'Masters'), { recursive: true, force: true });
    mkdirSync(join(nu, 'Originals'), { recursive: true });
    writeFileSync(join(nu, 'Originals', 'x.cr2'), readFileSync(join(nu, 'Original', 'x.cr2')));
    rmSync(join(nu, 'Original'), { recursive: true, force: true });
    skriv('Approved/x/Master/x 2-3.tif', 'm');
    db.run("UPDATE files SET rel_path='Approved/x/Originals/x.cr2' WHERE rel_path='Approved/x/Original/x.cr2'");
    catalog.sync();
    expect(raekke('Approved/x/Originals/x.cr2').rating).toBe('godkendt');

    catalog.brugMappestruktur();
    expect(existsSync(join(nu, 'Originals'))).toBe(false);
    expect(existsSync(join(nu, 'Master'))).toBe(false);
    expect(existsSync(join(nu, 'Original', 'x.cr2'))).toBe(true);
    expect(existsSync(join(nu, 'Masters', 'x 2-3.tif'))).toBe(true);
    catalog.sync();
    expect(raekke('Approved/x/Original/x.cr2').rating).toBe('godkendt');
    expect(raekke('Approved/x/Masters/x 2-3.tif').crop).toBe('2:3');
    expect(alle().some((r) => /Originals|\/Master\//.test(r.rel_path))).toBe(false);
  });
});

describe('Original, Edit og Master i Edit', () => {
  it('en redigering bliver originalen, og originalen bliver en redigering', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    catalog.sync();
    skriv('Approved/x/Edits/x-neo.tif', 'e');
    catalog.sync();
    const billede = raekke('Approved/x/Original/x.cr2').image_id;
    const res = catalog.goerTilOriginal(raekke('Approved/x/Edits/x-neo.tif').version_id);
    expect(res).toEqual({ original: 'Approved/x/Original/x-neo.tif', edit: 'Approved/x/Edits/x.cr2' });
    catalog.sync();
    catalog.sync();
    const ny = raekke('Approved/x/Original/x-neo.tif');
    const gammel = raekke('Approved/x/Edits/x.cr2');
    expect(ny.is_master).toBe(1);
    expect(gammel.is_master).toBe(0);
    expect([ny.image_id, gammel.image_id]).toEqual([billede, billede]);
    expect(fase(2)).toEqual(['Approved/x/Edits/x.cr2', 'Approved/x/Original/x-neo.tif']);
    // Én original, og tilbage igen.
    catalog.goerTilOriginal(gammel.version_id);
    catalog.sync();
    expect(raekke('Approved/x/Original/x.cr2').is_master).toBe(1);
    expect(raekke('Approved/x/Edits/x-neo.tif').image_id).toBe(billede);
  });
});

describe('forfra i Import', () => {
  it('filer der flyttes tilbage til Import i Finder, er ubedoemte og hver for sig, og kan godkendes igen', () => {
    skriv('Import/Fishy/Fishy Fish.png', 'png');
    utimesSync(join(root, 'Import/Fishy/Fishy Fish.png'), 1.7e9, 1.7e9);
    skriv('Import/Fishy/Fishy Fish sketch+pencil.psd', 'psd');
    catalog.sync();
    catalog.setRating(['Import/Fishy/Fishy Fish.png', 'Import/Fishy/Fishy Fish sketch+pencil.psd'].map((r) => raekke(r).version_id), 'godkendt');
    catalog.sync();
    skriv('Approved/Fishy Fish/Masters/Fishy Fish.tif', 'm');
    catalog.sync();
    expect(raekke('Approved/Fishy Fish/Original/Fishy Fish.png').finished).toBe(1);
    // Stef flytter originalen og redigeringen tilbage til Import og sletter
    // vaerkmappen for at starte forfra.
    renameSync(join(root, 'Approved/Fishy Fish/Original/Fishy Fish.png'), join(root, 'Import/Fishy Fish.png'));
    renameSync(join(root, 'Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd'), join(root, 'Import/Fishy Fish sketch+pencil.psd'));
    rmSync(join(root, 'Approved/Fishy Fish'), { recursive: true, force: true });
    catalog.sync();
    const png = raekke('Import/Fishy Fish.png');
    const psd = raekke('Import/Fishy Fish sketch+pencil.psd');
    expect([png.rating, psd.rating]).toEqual(['ubedomt', 'ubedomt']);
    expect([png.finished, png.edited, psd.finished]).toEqual([0, 0, 0]);
    expect(png.image_id).not.toBe(psd.image_id);
    expect([png.version_count, psd.version_count]).toEqual([1, 1]);
    expect(fase(1)).toEqual(expect.arrayContaining(['Import/Fishy Fish.png', 'Import/Fishy Fish sketch+pencil.psd']));
    expect(fase(2)).toEqual([]);
    // Og godkendes de igen, er de ét vaerk med PSD'en i Edits.
    catalog.setRating([psd.version_id, png.version_id], 'godkendt');
    catalog.sync();
    expect(fase(2)).toEqual(['Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd', 'Approved/Fishy Fish/Original/Fishy Fish.png']);
    expect(raekke('Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd').image_id)
      .toBe(raekke('Approved/Fishy Fish/Original/Fishy Fish.png').image_id);
    // PSD'en hedder efter sin fil, ikke "Original".
    expect(raekke('Approved/Fishy Fish/Edits/Fishy Fish sketch+pencil.psd').version_name).toBe('sketch+pencil');
  });
});

describe('skanning mens appen flytter en fil', () => {
  it('en fil der flyttes af en bedoemmelse midt i en skanning, forsvinder ikke', () => {
    skriv('Import/Serie/a.jpg', 'a');
    skriv('Import/Serie/b.jpg', 'b');
    catalog.sync();
    // Skanningen har laest disken ...
    const liste = new Map(walkImages(root, catalog.inkluder).map((f) => [f.rel, f]));
    // ... og saa flytter en bedoemmelse filen til Candidate.
    catalog.setRating([raekke('Import/Serie/a.jpg').version_id], 'kandidat');
    catalog._afstem(liste, null);
    const r = raekke('Candidate/Serie/a.jpg');
    expect(r).toBeTruthy();
    expect(r.rating).toBe('kandidat');
    // Og den gamle plads bliver ikke en ny fil.
    expect(raekke('Import/Serie/a.jpg')).toBeUndefined();
    expect(alle().filter((x) => x.rel_path.endsWith('/a.jpg'))).toHaveLength(1);
  });
});

describe('filmstrip', () => {
  it('viser hele Import, med kandidaterne, i samme raekkefoelge som grid\'et', async () => {
    for (const n of ['x', 'y', 'z']) {
      utimesSync(join(root, `Import/Ahl/${n}.cr2`), new Date('2029-01-01'), new Date('2029-01-01'));
    }
    skriv('Import/Serie/c.jpg', jpegMedTid('2024:05:01 10:00:00', '200'));
    skriv('Import/Serie/a.jpg', jpegMedTid('2024:05:01 10:00:00', '700'));
    skriv('Import/Serie/b.jpg', jpegMedTid('2024:05:01 09:59:58'));
    skriv('Import/Serie/uden.jpg', 'ingen exif');
    utimesSync(join(root, 'Import/Serie/uden.jpg'), new Date('2030-01-01'), new Date('2030-01-01'));
    skriv('Import/Serie/under/d.jpg', jpegMedTid('2024:05:01 09:00:00'));
    catalog.sync();
    catalog.setRating([raekke('Import/Serie/c.jpg').version_id], 'kandidat');
    catalog.setRating([raekke('Import/Ahl/z.cr2').version_id], 'kasseret');
    const { omfang, billeder: strip } = await catalog.filmstrip(raekke('Import/Serie/a.jpg').file_id);
    expect(omfang).toBe('import');
    // Efter filnavn, som grid'et.
    expect(strip.map((r) => r.rel_path)).toEqual([
      'Import/Serie/a.jpg', 'Import/Serie/b.jpg', 'Candidate/Serie/c.jpg', 'Import/Serie/under/d.jpg',
      'Import/Serie/uden.jpg', 'Import/Ahl/x.cr2', 'Import/Ahl/y.cr2',
    ]);
    // Grid'et sorteret efter Modified: nyeste foerst.
    const dato = await catalog.filmstrip(raekke('Import/Serie/a.jpg').file_id, { sort: 'dato' });
    expect(dato.billeder[0].rel_path).toBe('Import/Serie/uden.jpg');
    expect(dato.billeder.slice(1, 3).map((r) => r.rel_path).sort()).toEqual(['Import/Ahl/x.cr2', 'Import/Ahl/y.cr2']);
    // Med de kasserede vist er de ogsaa med.
    const alle = await catalog.filmstrip(raekke('Import/Serie/a.jpg').file_id, { visKasserede: true });
    expect(alle.billeder.map((r) => r.rel_path)).toContain('Discarded/Ahl/z.cr2');
  });

  it('laeser sekunder og brøkdele', () => {
    const a = exifTidFromBuffer(jpegMedTid('2024:05:01 10:00:00', '25'));
    const b = exifTidFromBuffer(jpegMedTid('2024:05:01 10:00:00', '700'));
    expect(b - a).toBe(450);
    expect(exifTidFromBuffer(Buffer.from('nej'))).toBe(null);
  });
});

describe('keywords med smaa bogstaver', () => {
  it('nye ord bliver smaa, og gamle med store laves om og slaas sammen', async () => {
    const { smaaOrd } = await import('../electron/lib/catalog.mjs');
    expect(smaaOrd(' Sunset ')).toBe('sunset');
    expect(smaaOrd('ÆBLE')).toBe('æble');
    const fil = raekke('Import/Ahl/x.cr2').file_id;
    catalog.addKeyword(fil, 'Sunset');
    catalog.saveKeywords(fil, [{ word: 'Sea', score: 0.9 }, { word: 'blue', score: 0.8 }]);
    expect(catalog.keywordsForFile(fil).map((k) => k.word).sort()).toEqual(['blue', 'sea', 'sunset']);
    // Som et katalog fra foer: ord med store, ogsaa et der findes med smaa.
    db.run('INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,?)', fil, 'Blue', 1000, 1);
    db.run('INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,?)', fil, 'Forest', 0.5, 0);
    expect(catalog._smaaKeywords()).toBe(2);
    const ord = catalog.keywordsForFile(fil);
    expect(ord.map((k) => k.word).sort()).toEqual(['blue', 'forest', 'sea', 'sunset']);
    expect(ord.find((k) => k.word === 'blue').manual).toBe(1);
  });
});

describe('Photography giver teknikken Photography', () => {
  it('en tom teknik saettes; en skrevet teknik roeres ikke', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id, raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    catalog.sync();
    const works = new Works(catalog);
    const x = raekke('Approved/x/Original/x.cr2').image_id;
    const y = raekke('Approved/y/Original/y.cr2').image_id;
    expect(works.save(x, { category: 'Photography' }).technique).toBe('Photography');
    works.save(y, { technique: 'Cyanotype' });
    expect(works.save(y, { category: 'Photography' }).technique).toBe('Cyanotype');
    db.run("UPDATE works SET technique=NULL WHERE image_id=?", x);
    expect(works.photographyTeknik()).toBe(1);
    expect(works.get(x).technique).toBe('Photography');
  });
});

describe('Analyse again for ét vaerk', () => {
  it('sletter kun kvitteringerne for vaerkets filer i Masters', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id, raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    skriv('Approved/x/Masters/x 2-3.tif', 'c');
    skriv('Approved/y/Masters/y.tif', 'm2');
    catalog.sync();
    const ids = ['Approved/x/Masters/x.tif', 'Approved/x/Masters/x 2-3.tif', 'Approved/y/Masters/y.tif', 'Approved/x/Original/x.cr2']
      .map((r) => raekke(r).file_id);
    for (const id of ids) db.run('INSERT INTO keyword_runs(file_id, model, words, run_at) VALUES(?,?,?,?)', id, 'm', 3, 1);
    expect(catalog.clearKeywordRunsForImage(raekke('Approved/x/Masters/x.tif').image_id)).toBe(2);
    const tilbage = db.all('SELECT file_id FROM keyword_runs').map((r) => r.file_id).sort((a, b) => a - b);
    expect(tilbage).toEqual([ids[2], ids[3]].sort((a, b) => a - b));
  });
});

describe('nature paa naturbilleder', () => {
  it('appen laegger nature paa masters med et naturord, ikke paa dyr, og ikke igen naar det er fjernet', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id, raekke('Import/Ahl/y.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    skriv('Approved/y/Masters/y.tif', 'm2');
    catalog.sync();
    const x = raekke('Approved/x/Masters/x.tif').file_id;
    const y = raekke('Approved/y/Masters/y.tif').file_id;
    catalog.saveKeywords(x, [{ word: 'beach', score: 0.9 }, { word: 'sea', score: 0.8 }, { word: 'sky', score: 0.7 }]);
    catalog.saveKeywords(y, [{ word: 'animal', score: 0.9 }, { word: 'field', score: 0.8 }]);
    const ord = (id) => catalog.keywordsForFile(id).map((k) => k.word).sort();
    expect(ord(x)).toContain('nature');
    expect(ord(y)).not.toContain('nature');
    // Fjernet af Stef: kommer ikke igen, heller ikke efter en ny koersel.
    catalog.removeKeyword(x, 'nature');
    catalog.saveKeywords(x, [{ word: 'beach', score: 0.9 }]);
    expect(catalog.naturePaa()).toBe(0);
    expect(ord(x)).not.toContain('nature');
  });

  it('masters der fik keywords foer reglen, faar nature, naar biblioteket aabnes', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    const x = raekke('Approved/x/Masters/x.tif').file_id;
    db.run('INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,0)', x, 'sunset', 0.9);
    expect(catalog.naturePaa()).toBe(1);
    expect(catalog.keywordsForFile(x).map((k) => k.word)).toContain('nature');
  });
});

describe('ingen nature paa bygninger', () => {
  it('et bygget-ord holder nature vaek, og appens gamle nature paa bygninger fjernes én gang', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    const x = raekke('Approved/x/Masters/x.tif').file_id;
    catalog.saveKeywords(x, [{ word: 'building', score: 0.9 }, { word: 'sky', score: 0.8 }]);
    expect(catalog.keywordsForFile(x).map((k) => k.word)).not.toContain('nature');
    // Som foer reglen: appen havde lagt nature paa.
    db.run("INSERT INTO keywords(file_id, word, score, manual) VALUES(?, 'nature', 400, 0)", x);
    db.run("DELETE FROM meta WHERE key='natureAfBygninger'");
    expect(catalog._natureAfBygninger()).toBe(1);
    expect(catalog.keywordsForFile(x).map((k) => k.word)).not.toContain('nature');
  });

  it('vaerkets titel og beskrivelse findes til keywords', () => {
    catalog.setRating([raekke('Import/Ahl/x.cr2').version_id], 'godkendt');
    skriv('Approved/x/Masters/x.tif', 'm');
    catalog.sync();
    const works = new Works(catalog);
    const img = raekke('Approved/x/Masters/x.tif').image_id;
    works.save(img, { title: 'Daylight Moon', description: 'The moon in daytime.', notes: 'Taken at noon.' });
    expect(catalog.vaerkTekstForFil(raekke('Approved/x/Masters/x.tif').file_id))
      .toEqual({ titel: 'Daylight Moon', beskrivelse: 'The moon in daytime.', noter: 'Taken at noon.', kategori: null });
  });
});
