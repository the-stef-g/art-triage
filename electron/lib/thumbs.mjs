// Thumbnail-pipeline. Paa macOS bruges systemets egen billedmotor (sips og
// qlmanage), som laeser alt Finder kan vise: JPEG, TIFF, PNG, RAW, PSD, HEIC
// og .ai (via PDF-preview). SVG rasteriseres af Chromium gennem en injiceret
// callback. Paa Linux (udvikling/CI) bruges sharp til standardformaterne.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  existsSync, mkdirSync, renameSync, mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { extOf, RASTER_EXTS, openFdCount } from './util.mjs';
import { indbyggetJpeg, RAW_EXTS_MED_FORHAANDSVISNING } from './rawpreview.mjs';
import { exifOrientation, canonRetning } from './exif.mjs';
import { pngMedAlfa, FLADE } from './skulptur.mjs';

const run = promisify(execFile);

// Hvad der gik galt, paa en linje. execFile lægger programmets egen
// besked i stderr; err.message er kun "Command failed: ...".
function kortFejl(err) {
  const tekst = String(err?.stderr || err?.message || err || 'unknown error').trim().replace(/\s+/g, ' ');
  // "spawn EBADF" er processen der ikke kan starte et program, typisk fordi
  // den har for mange filer aabne. Antallet staar med, saa det kan ses.
  const fds = /\bspawn E(BADF|MFILE|NFILE|AGAIN)\b/.test(tekst) ? openFdCount() : null;
  return `${tekst.slice(0, 300)}${fds === null ? '' : ` [open files: ${fds}]`}`;
}

const SPAWN_FEJL = new Set(['EBADF', 'EMFILE', 'ENFILE', 'EAGAIN']);
// Hoejst så mange sips/qlmanage ad gangen. Griddet beder om dusinvis af
// forhaandsvisninger paa én gang, og hver af dem er en ny proces.
const MAX_PROCESSER = 3;
// Der skal findes mindst saa stor en indbygget JPEG, foer den bruges i stedet
// for at lade sips fremkalde RAW-filen.
const MIN_INDBYGGET = 400;
// Haeves naar forhaandsvisningernes retning eller udseende aendres.
const CACHE_VERSION = '4';
// Stoerrelsen paa det lille billede macOS fremkalder til at finde retningen.
const PROBE_STOERRELSE = 128;

// Retningen (EXIF 1 til 8) lagt paa et sharp-billede. En RAW-fils JPEG har
// sjaeldent selv en retning, saa den kommer fra RAW-filen.
export function medRetning(img, retning) {
  switch (retning) {
    case 2: return img.flop();
    case 3: return img.rotate(180);
    case 4: return img.flip();
    case 5: return img.rotate(270).flop();
    case 6: return img.rotate(90);
    case 7: return img.rotate(90).flop();
    case 8: return img.rotate(270);
    default: return img;
  }
}

export class Thumbnailer {
  // onError({ stage, file, message }) faar den rigtige fejl hver gang et
  // trin svigter, ogsaa naar et senere trin redder billedet. Uden det
  // var en mislykket forhaandsvisning bare null, og aarsagen var vaek.
  constructor({
    cacheDir, rasterizeSvg = null, platform = process.platform, runner = run, onError = null, onInfo = null,
    rotationFor = () => 0,
  }) {
    // Drejningen man selv har lagt paa en fil (0/90/180/270 med uret).
    this.rotationFor = rotationFor;
    this.onInfo = onInfo;
    this._retningslog = 0;
    this._probe = new Map();
    this.cacheDir = cacheDir;
    this.rasterizeSvg = rasterizeSvg;
    this.platform = platform;
    this.runner = runner;
    this.onError = onError;
    this.lastError = null;
    this.inflight = new Map();
    // Filer hvor en forhaandsvisning ikke kunne laves, til "Retry failed".
    this.failed = new Map();
    this.onFailedChange = null;
    this._aktive = 0;
    this._koe = [];
    mkdirSync(cacheDir, { recursive: true });
    this._rydGammelCache();
  }

