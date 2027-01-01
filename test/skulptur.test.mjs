// Skulpturer (trin 1): maal, vaegt, videoen ved siden af billedet, vejen
// uden om Crop og Print, og at baggrunden ikke naar Claude. Alle vaerdier
// her er opdigtede.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../electron/lib/db.mjs';
import { Catalog } from '../electron/lib/catalog.mjs';
import { Works } from '../electron/lib/works.mjs';
import { Thumbnailer } from '../electron/lib/thumbs.mjs';
import { lavMaster } from '../electron/lib/master.mjs';
import { laesMaal, skrivMaal, medKomma, rensMaal, cmTal, vaegtIEnhed } from '../electron/lib/skulpturmaal.mjs';
import { videoVed, videoTilMaster, pngMedAlfa, erGennemsigtigt, medGraaKopi } from '../electron/lib/skulptur.mjs';
import { maalFarver, retFarver } from '../electron/lib/farver.mjs';
import { buildRequest, KeywordRunner, SYSTEM_PROMPT, SKULPTUR_SYSTEM_PROMPT, skulpturOrd } from '../electron/lib/keywords.mjs';
import { buildTextRequest, TEXT_SYSTEM_PROMPT, SKULPTUR_TEXT_PROMPT, lintSkulptur } from '../electron/lib/workTexts.mjs';

const sharp = (await import('sharp')).default;
let root;
let db;
let catalog;
let works;

const skriv = (rel, indhold = rel) => {
  const abs = join(root, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, indhold);
  return abs;
};
const raekke = (rel) => catalog.listVersions({ visKasserede: true }).find((r) => r.rel_path === rel);
const fase = (n) => catalog.listVersions({ fase: n }).map((r) => r.rel_path).sort();

// En roed klods paa gennemsigtig bund.
async function klodsPng() {
  const klods = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c02020' } }).png().toBuffer();
  return sharp({ create: { width: 120, height: 80, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0 } } })
    .composite([{ input: klods, left: 40, top: 20 }]).png().toBuffer();
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'sga-skulptur-'));
  db = await openDatabase(join(root, '.art-triage', 'katalog.sqlite'));
  catalog = new Catalog(db, root);
  works = new Works(catalog);
  skriv('Import/Klods.png', await klodsPng());
  skriv('Import/Klods.mp4', 'videoen');
  catalog.brugMappestruktur();
  catalog.sync();
});

afterEach(() => {
  try { db.close(); } catch { /* lukket */ }
  rmSync(root, { recursive: true, force: true });
});

// Fra Import til master, som appen goer det.
async function tilMaster() {
  const v = raekke('Import/Klods.png');
  catalog.setRating([v.version_id], 'godkendt');
  const original = raekke('Approved/Klods/Original/Klods.png');
  const video = videoVed(catalog.abs(original.rel_path));
  const res = await lavMaster(catalog.masterMaal(original.version_id));
  works.save(original.image_id, { category: 'Sculptures', video: videoTilMaster(video, res.path) });
  catalog.sync();
  return original.image_id;
}

