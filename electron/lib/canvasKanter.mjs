// Canvas-kanter (docs/todo.md, Stefs spec "Canvas-kanter i Art Triage" 1.0).
//
// Paa et canvas med image wrap bruger Prodigi 4 cm af billedet paa hver
// side. I stedet udvides hver beskaering med 4 cm AI-kant (Adobe Firefly,
// Generative Expand), lavet uden for appen af Claude i Cowork eller af Stef.
// Appen laver input og job.json, ser naar den udvidede fil kommer tilbage,
// tjekker den, og laver ved Approve en canvas-master: den udvidede fil
// skaleret op, med printmasteren lagt ovenpaa som forside, pixel for pixel.
//
// Kanterne laves én gang pr. beskaering, til den mindste canvas-stoerrelse i
// formatet, hvor kanten fylder mest. Stoerre lærreder bruger en smallere del.
import {
  cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { PRISLISTE } from './prisliste.mjs';
import { PRINT_DPI, forstoerrelseStatus, skrivPrintJpeg } from './printfil.mjs';

const mtimeAf = (fil) => {
  try { return Math.floor(statSync(fil).mtimeMs); } catch { return null; }
};

export const KANT_CM = 4;
export const MARGEN_CM = 0;
export const INPUT_LANGSIDE = 2560;
export const INPUT_KVALITET = 92;
// Over denne gennemsnitlige afvigelse (0-255) er forsiden flyttet.
export const AFVIGELSE_GRAENSE = 10;
// Prodigis graense for en fil.
export const PRODIGI_MAKS_BYTES = 300 * 1000 * 1000;
// ART_TRIAGE_KANTER: en anden standardmappe (tests).
// Arbejdsmappen til Firefly ligger i biblioteket (og skannes ikke, se
// IGNORED_DIRS). ART_TRIAGE_KANTER er til testene.
export const MAPPENAVN = 'Canvas edges';
export const standardMappe = (root) => process.env.ART_TRIAGE_KANTER || (root ? join(root, MAPPENAVN) : null);
// Den gamle standard (foer 0.83.0), uden for biblioteket.
export const GAMMEL_MAPPE = join(homedir(), 'Claude', 'Projects', 'stefg.art', 'kanter');

export const STATUSSER = ['missing', 'ready', 'review', 'approved'];
// notNeeded: vaerket er ikke et fotografi. Stef har selv lavet grafiske
// vaerker med plads til ombukningen, saa de faar ingen AI-kant og taeller
// ikke med i STATUSSER.
// ask: vaerket har ingen kategori endnu, saa appen spoerger, om det er et
// fotografi. Heller ikke med i STATUSSER.
export const STATUS_NAVN = {
  missing: 'Missing', ready: 'Ready for AI', review: 'Needs review', approved: 'Approved', notNeeded: 'Not needed',
  ask: 'Is this a photograph?',
};
// Kun vaerker i denne kategori faar canvas-kanter.
export const KANT_KATEGORI = 'Photography';
// Mangler kanten hoejst saa meget ved eksport, fyldes resten ud med de
// yderste pixels: det stykke ligger paa bagsiden af blindrammen.
export const UDFYLD_MAKS_CM = 0.1;

// "3:2" -> "3x2" (filnavne og listen til Claude), "3-2" (appens egne filer).
export const formatX = (format) => String(format).replace(':', 'x');
export const formatToken = (format) => String(format).replace(':', '-');

// Et liggende format bruger listen for det staaende, vendt.
function grund(format, liste = PRISLISTE) {
  const g = liste.rotated_formats?.[format] || format;
  return { g, vendt: g !== format };
}

// Canvas-stoerrelserne i formatet fra prislisten, mindste foerst:
// [{ bredde, hoejde }] i cm, bredde foerst som formatet staar.
export function canvasStoerrelser(format, liste = PRISLISTE) {
  const { g, vendt } = grund(format, liste);
  return (liste.formats?.[g] || [])
    .filter((r) => r.canvas != null || r.canvas_framed != null)
    .map((r) => {
      const [b, h] = r.size_cm.split('x').map(Number);
      return vendt ? { bredde: h, hoejde: b } : { bredde: b, hoejde: h };
    })
    .sort((a, b) => a.bredde * a.hoejde - b.bredde * b.hoejde);
}

export function mindsteCanvasCm(format, liste = PRISLISTE) {
  return canvasStoerrelser(format, liste)[0] || null;
}

// Kantens bredde i px pr. side: kort side i px x kant-cm / korteste side i
// cm af lærredet, rundet op, saa kanten aldrig er for smal (341,33 bliver
// 342). Uden lærred (et format uden canvas) er der ingen kant.
export function kantPx(kortSidePx, stoerrelseCm, kantCm = KANT_CM) {
  if (!stoerrelseCm) return null;
  const kortCm = Math.min(stoerrelseCm.bredde, stoerrelseCm.hoejde);
  // En lille tolerance, saa et regnestykke der gaar op, ikke rundes et px op.
  return Math.ceil((kortSidePx * kantCm) / kortCm - 1e-9);
}

export function inputKant(input, format, kantCm = KANT_CM, liste = PRISLISTE) {
  return kantPx(Math.min(input.bredde, input.hoejde), mindsteCanvasCm(format, liste), kantCm);
}

export function filnavne(titel, format) {
  const s = `${titel} ${formatX(format)}`;
  return { input: `${s} input.jpg`, expanded: `${s} expanded.png`, canvasGiga: `${s} canvas-giga.png` };
}

// Kopierne af den udvidede fil til Gigapixel i vaerkets mappe, og det
// Gigapixel selv gemmer ved siden af ("Desert 3x2 canvas-giga-gigapixel-4x.png").
// Nyeste foerst.
export function kantGigaFiler(mappe, titel, format) {
  const start = `${titel} ${formatX(format)} canvas-giga`.toLowerCase();
  let navne = [];
  try { navne = readdirSync(mappe); } catch { return []; }
  return navne
    .filter((n) => n.toLowerCase().startsWith(start) && !/\.tmp$/i.test(n) && /\.(png|tiff?|jpe?g)$/i.test(n))
    .map((n) => ({ fil: join(mappe, n), mtime: mtimeAf(join(mappe, n)) }))
    .filter((x) => x.mtime != null)
    .sort((a, b) => b.mtime - a.mtime);
}

// Hvor stor den udvidede fil skal forstoerres i Gigapixel, for at forsiden
// naar 300 DPI ved det stoerste lærred i formatet. input er forsidens
// stoerrelse i den udvidede fil, kant kantens px pr. side.
export function kantGigaMaal(format, input, kant, dpi = PRINT_DPI) {
  const st = canvasStoerrelser(format);
  if (!st.length || !input?.bredde || !input?.hoejde) return null;
  const stoerst = st[st.length - 1];
  const f = Math.max(((stoerst.bredde / 2.54) * dpi) / input.bredde, ((stoerst.hoejde / 2.54) * dpi) / input.hoejde);
  return {
    bredde: Math.round((input.bredde + 2 * kant) * f), hoejde: Math.round((input.hoejde + 2 * kant) * f),
    gange: Math.round(f * 10) / 10, cm: stoerst,
  };
}

export function canvasMasterNavn(base, format) {
  return `${base} ${formatToken(format)} canvas.tif`;
}

export function eksportNavn(titel, format, st) {
  return `${titel} ${formatX(format)} ${st.bredde}x${st.hoejde}cm canvas.jpg`;
}

async function sharpMod() {
  return (await import('sharp')).default;
}

// Billedet som det vises: EXIF-retningen og Stefs egen drejning. sharp tager
// kun én drejning pr. kaede, saa den anden laves paa en mellemfil, som i
// printfil.mjs. Profil og bitdybde foelger med.
async function vist(sharp, fil, rotation = 0) {
  const r = ((Number(rotation) || 0) % 360 + 360) % 360;
  const s = sharp(fil, { failOn: 'none', limitInputPixels: false }).rotate();
  if (!r) return s;
  const m = await sharp(fil, { failOn: 'none', limitInputPixels: false }).metadata();
  let mellem = s.keepIccProfile();
  if (m.depth === 'ushort') mellem = mellem.toColourspace('rgb16');
  const buf = await mellem.tiff({ compression: 'lzw' }).toBuffer();
  return sharp(buf, { limitInputPixels: false }).rotate(r);
}

// Beskaeringen som input: lang side 2560 px, sRGB, JPEG 92. rotation er
// Stefs egen drejning af beskaeringen. Returnerer { bredde, hoejde }.
export async function lavInput({ kilde, rotation = 0, ud }) {
  const sharp = await sharpMod();
  const tmp = `${ud}.tmp`;
  const info = await (await vist(sharp, kilde, rotation))
    .resize(INPUT_LANGSIDE, INPUT_LANGSIDE, { fit: 'inside', withoutEnlargement: false })
    .toColourspace('srgb')
    .jpeg({ quality: INPUT_KVALITET, chromaSubsampling: '4:4:4' })
    .toFile(tmp);
  renameSync(tmp, ud);
  return { bredde: info.width, hoejde: info.height };
}

// Den udvidede fil fra Firefly: har den den forventede stoerrelse (input
// plus to kanter)? Med samme forhold skaleres den; ellers er den forkert.
// Bagefter sammenlignes forsiden med input: gennemsnitlig afvigelse pr.
// kanal (0-255). Returnerer { fejl } eller { skaleret, afvigelse, flyttet }.
export async function tjekExpanded({ fil, input, inputFil, kant }) {
  const sharp = await sharpMod();
  const B = input.bredde + 2 * kant;
  const H = input.hoejde + 2 * kant;
  const m = await sharp(fil, { failOn: 'none' }).metadata();
  let [b, h] = [m.width, m.height];
  if (m.orientation >= 5) [b, h] = [h, b];
  if (!b || !h) return { fejl: 'The expanded file could not be read' };
  const skaleret = b !== B || h !== H;
  if (skaleret && Math.abs(b / h - B / H) / (B / H) > 0.005) {
    return { fejl: `The expanded file is ${b} × ${h} px; it should be ${B} × ${H} px (the input plus ${kant} px on each side)` };
  }
  const front = await sharp(fil, { failOn: 'none' }).rotate().resize(B, H, { fit: 'fill' })
    .extract({ left: kant, top: kant, width: input.bredde, height: input.hoejde })
    .toColourspace('srgb').removeAlpha().raw().toBuffer();
  const ind = await sharp(inputFil).toColourspace('srgb').removeAlpha().raw().toBuffer();
  let sum = 0;
  const n = Math.min(front.length, ind.length);
  for (let i = 0; i < n; i++) sum += Math.abs(front[i] - ind[i]);
  const afvigelse = Math.round((sum / Math.max(1, n)) * 10) / 10;
  return { skaleret, afvigelse, flyttet: afvigelse > AFVIGELSE_GRAENSE, bredde: b, hoejde: h };
}

// Forhaandsvisningen: hele den udvidede fil i lille udgave (JPEG som data-URL)
// og hvor forsiden er, i procent.
export async function forhaandsvisning({ fil, input, kant, langside = 1400 }) {
  const sharp = await sharpMod();
  const B = input.bredde + 2 * kant;
  const H = input.hoejde + 2 * kant;
  const buf = await sharp(fil, { failOn: 'none' }).rotate().resize(B, H, { fit: 'fill' })
    .resize(langside, langside, { fit: 'inside' }).toColourspace('srgb').jpeg({ quality: 85 }).toBuffer();
  return {
    url: `data:image/jpeg;base64,${buf.toString('base64')}`,
    front: { x: (kant / B) * 100, y: (kant / H) * 100 },
    forhold: B / H,
  };
}

// Printmasteren: den stoerste af beskaeringen og dens forstoerrelser
// (-giga), som printfilen. rotation gaelder kun beskaeringen.
export async function vaelgPrintmaster(kandidater) {
  const sharp = await sharpMod();
  let valgt = null;
  for (const k of kandidater) {
    if (!k?.fil || !existsSync(k.fil)) continue;
    try {
      const m = await sharp(k.fil, { failOn: 'none', limitInputPixels: false }).metadata();
      let [b, h] = [m.width, m.height];
      if (m.orientation >= 5) [b, h] = [h, b];
      const r = ((Number(k.rotation) || 0) % 360 + 360) % 360;
      if (r === 90 || r === 270) [b, h] = [h, b];
      if (!valgt || b * h > valgt.bredde * valgt.hoejde) valgt = { ...k, rotation: r, bredde: b, hoejde: h };
    } catch {
      // en fil der ikke kan laeses, bruges ikke
    }
  }
  return valgt;
}

// Canvas-masteren: den udvidede fil skaleret op, saa forsiden faar
// printmasterens fulde oploesning, i printmasterens farverum og bitdybde,
// og printmasteren lagt ovenpaa som forside, uden farvekonvertering.
// Returnerer { bredde, hoejde, kantX, kantY, bit16 }.
export async function lavCanvasMaster({ expanded, input, kant, printmaster, ud }) {
  const sharp = await sharpMod();
  const meta = await sharp(printmaster.fil, { failOn: 'none', limitInputPixels: false }).metadata();
  const bit16 = meta.depth === 'ushort';
  const { bredde: W, hoejde: H } = printmaster;
  const kantX = Math.round((kant * W) / input.bredde);
  const kantY = Math.round((kant * H) / input.hoejde);
  const CW = W + 2 * kantX;
  const CH = H + 2 * kantY;
  // Profilen som fil, saa kanterne kan konverteres til printmasterens rum.
  let icc = null;
  if (meta.icc) {
    icc = join(tmpdir(), `art-triage-canvas-${process.pid}-${Date.now()}.icc`);
    writeFileSync(icc, meta.icc);
  }
  const tmp = `${ud}.tmp`;
  try {
    let kanter = sharp(expanded, { failOn: 'none', limitInputPixels: false }).rotate()
      .resize(CW, CH, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha();
    if (bit16) kanter = kanter.toColourspace('rgb16');
    if (icc) kanter = kanter.withIccProfile(icc);
    const kantBuf = await kanter.tiff({ compression: 'lzw' }).toBuffer();
    // Printmasteren som den vises (EXIF og Stefs drejning), uroert.
    const forside = await (await vist(sharp, printmaster.fil, printmaster.rotation)).removeAlpha().keepIccProfile()
      .toColourspace(bit16 ? 'rgb16' : 'srgb').tiff({ compression: 'lzw' }).toBuffer();
    let ud2 = sharp(kantBuf, { limitInputPixels: false })
      .composite([{ input: forside, left: kantX, top: kantY }])
      .removeAlpha()
      .keepIccProfile();
    if (bit16) ud2 = ud2.toColourspace('rgb16');
    await ud2.tiff({ compression: 'lzw' }).toFile(tmp);
    renameSync(tmp, ud);
  } finally {
    if (icc) rmSync(icc, { force: true });
    rmSync(tmp, { force: true });
  }
  return { bredde: CW, hoejde: CH, kantX, kantY, bit16 };
}

// Skalering til en stoerrelse: masteren er lavet til den stoerste
// stoerrelse, saa en mindre stoerrelse skaleres ned til dpi (som
// printfilerne). Der skaleres aldrig op; er masteren for lille, siger
// lavOpl det.
function skala(pxPrCm, dpi) {
  const maal = dpi / 2.54;
  const f = Math.min(1, maal / pxPrCm);
  return { f, dpi: pxPrCm * f * 2.54, lavOpl: pxPrCm < maal - 1e-6 };
}

// Canvas-filen til en ordre er en JPEG som printfilerne (printfil.mjs).
// Over Prodigis graense selv ved den laveste kvalitet: filen staar, og
// forStor siger det.
const jpegUd = async (pipe, dpi, tmp) => {
  const res = await skrivPrintJpeg(pipe, tmp, { dpi, maksBytes: PRODIGI_MAKS_BYTES });
  return { width: res.bredde, height: res.hoejde, kvalitet: res.kvalitet };
};

// Canvas-filen til en ordre: forsiden plus kant og margen pr. side ved den
// valgte stoerrelse, skaaret ud af canvas-masteren og skaleret ned til
// dpi. Kanten i px er forsidens korte side x kant-cm / stoerrelsens korte
// side i cm. Filen er en 8-bit sRGB JPEG, maerket med oploesningen.
export async function eksporterCanvas({
  master, kantX, kantY, stoerrelse, kantCm = KANT_CM, margenCm = MARGEN_CM, ud, dpi = PRINT_DPI,
}) {
  const sharp = await sharpMod();
  const m = await sharp(master, { limitInputPixels: false }).metadata();
  const W = m.width - 2 * kantX;
  const H = m.height - 2 * kantY;
  const kortCm = Math.min(stoerrelse.bredde, stoerrelse.hoejde);
  const pxPrCm = Math.min(W, H) / kortCm;
  const e = Math.round(pxPrCm * (kantCm + margenCm));
  // Mangler kanten hoejst 1 mm (afrunding), tages hele kanten, og resten
  // fyldes ud ved at gentage de yderste pixels.
  const tagX = Math.min(e, kantX);
  const tagY = Math.min(e, kantY);
  const udfyldX = e - tagX;
  const udfyldY = e - tagY;
  if (Math.max(udfyldX, udfyldY) > pxPrCm * UDFYLD_MAKS_CM + 1e-9) {
    throw new Error(`The edges are too narrow for ${stoerrelse.bredde} × ${stoerrelse.hoejde} cm`);
  }
  const sk = skala(pxPrCm, dpi);
  // Udfyldningen er i den nedskalerede maalestok, saa hele filen er
  // (stoerrelse + 2 x kant) ved dpi.
  const ex = { x: Math.round(udfyldX * sk.f), y: Math.round(udfyldY * sk.f) };
  const regW = W + 2 * tagX;
  const regH = H + 2 * tagY;
  const helW = Math.round((W + 2 * e) * sk.f);
  const helH = Math.round((H + 2 * e) * sk.f);
  mkdirSync(join(ud, '..'), { recursive: true });
  const tmp = `${ud}.tmp`;
  try {
    let pipe = sharp(master, { limitInputPixels: false })
      .extract({ left: kantX - tagX, top: kantY - tagY, width: regW, height: regH });
    if (sk.f < 1) pipe = pipe.resize(helW - 2 * ex.x, helH - 2 * ex.y, { fit: 'fill', kernel: 'lanczos3' });
    if (ex.x || ex.y) pipe = pipe.extend({ left: ex.x, right: ex.x, top: ex.y, bottom: ex.y, extendWith: 'copy' });
    const info = await jpegUd(pipe, sk.dpi, tmp);
    renameSync(tmp, ud);
    const bytes = statSync(ud).size;
    return {
      bredde: info.width, hoejde: info.height, kant: e, udfyldt: Math.max(udfyldX, udfyldY),
      dpi: Math.round(sk.dpi), lavOpl: sk.lavOpl, cm: { ...stoerrelse }, kantCm: kantCm + margenCm,
      bytes, forStor: bytes > PRODIGI_MAKS_BYTES, kvalitet: info.kvalitet,
    };
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Eksport uden ekstra kant (vaerker der ikke er fotografier): printmasteren
// ved stoerrelsen, skaleret ned til dpi, 8-bit sRGB JPEG. Prodigis image
// wrap bruger de yderste 4 cm som side.
export async function eksporterUdenKant({ printmaster, stoerrelse, ud, dpi = PRINT_DPI }) {
  const sharp = await sharpMod();
  const { bredde: W, hoejde: H } = printmaster;
  const pxPrCm = Math.min(W, H) / Math.min(stoerrelse.bredde, stoerrelse.hoejde);
  const sk = skala(pxPrCm, dpi);
  mkdirSync(join(ud, '..'), { recursive: true });
  const tmp = `${ud}.tmp`;
  try {
    let pipe = (await vist(sharp, printmaster.fil, printmaster.rotation)).removeAlpha();
    if (sk.f < 1) pipe = pipe.resize(Math.round(W * sk.f), Math.round(H * sk.f), { fit: 'fill', kernel: 'lanczos3' });
    const info = await jpegUd(pipe, sk.dpi, tmp);
    renameSync(tmp, ud);
    const bytes = statSync(ud).size;
    return {
      bredde: info.width, hoejde: info.height, kant: 0, udfyldt: 0, dpi: Math.round(sk.dpi), lavOpl: sk.lavOpl,
      cm: { ...stoerrelse }, kantCm: 0, bytes, forStor: bytes > PRODIGI_MAKS_BYTES, kvalitet: info.kvalitet,
    };
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Flytter en fil til <mappe>/rejected/ med tidspunktet i navnet, saa
// intet overskrives.
export function tilRejected(fil, mappe) {
  if (!existsSync(fil)) return null;
  const dir = join(mappe, 'rejected');
  mkdirSync(dir, { recursive: true });
  const navn = fil.split(/[\\/]/).pop();
  const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const punkt = navn.lastIndexOf('.');
  const navnMed = (n) => {
    const tal = n ? ` ${n}` : '';
    return join(dir, punkt > 0 ? `${navn.slice(0, punkt)} ${stempel}${tal}${navn.slice(punkt)}` : `${navn} ${stempel}${tal}`);
  };
  let n = 0;
  while (existsSync(navnMed(n))) n += 1;
  const ud = navnMed(n);
  renameSync(fil, ud);
  return ud;
}


// En Gigapixel-fil skal have ligget stille saa laenge, foer den bruges.
export const STILLE_MS = 3000;

// Holder styr paa kanterne for alle printbeskaeringer i biblioteket.
// catalog og works er appens; indstillinger er { mappe, kantCm, margenCm }.
export class CanvasKanter {
  constructor({ catalog, works, indstillinger = {} }) {
    this.catalog = catalog;
    this.works = works;
    this.saet(indstillinger);
  }

  saet({ mappe, kantCm, margenCm } = {}) {
    this.mappe = mappe || standardMappe(this.catalog?.root) || GAMMEL_MAPPE;
    this.egenMappe = Boolean(mappe);
    this.kantCm = Number(kantCm) > 0 ? Number(kantCm) : KANT_CM;
    this.margenCm = Number(margenCm) >= 0 ? Number(margenCm) : MARGEN_CM;
  }

  _row(imageId, format) {
    return this.catalog.db.get('SELECT * FROM canvas_kanter WHERE image_id=? AND format=?', imageId, format) || null;
  }

  _gem(imageId, format, felter) {
    const r = this._row(imageId, format);
    const nu = { ...(r || {}), ...felter, image_id: imageId, format, updated_at: Date.now() };
    this.catalog.db.run(
      `INSERT INTO canvas_kanter(image_id, format, status, kant_px, input_b, input_h, crop_mtime, tjek_mtime,
         afvigelse, fejl, skaleret, master_kant_x, master_kant_y, master_kilde_mtime, master_kilde, kant_kilde,
         kant_kilde_mtime, kant_forstoerret, kant_dpi, front_dpi, kant_bredde, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(image_id, format) DO UPDATE SET status=excluded.status, kant_px=excluded.kant_px,
         input_b=excluded.input_b, input_h=excluded.input_h, crop_mtime=excluded.crop_mtime,
         tjek_mtime=excluded.tjek_mtime, afvigelse=excluded.afvigelse, fejl=excluded.fejl,
         skaleret=excluded.skaleret, master_kant_x=excluded.master_kant_x, master_kant_y=excluded.master_kant_y,
         master_kilde_mtime=excluded.master_kilde_mtime, master_kilde=excluded.master_kilde,
         kant_kilde=excluded.kant_kilde, kant_kilde_mtime=excluded.kant_kilde_mtime,
         kant_forstoerret=excluded.kant_forstoerret, kant_dpi=excluded.kant_dpi, front_dpi=excluded.front_dpi,
         kant_bredde=excluded.kant_bredde, updated_at=excluded.updated_at`,
      imageId, format, nu.status ?? null, nu.kant_px ?? null, nu.input_b ?? null, nu.input_h ?? null,
      nu.crop_mtime ?? null, nu.tjek_mtime ?? null, nu.afvigelse ?? null, nu.fejl ?? null, nu.skaleret ? 1 : 0,
      nu.master_kant_x ?? null, nu.master_kant_y ?? null, nu.master_kilde_mtime ?? null, nu.master_kilde ?? null,
      nu.kant_kilde ?? null, nu.kant_kilde_mtime ?? null, nu.kant_forstoerret ? 1 : 0, nu.kant_dpi ?? null,
      nu.front_dpi ?? null, nu.kant_bredde ?? null, nu.updated_at
    );
  }

  // Alle printbeskaeringer: vaerker med prints, formater med lærred, ikke
  // slaaet fra, og kun filer i Masters.
  beskaeringer(kunImageId = null) {
    const ud = [];
    const ids = kunImageId != null ? [kunImageId] : this.catalog.db.all(
      `SELECT DISTINCT v.image_id AS id FROM versions v JOIN images i ON i.id=v.image_id
       JOIN files f ON f.id=COALESCE(v.file_id, i.master_file_id)
       WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'`
    ).map((r) => r.id);
    for (const imageId of ids) {
      let work;
      try { work = this.works.get(imageId); } catch { continue; }
      if (!work?.prints) continue;
      const fra = new Set(this.works.formaterFra(imageId));
      for (const { format, versionId } of work.crops || []) {
        if (fra.has(format) || !mindsteCanvasCm(format)) continue;
        const v = this.catalog.getVersion(versionId);
        const f = v ? this.catalog.getFile(v.effective_file_id ?? v.file_id) : null;
        if (!f?.present) continue;
        const d = this.catalog._printDele(f.rel_path);
        if (!d?.token) continue;
        const titel = work.effective?.title || d.base;
        const mappe = join(this.mappe, titel);
        const navne = filnavne(titel, format);
        ud.push({
          imageId, titel, format, versionId, base: d.base, vaerkMappe: d.work,
          foto: work.category === KANT_KATEGORI,
          spoerg: !String(work.category || '').trim(),
          crop: this.catalog.abs(f.rel_path), cropMtime: f.mtime, rotation: f.rotation || 0, fileId: f.id,
          // En forstoerrelse der er stoerre end maalet, bruges ikke.
          gigaer: d.forstoerrelser
            .filter((g) => this.catalog.gigaStatus?.(g) !== 'stor')
            .map((g) => this.catalog.abs(g.rel_path)),
          mappe, input: join(mappe, navne.input), expanded: join(mappe, navne.expanded),
          printFiles: join(this.catalog.root, 'Approved', d.work, 'Print files'),
          canvasMaster: join(this.catalog.root, 'Approved', d.work, 'Print files', canvasMasterNavn(d.base, format)),
        });
      }
    }
    return ud;
  }

  // Status for én beskaering ud fra filerne og det gemte.
  _status(b) {
    if (!b.foto) {
      return {
        imageId: b.imageId, titel: b.titel, format: b.format, versionId: b.versionId, status: b.spoerg ? 'ask' : 'notNeeded',
        thumb: { fileId: b.fileId, mtime: b.cropMtime, rotation: b.rotation },
        navn: `${b.titel} ${formatX(b.format)}`, fejl: null, afvigelse: null, flyttet: false, kant: null, input: null,
        mindste: mindsteCanvasCm(b.format), stoerrelser: canvasStoerrelser(b.format), canvasMaster: null,
      };
    }
    const r = this._row(b.imageId, b.format);
    const harInput = existsSync(b.input) && r?.input_b && (r.crop_mtime ?? 0) >= b.cropMtime;
    let status = 'missing';
    if (harInput) {
      const exp = mtimeAf(b.expanded);
      if (exp == null) status = 'ready';
      else if (r.status === 'approved') status = 'approved';
      else if (r.tjek_mtime === exp && !r.fejl) status = 'review';
      else status = 'ready';
    }
    return {
      imageId: b.imageId, titel: b.titel, vaerk: b.vaerkMappe, format: b.format, versionId: b.versionId, status,
      thumb: { fileId: b.fileId, mtime: b.cropMtime, rotation: b.rotation },
      navn: `${b.titel} ${formatX(b.format)}`,
      fejl: status === 'ready' && existsSync(b.expanded) && r?.tjek_mtime === mtimeAf(b.expanded) ? r?.fejl ?? null : null,
      afvigelse: r?.afvigelse ?? null,
      flyttet: r?.afvigelse != null && r.afvigelse > AFVIGELSE_GRAENSE,
      kant: r?.kant_px ?? null,
      input: r?.input_b ? { bredde: r.input_b, hoejde: r.input_h } : null,
      mindste: mindsteCanvasCm(b.format),
      stoerrelser: canvasStoerrelser(b.format),
      canvasMaster: status === 'approved' && existsSync(b.canvasMaster) ? b.canvasMaster : null,
      gigapixel: status === 'approved' ? this._gigaInfo(b, r) : null,
    };
  }

  // Kanterne gennem Gigapixel: er de forstoerret, hvad er canvas-masteren
  // lavet af, og hvor stor skal forstoerrelsen vaere. Laeser ingen billeder.
  _gigaInfo(b, r) {
    const filer = kantGigaFiler(b.mappe, b.titel, b.format);
    const navn = (fil) => (fil ? String(fil).split(/[\\/]/).pop() : null);
    // En Gigapixel-fil der er stoerre end maalet (bredden kendes, naar
    // opdaterMastre har kigget paa den).
    // Kun den nyeste taeller: er der gemt en rigtig efter den, er den brugt.
    const nyeste = filer[0] ? { ...filer[0], bredde: this.breddeCache?.get(`${filer[0].fil}|${filer[0].mtime}`) } : null;
    const forStor = nyeste && this._kantStatus(b, r, nyeste.bredde) === 'stor' ? nyeste : null;
    const forstoerret = Boolean(r?.kant_forstoerret);
    return {
      status: forStor ? 'stor' : forstoerret ? this._kantStatus(b, r, r?.kant_bredde) : null,
      forStor: forStor ? { navn: navn(forStor.fil), bredde: forStor.bredde } : null,
      forstoerret,
      sendt: filer.length > 0,
      kantKilde: navn(r?.kant_kilde),
      kantBredde: r?.kant_bredde ?? null,
      frontKilde: navn(r?.master_kilde),
      kantDpi: r?.kant_dpi ?? null,
      frontDpi: r?.front_dpi ?? null,
      maal: r?.input_b ? kantGigaMaal(b.format, { bredde: r.input_b, hoejde: r.input_h }, r.kant_px) : null,
    };
  }

  oversigt() {
    const liste = this.beskaeringer().map((b) => this._status(b));
    const antal = Object.fromEntries([...STATUSSER, 'ask'].map((s) => [s, 0]));
    for (const x of liste) if (x.status in antal) antal[x.status] += 1;
    return { mappe: this.mappe, kantCm: this.kantCm, margenCm: this.margenCm, antal, liste };
  }

  // Status for hver beskaering paa et vaerk (Canvas file i Product og Shop).
  vaerk(imageId) {
    return this.beskaeringer(imageId).map((b) => this._status(b));
  }

  // Hvorfor et vaerks beskaeringer ikke faar kanter (eller ikke alle): én
  // linje pr. grund, til panelet og loggen. Tom liste: alle er med.
  hvorfor(imageId) {
    let work;
    try { work = this.works.get(imageId); } catch { return ['The work is not in the library']; }
    if (!work?.prints) return ['The work is sold as an original, not as prints'];
    const crops = work.crops || [];
    if (!crops.length) return ['The work has no crops yet (3 Crop)'];
    const fra = new Set(this.works.formaterFra(imageId));
    const ud = [];
    for (const { format, versionId } of crops) {
      if (fra.has(format)) { ud.push(`${format} is turned off in Crop`); continue; }
      if (!mindsteCanvasCm(format)) { ud.push(`${format} has no canvas size in the price list`); continue; }
      const v = this.catalog.getVersion(versionId);
      const f = v ? this.catalog.getFile(v.effective_file_id ?? v.file_id) : null;
      if (!f?.present) { ud.push(`The ${format} crop file is missing`); continue; }
      const d = this.catalog._printDele(f.rel_path);
      if (!d?.token) ud.push(`The ${format} crop is not in Masters yet (Print makes it)`);
    }
    if (!String(work.category || '').trim()) ud.push('The work has no category yet: is it a photograph?');
    else if (work.category !== KANT_KATEGORI) ud.push(`The work is ${work.category}, not Photography, so it needs no edges`);
    return ud;
  }

  // Formaterne paa et vaerk, hvis kanter ikke er godkendt.
  mangler(imageId) {
    return this.beskaeringer(imageId).filter((b) => b.foto)
      .map((b) => this._status(b)).filter((s) => s.status !== 'approved').map((s) => s.format);
  }

  _find(imageId, format) {
    const b = this.beskaeringer(imageId).find((x) => x.format === format);
    if (!b) throw new Error('This crop has no canvas edges (no print, no canvas in the format, or turned off)');
    return b;
  }

  // job.json for et vaerk: det Claude i Cowork laeser.
  _skrivJob(titel, alle) {
    const mine = alle.filter((b) => b.titel === titel && b.foto);
    if (!mine.length) return;
    const job = {
      title: titel,
      edge_cm: this.kantCm,
      crops: mine.map((b) => {
        const s = this._status(b);
        const navne = filnavne(b.titel, b.format);
        return {
          format: b.format,
          input: navne.input,
          expanded: navne.expanded,
          input_px: s.input ? { width: s.input.bredde, height: s.input.hoejde } : null,
          edge_px: s.kant,
          expanded_px: s.input ? { width: s.input.bredde + 2 * s.kant, height: s.input.hoejde + 2 * s.kant } : null,
          smallest_canvas_cm: s.mindste ? { width: s.mindste.bredde, height: s.mindste.hoejde } : null,
          status: STATUS_NAVN[s.status],
        };
      }),
    };
    mkdirSync(mine[0].mappe, { recursive: true });
    writeFileSync(join(mine[0].mappe, 'job.json'), `${JSON.stringify(job, null, 2)}\n`);
  }

  // Laver de input der mangler eller er foraeldede (beskaeret om). En
  // gammel udvidet fil og canvas-master flyttes til rejected/. Returnerer
  // antallet der blev lavet.
  async forbered({ kunImageId = null } = {}) {
    const alle = this.beskaeringer();
    let lavet = 0;
    const roerte = new Set();
    for (const b of alle) {
      if (!b.foto || (kunImageId != null && b.imageId !== kunImageId)) continue;
      const r = this._row(b.imageId, b.format);
      const foraeldet = r?.crop_mtime != null && r.crop_mtime < b.cropMtime;
      if (existsSync(b.input) && r?.input_b && !foraeldet) {
        if (!existsSync(join(b.mappe, 'job.json'))) roerte.add(b.titel);
        continue;
      }
      mkdirSync(b.mappe, { recursive: true });
      if (foraeldet) {
        tilRejected(b.expanded, b.mappe);
        tilRejected(b.canvasMaster, b.mappe);
        for (const x of kantGigaFiler(b.mappe, b.titel, b.format)) tilRejected(x.fil, b.mappe);
      }
      const input = await lavInput({ kilde: b.crop, rotation: b.rotation, ud: b.input });
      this._gem(b.imageId, b.format, {
        status: null, kant_px: inputKant(input, b.format, this.kantCm), input_b: input.bredde, input_h: input.hoejde,
        crop_mtime: b.cropMtime, tjek_mtime: null, afvigelse: null, fejl: null, skaleret: 0,
        master_kant_x: null, master_kant_y: null, master_kilde_mtime: null,
        master_kilde: null, kant_kilde: null, kant_kilde_mtime: null, kant_forstoerret: 0, kant_dpi: null, front_dpi: null, kant_bredde: null,
      });
      lavet += 1;
      roerte.add(b.titel);
    }
    for (const t of roerte) this._skrivJob(t, alle);
    return lavet;
  }

  // Ser efter udvidede filer, der ikke er tjekket. Returnerer antallet.
  async tjek() {
    const alle = this.beskaeringer();
    let tjekket = 0;
    const roerte = new Set();
    for (const b of alle) {
      if (!b.foto) continue;
      const r = this._row(b.imageId, b.format);
      const exp = mtimeAf(b.expanded);
      if (exp == null || !r?.input_b || !existsSync(b.input) || r.tjek_mtime === exp) continue;
      const res = await tjekExpanded({
        fil: b.expanded, input: { bredde: r.input_b, hoejde: r.input_h }, inputFil: b.input, kant: r.kant_px,
      });
      this._gem(b.imageId, b.format, {
        status: null, tjek_mtime: exp, fejl: res.fejl ?? null, afvigelse: res.afvigelse ?? null, skaleret: res.skaleret ? 1 : 0,
      });
      tjekket += 1;
      roerte.add(b.titel);
    }
    for (const t of roerte) this._skrivJob(t, alle);
    return tjekket;
  }

  // langside: 1400 i et panel, 2400 i fanen Canvas, saa kanten ses tydeligt.
  async preview(imageId, format, langside = 1400) {
    const b = this._find(imageId, format);
    const r = this._row(imageId, format);
    if (!existsSync(b.expanded) || !r?.input_b) throw new Error('There is no expanded file for this crop yet');
    const ls = Math.max(400, Math.min(2400, Math.round(Number(langside) || 1400)));
    return forhaandsvisning({ fil: b.expanded, input: { bredde: r.input_b, hoejde: r.input_h }, kant: r.kant_px, langside: ls });
  }

  async _printmaster(b) {
    const pm = await vaelgPrintmaster([
      { fil: b.crop, rotation: b.rotation },
      ...b.gigaer.map((fil) => ({ fil, rotation: 0 })),
    ]);
    if (!pm) throw new Error('The print master could not be read');
    return pm;
  }

  // Bredden af et billede, gemt pr. fil og mtime.
  async _bredde(fil, mtime) {
    this.breddeCache ??= new Map();
    const noegle = `${fil}|${mtime}`;
    if (!this.breddeCache.has(noegle)) {
      const sharp = await sharpMod();
      let m = null;
      try { m = await sharp(fil, { failOn: 'none', limitInputPixels: false }).metadata(); } catch { m = null; }
      this.breddeCache.set(noegle, m?.width ? (m.orientation >= 5 ? m.height : m.width) : null);
    }
    return this.breddeCache.get(noegle);
  }

  // Den stoerste kopi, Gigapixel har forstoerret (bredere end den udvidede
  // fil), og som har ligget stille. venter: en fil er ved at blive skrevet.
  async _bedsteKantGiga(b, r) {
    const udvidetB = (r?.input_b || 0) + 2 * (r?.kant_px || 0);
    let valgt = null;
    let venter = false;
    for (const x of kantGigaFiler(b.mappe, b.titel, b.format)) {
      if (Date.now() - x.mtime < STILLE_MS) { venter = true; continue; }
      const bredde = await this._bredde(x.fil, x.mtime);
      if (!bredde || bredde <= udvidetB * 1.05) continue;
      // Stoerre end maalet (forsiden ved 300 DPI paa det stoerste lærred):
      // bruges ikke, og linjen i Print bliver roed.
      if (this._kantStatus(b, r, bredde) === 'stor') continue;
      if (!valgt || bredde > valgt.bredde) valgt = { ...x, bredde };
    }
    return { valgt, venter };
  }

  // Rammer en kant-fil paa bredde maalet til Gigapixel? 'ok', 'lille',
  // 'stor', eller null uden maal.
  _kantStatus(b, r, bredde) {
    if (!r?.input_b || !bredde) return null;
    const maal = kantGigaMaal(b.format, { bredde: r.input_b, hoejde: r.input_h }, r.kant_px);
    if (!maal) return null;
    return forstoerrelseStatus({ bredde, hoejde: Math.round((bredde * maal.hoejde) / maal.bredde) }, maal);
  }

  // Laver canvas-masteren af printmasteren (forsiden) og kilden til
  // kanterne (den udvidede fil, eller den forstoerret i Gigapixel), og
  // gemmer hvad den er lavet af og hvor skarp den er ved det stoerste lærred.
  async _lavMaster(b, r, pm, kilde, felter = {}) {
    mkdirSync(join(b.canvasMaster, '..'), { recursive: true });
    const res = await lavCanvasMaster({
      expanded: kilde.fil, input: { bredde: r.input_b, hoejde: r.input_h }, kant: r.kant_px, printmaster: pm, ud: b.canvasMaster,
    });
    const st = canvasStoerrelser(b.format);
    const stoerst = st[st.length - 1];
    const frontDpi = stoerst ? Math.round(Math.min(pm.bredde / stoerst.bredde, pm.hoejde / stoerst.hoejde) * 2.54) : null;
    const kildeB = kilde.bredde || await this._bredde(kilde.fil, kilde.mtime);
    const kantDpi = frontDpi != null && kildeB ? Math.round(frontDpi * Math.min(1, kildeB / res.bredde)) : null;
    const forstoerret = kilde.fil !== b.expanded;
    this._gem(b.imageId, b.format, {
      ...felter,
      master_kant_x: res.kantX, master_kant_y: res.kantY, master_kilde: pm.fil, master_kilde_mtime: mtimeAf(pm.fil),
      kant_kilde: kilde.fil, kant_kilde_mtime: kilde.mtime, kant_forstoerret: forstoerret ? 1 : 0,
      kant_dpi: kantDpi, front_dpi: frontDpi, kant_bredde: kildeB || null,
    });
    return { ...res, fil: b.canvasMaster, kantDpi, frontDpi, forstoerret };
  }

  // Approve: canvas-masteren laves, og status bliver Approved. Er kanterne
  // allerede forstoerret i Gigapixel, bruges den fil.
  async godkend(imageId, format) {
    const b = this._find(imageId, format);
    const s = this._status(b);
    if (s.status !== 'review') throw new Error('Only canvas edges that need review can be approved');
    const r = this._row(imageId, format);
    const pm = await this._printmaster(b);
    const { valgt } = await this._bedsteKantGiga(b, r);
    const kilde = valgt || { fil: b.expanded, mtime: mtimeAf(b.expanded) };
    const res = await this._koer(b, () => this._lavMaster(b, r, pm, kilde, { status: 'approved' }));
    this._skrivJob(b.titel, this.beskaeringer());
    return res;
  }

  // Laver canvas-masteren om, hvor printmasteren eller kanterne er blevet
  // nye: en stoerre -giga af beskaeringen, eller kanterne forstoerret i
  // Gigapixel. Kanter godkendt foer 0.89.0 (uden master_kilde) laves kun om,
  // naar printmasteren er en anden end dengang. Returnerer
  // { lavet: [{ navn, fil, kilde }], venter }.
  // Rydder op efter beskaeringer der er vaek (fjernet i Crop, formatet slaaet
  // fra, eller vaerket er ikke laengere et fotografi): deres input, udvidede
  // fil og canvas-giga-filer flyttes til rejected/, raekken slettes, og
  // job.json skrives om (eller flyttes til rejected/, naar intet er tilbage).
  // Kun mapper for vaerker appen kender med en kategori; en mappe den ikke
  // kender (et gammelt navn, et bibliotek der ikke er tilgaengeligt) roeres ikke.
  // Returnerer [{ titel, format }] for det der blev ryddet.
  ryd() {
    if (!this.mappe || !existsSync(this.mappe)) return [];
    const alle = this.beskaeringer();
    const vaerker = new Map();
    const ids = this.catalog.db.all(
      `SELECT DISTINCT v.image_id AS id FROM versions v JOIN images i ON i.id=v.image_id
       JOIN files f ON f.id=COALESCE(v.file_id, i.master_file_id)
       WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'`
    ).map((r) => r.id);
    for (const imageId of ids) {
      let work;
      try { work = this.works.get(imageId); } catch { continue; }
      const titel = work?.effective?.title;
      if (!titel || !String(work.category || '').trim()) continue;
      if (!vaerker.has(titel)) vaerker.set(titel, imageId);
    }
    const aktive = new Set(alle.filter((b) => b.foto).map((b) => `${b.titel}|${formatX(b.format)}`));
    const ryddet = [];
    let mapper;
    try { mapper = readdirSync(this.mappe, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return []; }
    for (const d of mapper) {
      const titel = d.name;
      if (!vaerker.has(titel)) continue;
      const mappe = join(this.mappe, titel);
      let filer;
      try { filer = readdirSync(mappe); } catch { continue; }
      const praefiks = `${titel} `;
      const vaek = new Map();
      for (const navn of filer) {
        if (!navn.startsWith(praefiks)) continue;
        const m = /^(\d+x\d+) (input\.jpg|expanded\.png|canvas-giga.*\.png)$/i.exec(navn.slice(praefiks.length));
        if (!m || aktive.has(`${titel}|${m[1]}`)) continue;
        if (!vaek.has(m[1])) vaek.set(m[1], []);
        vaek.get(m[1]).push(join(mappe, navn));
      }
      if (!vaek.size) continue;
      const imageId = vaerker.get(titel);
      for (const [fx, liste] of vaek) {
        for (const fil of liste) tilRejected(fil, mappe);
        const format = fx.replace('x', ':');
        this.catalog.db.run('DELETE FROM canvas_kanter WHERE image_id=? AND format=?', imageId, format);
        ryddet.push({ titel, format });
      }
      const job = join(mappe, 'job.json');
      if (alle.some((b) => b.titel === titel && b.foto)) this._skrivJob(titel, alle);
      else tilRejected(job, mappe);
    }
    return ryddet;
  }

  // Laver canvas-masteren med en ring paa linjen i Print.
  _koer(b, fn) {
    return this.igang ? this.igang.koer(`${b.imageId}|${b.format}`, fn) : fn();
  }

  async opdaterMastre() {
    const lavet = [];
    let venter = false;
    const venterNu = new Set();
    for (const b of this.beskaeringer()) {
      if (!b.foto) continue;
      const r = this._row(b.imageId, b.format);
      if (r?.status !== 'approved' || !r.input_b || !existsSync(b.expanded)) continue;
      let pm;
      try { pm = await this._printmaster(b); } catch { continue; }
      const g = await this._bedsteKantGiga(b, r);
      venter ||= g.venter;
      // Ringen i Print, mens Gigapixel stadig gemmer.
      this.igang?.saet(`${b.imageId}|${b.format}`, g.venter ? 'venter' : null);
      if (g.venter) venterNu.add(`${b.imageId}|${b.format}`);
      const kilde = g.valgt || { fil: b.expanded, mtime: mtimeAf(b.expanded) };
      const pmMtime = mtimeAf(pm.fil);
      if (r.master_kilde == null && existsSync(b.canvasMaster) && r.master_kilde_mtime === pmMtime && kilde.fil === b.expanded) {
        // Fra foer 0.89.0 og stadig den samme: husk kun hvad den er lavet af.
        const st = canvasStoerrelser(b.format);
        const stoerst = st[st.length - 1];
        const frontDpi = stoerst ? Math.round(Math.min(pm.bredde / stoerst.bredde, pm.hoejde / stoerst.hoejde) * 2.54) : null;
        const kildeB = await this._bredde(kilde.fil, kilde.mtime);
        const W = pm.bredde + 2 * (r.master_kant_x || 0);
        this._gem(b.imageId, b.format, {
          master_kilde: pm.fil, kant_kilde: kilde.fil, kant_kilde_mtime: kilde.mtime, kant_forstoerret: 0,
          front_dpi: frontDpi, kant_dpi: frontDpi != null && kildeB ? Math.round(frontDpi * Math.min(1, kildeB / W)) : null,
          kant_bredde: kildeB || null,
        });
        continue;
      }
      const ens = existsSync(b.canvasMaster) && r.master_kilde === pm.fil && r.master_kilde_mtime === pmMtime
        && r.kant_kilde === kilde.fil && r.kant_kilde_mtime === kilde.mtime;
      if (ens) continue;
      const res = await this._koer(b, () => this._lavMaster(b, r, pm, kilde));
      lavet.push({ navn: canvasMasterNavn(b.base, b.format), fil: res.fil, kilde: kilde.fil.split(/[\\/]/).pop() });
    }
    this.igang?.rydVenter(venterNu, (n) => n.includes('|'));
    return { lavet, venter };
  }

  // Kopierer de udvidede filer til Gigapixel ind i vaerkets mappe i Canvas
  // edges ("Desert 3x2 canvas-giga.png"). En kopi der ikke er forstoerret
  // endnu, bruges igen. Returnerer [{ fil, maal }].
  async tilGigapixel(items = []) {
    const ud = [];
    for (const { imageId, format } of items) {
      const b = this._find(imageId, format);
      const r = this._row(imageId, format);
      if (r?.status !== 'approved' || !existsSync(b.expanded)) throw new Error(`Approve the canvas edges of ${b.titel} ${format} first`);
      const navne = filnavne(b.titel, format);
      const udvidetB = r.input_b + 2 * r.kant_px;
      let dest = null;
      for (const x of kantGigaFiler(b.mappe, b.titel, format)) {
        const bredde = await this._bredde(x.fil, x.mtime);
        if (bredde && bredde <= udvidetB * 1.05) { dest = x.fil; break; }
      }
      if (!dest) {
        let n = 1;
        dest = join(b.mappe, navne.canvasGiga);
        while (existsSync(dest)) {
          n += 1;
          dest = join(b.mappe, navne.canvasGiga.replace(/\.png$/, ` ${n}.png`));
        }
        cpSync(b.expanded, dest);
      }
      ud.push({ fil: dest, maal: kantGigaMaal(format, { bredde: r.input_b, hoejde: r.input_h }, r.kant_px) });
    }
    return ud;
  }

  // Reject: den udvidede fil (og en canvas-master) til rejected/, og status
  // tilbage til Ready for AI.
  afvis(imageId, format) {
    const b = this._find(imageId, format);
    if (!b.foto) throw new Error('This work is not a photograph, so it has no canvas edges');
    tilRejected(b.expanded, b.mappe);
    tilRejected(b.canvasMaster, b.mappe);
    for (const x of kantGigaFiler(b.mappe, b.titel, format)) tilRejected(x.fil, b.mappe);
    this._gem(imageId, format, {
      status: null, tjek_mtime: null, fejl: null, afvigelse: null, skaleret: 0,
      master_kant_x: null, master_kant_y: null, master_kilde_mtime: null,
      master_kilde: null, kant_kilde: null, kant_kilde_mtime: null, kant_forstoerret: 0, kant_dpi: null, front_dpi: null, kant_bredde: null,
    });
    this._skrivJob(b.titel, this.beskaeringer());
  }

  async eksporter(imageId, format, stoerrelse) {
    const b = this._find(imageId, format);
    const st = canvasStoerrelser(format).find((x) => x.bredde === stoerrelse.bredde && x.hoejde === stoerrelse.hoejde);
    if (!st) throw new Error(`${stoerrelse.bredde} × ${stoerrelse.hoejde} cm is not a canvas size in ${format}`);
    const ud = join(b.printFiles, eksportNavn(b.titel, format, st));
    // Foer 0.91.0 var eksporten en TIFF med samme navn: den meldes, saa
    // kalderen kan lægge den i papirkurven.
    const tif = ud.replace(/\.jpg$/, '.tif');
    const gammel = () => (existsSync(tif) ? tif : null);
    if (!b.foto) {
      const pm = await this._printmaster(b);
      return { ...(await eksporterUdenKant({ printmaster: pm, stoerrelse: st, ud })), fil: ud, gammel: gammel() };
    }
    const r = this._row(imageId, format);
    if (r?.status !== 'approved' || !existsSync(b.canvasMaster)) throw new Error('Approve the canvas edges first');
    const res = await eksporterCanvas({
      master: b.canvasMaster, kantX: r.master_kant_x, kantY: r.master_kant_y, stoerrelse: st,
      kantCm: this.kantCm, margenCm: this.margenCm, ud,
    });
    return { ...res, fil: ud, gammel: gammel() };
  }

  // Navnene paa dem, der venter paa Claude, én pr. linje.
  klarListe() {
    return this.oversigt().liste.filter((x) => x.status === 'ready' && !x.fejl).map((x) => x.navn);
  }

  // Flytter den gamle arbejdsmappe (fra) ind i den nuvaerende. Mapper der
  // findes begge steder, flettes fil for fil; en fil der findes begge
  // steder, bliver i den gamle. Eksporterne i <Titel>/print/ hoerer til i
  // vaerkets Print files og flyttes dertil, naar vaerket findes.
  // Returnerer { filer, eksporter, blev }.
  flytFra(fra) {
    const ud = { filer: 0, eksporter: 0, blev: 0 };
    if (!fra || !existsSync(fra) || fra === this.mappe) return ud;
    const printFiles = new Map();
    try {
      for (const b of this.beskaeringer()) printFiles.set(b.titel, b.printFiles);
    } catch { /* uden katalog: eksporterne bliver */ }
    const flyt = (src, dst) => {
      if (existsSync(dst)) return false;
      mkdirSync(join(dst, '..'), { recursive: true });
      try {
        renameSync(src, dst);
      } catch (err) {
        if (err.code !== 'EXDEV') throw err;
        cpSync(src, dst, { recursive: true, preserveTimestamps: true });
        rmSync(src, { recursive: true, force: true });
      }
      return true;
    };
    const flet = (src, dst) => {
      for (const d of readdirSync(src, { withFileTypes: true })) {
        const a = join(src, d.name);
        const b = join(dst, d.name);
        if (d.isDirectory()) {
          if (!existsSync(b)) {
            flyt(a, b);
            ud.filer += 1;
          } else {
            flet(a, b);
          }
        } else if (flyt(a, b)) {
          ud.filer += 1;
        } else {
          ud.blev += 1;
        }
      }
      try { rmdirSync(src); } catch { /* ikke tom */ }
    };
    for (const d of readdirSync(fra, { withFileTypes: true })) {
      const src = join(fra, d.name);
      if (d.isDirectory()) {
        const print = join(src, 'print');
        const pf = printFiles.get(d.name);
        if (existsSync(print) && pf) {
          for (const f of readdirSync(print)) {
            if (flyt(join(print, f), join(pf, f))) ud.eksporter += 1;
            else ud.blev += 1;
          }
          try { rmdirSync(print); } catch { /* ikke tom */ }
        }
        const dst = join(this.mappe, d.name);
        if (!existsSync(dst)) {
          if (existsSync(src)) { flyt(src, dst); ud.filer += 1; }
        } else {
          flet(src, dst);
        }
      } else if (flyt(src, join(this.mappe, d.name))) {
        ud.filer += 1;
      } else {
        ud.blev += 1;
      }
    }
    try { rmdirSync(fra); } catch { /* ikke tom */ }
    return ud;
  }

  // Til tests og fejlsoegning: job.json for et vaerk.
  laesJob(titel) {
    return JSON.parse(readFileSync(join(this.mappe, titel, 'job.json'), 'utf8'));
  }
}
