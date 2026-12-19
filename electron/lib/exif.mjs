// Optagelsesaaret fra EXIF i originalfilen. Planen siger udtrykkeligt
// optagelsesdatoen og ikke filens dato: en fil der er kopieret eller
// gemt igen faar ny dato, men billedet er stadig fra dengang.
//
// En lille laeser i stedet for en pakke, for der skal kun én ting ud:
// DateTimeOriginal. JPEG og PNG har EXIF i en blok; TIFF og de TIFF-baserede
// RAW-formater (DNG, CR2, NEF, ARW m.fl.) ER en TIFF-struktur. Resten
// (HEIC, CR3, RAF) giver null, og aaret skrives saa ind i haanden.
import { openSync, readSync, closeSync } from 'node:fs';
import { open as aabnAsync } from 'node:fs/promises';

const LAES_BYTES = 1024 * 1024;

const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_ORIENTATION = 0x0112;
const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_SUBSEC_ORIGINAL = 0x9291;

// "2023:06:14 18:02:11" -> 2023. Nuller og vrøvl giver null.
export function yearFromExifDate(text) {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(String(text || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const maxYear = new Date().getFullYear() + 1;
  if (year < 1826 || year > maxYear) return null; // fotografiets opfindelse
  return year;
}

// Finder TIFF-strukturen i bufferen, uanset om den er pakket ind i JPEG,
// PNG eller er hele filen. Returnerer { buf, start } eller null.
function findTiff(buf) {
  if (buf.length < 8) return null;
  // TIFF og TIFF-baserede RAW: II*\0 eller MM\0*
  if ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0)
    || (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0 && buf[3] === 0x2a)) {
    return { start: 0 };
  }
  // JPEG: gaa segmenterne igennem til APP1 med "Exif\0\0".
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let pos = 2;
    while (pos + 4 <= buf.length) {
      if (buf[pos] !== 0xff) return null;
      const marker = buf[pos + 1];
      if (marker === 0xda || marker === 0xd9) return null; // billeddata, ingen EXIF foer
      const len = buf.readUInt16BE(pos + 2);
      if (marker === 0xe1 && buf.toString('latin1', pos + 4, pos + 10) === 'Exif\0\0') {
        return { start: pos + 10 };
      }
      pos += 2 + len;
    }
    return null;
  }
  // PNG: chunken eXIf holder TIFF-strukturen direkte.
  if (buf.toString('latin1', 1, 4) === 'PNG') {
    let pos = 8;
    while (pos + 12 <= buf.length) {
      const len = buf.readUInt32BE(pos);
      const type = buf.toString('latin1', pos + 4, pos + 8);
      if (type === 'eXIf') return { start: pos + 8 };
      if (type === 'IDAT') return null;
      pos += 12 + len;
    }
  }
  return null;
}

// Laeser én IFD og returnerer { tag -> { type, count, valueOffset } }.
function readIfd(buf, tiffStart, offset, le) {
  const u16 = (p) => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
  const u32 = (p) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
  const out = new Map();
  let pos = tiffStart + offset;
  if (pos + 2 > buf.length) return out;
  const n = Math.min(u16(pos), 512);
  pos += 2;
  for (let i = 0; i < n; i++, pos += 12) {
    if (pos + 12 > buf.length) break;
    const tag = u16(pos);
    const type = u16(pos + 2);
    const count = u32(pos + 4);
    // Vaerdier paa op til fire bytes ligger i selve feltet.
    const size = type === 2 ? count : 0;
    const valueAt = size > 4 ? tiffStart + u32(pos + 8) : pos + 8;
    out.set(tag, { type, count, valueAt, rawLong: u32(pos + 8), short: u16(pos + 8) });
  }
  return out;
}

function ascii(buf, entry) {
  if (!entry || entry.type !== 2 || entry.valueAt + entry.count > buf.length) return null;
  return buf.toString('latin1', entry.valueAt, entry.valueAt + entry.count).replace(/\0.*$/, '');
}

// Aaret fra en buffer. Eksporteret saa det kan testes uden filer.
export function exifYearFromBuffer(buf) {
  try {
    const tiff = findTiff(buf);
    if (!tiff) return null;
    const start = tiff.start;
    const le = buf[start] === 0x49;
    const ifd0 = readIfd(buf, start, le ? buf.readUInt32LE(start + 4) : buf.readUInt32BE(start + 4), le);
    const exifPtr = ifd0.get(TAG_EXIF_IFD);
    const exif = exifPtr ? readIfd(buf, start, exifPtr.rawLong, le) : new Map();
    for (const text of [
      ascii(buf, exif.get(TAG_DATETIME_ORIGINAL)),
      ascii(buf, exif.get(TAG_DATETIME_DIGITIZED)),
      ascii(buf, ifd0.get(TAG_DATETIME)),
    ]) {
      const year = yearFromExifDate(text);
      if (year) return year;
    }
    return null;
  } catch {
    // Beskaaret eller mærkelig fil: intet aar er bedre end et forkert.
    return null;
  }
}