  // Forhaandsvisninger lavet af en aeldre udgave kan have en forkert retning,
  // og griddets 512 px ligger saa i cachen med en anden retning end 2048 px
  // fra den nye. Cachen er kun genskabelige filer, saa en ny version tømmer den.
  _rydGammelCache() {
    const mark = join(this.cacheDir, '.version');
    try {
      if (existsSync(mark) && readFileSync(mark, 'utf8').trim() === CACHE_VERSION) return;
      for (const navn of readdirSync(this.cacheDir)) {
        if (/\.(jpg|png)$/.test(navn) || /\.tmp-/.test(navn)) rmSync(join(this.cacheDir, navn), { force: true });
      }
      writeFileSync(mark, CACHE_VERSION);
    } catch {
      // en cache der ikke kan ryddes er kun en pyntefejl
    }
  }

  // Koerer et eksternt program, hoejst MAX_PROCESSER ad gangen, og prover
  // igen et par gange hvis processen ikke kunne startes. Fejlen kan vaere
  // forbigaaende, fx naar der lige er for mange filer aabne.
  async _run(cmd, args) {
    if (this._aktive >= MAX_PROCESSER) await new Promise((ok) => this._koe.push(ok));
    this._aktive += 1;
    try {
      for (let forsoeg = 0; ; forsoeg++) {
        try {
          return await this.runner(cmd, args);
        } catch (err) {
          if (forsoeg < 2 && SPAWN_FEJL.has(err?.code)) {
            await new Promise((ok) => setTimeout(ok, 150 * (forsoeg + 1)));
            continue;
          }
          throw err;
        }
      }
    } finally {
      this._aktive -= 1;
      this._koe.shift()?.();
    }
  }

  _noteFailed(fileId, mtime, absPath) {
    this.failed.set(fileId, { mtime, file: basename(absPath), reason: this.lastError });
    this.onFailedChange?.(this.failed.size);
  }

  _noteOk(fileId) {
    if (this.failed.delete(fileId)) this.onFailedChange?.(this.failed.size);
  }

  // "Retry failed": glemmer de fejlede, saa naeste foresporgsel prover paa ny.
  retryFailed() {
    const antal = this.failed.size;
    this.failed.clear();
    this.onFailedChange?.(0);
    return antal;
  }

  _report(stage, absPath, err) {
    const message = kortFejl(err);
    this.lastError = `${stage}: ${message}`;
    try {
      this.onError?.({ stage, file: basename(absPath), message });
    } catch {
      // en logger der fejler maa ikke vaelte forhaandsvisningen
    }
  }

  cacheKey(fileId, mtime, size) {
    return `${fileId}-${mtime}-${size}`;
  }

  findExisting(fileId, mtime, size) {
    for (const ext of ['jpg', 'png']) {
      const p = join(this.cacheDir, `${this.cacheKey(fileId, mtime, size)}.${ext}`);
      if (existsSync(p)) return p;
    }
    return null;
  }

