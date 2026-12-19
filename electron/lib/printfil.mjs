// Fase 4: printfilen til Prodigi. Prodigi vil have RGB, og deres egne
// ICC-profiler er kun til proevetryk og maa ikke lægges i filen. Filen
// laves derfor i sRGB, 8 bit, maerket 300 DPI, i fuld opløsning: Prodigi
// skalerer selv til den størrelse der bestilles. Masteren roeres ikke.
// Den er en JPEG i hoej kvalitet: Prodigi tager hoejst 300 MB, og en PNG
// paa 120 x 120 cm ved 300 DPI blev over 500 MB.
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';

export const PRINT_DPI = 300;

// Printfilens navn har altid formatet med, ogsaa naar der kun er ét:
// "Desert 2-3.jpg". Det er det format Prodigi printer i.
export const PRINTFORMATER = { '1-1': 1, '2-3': 2 / 3, '3-2': 3 / 2, '1-2': 1 / 2, '2-1': 2 };

export function printfilNavn(base, token) {
  return `${base} ${token}.jpg`;
}

// Navnet fra foer 0.41, da printfilen var en PNG.
export function gammelPrintfilNavn(base, token) {
  return `${base} ${token}.png`;
}

// Prodigis graense for en fil, regnet lavt (1 MB = 1.000.000 bytes).
export const MAKS_BYTES = 300 * 1000 * 1000;
// Kvaliteten foerst, og de trin der proeves, hvis filen bliver for stor.
export const JPEG_KVALITETER = [95, 92, 90, 85, 80];

// Billedets maal som det vises: EXIF-retning og egen drejning med.
async function vistStoerrelse(sharp, fil, rotation = 0) {
  const meta = await sharp(fil, { failOn: 'none', limitInputPixels: false }).metadata();
  let [b, h] = [meta.width, meta.height];
  if (meta.orientation >= 5) [b, h] = [h, b];
  if (rotation === 90 || rotation === 270) [b, h] = [h, b];
  return { b, h };
}

// Hvor stor en forstoerrelse skal vaere i pixels, for at formatet kan
// printes i det stoerste maal ved 300 DPI. langsideCm er den lange side af
// det stoerste print. Det er tallet, der skrives ind i Gigapixel.
export function gigapixelMaal(token, langsideCm, dpi = PRINT_DPI) {
  const forhold = PRINTFORMATER[token];
  const cm = Number(langsideCm);
  if (!forhold || !(cm > 0)) return null;
  const lang = Math.round((cm / 2.54) * dpi);
  return forhold >= 1
    ? { bredde: lang, hoejde: Math.round(lang / forhold) }
    : { bredde: Math.round(lang * forhold), hoejde: lang };
}

// Rammer forstoerrelsen maalet? Inden for 1 % (Gigapixel runder hoejden en
// pixel eller to, og printfilen skaerer saa meget til) er den rigtig: 'ok'.
// Mindre er 'lille', stoerre er 'stor': saa bliver printfilen stoerre end
// noedvendigt (over 300 DPI ved det stoerste print). Uden maal: null.
export function forstoerrelseStatus(fil, maal, tolerance = 0.01) {
  if (!fil || !maal) return null;
  if (fil.bredde > maal.bredde * (1 + tolerance) || fil.hoejde > maal.hoejde * (1 + tolerance)) return 'stor';
  if (fil.bredde < maal.bredde * (1 - tolerance) || fil.hoejde < maal.hoejde * (1 - tolerance)) return 'lille';
  return 'ok';
}

// Billedets maal i pixels som det vises (EXIF-retning med), eller null.
export async function pixelMaal(fil) {
  try {
    const sharp = (await import('sharp')).default;
    const m = await sharp(fil, { failOn: 'none', limitInputPixels: false }).metadata();
    return m.orientation >= 5 ? { bredde: m.height, hoejde: m.width } : { bredde: m.width, hoejde: m.height };
  } catch {
    return null;
  }
}

// Antal pixels i en fil, eller 0 hvis den ikke kan laeses.
export async function pixelAreal(fil) {
  try {
    const sharp = (await import('sharp')).default;
    const m = await sharp(fil, { failOn: 'none', limitInputPixels: false }).metadata();
    return (m.width || 0) * (m.height || 0);
  } catch {
    return 0;
  }
}

// Skriver en JPEG til Prodigi: 8 bit sRGB med sRGB-profilen i filen,
// kvalitet 95 med fuld farveoploesning (4:4:4) og dpi skrevet i filen.
// Er filen over maksBytes, saenkes kvaliteten et trin ad gangen; er den
// stadig over, er kvalitet null, og filen staar med den laveste. Bruges af
// printfilerne og af canvas-filerne til en ordre.
export async function skrivPrintJpeg(pipe, fil, { dpi = PRINT_DPI, maksBytes = MAKS_BYTES } = {}) {
  const sharp = (await import('sharp')).default;
  const pixels = await pipe.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  let kvalitet = null;
  for (const q of JPEG_KVALITETER) {
    await sharp(pixels.data, { raw: pixels.info, limitInputPixels: false })
      .withIccProfile('srgb')
      .withMetadata({ density: Math.max(1, Math.round(dpi)) })
      .jpeg({ quality: q, chromaSubsampling: '4:4:4' })
      .toFile(fil);
    if (statSync(fil).size <= maksBytes) {
      kvalitet = q;
      break;
    }
  }
  return { kvalitet, bredde: pixels.info.width, hoejde: pixels.info.height };
}