describe('maal og vaegt', () => {
  it('viser komma i appen og gemmer punktum', () => {
    expect(medKomma('17.5')).toBe('17,5');
    expect(medKomma('H 30 × W 8 × D 4.5 cm')).toBe('H 30 × W 8 × D 4,5 cm');
    expect(medKomma(null)).toBe('');
    // Det der vises, kan skrives ind igen og giver den samme tekst.
    for (const t of ['H 30.25 × W 8 × D 4.5 cm', 'Ø 11.5 × D 2.5 cm']) expect(rensMaal(medKomma(t))).toBe(t);
  });

  it('skriver og laeser den faste form', () => {
    expect(skrivMaal({ h: '30', w: '8', d: '4,5' })).toBe('H 30 × W 8 × D 4.5 cm');
    expect(skrivMaal({ rund: true, h: '11', d: '2.50' })).toBe('Ø 11 × D 2.5 cm');
    expect(skrivMaal({ h: '30', w: '', d: '4' })).toBe(null);
    expect(laesMaal('Ø 11 × D 2.5 cm')).toEqual({ rund: true, h: '11', w: null, d: '2.5' });
    expect(rensMaal('h30 x w8 x d4,5cm')).toBe('H 30 × W 8 × D 4.5 cm');
    expect(rensMaal('30 × 8 cm')).toBe(null);
    for (const x of ['', '0', '-3', 'ti', '1.234']) expect(cmTal(x)).toBe(null);
  });

  it('kun skulpturers maal har den faste form', () => {
    const id = raekke('Import/Klods.png').image_id;
    works.save(id, { category: 'Paintings', dimensions: '40 × 50 cm' });
    expect(works.get(id).dimensions).toBe('40 × 50 cm');
    works.save(id, { category: 'Sculptures' });
    expect(() => works.save(id, { dimensions: '40 × 50 cm' })).toThrow(/H 30 × W 8 × D 4.5 cm/);
    works.save(id, { dimensions: 'H 30 x W 8 x D 4,5 cm' });
    expect(works.get(id).dimensions).toBe('H 30 × W 8 × D 4.5 cm');
  });

  it('vaegten er hele gram og regnes om til shoppens enhed', () => {
    const id = raekke('Import/Klods.png').image_id;
    works.save(id, { weight_g: '250 g' });
    expect(works.get(id).weight).toBe(250);
    for (const x of ['0', '2.5', 'let']) expect(() => works.save(id, { weight_g: x })).toThrow(/whole grams/);
    works.save(id, { weight_g: '' });
    expect(works.get(id).weight).toBe(null);
    expect(vaegtIEnhed(250, 'kg')).toBe('0.25');
    expect(vaegtIEnhed(250, 'g')).toBe('250');
    expect(vaegtIEnhed(250, 'lbs')).toBe('0.5512');
    expect(vaegtIEnhed(250, 'oz')).toBe('8.8185');
    for (const e of [undefined, '', 'sten', 'constructor']) expect(vaegtIEnhed(250, e)).toBe(null);
  });

  it('et katalog fra foer vaegten faar felterne uden at miste noget', async () => {
    const id = raekke('Import/Klods.png').image_id;
    works.save(id, { title: 'Klods', price: '100' });
    for (const k of ['weight_g', 'weight_sent']) db.exec(`ALTER TABLE works DROP COLUMN ${k}`);
    works = new Works(new Catalog(db, root));
    expect(works.get(id)).toMatchObject({ title: 'Klods', price: '100', weight: null });
    works.save(id, { weight_g: '250' });
    expect(works.get(id).weight).toBe(250);
  });
});

describe('videoen foelger billedet', () => {
  it('findes ved siden af en png med samme navn, og kun dér', () => {
    expect(videoVed(join(root, 'Import/Klods.png'))).toBe(join(root, 'Import/Klods.mp4'));
    skriv('Import/Andet.png', 'x');
    expect(videoVed(join(root, 'Import/Andet.png'))).toBe(null);
    expect(videoVed(join(root, 'findes/ikke.png'))).toBe(null);
  });

  it('flytter med ved Approve, kopieres til Masters og faar den nye titel', async () => {
    const id = await tilMaster();
    expect(existsSync(join(root, 'Import/Klods.mp4'))).toBe(false);
    expect(works.get(id).video).toBe(join(root, 'Approved/Klods/Masters/Klods.mp4'));
    catalog.omdoeb(id, 'Blok');
    expect(works.get(id).video).toBe(join(root, 'Approved/Blok/Masters/Blok.mp4'));
    expect(readFileSync(works.get(id).video, 'utf8')).toBe('videoen');
    expect(existsSync(join(root, 'Approved/Blok/Original/Blok.mp4'))).toBe(true);
  });

  it('en titel i Sort omdoeber ogsaa videoen', () => {
    const id = raekke('Import/Klods.png').image_id;
    works.save(id, { video: join(root, 'Import/Klods.mp4') });
    catalog.omdoeb(id, 'Blok');
    expect(works.get(id).video).toBe(join(root, 'Import/Blok.mp4'));
    expect(existsSync(join(root, 'Import/Blok.mp4'))).toBe(true);
  });

  it('en anden video med samme navn overskrives ikke', () => {
    skriv('Candidate/Klods.mp4', 'en anden');
    const v = raekke('Import/Klods.png');
    works.save(v.image_id, { video: join(root, 'Import/Klods.mp4') });
    catalog.moveFiles([v.master_file_id ?? v.file_id], 'Candidate');
    expect(readFileSync(join(root, 'Candidate/Klods.mp4'), 'utf8')).toBe('en anden');
    expect(readFileSync(works.get(v.image_id).video, 'utf8')).toBe('videoen');
  });

  it('kasseres vaerket, foelger originalvideoen med til Discarded', async () => {
    await tilMaster();
    const v = raekke('Approved/Klods/Original/Klods.png').version_id;
    const plan = catalog.kasserPlan(v);
    expect(plan.tilPapirkurv).toContain('Approved/Klods/Masters/Klods.mp4');
    expect(plan.tilPapirkurv).not.toContain('Approved/Klods/Original/Klods.mp4');
    catalog.kasserVaerk(v);
    const alle = readdirSync(join(root, 'Discarded'), { recursive: true }).map(String);
    expect(alle.some((n) => n.endsWith('Klods.mp4'))).toBe(true);
  });
});

