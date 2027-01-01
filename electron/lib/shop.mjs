// Send til shop (docs/plan-shop.md): opretter og opdaterer produktet i
// WooCommerce paa shop.stefg.art. Teksterne rettes kun i Stef G Art; Woo er
// en kopi, og det der staar der bliver overskrevet naar vaerket sendes.
//
// To noegler, begge gemt som Claude-noeglen: aldrig vist igen, aldrig i
// loggen, aldrig sendt til brugerfladen. Fejlbeskeder herfra indeholder
// aldrig en noegle; de siger hvad der skete, ikke hvad der blev sendt.
import { readFileSync, rmSync, mkdtempSync, statSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { createHash } from 'node:crypto';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { extOf, RASTER_EXTS } from './util.mjs';
import { CROP_FORMATS } from './works.mjs';
import { SKULPTUR, erGennemsigtigt, exportPng } from './skulptur.mjs';
import { rensMaal, vaegtIEnhed, MAAL_HJAELP } from './skulpturmaal.mjs';
import {
  PRISLISTE, printVarianter, variantAttributter, prisOpslag, variantNoegle, formatFraNavn, shopVariantFelter,
  FORMAT_NAVN as FORMAT_NAVN_LISTE,
} from './prisliste.mjs';
import { betingelser, privatlivspolitik, KASSE_TEKST, MAIL_TEKST, TEKST_DATO } from './shoptekster.mjs';

const run = promisify(execFile);

export const DEFAULT_SHOP_URL = 'https://shop.stefg.art';
export const SHOP_IMAGE_SIZE = 3000;
export const SHOP_JPEG_QUALITY = 92;
// Det produkt ACPT-formatet er hentet fra (Desert Canyon 04). Se
// docs/reference-product-20.json.
export const REFERENCE_PRODUCT_ID = 20;
// Hoejst saa mange soegeord sendes som tags til et produkt.
export const MAX_TAGS = 12;

// ---------- Noegler ----------

// WooCommerce giver to dele, consumer key og consumer secret. De indtastes
// i ét felt, adskilt af mellemrum, komma eller kolon.
export function parseWooKey(text) {
  const dele = String(text || '').trim().split(/[\s,:;]+/).filter(Boolean);
  if (dele.length !== 2 || !dele[0].startsWith('ck_') || !dele[1].startsWith('cs_')) {
    throw new Error('Enter the consumer key (ck_…) and the consumer secret (cs_…), separated by a space');
  }
  return { key: dele[0], secret: dele[1] };
}

// WordPress' application password: brugernavn og kode. Koden staar med
// mellemrum, saa adskillelsen er foerste kolon.
export function parseWpLogin(text) {
  const t = String(text || '').trim();
  const i = t.indexOf(':');
  if (i < 1 || !t.slice(i + 1).trim()) {
    throw new Error('Enter your WordPress username and the application password as username:password');
  }
  return { user: t.slice(0, i).trim(), password: t.slice(i + 1).trim() };
}

// ---------- Klienten ----------

export class ShopError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Hvad der var i gang, med ord.
function hvad(method, path) {
  if (method === 'POST' && path.startsWith('/media')) return 'while uploading a picture';
  if (path.startsWith('/products') && path.includes('/variations')) return 'while saving the print variants';
  if (path.startsWith('/products')) return method === 'GET' ? 'while reading the product' : 'while saving the product';
  if (path.startsWith('/pages')) return 'while saving a page';
  if (path.startsWith('/settings')) return 'while saving a shop setting';
  return 'while talking to the shop';
}

// Den rigtige aarsag fra netvaerket (fetch gemmer den i err.cause).
function aarsag(err) {
  if (err?.name === 'TimeoutError') return 'no answer for 5 minutes';
  const kode = err?.cause?.code || err?.code;
  const ord = {
    ECONNRESET: 'the connection was reset', ETIMEDOUT: 'it timed out', UND_ERR_CONNECT_TIMEOUT: 'it timed out',
    UND_ERR_SOCKET: 'the connection was cut', ENOTFOUND: 'the address was not found', EAI_AGAIN: 'no answer from DNS',
    ECONNREFUSED: 'the connection was refused', ENETUNREACH: 'no network',
  }[kode];
  if (ord) return `${ord}, ${kode}`;
  return String(err?.cause?.message || err?.message || 'unknown error').slice(0, 120);
}

// Et billede sendes med node:https i stedet for fetch, saa det kan ses,
// hvor meget der er sendt. Laengden er kendt paa forhaand (Content-Length),
// saa der ikke sendes i "chunks", som ikke alle servere tager imod.
// onBytes(sendt, ialt) kaldes, mens det skrives.
const BID = 256 * 1024;
export function httpsUpload(url, { method, headers, body, signal, onBytes }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === 'http:' ? httpRequest : httpsRequest)(u, {
      method, headers: { ...headers, 'Content-Length': body.length },
    }, (res) => {
      const dele = [];
      res.on('data', (d) => dele.push(d));
      res.on('error', reject);
      res.on('end', () => {
        const tekst = Buffer.concat(dele).toString('utf8');
        resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, text: async () => tekst });
      });
    });
    req.on('error', reject);
    if (signal) {
      const afbryd = () => req.destroy(signal.reason);
      if (signal.aborted) { afbryd(); return; }
      signal.addEventListener('abort', afbryd, { once: true });
    }
    let pos = 0;
    const skriv = () => {
      while (pos < body.length) {
        const slut = Math.min(pos + BID, body.length);
        const plads = req.write(body.subarray(pos, slut));
        pos = slut;
        if (!plads) {
          req.once('drain', () => { onBytes?.(pos, body.length); skriv(); });
          return;
        }
      }
      onBytes?.(body.length, body.length);
      req.end();
    };
    onBytes?.(0, body.length);
    skriv();
  });
}

// Med en anden fetch (testene) sendes billedet med den, og fremdriften
// meldes, naar det er sendt.
function fetchUpload(fetchImpl) {
  return async (url, { onBytes, ...opts }) => {
    onBytes?.(0, opts.body.length);
    const res = await fetchImpl(url, opts);
    onBytes?.(opts.body.length, opts.body.length);
    return res;
  };
}

function basic(user, secret) {
  return `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`;
}