  // Returnerer stien til en cachet thumbnail, eller null hvis filen ikke
  // kan previewes paa denne platform (UI viser saa en pladsholder).
  async ensure(fileId, mtime, absPath, size) {
    const existing = this.findExisting(fileId, mtime, size);
    if (existing) return existing;
    const key = this.cacheKey(fileId, mtime, size);
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = this._generate(fileId, mtime, absPath, size)
      .then((sti) => this._medDrejning(sti, fileId, absPath))
      .catch((err) => {
        this._report('preview', absPath, err);
        return null;
      })
      .then((sti) => {
        if (sti) this._noteOk(fileId);
        else this._noteFailed(fileId, mtime, absPath);
        return sti;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  // Lægger brugerens egen drejning oven paa den fil der netop er lavet.
  async _medDrejning(sti, fileId, absPath) {
    const grader = Number(this.rotationFor(fileId)) || 0;
    if (!sti || !grader) return sti;
    try {
      const sharp = (await import('sharp')).default;
      const tmp = `${sti}.tmp-${process.pid}${sti.endsWith('.png') ? '.png' : '.jpg'}`;
      await sharp(sti).rotate(grader).toFile(tmp);
      renameSync(tmp, sti);
    } catch (err) {
      this._report('rotate', absPath, err);
    }
    return sti;
  }

  // Glemmer alle forhaandsvisninger af en fil, fx efter en ny drejning.
  forgetFile(fileId) {
    const praefiks = `${fileId}-`;
    try {
      for (const navn of readdirSync(this.cacheDir)) {
        if (navn.startsWith(praefiks) && !navn.endsWith('.orient')) rmSync(join(this.cacheDir, navn), { force: true });
      }
    } catch {
      // cachen kan ikke laeses; saa er der intet at glemme
    }
    this.failed.delete(fileId);
  }

  // Drejningen (0, 90, 180 eller 270 grader med uret) som macOS selv ville
  // give en RAW-fil. Nogle filer har retningen et sted ingen laeser kan
  // finde den, men macOS viser dem rigtigt. Saa der fremkaldes et lille
  // billede, og det sammenlignes med den indbyggede JPEG i alle fire
  // drejninger. Svaret gemmes ved siden af, saa filen kun spoerges én gang.
  _retningViaMac(key, absPath, jpegBuffer) {
    if (this.platform !== 'darwin') return Promise.resolve(null);
    const basis = key.replace(/-\d+$/, '');
    const sidefil = join(this.cacheDir, `${basis}.orient`);
    try {
      const gemt = Number(readFileSync(sidefil, 'utf8'));
      if ([0, 90, 180, 270].includes(gemt)) return Promise.resolve(gemt);
    } catch {
      // ikke spurgt endnu
    }
    if (this._probe.has(basis)) return this._probe.get(basis);
    const p = this._maalRetning(absPath, jpegBuffer)
      .then((grader) => {
        if (grader !== null) {
          try { writeFileSync(sidefil, String(grader)); } catch { /* kun en genvej */ }
        }
        return grader;
      })
      .finally(() => this._probe.delete(basis));
    this._probe.set(basis, p);
    return p;
  }

  async _maalRetning(absPath, jpegBuffer) {
    const dir = mkdtempSync(join(tmpdir(), 'bf-or-'));
    const lille = join(dir, 'probe.jpg');
    try {
      await this._run('sips', [
        '-s', 'format', 'jpeg', '--resampleHeightWidthMax', String(PROBE_STOERRELSE),
        absPath, '--out', lille,
      ]);
      const sharp = (await import('sharp')).default;
      const raa = async (img) => (await img.resize(24, 24, { fit: 'fill' }).greyscale().raw().toBuffer());
      const mac = await raa(sharp(lille, { failOn: 'none' }).rotate());
      const afstand = [];
      for (const grader of [0, 90, 180, 270]) {
        const mig = await raa(sharp(jpegBuffer, { failOn: 'none' }).rotate().rotate(grader));
        let sum = 0;
        for (let i = 0; i < mac.length; i++) sum += Math.abs(mac[i] - mig[i]);
        afstand.push(sum);
      }
      // En drejning skal vaere tydeligt bedre end ingen, ellers lades den.
      let bedst = 0;
      for (let i = 1; i < 4; i++) if (afstand[i] < afstand[bedst]) bedst = i;
      return bedst !== 0 && afstand[bedst] < afstand[0] * 0.85 ? bedst * 90 : 0;
    } catch (err) {
      this._report('orientation-probe', absPath, err);
      return null;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async _generate(fileId, mtime, absPath, size) {
    if (!existsSync(absPath)) {
      this._report('preview', absPath, 'the file is not on disk (is the drive connected?)');
      return null;
    }
    const key = this.cacheKey(fileId, mtime, size);
    const ext = extOf(absPath);

    if (ext === 'svg' && this.rasterizeSvg) {
      const out = join(this.cacheDir, `${key}.png`);
      const tmp = `${out}.tmp-${process.pid}.png`;
      await this.rasterizeSvg(absPath, size, tmp);
      renameSync(tmp, out);
      return out;
    }

    // RAW: den indbyggede JPEG foerst. Den kraever intet program og er
    // hurtigere end at fremkalde RAW-filen.
    let lille = null;
    if (RAW_EXTS_MED_FORHAANDSVISNING.has(ext)) {
      const emb = this._indbygget(absPath);
      if (emb && Math.max(emb.width, emb.height) >= MIN_INDBYGGET) {
        const sti = await this._skrivIndbygget(key, absPath, emb, size);
        if (sti) return sti;
      } else if (emb) {
        lille = emb; // kun en miniature; sips og qlmanage proeves foerst
      }
    }

    // En gennemsigtig png staar paa en rolig, lys flade. sips ville selv
    // vaelge baggrunden, og en moerk skulptur ville forsvinde paa sort.
    if (pngMedAlfa(absPath)) {
      const paaFlade = await this._generateSharp(key, absPath, size, FLADE);
      if (paaFlade) return paaFlade;
    }

    const sti = this.platform === 'darwin'
      ? await this._generateMac(key, absPath, size)
      : await this._generateSharp(key, absPath, size);
    if (sti) return sti;
    // Intet andet virkede, saa hellere en miniature end ingenting.
    if (lille) return this._skrivIndbygget(key, absPath, lille, size);
    return null;
  }

  _indbygget(absPath) {
    const emb = indbyggetJpeg(absPath);
    if (!emb) this._report('embedded-jpeg', absPath, 'no embedded JPEG preview found in the RAW file');
    return emb;
  }

  // Den indbyggede JPEG gjort til en forhaandsvisning i den oenskede
  // stoerrelse og retning. Uden sharp gemmes JPEG'en som den er.
  async _skrivIndbygget(key, absPath, emb, size) {
    const out = join(this.cacheDir, `${key}.jpg`);
    const tmp = `${out}.tmp-${process.pid}.jpg`;
    let sharp = null;
    try {
      sharp = (await import('sharp')).default;
    } catch (err) {
      this._report('sharp', absPath, `sharp could not be loaded: ${kortFejl(err)}`);
    }
    try {
      if (sharp) {
        const meta = await sharp(emb.buffer, { failOn: 'none' }).metadata();
        let img = sharp(emb.buffer, { failOn: 'none' });
        // RAW-filens egen retning gaar foer: kameraer skriver ofte en
        // retning 1 ind i den indbyggede JPEG, selv om billedet er taget
        // staaende, og sharp ville saa lade den ligge. Staar der ingen
        // retning paa RAW-filen, bruges JPEG'ens egen.
        const fraFil = exifOrientation(absPath);
        let filRetning = fraFil;
        let fraCanon = null;
        if (!filRetning || filRetning === 1) {
          fraCanon = canonRetning(absPath);
          filRetning = fraCanon;
        }
        // Staar retningen ingen steder, spoerges macOS selv: den fremkalder
        // et lille billede, og det der ligner den indbyggede JPEG mest
        // drejet 0, 90, 180 eller 270 grader er svaret.
        let fraProbe = null;
        if ((!filRetning || filRetning === 1) && !meta.orientation) {
          fraProbe = await this._retningViaMac(key, absPath, emb.buffer);
        }
        // De foerste par stykker i loggen, saa det kan ses hvor retningen
        // staar, hvis automatikken tager fejl.
        if (this._retningslog < 25) {
          this._retningslog += 1;
          this.onInfo?.(`orientation (${basename(absPath)}): file=${fraFil} canon=${fraCanon} mac=${fraProbe} jpeg=${meta.orientation ?? null} embedded=${emb.width}x${emb.height} used=${filRetning ?? meta.orientation ?? fraProbe ?? 0}`);
        }
        if (filRetning && filRetning > 1) img = medRetning(img, filRetning);
        else if (meta.orientation) img = img.rotate();
        else if (fraProbe) img = img.rotate(fraProbe);
        await img
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toFile(tmp);
      } else {
        writeFileSync(tmp, emb.buffer);
      }
      renameSync(tmp, out);
      return out;
    } catch (err) {
      this._report('embedded-jpeg', absPath, err);
      rmSync(tmp, { force: true });
      return null;
    }
  }

  async _generateMac(key, absPath, size) {
    const out = join(this.cacheDir, `${key}.jpg`);
    const tmp = `${out}.tmp-${process.pid}.jpg`;
    try {
      await this._run('sips', [
        '-s', 'format', 'jpeg',
        '-s', 'formatOptions', '85',
        '--resampleHeightWidthMax', String(size),
        absPath, '--out', tmp,
      ]);
      renameSync(tmp, out);
      return out;
    } catch (err) {
      this._report('sips', absPath, err);
      rmSync(tmp, { force: true });
    }
    // sharp foer Quick Look til de formater, den kan laese (PNG, TIFF,
    // JPEG, WebP). Quick Look kan faa macOS til at spoerge om adgang til
    // Apple Music, saa det bruges kun, naar intet andet kan.
    const ext = extOf(absPath);
    if (RASTER_EXTS.has(ext) || ext === 'svg') {
      const viaSharp = await this._generateSharp(key, absPath, size);
      if (viaSharp) return viaSharp;
    }
    // Quick Look som sidste udvej (bl.a. .ai og eksotiske formater). Det
    // staar i loggen, saa det kan ses, hvilken fil der fik det i gang.
    this.onInfo?.(`qlmanage (${basename(absPath)}): sips could not read the file, so Quick Look makes the preview`);
    const qlDir = mkdtempSync(join(tmpdir(), 'bf-ql-'));
    try {
      await this._run('qlmanage', ['-t', '-s', String(size), '-o', qlDir, absPath]);
      const produced = readdirSync(qlDir).find((f) => f.endsWith('.png'));
      if (produced) {
        const outPng = join(this.cacheDir, `${key}.png`);
        renameSync(join(qlDir, produced), outPng);
        return outPng;
      }
      this._report('qlmanage', absPath, 'it produced no image');
    } catch (err) {
      this._report('qlmanage', absPath, err);
    } finally {
      rmSync(qlDir, { recursive: true, force: true });
    }
    return null;
  }

  async _generateSharp(key, absPath, size, baggrund = '#1c1c1e') {
    const ext = extOf(absPath);
    const sharpOk = RASTER_EXTS.has(ext) || ext === 'svg';
    if (!sharpOk) return null; // RAW/PSD/HEIC kraever macOS
    let sharp;
    try {
      sharp = (await import('sharp')).default;
    } catch (err) {
      // Det er her en manglende sharp i den pakkede app viser sig.
      this._report('sharp', absPath, `sharp could not be loaded: ${kortFejl(err)}`);
      return null;
    }
    const out = join(this.cacheDir, `${key}.jpg`);
    const tmp = `${out}.tmp-${process.pid}.jpg`;
    try {
      await sharp(absPath, { failOn: 'truncated' })
        .rotate()
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: baggrund })
        .jpeg({ quality: 85 })
        .toFile(tmp);
      renameSync(tmp, out);
      return out;
    } catch (err) {
      this._report('sharp', absPath, err);
      rmSync(tmp, { force: true });
      return null;
    }
  }

  // Forhaandsvisning til en betalt analyse eller en upload: den i den
  // oenskede stoerrelse, ellers den stoerste der allerede ligger i cachen
  // for samme udgave af filen. En 512 eller 2048 px visning, som griddet og
  // inspektoeren allerede har lavet, er rigeligt til at beskrive et billede.
  async previewFor(fileId, mtime, absPath, size, { minSize = 256 } = {}) {
    const exact = await this.ensure(fileId, mtime, absPath, size);
    if (exact) return { path: exact, size, exact: true };
    const praefiks = `${fileId}-${mtime}-`;
    let bedste = null;
    try {
      for (const navn of readdirSync(this.cacheDir)) {
        const m = navn.startsWith(praefiks) && /^(\d+)\.(jpg|png)$/.exec(navn.slice(praefiks.length));
        if (!m) continue;
        const px = Number(m[1]);
        if (px >= minSize && (!bedste || px > bedste.size)) bedste = { path: join(this.cacheDir, navn), size: px, exact: false };
      }
    } catch {
      // cache-mappen kan ikke laeses; saa er der ingen at falde tilbage paa
    }
    if (bedste) {
      this._report('preview', absPath, `using the cached ${bedste.size} px preview instead of a new ${size} px one`);
    }
    return bedste;
  }
}

export function placeholderLabel(relPath) {
  return extOf(relPath).toUpperCase() || basename(relPath);
}