describe('vejen gennem appen', () => {
  it('masteren er nok: direkte i Product, ikke i Crop eller Print', async () => {
    const id = await tilMaster();
    expect(catalog.hvorforIkkeProduct(id)?.grunde ?? catalog.hvorforIkkeProduct(id) ?? []).toEqual([]);
    expect(fase(5)).toEqual(['Approved/Klods/Masters/Klods.png']);
    expect(fase(3)).toEqual([]);
    expect(fase(4)).toEqual([]);
    expect(catalog.faseTal()).toMatchObject({ 3: 0, 4: 0, 5: 1 });
    // Et maleri skal stadig have sin beskaering.
    works.save(id, { category: 'Paintings' });
    expect(fase(5)).toEqual([]);
    expect(fase(3)).toEqual(['Approved/Klods/Masters/Klods.png']);
  });
});

describe('gennemsigtighed', () => {
  it('kendes, og forhaandsvisningen er lys, ogsaa paa macOS', async () => {
    const abs = join(root, 'Import/Klods.png');
    expect(pngMedAlfa(abs)).toBe(true);
    expect(await erGennemsigtigt(abs)).toBe(true);
    const taet = skriv('taet.png', await sharp({ create: { width: 9, height: 9, channels: 3, background: 'red' } }).png().toBuffer());
    expect(pngMedAlfa(taet)).toBe(false);
    expect(await erGennemsigtigt(taet)).toBe(false);
    expect(await erGennemsigtigt(join(root, 'Import/Klods.mp4'))).toBe(false);
    for (const platform of ['darwin', 'linux']) {
      const t = new Thumbnailer({ cacheDir: join(root, `cache-${platform}`), platform, runner: async () => { throw new Error('sips'); } });
      const px = await sharp(await t.ensure(1, 1, abs, 512)).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer();
      expect(px[0]).toBeGreaterThan(200);
    }
  });

  it('kopien til Claude er graa bagved, slettes igen, og filen er uroert', async () => {
    const abs = join(root, 'Import/Klods.png');
    const foer = readFileSync(abs);
    let sti;
    const maal = await medGraaKopi(abs, 512, 90, async (p) => {
      sti = p;
      const m = await sharp(p).metadata();
      const [r, g, b] = await sharp(p).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer();
      for (const x of [r, g, b]) expect(Math.abs(x - 128)).toBeLessThan(4);
      return [m.width, m.height];
    });
    expect(maal).toEqual([80, 120]);
    expect(existsSync(sti)).toBe(false);
    expect(readFileSync(abs).equals(foer)).toBe(true);
  });

  it('det gennemsigtige taeller ikke som en farve', async () => {
    const andele = await maalFarver(join(root, 'Import/Klods.png'));
    expect(andele.red).toBeGreaterThan(0.9);
    expect(andele.blue || 0).toBe(0);
    const ord = [{ word: 'star', score: 9 }, { word: 'blue', score: 8 }];
    expect(retFarver(ord, andele, { laegPaa: false }).map((e) => e.word)).toEqual(['star']);
    expect(retFarver(ord, andele).map((e) => e.word)).toEqual(['star', 'red']);
  });
});