export class ShopClient {
  constructor({ baseUrl = DEFAULT_SHOP_URL, wooKey, wooSecret, wpUser, wpPassword, fetchImpl = null }) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.woo = wooKey && wooSecret ? basic(wooKey, wooSecret) : null;
    this.wp = wpUser && wpPassword ? basic(wpUser, wpPassword) : null;
    this.fetch = fetchImpl || globalThis.fetch;
    this.upload = fetchImpl ? fetchUpload(fetchImpl) : httpsUpload;
    // Pausen mellem forsoegene; testene saetter den til 0.
    this.vent = (ms) => new Promise((r) => { setTimeout(r, ms); });
    // En forespoergsel uden svar i 5 minutter gives op, i stedet for at haenge.
    this.timeoutMs = 5 * 60 * 1000;
  }

  async _request(auth, kind, method, path, { json, body, headers = {}, onBytes = null } = {}) {
    if (!auth) {
      throw new ShopError(kind === 'woo'
        ? 'No WooCommerce key yet. Add it under Help.'
        : 'No WordPress application password yet. Add it under Help.');
    }
    const h = { Authorization: auth, Accept: 'application/json', ...headers };
    let payload = body;
    if (json !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(json);
    }
    const prefix = kind === 'woo' ? '/wp-json/wc/v3' : '/wp-json/wp/v2';
    // En ustabil forbindelse (fx 5G med svag upload) proeves op til 3 gange.
    // Kun hvor et ekstra forsoeg ikke kan lave en dublet: hentninger,
    // opdateringer og billeder (et billede for meget i mediebiblioteket er
    // ufarligt). Et nyt produkt oprettes aldrig to gange.
    const maaGentages = method !== 'POST' || path.startsWith('/media');
    const forsoeg = maaGentages ? 3 : 1;
    let res;
    for (let i = 1; ; i += 1) {
      try {
        const url = `${this.baseUrl}${prefix}${path}`;
        const opts = { method, headers: h, body: payload, signal: AbortSignal.timeout(this.timeoutMs) };
        res = onBytes ? await this.upload(url, { ...opts, onBytes }) : await this.fetch(url, opts);
        if (i < forsoeg && [502, 503, 504].includes(res.status)) {
          await this.vent(2000 * i);
          continue;
        }
        break;
      } catch (err) {
        if (i < forsoeg) {
          await this.vent(2000 * i);
          continue;
        }
        throw new ShopError(`Could not reach the shop ${hvad(method, path)} (${aarsag(err)}${forsoeg > 1 ? `, tried ${forsoeg} times` : ''}). Check the connection and try again.`);
      }
    }
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { /* svar uden JSON */ }
    if (!res.ok) {
      const grund = data?.message ? `: ${String(data.message).replace(/<[^>]+>/g, '')}` : '';
      if (res.status === 401 || res.status === 403) {
        const wp = auth === this.wp;
        const spaerret = wp ? '. If the password is right, a security plugin in WordPress (FluentAuth) may have blocked your internet address' : '';
        throw new ShopError(`The shop rejected the ${wp ? 'WordPress application password' : 'WooCommerce key'}${grund.replace(/\.$/, '')}${spaerret}`, { status: res.status });
      }
      throw new ShopError(`The shop answered ${res.status}${grund}`, { status: res.status, code: data?.code ?? null });
    }
    return data;
  }

  // WordPress-loginet bruges ogsaa til WooCommerce. WordPress proever nemlig
  // ethvert Basic-login som application password, saa hvert kald med
  // WooCommerce-noeglen staar som et fejlet login i FluentAuth, og efter for
  // mange spaerres adressen. Noeglen bruges kun uden WordPress-login, eller
  // naar det bliver afvist (kaldet er saa ikke udfoert og kan sendes igen).
  async wc(method, path, json) {
    if (!this.wp) return this._request(this.woo, 'woo', method, path, { json });
    try {
      return await this._request(this.wp, 'woo', method, path, { json });
    } catch (err) {
      if (!this.woo || ![401, 403].includes(err?.status)) throw err;
      return this._request(this.woo, 'woo', method, path, { json });
    }
  }

  wpApi(method, path, json) {
    return this._request(this.wp, 'wp', method, path, { json });
  }

  uploadMedia(buffer, filename, mime, { onBytes = null } = {}) {
    return this._request(this.wp, 'wp', 'POST', '/media', {
      body: buffer,
      onBytes,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
      },
    });
  }
}

// ---------- Billeder ----------

// En JPEG i hoej kvalitet paa ca. 3000 px, aldrig printmasteren. Paa macOS
// er det sips, og kan det ikke, falder det tilbage paa sharp; andre steder
// er det sharp. Fejler begge, staar begge aarsager i fejlbeskeden.
async function viaSips(absPath, size, quality, out, runner) {
  await runner('sips', [
    '-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality),
    '--resampleHeightWidthMax', String(size), absPath, '--out', out,
  ]);
}

async function viaSharp(absPath, size, quality, out) {
  if (!RASTER_EXTS.has(extOf(absPath))) throw new Error(`sharp cannot read .${extOf(absPath)} files`);
  const sharp = (await import('sharp')).default;
  await sharp(absPath, { failOn: 'truncated' })
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality })
    .toFile(out);
}

function kortAarsag(err) {
  return String(err?.stderr || err?.message || err).trim().replace(/\s+/g, ' ').slice(0, 200);
}