// base er filens navn uden format, og token formatet ("2-3"). Printfilen
// laves af den stoerste forstoerrelse fra Edits (fx "Desert 2-3-giga.tif"
// fra Gigapixel), og ellers af beskaeringen selv. Den er altid praecis i sit
// format: en fil der er en pixel eller to skaev (fx efter en forstoerrelse),
// skaeres til i midten; en der er mere end 1 % skaev, afvises. rotation er
// brugerens egen drejning af beskaeringen. En eksisterende printfil med samme
// navn erstattes. Returnerer { path, bytes, token, kilde, bredde, hoejde,
// kvalitet, gammel }; gammel er en PNG fra foer, som kalderen fjerner.
export async function lavPrintfil({
  kilde, mappe, base, token, forstoerrelser = [], rotation = 0, maksBytes = MAKS_BYTES, maalPx = null,
}) {
  if (!PRINTFORMATER[token]) {
    throw new Error('Only a crop in one of the five print formats (1:1, 3:2, 2:1, 2:3, 1:2) can be printed');
  }
  if (!existsSync(kilde)) throw new Error('The file is not on disk');
  const sharp = (await import('sharp')).default;
  const r = ((Number(rotation) || 0) % 360 + 360) % 360;

  // Den stoerste af beskaeringen og dens forstoerrelser.
  let valgt = { fil: kilde, rot: r, ...(await vistStoerrelse(sharp, kilde, r)) };
  for (const f of forstoerrelser) {
    if (!existsSync(f)) continue;
    try {
      const st = await vistStoerrelse(sharp, f, 0);
      if (st.b * st.h > valgt.b * valgt.h) valgt = { fil: f, rot: 0, ...st };
    } catch {
      // en fil der ikke kan laeses, bruges ikke
    }
  }
  if (!valgt.b || !valgt.h) throw new Error('Could not read the size of the file');
  // En forstoerrelse der er stoerre end maalet, bruges ikke: printfilen
  // skal have praecis den oploesning det stoerste print skal bruge.
  if (forstoerrelseStatus({ bredde: valgt.b, hoejde: valgt.h }, maalPx) === 'stor') {
    throw new Error(`${basename(valgt.fil)} is ${valgt.b} × ${valgt.h} pixels; the target is ${maalPx.bredde} × ${maalPx.hoejde}. Enlarge it again in Gigapixel to ${maalPx.bredde} px wide.`);
  }

  // Praecist i formatet.
  const [p, q] = token.split('-').map(Number);
  let udsnit = null;
  if (valgt.b * q !== valgt.h * p) {
    const k = Math.min(Math.floor(valgt.b / p), Math.floor(valgt.h / q));
    const nb = k * p;
    const nh = k * q;
    if (nb < valgt.b * 0.99 || nh < valgt.h * 0.99) {
      throw new Error(`${basename(valgt.fil)} is ${valgt.b} × ${valgt.h} pixels, which is not ${p}:${q}. Crop it again under Crop.`);
    }
    udsnit = { left: Math.floor((valgt.b - nb) / 2), top: Math.floor((valgt.h - nh) / 2), width: nb, height: nh };
  }

  mkdirSync(mappe, { recursive: true });
  const dest = join(mappe, printfilNavn(base, token));
  const tmp = `${dest}.tmp.jpg`;
  let kvalitet = null;
  try {
    let img = sharp(valgt.fil, { failOn: 'none', limitInputPixels: false }).rotate();
    if (valgt.rot) img = sharp(await img.toBuffer(), { limitInputPixels: false }).rotate(valgt.rot);
    if (udsnit) img = sharp(await img.toBuffer(), { limitInputPixels: false }).extract(udsnit);
    // Den indlejrede profil (fx Adobe RGB, ProPhoto eller en CMYK-profil)
    // bruges til at regne farverne om til sRGB, og sRGB lægges i filen.
    // Fuld farveoploesning (4:4:4), saa farvekanter ikke bliver bloede.
    ({ kvalitet } = await skrivPrintJpeg(img, tmp, { dpi: PRINT_DPI, maksBytes }));
    if (kvalitet === null) {
      throw new Error(`it is over ${Math.round(maksBytes / 1e6)} MB even at quality ${JPEG_KVALITETER[JPEG_KVALITETER.length - 1]}`);
    }
    renameSync(tmp, dest);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw new Error(`The print file could not be made: ${String(err?.message || err).trim().slice(0, 200)}`);
  }
  const gammel = join(mappe, gammelPrintfilNavn(base, token));
  return {
    path: dest,
    kvalitet,
    gammel: existsSync(gammel) ? gammel : null,
    bytes: statSync(dest).size,
    token,
    kilde: valgt.fil,
    bredde: udsnit ? udsnit.width : valgt.b,
    hoejde: udsnit ? udsnit.height : valgt.h,
  };
}