describe('noegleord til skulpturer', () => {
  it('egen instruktion, uden katalogets ord; andre vaerker som foer', () => {
    const base = { model: 'm', base64: '', mediaType: 'image/jpeg', vocabulary: ['beach'] };
    const s = JSON.stringify(buildRequest({ ...base, kategori: 'Sculptures' }).system);
    expect(buildRequest({ ...base, kategori: 'Sculptures' }).system[0].text).toBe(SKULPTUR_SYSTEM_PROMPT);
    expect(s).not.toContain('beach');
    expect(buildRequest({ ...base, kategori: 'Paintings' })).toEqual(buildRequest(base));
    expect(buildRequest(base).system[0].text).toBe(SYSTEM_PROMPT);
  });

  it('de faste ord foerst og hoejst tre egne', () => {
    const e = ['star', 'wood', 'string', 'wheel', 'red'].map((word, i) => ({ word, score: 9 - i }));
    expect(skulpturOrd(e).map((x) => x.word)).toEqual(['wood', 'handmade', 'star', 'string', 'wheel']);
    expect(skulpturOrd([]).map((x) => x.word)).toEqual(['wood', 'handmade']);
  });

  it('venter paa noterne, og sender saa kopien med graat bagved', async () => {
    const id = await tilMaster();
    expect(catalog.filesNeedingKeywords()).toEqual([]);
    expect(catalog.keywordQueueSize()).toBe(0);
    works.save(id, { notes: 'rund klods med snor' });
    expect(catalog.keywordQueueSize()).toBe(1);
    const kald = [];
    const service = {
      model: 'm', setVocabulary() {},
      async analyse(sti, tekst) {
        const [r, g, b] = await sharp(sti).extract({ left: 1, top: 1, width: 1, height: 1 }).raw().toBuffer();
        kald.push({ tekst, hjoerne: [r, g, b] });
        return { entries: ['string', 'blue', 'sculpture'].map((word, i) => ({ word, score: 900 - i })), cost: 0 };
      },
    };
    const runner = new KeywordRunner({ catalog, service, thumbs: new Thumbnailer({ cacheDir: join(root, 'c'), platform: 'linux' }) });
    await new Promise((ok) => { runner.on('progress', (p) => { if (p.phase === 'faerdig' || p.phase === 'fejl') ok(); }); runner.start(); });
    expect(kald).toHaveLength(1);
    expect(kald[0].tekst).toMatchObject({ kategori: 'Sculptures', noter: 'rund klods med snor' });
    for (const x of kald[0].hjoerne) expect(Math.abs(x - 128)).toBeLessThan(4);
    const fil = catalog.masterFil(id).id;
    expect(catalog.keywordsForFile(fil).map((k) => k.word).sort()).toEqual(['handmade', 'string', 'wood']);
    // wood betyder ikke natur her.
    expect(catalog.keywordsForFile(fil).some((k) => k.word === 'nature')).toBe(false);
  });
});

describe('tekster til skulpturer', () => {
  it('siger at det er en genstand, og aendrer ikke noget for andre', () => {
    const req = (category) => buildTextRequest({ model: 'm', base64: '', mediaType: 'image/jpeg', work: { effective: { title: 'X' }, category, notes: 'N' } });
    expect(req('Sculptures').system.map((s) => s.text)).toEqual([TEXT_SYSTEM_PROMPT, SKULPTUR_TEXT_PROMPT]);
    expect(req('Paintings').system.map((s) => s.text)).toEqual([TEXT_SYSTEM_PROMPT]);
  });

  it('advarer om en traesort', () => {
    expect(lintSkulptur({ description: 'A block of oak.', alt_text: 'A wooden block.' })).toHaveLength(1);
    expect(lintSkulptur({ description: 'A wooden block.', alt_text: 'A wooden block.' })).toEqual([]);
  });
});