// Billedets retning (1 til 8) fra IFD0, eller null. En RAW-fils JPEG har
// sjaeldent selv en retning; den staar paa selve filen.
export function exifOrientationFromBuffer(buf) {
  try {
    const tiff = findTiff(buf);
    if (!tiff) return null;
    const start = tiff.start;
    const le = buf[start] === 0x49;
    const ifd0 = readIfd(buf, start, le ? buf.readUInt32LE(start + 4) : buf.readUInt32BE(start + 4), le);
    const e = ifd0.get(TAG_ORIENTATION);
    return e && e.type === 3 && e.short >= 1 && e.short <= 8 ? e.short : null;
  } catch {
    return null;
  }
}

// Canon skriver ikke altid retningen i IFD0 paa sine RAW-filer. Den staar
// i kameraets egen blok (MakerNote, tag 0x0004 "ShotInfo", felt 27
// "AutoRotate": 0 ingen, 1 90 grader med uret, 2 180, 3 270 med uret), og
// det er den macOS selv bruger. Giver EXIF-retning 1, 6, 3 eller 8, eller null.
const TAG_MAKERNOTE = 0x927c;
const TAG_CANON_SHOTINFO = 0x0004;
const SHOTINFO_AUTOROTATE = 27;
const AUTOROTATE_TIL_RETNING = [1, 6, 3, 8];

export function canonRetningFromBuffer(buf) {
  try {
    const tiff = findTiff(buf);
    if (!tiff) return null;
    const start = tiff.start;
    const le = buf[start] === 0x49;
    const u16 = (p) => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
    const u32 = (p) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
    const ifd0 = readIfd(buf, start, u32(start + 4), le);
    const exifPtr = ifd0.get(TAG_EXIF_IFD);
    if (!exifPtr) return null;
    const exif = readIfd(buf, start, exifPtr.rawLong, le);
    const note = exif.get(TAG_MAKERNOTE);
    if (!note || note.count < 8) return null;
    // MakerNote er en IFD for sig selv, med afstande regnet fra TIFF-starten.
    const noteStart = note.count > 4 ? note.rawLong : null;
    if (noteStart === null) return null;
    const canon = readIfd(buf, start, noteStart, le);
    const info = canon.get(TAG_CANON_SHOTINFO);
    if (!info || info.type !== 3 || info.count <= SHOTINFO_AUTOROTATE) return null;
    const felt = info.count * 2 > 4 ? start + info.rawLong : null;
    if (felt === null || felt + (SHOTINFO_AUTOROTATE + 1) * 2 > buf.length) return null;
    const v = u16(felt + SHOTINFO_AUTOROTATE * 2);
    return v >= 0 && v < AUTOROTATE_TIL_RETNING.length ? AUTOROTATE_TIL_RETNING[v] : null;
  } catch {
    return null;
  }
}

export function canonRetning(absPath) {
  const buf = laesHoved(absPath);
  return buf ? canonRetningFromBuffer(buf) : null;
}

