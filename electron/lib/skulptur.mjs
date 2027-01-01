// Skulpturer: et gennemsigtigt billede (png) og en video med samme navn.
// Videoen har farven oeverst og masken nederst og sendes altid uaendret.
import {
  openSync, readSync, closeSync, readdirSync, copyFileSync, existsSync, statSync, mkdtempSync, rmSync,
} from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { stemOf, uniquePath, extOf } from './util.mjs';

export const SKULPTUR = 'Sculptures';
// Den rolige flade bag et gennemsigtigt billede i appen.
export const FLADE = '#dcd9d3';
// Neutral graa bag den kopi, der sendes til Claude, saa baggrunden ikke
// giver et farveord.
export const GRAA = '#808080';

const VIDEO_EXTS = new Set(['mp4', 'm4v']);

// Videoen med samme navn i samme mappe (Klods.png -> Klods.mp4), eller null.
export function videoVed(absPath) {
  if (extOf(absPath) !== 'png') return null;
  const stem = stemOf(basename(absPath)).toLowerCase();
  try {
    const navn = readdirSync(dirname(absPath))
      .find((n) => !n.startsWith('.') && VIDEO_EXTS.has(extOf(n)) && stemOf(n).toLowerCase() === stem);
    return navn ? join(dirname(absPath), navn) : null;
  } catch {
    return null;
  }
}

// Kopierer videoen til den nye master med masterens navn. En kopi, der
// allerede ligger der (samme stoerrelse), bruges igen.
export function videoTilMaster(video, masterSti) {
  const maal = join(dirname(masterSti), `${stemOf(basename(masterSti))}${extname(video).toLowerCase()}`);
  if (existsSync(maal) && statSync(maal).size === statSync(video).size) return maal;
  const dest = uniquePath(maal);
  copyFileSync(video, dest);
  return dest;
}

// Kan png'en vaere gennemsigtig? Laeses i filens hoved (farvetype 4 og 6),
// saa det er hurtigt for hver forhaandsvisning.
export function pngMedAlfa(absPath) {
  if (extOf(absPath) !== 'png') return false;
  let fd;
  try {
    fd = openSync(absPath, 'r');
    const b = Buffer.alloc(26);
    return readSync(fd, b, 0, 26, 0) === 26 && b.toString('latin1', 12, 16) === 'IHDR' && (b[25] === 4 || b[25] === 6);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Er noget af billedet faktisk gennemsigtigt? En fil sharp ikke kan laese,
// er det ikke.
export async function erGennemsigtigt(absPath) {
  try {
    const sharp = (await import('sharp')).default;
    const img = sharp(absPath);
    if (!(await img.metadata()).hasAlpha) return false;
    return !(await img.stats()).isOpaque;
  } catch {
    return false;
  }
}

// Kalder fn med en kopi af billedet paa neutral graa og sletter kopien igen.
export async function medGraaKopi(absPath, size, rotation, fn) {
  const sharp = (await import('sharp')).default;
  const dir = mkdtempSync(join(tmpdir(), 'at-skulptur-'));
  const ud = join(dir, 'kopi.jpg');
  try {
    const { data, info } = await sharp(absPath, { failOn: 'truncated' }).rotate()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: GRAA }).raw()
      .toBuffer({ resolveWithObject: true });
    await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .rotate(rotation || 0).jpeg({ quality: 90 }).toFile(ud);
    return await fn(ud);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Til shoppen: png med gennemsigtigheden bevaret.
export async function exportPng(absPath, size, { rotation = 0 } = {}) {
  const sharp = (await import('sharp')).default;
  const buf = await sharp(absPath, { failOn: 'truncated' }).rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  return rotation ? sharp(buf).rotate(rotation).png().toBuffer() : buf;
}