export async function exportJpeg(
  absPath,
  size = SHOP_IMAGE_SIZE,
  quality = SHOP_JPEG_QUALITY,
  { platform = process.platform, runner = run, rotation = 0 } = {}
) {
  const dir = mkdtempSync(join(tmpdir(), 'at-shop-'));
  const out = join(dir, 'export.jpg');
  const veje = platform === 'darwin'
    ? [['sips', viaSips], ['sharp', viaSharp]]
    : [['sharp', viaSharp]];
  const aarsager = [];
  try {
    for (const [navn, fn] of veje) {
      try {
        await fn(absPath, size, quality, out, runner);
        if (rotation) {
          // Brugerens egen drejning, lagt oven paa den automatiske.
          const sharp = (await import('sharp')).default;
          return await sharp(out).rotate(rotation).jpeg({ quality }).toBuffer();
        }
        return readFileSync(out);
      } catch (err) {
        aarsager.push(`${navn}: ${kortAarsag(err)}`);
        rmSync(out, { force: true });
      }
    }
    throw new ShopError(`The image ${basename(absPath)} could not be exported as a JPEG (${aarsager.join('; ')})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const VIDEO_TYPES = { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm' };

// Fingeraftrykket af alt det, appen sender til shoppen om et vaerk: felter,
// tekster, serie, soegeord og hvilke udgaver af billederne. Er det et andet
// end ved sidste afsendelse, er vaerket aendret i appen og shoppen bagud.
// Rettelser lavet direkte i WooCommerce kan det ikke se.
// Soegeordene sorteres, saa deres raekkefoelge i kataloget ikke taeller.
// gammel giver aftrykket, som det blev regnet i 0.72.0 (usorteret), saa
// de gemte aftryk kan opgraderes. Prislistens version er ikke med siden
// 0.87.0: priserne klares af knapperne i Prices, saa en ny prisliste ikke
// markerer alle vaerker som aendret. priser giver aftrykket, som det var
// foer, med den version (til opgraderingen).
export function vaerkAftryk(work, {
  works, catalog, ord = [], gammel = false, priser = gammel ? PRISLISTE.version : undefined,
}) {
  const fil = (f) => (f ? sourceKey(f) : null);
  const crops = (work.crops || []).map((c) => {
    const v = catalog.getVersion(c.versionId);
    return [c.format, fil(v ? catalog.getFile(v.effective_file_id) : null)];
  });
  const data = {
    titel: work.effective?.title, aar: work.effective?.year, nr: work.effective?.catalogueNumber,
    kategori: work.category, teknik: work.technique, skabelon: work.template, farve: work.sectionColour,
    video: work.video, prints: work.prints, maal: work.dimensions, pris: work.price,
    beskrivelse: work.description, alt: work.altText,
    serie: work.series ? [work.series.id, work.series.name, work.series.intro, work.series.template, work.series.colour] : null,
    hoved: fil(works.imageFile(work.imageId)), crops, ord: gammel ? ord : [...ord].sort(),
  };
  // Kun med, naar der er en vaegt: vaerker uden skal beholde deres aftryk.
  if (work.unique && work.weight) data.vaegt = work.weight;
  if (priser !== undefined) data.priser = priser;
  return createHash('sha1').update(JSON.stringify(data)).digest('hex');
}

// Én gang: vaerker sendt foer 0.72.0 har intet aftryk, og dem fra 0.72.0
// er regnet med soegeordene usorteret. Et vaerk uden aftryk gaar appen ud
// fra, at shoppen har, som det staar nu. Et gammelt aftryk, der passer,
// regnes om; et der ikke passer, er en rigtig aendring og bliver staaende.
// Returnerer antallet, der blev gemt.
export function opgraderAftryk({ catalog, works }) {
  if (!catalog || !works || catalog.getMeta('aftrykV2')) return 0;
  const ordFor = (fil, sql) => (fil ? catalog.db.all(sql, fil.id).map((k) => k.word).slice(0, MAX_TAGS) : []);
  let n = 0;
  for (const r of catalog.db.all('SELECT image_id, woo_aftryk FROM works WHERE woo_product_id IS NOT NULL')) {
    try {
      const work = works.get(r.image_id);
      const fil = works.imageFile(r.image_id);
      const gamle = () => vaerkAftryk(work, {
        works, catalog, gammel: true,
        ord: ordFor(fil, 'SELECT word FROM keywords WHERE file_id=? ORDER BY manual DESC, score DESC'),
      });
      if (r.woo_aftryk == null || r.woo_aftryk === gamle()) {
        const ord = fil ? catalog.keywordsForFile(fil.id).map((k) => k.word).slice(0, MAX_TAGS) : [];
        works.setWooAftryk(r.image_id, vaerkAftryk(work, { works, catalog, ord }));
        n += 1;
      }
    } catch {
      // Et vaerk der ikke kan laeses lige nu, springes over.
    }
  }
  catalog.setMeta('aftrykV2', '1');
  return n;
}

// Én gang (0.87.0): de gemte aftryk havde prislistens version med. Et
// aftryk, der passer med en af versionerne, regnes om uden; passer ingen,
// er vaerket virkelig aendret og bliver staaende. Returnerer antallet.
export const GAMLE_PRISLISTER = ['1.0', '2.0', '2.1', '2.2', '3.0', '3.1', '3.2'];
export function opgraderAftrykV3({ catalog, works }) {
  if (!catalog || !works || catalog.getMeta('aftrykV3')) return 0;
  let n = 0;
  for (const r of catalog.db.all('SELECT image_id, woo_aftryk FROM works WHERE woo_product_id IS NOT NULL AND woo_aftryk IS NOT NULL')) {
    try {
      const work = works.get(r.image_id);
      const fil = works.imageFile(r.image_id);
      const ord = fil ? catalog.keywordsForFile(fil.id).map((k) => k.word).slice(0, MAX_TAGS) : [];
      const passer = [...new Set([...GAMLE_PRISLISTER, PRISLISTE.version])]
        .some((v) => vaerkAftryk(work, { works, catalog, ord, priser: v }) === r.woo_aftryk);
      if (passer) {
        works.setWooAftryk(r.image_id, vaerkAftryk(work, { works, catalog, ord }));
        n += 1;
      }
    } catch {
      // Et vaerk der ikke kan laeses lige nu, springes over.
    }
  }
  catalog.setMeta('aftrykV3', '1');
  return n;
}

// Hvilken udgave af en fil der er uploadet. Aendres noget af det, er det en
// ny fil.
function sourceKey(file) {
  return `${file.id}:${file.size}:${file.mtime}:${file.hash ?? ''}${file.rotation ? `:r${file.rotation}` : ''}`;
}

export class MediaSync {
  constructor({ catalog, client, exporter = exportJpeg }) {
    this.catalog = catalog;
    this.db = catalog.db;
    this.client = client;
    this.exporter = exporter;
  }

  // Returnerer { id, url, uploaded }. Uploader kun hvis filen er aendret
  // siden sidst; er det kun alt-teksten der er aendret, opdateres den paa
  // mediet uden en ny upload.
  //
  // png: billedet sendes som png med gennemsigtigheden bevaret (skulpturer).
  async ensure(imageId, role, file, alt, { onBytes = null, png = false } = {}) {
    const key = `${sourceKey(file)}${png ? ':png' : ''}`;
    const rec = this.db.get('SELECT * FROM work_media WHERE image_id=? AND role=?', imageId, role);
    if (rec && rec.source_key === key) {
      if ((rec.alt || '') === (alt || '')) return { id: rec.media_id, url: rec.source_url, uploaded: false };
      try {
        await this.client.wpApi('POST', `/media/${rec.media_id}`, { alt_text: alt || '' });
        this.db.run('UPDATE work_media SET alt=? WHERE image_id=? AND role=?', alt || null, imageId, role);
        return { id: rec.media_id, url: rec.source_url, uploaded: false };
      } catch (err) {
        // Mediet er slettet i WordPress: saa er der intet at opdatere.
        if (err.status !== 404) throw err;
      }
    }
    const abs = this.catalog.abs(file.rel_path);
    const rotation = file.rotation || 0;
    const buffer = png
      ? await exportPng(abs, SHOP_IMAGE_SIZE, { rotation })
      : await this.exporter(abs, undefined, undefined, { rotation });
    const stem = basename(file.rel_path).replace(/\.[^.]+$/, '');
    const media = await this.client.uploadMedia(buffer, `${stem}-${role.replace(':', 'x')}.${png ? 'png' : 'jpg'}`, png ? 'image/png' : 'image/jpeg', { onBytes });
    await this.client.wpApi('POST', `/media/${media.id}`, { alt_text: alt || '', title: stem });
    this._remember(imageId, role, key, media, alt);
    return { id: media.id, url: media.source_url ?? null, uploaded: true };
  }

  // Videoen er en fil der vaelges i appen, ikke en version, saa den noegles
  // paa stien og stoerrelsen i stedet.
  async ensureVideo(imageId, absPath, size, mtime, { onBytes = null } = {}) {
    const key = `video:${absPath}:${size}:${mtime}`;
    const rec = this.db.get("SELECT * FROM work_media WHERE image_id=? AND role='video'", imageId);
    if (rec && rec.source_key === key) return { id: rec.media_id, url: rec.source_url, uploaded: false };
    const mime = VIDEO_TYPES[extOf(absPath)];
    if (!mime) throw new ShopError('The video must be an mp4, m4v, mov or webm file');
    const media = await this.client.uploadMedia(readFileSync(absPath), basename(absPath), mime, { onBytes });
    this._remember(imageId, 'video', key, media, null);
    return { id: media.id, url: media.source_url ?? null, uploaded: true };
  }

  _remember(imageId, role, key, media, alt) {
    this.db.run(
      `INSERT INTO work_media(image_id, role, source_key, media_id, source_url, alt) VALUES(?,?,?,?,?,?)
       ON CONFLICT(image_id, role) DO UPDATE SET source_key=excluded.source_key,
         media_id=excluded.media_id, source_url=excluded.source_url, alt=excluded.alt`,
      imageId, role, key, media.id, media.source_url ?? null, alt || null
    );
  }
}

// ---------- Produktet ----------

export function cropMetaKey(format) {
  return `work_crop_${format.replace(':', 'x')}`;
}

// ACPT-felterne paa produktet, som de staar paa produkt 20
// (docs/reference-product-20.json). Hvert felt gemmes som fire raekker:
// vaerdien, evt. *_attachment_id (billeder og video), *_id (feltets
// definitions-UUID, ens for alle produkter) og *_type. Mangler UUID'et
// eller typen, kender ACPT ikke vaerdien igen i editoren.
const IMAGE = { type: 'Image', attachment: true };
export const ACPT_FIELDS = [
  { key: 'work_template', id: '3692521e-3717-4beb-8d71-48a2ab9d96b9', type: 'Select' },
  { key: 'work_section_colour', id: '466b6a47-09d1-4d87-976e-f92f28fafc8c', type: 'Color' },
  { key: 'work_catalogue_number', id: 'ca4bd49f-2a9b-4eab-b2c2-3a052d364534', type: 'Text' },
  { key: 'work_video', id: '7c6f9df0-0c40-4a52-bac0-b081270142bf', type: 'Video', attachment: true },
  { key: 'work_prints', id: '2ef88b67-6284-4af0-a721-357d8ab655f6', type: 'Toggle' },
  { key: 'work_crop_1x1', id: 'c1bf7238-d533-4184-b5d9-4cc7f34dc98f', ...IMAGE },
  { key: 'work_crop_2x3', id: 'cf2ee705-aed9-499b-b3bf-275e54b10222', ...IMAGE },
  { key: 'work_crop_3x2', id: 'ba11dc54-a9a1-4446-b2d5-a9584936d6d5', ...IMAGE },
  { key: 'work_crop_1x2', id: 'a177734f-603a-4aec-b1e1-c041b583389f', ...IMAGE },
  { key: 'work_crop_2x1', id: '55d0781f-0ca7-4365-8238-245b2d0c0cba', ...IMAGE },
];

// Rene vaerdier foer de pakkes ind som ACPT-raekker. Sektionsfarve og
// katalognummer sendes kun naar Stef selv har udfyldt dem: tomt betyder
// "seriens farve" og "tallet sidst i titlen", og det er Astro der regner
// det ud (datamodel.md).
function acptValue(field, work, media) {
  switch (field.key) {
    case 'work_template': return { value: work.template };
    case 'work_section_colour': return { value: work.sectionColour || '' };
    case 'work_catalogue_number': return { value: work.catalogueNumber || '' };
    // Til/fra: tom naar fra, saa en streng som "0" aldrig kan laeses som sand.
    case 'work_prints': return { value: work.prints ? '1' : '' };
    case 'work_video': return mediaValue(media.video);
    default: {
      const format = CROP_FORMATS.find((f) => cropMetaKey(f) === field.key);
      return mediaValue(media.crops[format]);
    }
  }
}

function mediaValue(m) {
  return m ? { value: m.url || '', attachment: String(m.id) } : { value: '', attachment: '' };
}

export function acptMeta(work, media) {
  const meta = [];
  for (const field of ACPT_FIELDS) {
    const { value, attachment } = acptValue(field, work, media);
    meta.push({ key: field.key, value });
    if (field.attachment) meta.push({ key: `${field.key}_attachment_id`, value: attachment });
    meta.push({ key: `${field.key}_id`, value: field.id });
    meta.push({ key: `${field.key}_type`, value: field.type });
  }
  return meta;
}

// Sammenligner et produkt fra Woo med det format vi skriver. Bruges af
// "Check shop format": passer det, kan der sendes; passer det ikke, er
// ACPT-felterne aendret paa shoppen, og det der skrives ville ikke blive
// genkendt.
export function compareFormat(product) {
  const meta = new Map((product?.meta_data || []).map((m) => [m.key, m.value]));
  const problems = [];
  for (const field of ACPT_FIELDS) {
    const noegler = [`${field.key}`, `${field.key}_id`, `${field.key}_type`];
    if (field.attachment) noegler.push(`${field.key}_attachment_id`);
    for (const k of noegler) {
      if (!meta.has(k)) problems.push(`The product has no field ${k}`);
    }
    if (meta.has(`${field.key}_id`) && meta.get(`${field.key}_id`) !== field.id) {
      problems.push(`${field.key} has a different field id in the shop`);
    }
    if (meta.has(`${field.key}_type`) && meta.get(`${field.key}_type`) !== field.type) {
      problems.push(`${field.key} is ${meta.get(`${field.key}_type`)} in the shop, not ${field.type}`);
    }
  }
  return problems;
}

// Det Stef G Art ejer af attributterne. Format, Material, Frame og Size er
// printvarianternes. Alt andet kender appen ikke, og det fjernes: appen
// overruler shoppen.
const EJEDE_ATTRIBUTTER = ['Year', 'Technique', 'Dimensions'];

function ejedeVaerdier(work) {
  return {
    Year: work.effective.year ? String(work.effective.year) : null,
    Technique: work.technique || null,
    Dimensions: work.unique && work.dimensions ? work.dimensions : null,
  };
}

// Variationsattributterne ejer appen ogsaa, naar den laver varianterne.
const VARIANT_ATTRIBUTTER = ['Format', 'Material', 'Frame', 'Size'];

// Flette de ejede attributter ind i dem produktet har. Woo erstatter hele
// listen ved en opdatering. Gives varianterne med, erstatter de Format,
// Material, Frame og Size; ellers bliver de staaende som de er. En
// attribut appen ikke kender, kommer ikke med og forsvinder fra produktet.
export function mergeAttributes(existing, work, varianter = null) {
  const ejede = ejedeVaerdier(work);
  const ud = [];
  const set = new Set();
  for (const attr of existing || []) {
    if (varianter && VARIANT_ATTRIBUTTER.includes(attr.name)) continue;
    if (VARIANT_ATTRIBUTTER.includes(attr.name)) {
      ud.push(attr);
      continue;
    }
    if (!EJEDE_ATTRIBUTTER.includes(attr.name)) continue;
    set.add(attr.name);
    if (ejede[attr.name]) ud.push({ ...attr, options: [ejede[attr.name]] });
  }
  // Nye ejede attributter foerst, i fast raekkefoelge, saa Year og
  // Technique staar over variantattributterne som paa produkt 20.
  const nye = EJEDE_ATTRIBUTTER
    .filter((n) => ejede[n] && !set.has(n))
    .map((n) => ({ name: n, visible: true, variation: false, options: [ejede[n]] }));
  const variant = varianter?.length
    ? variantAttributter(varianter).map((a) => ({ ...a, visible: true, variation: true }))
    : [];
  return [...nye, ...ud, ...variant].map((a, i) => ({ ...a, position: i }));
}

// Vaerkets SKU, som i variant-SKU'erne: forbogstaverne i titlen og
// nummeret ("Desert Canyon 04" -> DC04). En titel paa ét ord giver de
// tre foerste bogstaver ("Roofs 2" -> ROO2).
export function vaerkSku(work) {
  const nummer = work.effective?.catalogueNumber || '';
  const ord = String(work.effective?.title || '')
    .replace(/\d+\s*$/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/æ/gi, 'ae').replace(/ø/gi, 'oe').replace(/å/gi, 'aa')
    .split(/[^A-Za-z]+/).filter(Boolean);
  const bogstaver = ord.length === 1
    ? ord[0].slice(0, 3)
    : ord.map((w) => w[0]).join('');
  return `${bogstaver.toUpperCase() || 'W'}${nummer}`;
}

// Produktet som Stef G Art ejer det. Lager og ordrer roeres ikke. Et unikt
// vaerk er et simpelt produkt med 1 paa lager; alle andre er variable, som
// produkt 20, med varianterne fra prislisten (varianter).
export function buildProduct(work, media, {
  categoryId = null, create = true, existingAttributes = [], tagIds = null, varianter = null, vaegt = null,
} = {}) {
  const produkt = {
    name: work.effective.title,
    description: work.description || '',
    // Kun én tekst: beskrivelsen er produktets description (den sitet
    // viser), og short description er tom, saa den ikke staar to gange.
    short_description: '',
    images: [{ id: media.main.id }],
    attributes: mergeAttributes(existingAttributes, work, work.unique ? null : varianter),
    meta_data: acptMeta(work, media),
    // Skulpturer: Reduced rate. Alt andet: Standard (tom).
    tax_class: work.category === 'Sculptures' ? 'reduced-rate' : '',
  };
  if (categoryId) produkt.categories = [{ id: categoryId }];
  // Soegeordene som tags. Uden ord har produktet ingen tags: appen
  // overruler shoppen.
  if (Array.isArray(tagIds)) produkt.tags = tagIds.map((id) => ({ id }));
  // En skulptur uden pris er ikke til salg: prisen sendes tom, saa en pris
  // fra foer ogsaa forsvinder. Sitet skriver selv "Not for sale".
  if (work.unique && work.price) produkt.regular_price = work.price;
  else if (work.category === SKULPTUR) produkt.regular_price = '';
  // Vaegten i shoppens egen enhed (tekst); tom fjerner den, null roerer den ikke.
  if (vaegt !== null) produkt.weight = vaegt;
  if (create) {
    produkt.type = work.unique ? 'simple' : 'variable';
    if (work.unique) {
      // Lageret er kun vores naar produktet oprettes; bagefter er det Woos.
      produkt.manage_stock = true;
      produkt.stock_quantity = 1;
    }
  }
  // At sende er at sige "det skal i shoppen": produktet publiceres, ogsaa en
  // kladde og et vaerk der var taget af. Afsendelsen kraever allerede det,
  // shoppen skal bruge (se problems).
  produkt.status = 'publish';
  return produkt;
}

// WordPress svarer med HTML-entiteter i termnavne ("Funky &amp; Fire").
function afkod(tekst) {
  return String(tekst ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

// Seriens tre termfelter, som WP REST kalder dem under meta.
function serieMeta(serie) {
  const meta = {};
  if (serie.intro) meta.series_data_intro = serie.intro;
  if (serie.template) meta.series_data_series_template = serie.template;
  if (serie.colour) meta.series_data_series_colour = serie.colour;
  return meta;
}

export class ShopSync {
  // status faar en kort tekst for hvert skridt i en afsendelse, saa Stef kan
  // se hvad der sker, og hvornaar det er faerdigt.
  constructor({ catalog, works, client, exporter, status = () => {} }) {
    this.catalog = catalog;
    this.works = works;
    this.client = client;
    this.status = status;
    this.media = new MediaSync({ catalog, client, exporter });
    this.categoryIds = new Map();
    this._del = 0;
    this._dele = 1;
  }

  async categoryId(name) {
    if (!name) return null;
    if (this.categoryIds.has(name)) return this.categoryIds.get(name);
    const svar = await this.client.wc('GET', `/products/categories?search=${encodeURIComponent(name)}&per_page=100`);
    const fund = (svar || []).find((c) => afkod(c.name).toLowerCase() === name.toLowerCase());
    if (!fund) throw new ShopError(`The shop has no product category called "${name}"`);
    this.categoryIds.set(name, fund.id);
    return fund.id;
  }

  // Finder seriens term paa navn, og opretter den med sine tre felter hvis
  // den ikke findes. En term der findes, faar kun de felter Stef har
  // udfyldt i appen; tomme felter staar uroert i Woo.
  aftryk(imageId, andet = {}) {
    return vaerkAftryk({ ...this.works.get(imageId), ...andet }, { works: this.works, catalog: this.catalog, ord: this.ordFor(imageId) });
  }

  // Vaerkets soegeord, som de staar paa hovedbilledet (masteren): Stefs
  // egne foerst.
  ordFor(imageId) {
    const fil = this.works.imageFile(imageId);
    if (!fil) return [];
    return this.catalog.keywordsForFile(fil.id).map((k) => k.word).slice(0, MAX_TAGS);
  }

  // Tag-id'erne i shoppen for ordene. Et tag der ikke findes, oprettes.
  async tagIds(ord) {
    this.tagCache ??= new Map();
    const ids = [];
    for (const ordet of ord) {
      const noegle = ordet.toLowerCase();
      if (!this.tagCache.has(noegle)) {
        const svar = await this.client.wc('GET', `/products/tags?search=${encodeURIComponent(ordet)}&per_page=100`);
        const fund = (Array.isArray(svar) ? svar : []).find((t) => afkod(t.name).toLowerCase() === noegle);
        // Et tag med store bogstaver fra foer (Sunset) faar appens navn
        // (sunset). Tagget deles af alle produkter, saa de retter sig alle.
        if (fund && afkod(fund.name) !== ordet) {
          await this.client.wc('PUT', `/products/tags/${fund.id}`, { name: ordet });
        }
        const id = fund ? fund.id : (await this.client.wc('POST', '/products/tags', { name: ordet })).id;
        this.tagCache.set(noegle, id);
      }
      ids.push(this.tagCache.get(noegle));
    }
    return ids;
  }

  // Lowercase all tags: alle shoppens produkt-tags med store bogstaver
  // omdoebes til smaa, saa alle produkter retter sig uden at blive sendt
  // igen. Et tag der ikke kan omdoebes (fx fordi navnet findes i forvejen),
  // springes over. Returnerer { rettet, sprunget }.
  async smaaTags() {
    const tags = [];
    for (let side = 1; ; side += 1) {
      const svar = await this.client.wc('GET', `/products/tags?per_page=100&page=${side}`);
      const liste = Array.isArray(svar) ? svar : [];
      tags.push(...liste);
      if (liste.length < 100) break;
    }
    let rettet = 0;
    const sprunget = [];
    for (const t of tags) {
      const navn = afkod(t.name);
      const smaa = navn.toLowerCase();
      if (navn === smaa) continue;
      this._trin(`Renaming ${navn} to ${smaa}`);
      try {
        await this.client.wc('PUT', `/products/tags/${t.id}`, { name: smaa });
        rettet += 1;
      } catch {
        sprunget.push(navn);
      }
    }
    return { rettet, sprunget, alle: tags.length };
  }

  async seriesTermId(serie) {
    const svar = await this.client.wpApi('GET', `/series?search=${encodeURIComponent(serie.name)}&per_page=100`);
    const fund = (svar || []).find((t) => afkod(t.name).toLowerCase() === serie.name.toLowerCase());
    const meta = serieMeta(serie);
    if (!fund) {
      // En ny term faar altid en skabelon; datamodel.md kraever den.
      const ny = await this.client.wpApi('POST', '/series', {
        name: serie.name,
        meta: { series_data_series_template: 'wall', ...meta },
      });
      return ny.id;
    }
    const aendret = Object.entries(meta).filter(([k, v]) => (fund.meta?.[k] ?? '') !== v);
    if (aendret.length) {
      await this.client.wpApi('POST', `/series/${fund.id}`, { meta: Object.fromEntries(aendret) });
    }
    return fund.id;
  }

  // Det der mangler foer et vaerk kan sendes, som en liste Stef kan laese.
  problems(work) {
    const mangler = [];
    if (!work.eligible) mangler.push('The image must be Approved and Finished');
    if (!work.category) mangler.push('Choose a category');
    if (!work.description) mangler.push('The description is empty');
    if (!work.altText) mangler.push('The alt text is empty');
    if (!work.effective.year) mangler.push('Set the year');
    if (work.unique && !work.price && work.category !== SKULPTUR) mangler.push('Set the price');
    if (work.category === SKULPTUR && work.dimensions && !rensMaal(work.dimensions)) {
      mangler.push(`Write the dimensions as ${MAAL_HJAELP}`);
    }
    return mangler;
  }

  // Fremdriften i dele: hvert billede er én del (delt efter bytes, mens
  // det sendes), og hvert trin bagefter er én. del er det der er gjort.
  _trin(tekst, ekstra = {}) {
    this.status(tekst, { del: this._del, dele: this._dele, ...ekstra });
  }

  // Et billede der sendes: MB sendt af MB i alt, og hvor langt i vaerket.
  _upload(tekst, fil, filer) {
    const start = this._del;
    return (bytes, total) => {
      this._del = start + (total ? bytes / total : 0);
      this._trin(tekst, { fil, filer, bytes, total });
    };
  }

  // Vaegten til produktet: { vaegt, advarsel }. vaegt er tekst i shoppens
  // enhed, '' naar appens egen vaegt skal fjernes, og null naar feltet ikke
  // skal roeres. Kan enheden ikke laeses, sendes vaegten ikke; der gaettes
  // aldrig.
  async _vaegt(work) {
    if (!work.unique || !work.weight) return { vaegt: work.weightSent ? '' : null, advarsel: null };
    let enhed = null;
    try {
      enhed = (await this.client.wc('GET', '/settings/products/woocommerce_weight_unit'))?.value;
    } catch { /* siges nedenfor */ }
    const vaegt = vaegtIEnhed(work.weight, enhed);
    return {
      vaegt,
      advarsel: vaegt === null
        ? 'The weight was not sent: the app could not read which weight unit the shop uses. Everything else was sent. Try Update shop again later.'
        : null,
    };
  }

  async _mediaFor(work) {
    const imageId = work.imageId;
    const mainFile = this.works.imageFile(imageId);
    if (!mainFile) throw new ShopError('The image file is not available right now');
    const alt = work.altText || '';
    // Filnavnet staar i fremdriften, saa det kan ses, hvilket vaerk der er
    // i gang, naar flere sendes.
    const ialt = work.crops.length + 1;
    // Det er webversionen (JPEG, ca. 3000 px), der sendes, aldrig TIFF'en.
    // En skulptur med gennemsigtig baggrund sendes som png.
    const gennemsigtig = work.category === SKULPTUR && await erGennemsigtigt(this.catalog.abs(mainFile.rel_path));
    const send = async (role, file, nr) => {
      const png = gennemsigtig && role === 'main';
      const navn = basename(file.rel_path).replace(/\.[^.]+$/, png ? '.png' : '.jpg');
      const tekst = `Uploading ${navn} (${nr} of ${ialt})`;
      const start = this._del;
      this._trin(tekst, { fil: nr, filer: ialt });
      const m = await this.media.ensure(imageId, role, file, alt, { onBytes: this._upload(tekst, nr, ialt), png });
      this._del = start + 1;
      return m;
    };
    const media = { main: await send('main', mainFile, 1), crops: {}, video: null };
    for (const [i, crop] of work.crops.entries()) {
      const file = this.catalog.getFile(this.catalog.getVersion(crop.versionId).effective_file_id);
      if (!file?.present) throw new ShopError(`The ${crop.format} crop file is not available right now`);
      media.crops[crop.format] = await send(crop.format, file, i + 2);
    }
    return media;
  }

  async _videoFor(work, media) {
    if (!work.video) return;
    let st;
    try { st = statSync(work.video); } catch { throw new ShopError('The video file is not available right now'); }
    this._trin('Uploading the video');
    media.video = await this.media.ensureVideo(work.imageId, work.video, st.size, Math.floor(st.mtimeMs), {
      onBytes: this._upload('Uploading the video', 1, 1),
    });
    this._del = Math.round(this._del);
  }

  // Produktet som det staar i Woo nu, eller null hvis det er slettet der.
  // Woo erstatter hele attributlisten ved en opdatering, saa den skal hentes
  // for at printvarianternes attributter kan sendes med uroert.
  async _existing(id) {
    try {
      return await this.client.wc('GET', `/products/${id}`);
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  // Opretter produktet foerste gang og opdaterer det bagefter. Woo-id'et
  // gemmes straks, saa et afbrudt kald aldrig giver en dublet. Er produktet
  // slettet i Woo, oprettes det paa ny.
  //
  // Kender appen ikke et produkt til vaerket, men har shoppen ét med samme
  // navn (fx et der er lavet i haanden), spoerges der foerst: svaret er
  // { needsConfirm: true, existing: { id, name, status } }, og intet er
  // sendt. kobl er det produkt-id brugeren har sagt ja til at opdatere.
  async send(imageId, { kobl = null } = {}) {
    let work = this.works.get(imageId);
    const mangler = this.problems(work);
    if (mangler.length) throw new ShopError(`Not ready to send: ${mangler.join('; ')}`);
    if (!work.wooProductId && kobl) {
      this.works.setWooProductId(imageId, kobl);
      work = this.works.get(imageId);
    } else if (!work.wooProductId) {
      const navn = work.effective.title.trim().toLowerCase();
      const fundne = await this.client.wc('GET', `/products?search=${encodeURIComponent(work.effective.title)}&per_page=100&status=any`);
      const samme = (Array.isArray(fundne) ? fundne : []).filter((p) => String(p.name || '').trim().toLowerCase() === navn);
      if (samme.length) {
        const p = samme[0];
        return { needsConfirm: true, existing: { id: p.id, name: p.name, status: p.status }, flere: samme.length };
      }
    }
    // Delene til fremdriften: billederne, videoen og trinene bagefter.
    const formater = (work.crops || []).map((c) => c.format);
    const medVarianter = !work.unique && formater.length > 0;
    this._del = 0;
    this._dele = work.crops.length + 1 + (work.video ? 1 : 0) + 3
      + (medVarianter ? 1 : 0) + (work.seriesId ? 1 : 0) + (work.series ? 1 : 0);
    const media = await this._mediaFor(work);
    await this._videoFor(work, media);
    this._trin('Finding the category and the series');
    const categoryId = await this.categoryId(work.category);
    const termId = work.series ? await this.seriesTermId(work.series) : null;

    const eksisterende = work.wooProductId ? await this._existing(work.wooProductId) : null;
    if (work.wooProductId && !eksisterende) this.works.setWooProductId(imageId, null);
    const create = !eksisterende;
    this._del += 1;
    this._trin('Finding the tags');
    const tagIds = await this.tagIds(this.ordFor(imageId));
    // Printvarianterne for de formater vaerket har beskaeringer i. Uden
    // beskaeringer roeres varianterne ikke.
    const varianter = medVarianter ? printVarianter(formater, 'X') : null;
    const { vaegt, advarsel } = await this._vaegt(work);
    const body = buildProduct(work, media, {
      categoryId, create, existingAttributes: eksisterende?.attributes || [], tagIds, varianter, vaegt,
    });
    // SKU'en saettes kun, naar produktet ikke har én: en Stef har givet det
    // i Woo, eller som varianterne bygger paa, roeres ikke.
    if (!eksisterende?.sku) body.sku = vaerkSku(work);
    // Seriens andre vaerker som upsells ("You may also like"). Uden en
    // serie ingen upsells, heller ikke nogen der er sat i Woo.
    body.upsell_ids = work.seriesId
      ? this.works.serieProdukter(work.seriesId)
        .filter((p) => p.imageId !== imageId).map((p) => p.productId)
      : [];
    const gem = () => (create
      ? this.client.wc('POST', '/products', body)
      : this.client.wc('PUT', `/products/${work.wooProductId}`, body));
    this._del += 1;
    this._trin(create ? 'Creating the product' : 'Saving the product');
    let produkt;
    try {
      produkt = await gem();
    } catch (err) {
      // SKU'en findes i forvejen paa et andet produkt: saa med vaerkets
      // nummer i appen bagpaa.
      if (err.code !== 'product_invalid_sku' || !body.sku) throw err;
      body.sku = `${body.sku}-${imageId}`;
      produkt = await gem();
    }
    if (create) this.works.setWooProductId(imageId, produkt.id);
    this.works.setWooStatus(imageId, produkt.status);
    this._del += 1;
    if (medVarianter) {
      const sku = produkt.sku || body.sku || eksisterende?.sku || vaerkSku(work);
      this._trin(`Saving the print variants (${formater.length} format${formater.length === 1 ? '' : 's'})`);
      await this._synkVarianter(produkt.id, printVarianter(formater, sku));
      this._del += 1;
    }
    if (vaegt !== null) this.works.setVaegtSendt(imageId, vaegt !== '');
    // Kom vaegten ikke med, er aftrykket uden den, saa appen viser, at
    // shoppen mangler noget.
    this.works.setWooAftryk(imageId, this.aftryk(imageId, advarsel ? { weight: null } : {}));
    // De andre vaerker i serien faar det nye med som upsell.
    if (work.seriesId) {
      this._trin('Linking the works in the series');
      await this._serieUpsells(work.seriesId, imageId);
      this._del += 1;
    }
    // Serien saettes ikke via wc/v3 men via WP REST paa selve produktet.
    // Uden en serie i appen fjernes den fra et produkt, der findes: et
    // vaerk kan have forladt sin serie, og appen bestemmer over shoppen.
    if (termId) {
      this._trin('Setting the series');
      await this.client.wpApi('POST', `/product/${produkt.id}`, { series: [termId] });
    } else if (!create) {
      this._trin('Removing the series');
      await this.client.wpApi('POST', `/product/${produkt.id}`, { series: [] });
    }
    this._del = this._dele;
    this._trin('Done');
    return { productId: produkt.id, status: produkt.status, link: produkt.permalink ?? null, created: create, advarsel, udenPris: work.category === SKULPTUR && !work.price };
  }

  // Varianterne i shoppen, saa de svarer til prislisten: de manglende
  // oprettes, de der findes (samme SKU) faar pris og felter, og resten
  // slettes (fx Framed paper fra den gamle CSV). Alt i hold paa 100.
  // En variant med status private er slaaet fra med vilje (fx 120 x 120,
  // der udgik med prisliste 3.2) og roeres ikke: gamle ordrer peger paa den.
  async _synkVarianter(productId, varianter) {
    const findes = (await this._varianter(productId)).filter((v) => v.status !== 'private');
    const efterSku = new Map(findes.filter((v) => v.sku).map((v) => [v.sku, v]));
    // En variant med forkert eller ingen SKU findes paa sine attributter, saa
    // den rettes i stedet for at blive slettet og oprettet paa ny.
    const efterAttr = new Map();
    for (const v of findes) {
      const k = variantNoegle(shopVariantFelter(v));
      if (!efterAttr.has(k)) efterAttr.set(k, v);
    }
    const felter = (v) => ({
      sku: v.sku,
      regular_price: String(v.pris),
      manage_stock: false,
      stock_status: 'instock',
      attributes: [
        { name: 'Format', option: v.format },
        { name: 'Material', option: v.materiale },
        { name: 'Frame', option: v.ramme },
        { name: 'Size', option: v.stoerrelse },
      ],
      meta_data: [
        { key: 'prodigi_sku', value: v.prodigi },
        { key: 'prodigi_options', value: JSON.stringify(v.prodigiValg) },
        // Tom liste: kan saelges overalt. hide_in_countries fra prisliste 3.0
        // toemmes, saa sitet og shoppen kun skal kende ship_only_to.
        { key: 'ship_only_to', value: v.kunTilLande.join(',') },
        { key: 'hide_in_countries', value: '' },
      ],
    });
    const create = [];
    const update = [];
    const beholdt = new Set();
    for (const v of varianter) {
      let gammel = efterSku.get(v.sku);
      if (gammel && beholdt.has(gammel.id)) gammel = null;
      if (!gammel) {
        const kandidat = efterAttr.get(variantNoegle(v));
        if (kandidat && !beholdt.has(kandidat.id) && !varianter.some((x) => x.sku === kandidat.sku)) gammel = kandidat;
      }
      if (gammel) {
        beholdt.add(gammel.id);
        update.push({ id: gammel.id, ...felter(v) });
      } else {
        create.push(felter(v));
      }
    }
    const del = findes.filter((v) => !beholdt.has(v.id)).map((v) => v.id);
    this.status(`Updating the print variants (${varianter.length})`);
    const ops = [
      ...del.map((id) => ['delete', id]),
      ...update.map((x) => ['update', x]),
      ...create.map((x) => ['create', x]),
    ];
    for (let i = 0; i < ops.length; i += 100) {
      const hold = { create: [], update: [], delete: [] };
      for (const [art, x] of ops.slice(i, i + 100)) hold[art].push(x);
      await this.client.wc('POST', `/products/${productId}/variations/batch`, hold);
    }
    return { oprettet: create.length, opdateret: update.length, slettet: del.length };
  }

  // Update shop texts: handelsbetingelserne og privatlivspolitikken som sider
  // i WordPress, teksten over koebsknappen og teksten i ordremailen, fra
  // shoptekster.mjs. Siderne findes paa deres adresse (WordPress' egen kladde
  // til privacy-policy genbruges) og udgives. Koeb som gaest slaas til og
  // oprettelse af konto i kassen fra. En indstilling shoppen ikke kender,
  // stopper ikke resten; den kommer med som en advarsel.
  async opdaterTekster() {
    const advarsler = [];
    const side = async (slug, title, content) => {
      const fundne = await this.client.wpApi('GET', `/pages?slug=${slug}&status=any&context=edit`);
      const findes = Array.isArray(fundne) ? fundne[0] : null;
      const body = { title, content, status: 'publish', slug };
      return findes
        ? this.client.wpApi('POST', `/pages/${findes.id}`, body)
        : this.client.wpApi('POST', '/pages', body);
    };
    const indstilling = async (gruppe, id, value) => {
      try {
        await this.client.wc('PUT', `/settings/${gruppe}/${id}`, { value });
      } catch (err) {
        advarsler.push(`${id}: ${err.message}`);
      }
    };
    this.status('Saving the privacy policy');
    const privatliv = await side('privacy-policy', 'Privacy policy', privatlivspolitik());
    this.status('Saving the terms and conditions');
    const vilkaar = await side('terms-and-conditions', 'Terms and conditions', betingelser(privatliv.link));
    this.status('Saving the checkout and the order email');
    await indstilling('advanced', 'woocommerce_terms_page_id', String(vilkaar.id));
    await indstilling('account', 'woocommerce_checkout_privacy_policy_text', KASSE_TEKST);
    await indstilling('account', 'woocommerce_enable_guest_checkout', 'yes');
    await indstilling('account', 'woocommerce_enable_signup_and_login_from_checkout', 'no');
    await indstilling('email_customer_processing_order', 'additional_content', MAIL_TEKST);
    return { betingelser: vilkaar.link, privatliv: privatliv.link, dato: TEKST_DATO, advarsler };
  }

  // Update all prints: varianter og priser paa alle printprodukter i
  // shoppen, efter prislisten. Tekster og billeder roeres ikke.
  async opdaterAlleVarianter() {
    let antal = 0;
    for (const { imageId, productId } of this.works.medProdukt()) {
      if (await this._vaerkVarianter(imageId, productId)) antal += 1;
    }
    return { antal, version: PRISLISTE.version };
  }

  // Varianterne paa et vaerks produkt, efter prislisten. false hvis vaerket
  // ikke har printvarianter, eller produktet ikke findes i shoppen.
  async _vaerkVarianter(imageId, productId) {
    const work = this.works.get(imageId);
    const formater = (work.crops || []).map((c) => c.format);
    if (work.unique || !formater.length) return false;
    const produkt = await this._existing(productId);
    if (!produkt) return false;
    this.status(`Updating ${work.effective.title}`);
    await this.client.wc('PUT', `/products/${productId}`, {
      attributes: mergeAttributes(produkt.attributes || [], work, printVarianter(formater, 'X')),
    });
    await this._synkVarianter(productId, printVarianter(formater, produkt.sku || vaerkSku(work)));
    return true;
  }

  async _variableProdukter() {
    const ud = [];
    for (let side = 1; ; side += 1) {
      this.status(`Reading the products (page ${side})`);
      const svar = await this.client.wc('GET', `/products?type=variable&status=any&per_page=100&page=${side}`);
      const liste = Array.isArray(svar) ? svar : [];
      ud.push(...liste);
      if (liste.length < 100) break;
    }
    return ud;
  }

  async _varianter(productId) {
    const ud = [];
    for (let side = 1; ; side += 1) {
      const svar = await this.client.wc('GET', `/products/${productId}/variations?per_page=100&page=${side}`);
      const liste = Array.isArray(svar) ? svar : [];
      ud.push(...liste);
      if (liste.length < 100) break;
    }
    return ud;
  }

  // Check print variants: sammenligner hvert variabelt produkt i shoppen med
  // prislisten for vaerkets formater. Laeser kun. Formaterne er vaerkets
  // beskaeringer, naar appen kender produktet, ellers produktets egne
  // Format-vaerdier. En variant der mangler, er i overskud (ogsaa en dublet),
  // eller har forkert pris, SKU eller Prodigi-kode, kommer med i rapporten.
  async tjekPrintvarianter() {
    const kendte = new Map(this.works.medProdukt().map((x) => [x.productId, x.imageId]));
    const produkter = await this._variableProdukter();
    const label = (v) => `${String(v.format || '?').split(' ').pop()} ${v.stoerrelse || '?'} ${v.materiale || '?'}${v.ramme && v.ramme !== 'None' ? `, ${v.ramme} frame` : ''}`;
    const rapport = [];
    for (const [i, p] of produkter.entries()) {
      this.status(`Checking ${p.name} (${i + 1} of ${produkter.length})`);
      const imageId = kendte.get(p.id) ?? null;
      const work = imageId != null ? this.works.get(imageId) : null;
      // Varianter der er slaaet fra (private), taeller ikke med.
      const findes = (await this._varianter(p.id)).filter((v) => v.status !== 'private');
      const felter = findes.map((v) => ({ v, f: shopVariantFelter(v) }));
      let formater = work && !work.unique ? (work.crops || []).map((c) => c.format) : [];
      if (!formater.length) formater = [...new Set(felter.map(({ f }) => formatFraNavn(f.format)).filter(Boolean))];
      const sku = p.sku || (work ? vaerkSku(work) : null);
      const forventet = printVarianter(formater, sku || 'X');
      const efterNoegle = new Map(forventet.map((v) => [variantNoegle(v), v]));
      const set = new Set();
      const mangler = [];
      const overskud = [];
      const forkert = [];
      for (const { v, f } of felter) {
        const k = variantNoegle(f);
        const rigtig = efterNoegle.get(k);
        if (!rigtig || set.has(k)) { overskud.push(label(f)); continue; }
        set.add(k);
        const fejl = [];
        if (String(v.regular_price ?? '') !== String(rigtig.pris)) fejl.push(`price ${v.regular_price || '–'} (${rigtig.pris})`);
        if (sku && v.sku !== rigtig.sku) fejl.push(`SKU ${v.sku || '–'} (${rigtig.sku})`);
        const prodigi = (v.meta_data || []).find((m) => m.key === 'prodigi_sku')?.value;
        if (prodigi !== rigtig.prodigi) fejl.push(`Prodigi ${prodigi || '–'} (${rigtig.prodigi})`);
        if (fejl.length) forkert.push(`${label(rigtig)}: ${fejl.join(', ')}`);
      }
      for (const [k, v] of efterNoegle) if (!set.has(k)) mangler.push(label(v));
      rapport.push({
        productId: p.id, navn: p.name, kendt: work != null && !work.unique && (work.crops || []).length > 0,
        formater, varianter: findes.length, mangler, overskud, forkert,
        ok: !mangler.length && !overskud.length && !forkert.length,
      });
    }
    const afvigende = rapport.filter((r) => !r.ok);
    return {
      version: PRISLISTE.version, produkter: rapport.length, ens: rapport.length - afvigende.length,
      afvigende, kanRettes: afvigende.filter((r) => r.kendt).length,
    };
  }

  // Make all prints identical: Update all prints' synkronisering paa de
  // produkter, tjekket fandt afvigelser paa, og som appen kender. Bagefter
  // tjekkes der igen.
  async goerPrintEns(productIds) {
    const kendte = new Map(this.works.medProdukt().map((x) => [x.productId, x.imageId]));
    let rettet = 0;
    for (const pid of productIds) {
      const imageId = kendte.get(pid);
      if (imageId == null) continue;
      if (await this._vaerkVarianter(imageId, pid)) rettet += 1;
    }
    const tjek = await this.tjekPrintvarianter();
    return { rettet, tjek };
  }

  // Update print prices in shop: kun regular_price paa varianterne af alle
  // variable produkter i shoppen (ogsaa kladder og produkter appen ikke
  // kender), efter prislisten. En variant findes i listen ud fra sine fire
  // attributter; kender listen den ikke, eller har den allerede prisen,
  // roeres den ikke. Intet andet felt sendes. Et hold paa 100 pr. kald.
  async opdaterPrintpriser() {
    const pris = prisOpslag();
    const produkter = await this._variableProdukter();
    const res = {
      version: PRISLISTE.version, dato: PRISLISTE.date, produkter: produkter.length,
      aendredeProdukter: 0, aendredeVarianter: 0, rigtige: 0, ukendte: 0, slaaetFra: 0, prMateriale: {}, eksempler: [],
    };
    const matNavn = (f) => f.materiale + (f.ramme === 'None' ? '' : `, ${f.ramme} frame`);
    const tael = (navn, felt) => {
      res.prMateriale[navn] = res.prMateriale[navn] || { aendret: 0, rigtige: 0 };
      res.prMateriale[navn][felt] += 1;
    };
    for (const [i, p] of produkter.entries()) {
      this.status(`Checking ${p.name} (${i + 1} of ${produkter.length})`);
      const varianter = await this._varianter(p.id);
      const ret = [];
      const detaljer = [];
      for (const v of varianter) {
        // Slaaet fra med vilje (fx 120 x 120 efter prisliste 3.2): roeres ikke.
        if (v.status === 'private') { res.slaaetFra += 1; continue; }
        const fund = pris(shopVariantFelter(v));
        if (!fund) { res.ukendte += 1; continue; }
        const ny = String(fund.pris);
        const navn = matNavn(fund);
        if (String(v.regular_price ?? '') === ny) { res.rigtige += 1; tael(navn, 'rigtige'); continue; }
        ret.push({ id: v.id, regular_price: ny });
        tael(navn, 'aendret');
        detaljer.push({ variant: `${fund.format.split(' ').pop()} ${fund.stoerrelse} ${navn}`, foer: v.regular_price || '', efter: ny });
      }
      if (!ret.length) continue;
      this.status(`Updating ${ret.length} price${ret.length === 1 ? '' : 's'} on ${p.name}`);
      for (let j = 0; j < ret.length; j += 100) {
        await this.client.wc('POST', `/products/${p.id}/variations/batch`, { update: ret.slice(j, j + 100) });
      }
      res.aendredeProdukter += 1;
      res.aendredeVarianter += ret.length;
      if (res.eksempler.length < 3) res.eksempler.push({ produkt: p.name, productId: p.id, aendringer: detaljer });
    }
    return res;
  }

  // Turn off retired sizes: en printvariant i en stoerrelse, prislisten ikke
  // har mere (120 x 120 efter 3.2), faar status private. Den slettes ikke,
  // for gamle ordrer peger paa den, og kun status sendes. Kun varianter med
  // et kendt format, materiale og ramme, hvor listen har materialet i
  // formatet, men ikke stoerrelsen; alt andet (fx Framed paper) roeres ikke.
  async slaaUdgaaedeFra() {
    const pris = prisOpslag();
    const alle = printVarianter(Object.keys(FORMAT_NAVN_LISTE), 'X');
    const kendt = new Set(alle.map((v) => `${variantNoegle({ ...v, stoerrelse: '' })}`));
    const produkter = await this._variableProdukter();
    const res = { version: PRISLISTE.version, varianter: 0, produkter: 0, prStoerrelse: {}, allerede: 0 };
    for (const [i, p] of produkter.entries()) {
      this.status(`Checking ${p.name} (${i + 1} of ${produkter.length})`);
      const ret = [];
      for (const v of await this._varianter(p.id)) {
        const f = shopVariantFelter(v);
        if (!f.stoerrelse || !kendt.has(variantNoegle({ ...f, stoerrelse: '' })) || pris(f)) continue;
        if (v.status === 'private') { res.allerede += 1; continue; }
        ret.push({ id: v.id, status: 'private' });
        const navn = `${String(f.format).split(' ').pop()} ${f.stoerrelse}`;
        res.prStoerrelse[navn] = (res.prStoerrelse[navn] || 0) + 1;
      }
      if (!ret.length) continue;
      this.status(`Turning off ${ret.length} variant${ret.length === 1 ? '' : 's'} on ${p.name}`);
      for (let j = 0; j < ret.length; j += 100) {
        await this.client.wc('POST', `/products/${p.id}/variations/batch`, { update: ret.slice(j, j + 100) });
      }
      res.varianter += ret.length;
      res.produkter += 1;
    }
    return res;
  }

  // Seriens andre produkter linker til hele serien, undtagen sig selv.
  async _serieUpsells(seriesId, sendt) {
    const alle = this.works.serieProdukter(seriesId);
    for (const p of alle) {
      if (p.imageId === sendt) continue;
      const upsells = alle.filter((x) => x.imageId !== p.imageId).map((x) => x.productId);
      try {
        await this.client.wc('PUT', `/products/${p.productId}`, { upsell_ids: upsells });
      } catch (err) {
        // Et produkt der er slettet i Woo, springes over; det rydder
        // statusopdateringen op i.
        if (err.status !== 404) throw err;
      }
    }
  }

  // Tager produktet af sitet: det bliver en kladde igen og ikke slettet,
  // for gamle ordrer peger paa det. Vaerket gaar tilbage til 5 Product.
  async fjern(imageId) {
    const work = this.works.get(imageId);
    if (!work.wooProductId) throw new ShopError('The work is not in the shop');
    const produkt = await this.client.wc('PUT', `/products/${work.wooProductId}`, { status: 'draft' });
    this.works.setWooStatus(imageId, produkt.status);
    return { productId: produkt.id, status: produkt.status };
  }

  // Et kasseret vaerk fjernes fra shoppen: produktet og dets varianter
  // laegges i WordPress' papirkurv (kan hentes tilbage dér), og appen
  // glemmer det. Er produktet allerede vaek i shoppen, er der intet at goere.
  async slet(imageId) {
    const work = this.works.get(imageId);
    if (!work.wooProductId) return { productId: null };
    const id = work.wooProductId;
    try {
      await this.client.wc('DELETE', `/products/${id}`);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    this.works.setWooProductId(imageId, null);
    return { productId: id };
  }

  async publish(imageId) {
    const work = this.works.get(imageId);
    if (!work.wooProductId) throw new ShopError('Send the work to the shop first');
    const produkt = await this.client.wc('PUT', `/products/${work.wooProductId}`, { status: 'publish' });
    this.works.setWooStatus(imageId, produkt.status);
    return { productId: produkt.id, status: produkt.status, link: produkt.permalink ?? null };
  }

  // Henter status paa alle vaerkernes produkter fra shoppen, 100 ad gangen,
  // saa et produkt der er publiceret eller taget af paa siden, ogsaa staar
  // rigtigt i appen. Et produkt der ikke findes mere, glemmes.
  async opdaterStatus() {
    const vaerker = this.works.medProdukt();
    let aendret = 0;
    for (let i = 0; i < vaerker.length; i += 100) {
      const bid = vaerker.slice(i, i + 100);
      const svar = await this.client.wc('GET', `/products?include=${bid.map((v) => v.productId).join(',')}&per_page=100&status=any`);
      // Et uventet svar maa aldrig faa appen til at glemme produkterne.
      if (!Array.isArray(svar)) throw new ShopError('The shop did not return the products');
      const status = new Map(svar.map((p) => [p.id, p.status]));
      for (const v of bid) {
        if (!status.has(v.productId)) {
          this.works.setWooProductId(v.imageId, null);
          aendret += 1;
        } else if (status.get(v.productId) !== v.status) {
          this.works.setWooStatus(v.imageId, status.get(v.productId));
          aendret += 1;
        }
      }
    }
    return { aendret };
  }

  // Henter produkt 20 og tjekker at ACPT-felterne stadig ser ud, som vi
  // skriver dem.
  async checkFormat(id = REFERENCE_PRODUCT_ID) {
    const produkt = await this.client.wc('GET', `/products/${id}`);
    return { name: produkt.name, problems: compareFormat(produkt) };
  }
}