function laesHoved(absPath) {
  let fd;
  try {
    fd = openSync(absPath, 'r');
    const buf = Buffer.alloc(LAES_BYTES);
    const n = readSync(fd, buf, 0, LAES_BYTES, 0);
    return buf.subarray(0, n);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Kameraet fra IFD0 (Make og Model), eller null. Et kamera eller en
// telefon skriver dem; et tegneprogram goer ikke (det skriver Software).
export function exifKameraFromBuffer(buf) {
  try {
    const tiff = findTiff(buf);
    if (!tiff) return null;
    const start = tiff.start;
    const le = buf[start] === 0x49;
    const ifd0 = readIfd(buf, start, le ? buf.readUInt32LE(start + 4) : buf.readUInt32BE(start + 4), le);
    const make = (ascii(buf, ifd0.get(TAG_MAKE)) || '').trim();
    const model = (ascii(buf, ifd0.get(TAG_MODEL)) || '').trim();
    if (!make && !model) return null;
    // "Canon" + "Canon EOS R5" skal ikke staa som "Canon Canon EOS R5".
    const navn = model.toLowerCase().startsWith(make.toLowerCase()) ? model : [make, model].filter(Boolean).join(' ');
    return { make, model, navn };
  } catch {
    return null;
  }
}

export function exifKamera(absPath) {
  const buf = laesHoved(absPath);
  return buf ? exifKameraFromBuffer(buf) : null;
}

export function exifOrientation(absPath) {
  const buf = laesHoved(absPath);
  return buf ? exifOrientationFromBuffer(buf) : null;
}

export function exifYear(absPath) {
  let fd;
  try {
    fd = openSync(absPath, 'r');
    const buf = Buffer.alloc(LAES_BYTES);
    const n = readSync(fd, buf, 0, LAES_BYTES, 0);
    const aar = exifYearFromBuffer(buf.subarray(0, n));
    if (aar) return aar;
    // En stor TIFF har ofte sine IFD'er til sidst i filen, langt efter den
    // foerste megabyte. Saa laeses de der, hvor filen siger de ligger.
    return erTiff(buf) ? tiffAarFraFil(fd) : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function erTiff(buf) {
  return buf.length >= 8 && ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0)
    || (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0 && buf[3] === 0x2a));
}

// Aaret fra en TIFF med laesninger dér, hvor IFD'erne og deres tekster
// ligger, uanset hvor stor filen er.
function tiffAarFraFil(fd) {
  const les = (pos, len) => {
    const b = Buffer.alloc(len);
    const n = readSync(fd, b, 0, len, pos);
    return b.subarray(0, n);
  };
  const hoved = les(0, 8);
  if (!erTiff(hoved)) return null;
  const le = hoved[0] === 0x49;
  const u16 = (b, p) => (le ? b.readUInt16LE(p) : b.readUInt16BE(p));
  const u32 = (b, p) => (le ? b.readUInt32LE(p) : b.readUInt32BE(p));
  const ifd = (offset) => {
    const ud = new Map();
    const nb = les(offset, 2);
    if (nb.length < 2) return ud;
    const n = Math.min(u16(nb, 0), 512);
    const poster = les(offset + 2, n * 12);
    for (let i = 0; i + 12 <= poster.length; i += 12) {
      ud.set(u16(poster, i), {
        type: u16(poster, i + 2), count: u32(poster, i + 4), vaerdi: u32(poster, i + 8), inline: poster.subarray(i + 8, i + 12),
      });
    }
    return ud;
  };
  const tekst = (e) => {
    if (!e || e.type !== 2) return null;
    const raa = e.count <= 4 ? e.inline.subarray(0, e.count) : les(e.vaerdi, Math.min(e.count, 64));
    return raa.toString('latin1').replace(/\0.*$/, '');
  };
  const ifd0 = ifd(u32(hoved, 4));
  const exifPtr = ifd0.get(TAG_EXIF_IFD);
  const exif = exifPtr ? ifd(exifPtr.vaerdi) : new Map();
  for (const t of [tekst(exif.get(TAG_DATETIME_ORIGINAL)), tekst(exif.get(TAG_DATETIME_DIGITIZED)), tekst(ifd0.get(TAG_DATETIME))]) {
    const aar = yearFromExifDate(t);
    if (aar) return aar;
  }
  return null;
}

// Optagetidspunktet som et tal der kan sorteres paa (millisekunder, uden
// tidszone: det bruges kun til raekkefoelgen af skud), eller null.
// Sekunderne alene er ikke nok i en serie, saa SubSecTimeOriginal tages med.
export function exifTidFromBuffer(buf) {
  try {
    const tiff = findTiff(buf);
    if (!tiff) return null;
    const start = tiff.start;
    const le = buf[start] === 0x49;
    const ifd0 = readIfd(buf, start, le ? buf.readUInt32LE(start + 4) : buf.readUInt32BE(start + 4), le);
    const exifPtr = ifd0.get(TAG_EXIF_IFD);
    const exif = exifPtr ? readIfd(buf, start, exifPtr.rawLong, le) : new Map();
    const tekst = ascii(buf, exif.get(TAG_DATETIME_ORIGINAL))
      || ascii(buf, exif.get(TAG_DATETIME_DIGITIZED))
      || ascii(buf, ifd0.get(TAG_DATETIME));
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(tekst || '').trim());
    if (!m || m[1] === '0000') return null;
    const sub = ascii(buf, exif.get(TAG_SUBSEC_ORIGINAL));
    const ms = sub && /^\d+/.test(sub.trim()) ? Math.round(Number(`0.${sub.trim().match(/^\d+/)[0]}`) * 1000) : 0;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + ms;
  } catch {
    return null;
  }
}

// Kun starten af filen laeses: EXIF ligger dér i JPEG og i de TIFF-baserede
// RAW-formater. Asynkront, saa en mappe med hundredvis af filer ikke
// fryser appen.
const TID_BYTES = 256 * 1024;
export async function exifTid(absPath) {
  let fh;
  try {
    fh = await aabnAsync(absPath, 'r');
    const buf = Buffer.alloc(TID_BYTES);
    const { bytesRead } = await fh.read(buf, 0, TID_BYTES, 0);
    return exifTidFromBuffer(buf.subarray(0, bytesRead));
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}
