// Katalogmotoren: holder databasen i sync med mappen paa disken og ejer
// al logik om billeder, versioner (virtuelle kopier), status, serier og
// filflytning. GUI-lag og AI-lag taler kun med denne klasse.
import { EventEmitter } from 'node:events';
import {
  copyFileSync, mkdirSync, renameSync, existsSync, statSync, readdirSync, rmdirSync, rmSync,
} from 'node:fs';
import { join, dirname, basename, extname, posix } from 'node:path';
import { printfilNavn, gammelPrintfilNavn, gigapixelMaal, forstoerrelseStatus } from './printfil.mjs';
import { stoersteLangside } from './prisliste.mjs';
import { FARVER, KATEGORI_ORD } from './keywords.mjs';
import { CROP_FORMATS, UNIQUE_CATEGORIES } from './works.mjs';
import { SKULPTUR, videoVed } from './skulptur.mjs';

const FARVE_ORD = new Set(FARVER);
import {
  walkImages, walkImagesAsync, walkDirs, findImportMappe, beskaeringFraSti, navnMedBeskaering,
  editorFraSti, masterNavn, navneUdenEndelser, vaerkNavnFra, quickHash, quickHashAsync, mapGraense, stemOf, slug, uniquePath, extOf, daCollator,
  libraryAvailable,
} from './util.mjs';

// Hvornaar en fil er en redigeret udgave af en anden og skal stakkes som
// version af den. Begge krav skal vaere opfyldt:
//  1. Filtypen er en anden end originalens (IMG.CR2 og IMG-lumi.tif, ikke
//     "Ild 9.CR2" og "Ild 9 1.CR2").
//  2. Det der staar efter originalens navn ligner en redigering: et ord paa
//     mindst to bogstaver (-lumi, _edit, -gigapixel) eller v1, v2. Et tal
//     eller ét bogstav (7a, 1, 10) er nummerering, ikke redigering.
export function erRedigeretUdgave(suffiks, ext, masterExt) {
  if (String(ext).toLowerCase() === String(masterExt).toLowerCase()) return false;
  const tekst = String(suffiks).replace(/^[-_. ()]+|[)]+$/g, '');
  return /[a-zA-Z\u00c0-\u024f]{2,}/.test(tekst) || /^v\d+$/i.test(tekst);
}

// Den mappedrevne struktur. Bedoemmelsen bestemmer hvilken mappe en fil
// ligger i, og et godkendt billede faar sin egen arbejdsmappe:
//   Approved/<filnavn>/Original | Edits | Master | Print files
export const BEDOEMMELSESMAPPE = {
  ubedomt: 'Import', godkendt: 'Approved', kandidat: 'Candidate', kasseret: 'Discarded',
};
export const ARBEJDSMAPPER = ['Original', 'Edits', 'Masters', 'Print files'];
// Navnene foer 0.16: Originals blev til Original og Masters til Master.
// En tom mappe i Import slettes ved en skanning, naar den har staaet
// uroert saa laenge.
const TOM_MAPPE_ALDER_MS = 10 * 60 * 1000;
// Foer 0.16 hed mapperne Originals og Masters; fra 0.16 til 0.44 Master.
// Masters har masteren og alle dens beskaeringer, saa det er Masters igen.
const GAMLE_ARBEJDSMAPPER = [['Originals', 'Original'], ['Master', 'Masters']];

// "Approved/Desert/Edits/x.tif" -> { work: 'Desert', del: 'Edits' }, ellers null.
// Ord der betyder, at billedet viser naturen. Har en master et af dem (og
// ikke animal), faar den ogsaa nature: Claude udelod det, naar motivet
// allerede havde sine 1-3 ord (beach, sea, sky).
export const NATUR_ORD = new Set([
  'landscape', 'seascape', 'beach', 'sea', 'ocean', 'coast', 'shore', 'lake', 'river', 'stream',
  'waterfall', 'forest', 'wood', 'woods', 'tree', 'trees', 'flower', 'flowers', 'garden', 'field',
  'meadow', 'mountain', 'mountains', 'hill', 'hills', 'valley', 'desert', 'dune', 'dunes', 'sky',
  'cloud', 'clouds', 'sunset', 'sunrise', 'snow', 'ice', 'rock', 'rocks', 'cliff', 'island',
  'grass', 'leaf', 'leaves', 'moss', 'heath', 'marsh', 'fjord', 'wave', 'waves',
]);

// Ord for noget bygget eller for mennesker: saa er billedet ikke natur,
// selv om der ogsaa er himmel eller traeer (Det Gamle Raadhus 15).
export const BYGGET_ORD = new Set([
  'architecture', 'building', 'buildings', 'house', 'houses', 'church', 'cathedral', 'city', 'street',
  'town', 'village', 'bridge', 'harbour', 'harbor', 'lighthouse', 'tower', 'castle', 'roof', 'roofs',
  'facade', 'skyline', 'urban', 'interior', 'room', 'window', 'door', 'car', 'train', 'boat', 'ship',
  'people', 'person', 'portrait', 'man', 'woman', 'child', 'statue', 'monument', 'hall', 'palace',
]);

// Et keyword: altid smaa bogstaver og uden mellemrum foran og bagved.
export function smaaOrd(word) {
  return String(word ?? '').trim().toLocaleLowerCase('da');
}

export function arbejdsmappeFor(rel) {
  const m = /^Approved\/([^/]+)\/(Original|Edits|Masters|Print files)\//.exec(rel);
  return m ? { work: m[1], del: m[2] } : null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rel_path TEXT NOT NULL UNIQUE,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  hash TEXT,
  present INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS series(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS images(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  master_file_id INTEGER NOT NULL UNIQUE REFERENCES files(id) ON DELETE CASCADE,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS versions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  is_master INTEGER NOT NULL DEFAULT 0,
  rating TEXT NOT NULL DEFAULT 'ubedomt',
  edited INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS embeddings(
  file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vec BLOB NOT NULL,
  indexed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS keywords(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  score REAL NOT NULL,
  manual INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(file_id, word)
);
-- Kvittering for at en fil har vaeret sendt til Claude. Uden den kan en
-- fil der ikke gav nogen ord ikke skelnes fra en der aldrig er sendt, og
-- koeren ville sende den igen hver gang og betale for det hver gang.
CREATE TABLE IF NOT EXISTS keyword_runs(
  file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  words INTEGER NOT NULL,
  run_at INTEGER NOT NULL
);
-- Vaerkets tekster og shop-felter (docs/plan-shop.md). Et vaerk er et
-- billede; raekken oprettes foerste gang billedet aabnes i vaerk-panelet.
-- Tomme felter er tomme i databasen; standardvaerdierne (titel fra
-- filnavnet, aar fra EXIF) regnes ud naar vaerket laeses.
CREATE TABLE IF NOT EXISTS works(
  image_id INTEGER PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  title TEXT,
  year INTEGER,
  exif_year INTEGER,
  exif_checked INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  technique TEXT,
  template TEXT NOT NULL DEFAULT 'spread',
  section_colour TEXT,
  catalogue_number TEXT,
  video TEXT,
  prints INTEGER NOT NULL DEFAULT 0,
  dimensions TEXT,
  price TEXT,
  notes TEXT,
  description TEXT,
  short_text TEXT,
  alt_text TEXT,
  generated TEXT,
  woo_product_id INTEGER,
  updated_at INTEGER NOT NULL
);
-- Pixelmaal paa -giga-filerne, maalt i baggrunden efter en skanning, saa
-- for store forstoerrelser kan ses i alle faser (ogsaa i shoppen).
CREATE TABLE IF NOT EXISTS pixelmaal(
  file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  mtime INTEGER NOT NULL,
  bredde INTEGER,
  hoejde INTEGER
);
-- Canvas-kanterne pr. beskaering (canvasKanter.mjs): input, tjekket af den
-- udvidede fil, godkendelse og canvas-masterens kanter.
CREATE TABLE IF NOT EXISTS canvas_kanter(
  image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  status TEXT,
  kant_px INTEGER,
  input_b INTEGER,
  input_h INTEGER,
  crop_mtime INTEGER,
  tjek_mtime INTEGER,
  afvigelse REAL,
  fejl TEXT,
  skaleret INTEGER,
  master_kant_x INTEGER,
  master_kant_y INTEGER,
  master_kilde_mtime INTEGER,
  updated_at INTEGER,
  PRIMARY KEY(image_id, format)
);
-- Hvilken version der er hvilken beskaering. En version har hoejst ét
-- format, og et format peger hoejst paa én version pr. vaerk.
CREATE TABLE IF NOT EXISTS work_crops(
  version_id INTEGER PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
  image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  UNIQUE(image_id, format)
);
-- Hvad der allerede er uploadet til WordPress' mediebibliotek, og af
-- hvilken udgave af filen. Aendres filen ikke, uploades den ikke igen.
CREATE TABLE IF NOT EXISTS work_media(
  image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  source_key TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  source_url TEXT,
  alt TEXT,
  PRIMARY KEY(image_id, role)
);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_versions_image ON versions(image_id);
CREATE INDEX IF NOT EXISTS idx_versions_file ON versions(file_id);
CREATE INDEX IF NOT EXISTS idx_keywords_word ON keywords(word);
`;

// De filer mindst én version peger paa, med en bestemt vurdering. Den staar
// som sin egen, materialiserede maengde. Skrevet som EXISTS (... WHERE
// COALESCE(v.file_id, i.master_file_id) = f.id ...) kan udtrykket ikke bruge
// noget indeks, og databasen laeste alle versioner igennem for hver eneste
// fil: ved 15.000 billeder tog noegleordslisten 70 sekunder og koeen til
// analyse 19, og de koerte i hovedprocessen ved hver aendring.
function effektiveFiler(betingelse) {
  return `SELECT DISTINCT COALESCE(v.file_id, i.master_file_id) AS fid
          FROM versions v JOIN images i ON i.id = v.image_id
          WHERE ${betingelse}`;
}

// To filer gemt inden for samme sekund regnes for lige gamle, saa en kopi
// der er lavet lige efter sin kilde, ikke ser foraeldet ud.
const FORAELDET_MS = 2000;

export class Catalog extends EventEmitter {
  constructor(db, root) {
    super();
    this.db = db;
    this.root = root;
    // Slaas til af sessionen: bedoemmelsen flytter saa ogsaa filen til sin mappe.
    this.mappestyring = false;
    // Mappen med det der ikke er sorteret endnu. Staar der en Import i roden
    // (ogsaa " Import" med mellemrum), laeses kun den og de tre bedoemte
    // mapper; alt andet i roden, fx SoMe, ignoreres.
    this.importMappe = 'Import';
    this.inkluder = null;
    db.exec(SCHEMA);
    this._migrate();
  }

  // Skemamigreringer for biblioteker oprettet med aeldre versioner.
  _migrate() {
    // Engangsoprydninger, der kraever kataloget som det er nu.
    const engang = (noegle, fn) => {
      if (this.db.get('SELECT value FROM meta WHERE key=?', noegle)?.value === '1') return;
      fn();
      this.db.run('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)', noegle, '1');
    };
    // Farveord der kun kom paa et vaerk, fordi serien delte dem (score 500).
    engang('delteFarverFjernet', () => {
      if (!this.db.all('PRAGMA table_info(keywords)').length) return;
      this.db.run(
        `DELETE FROM keywords WHERE manual=0 AND score=500 AND word IN (${[...FARVE_ORD].map(() => '?').join(',')})`,
        ...FARVE_ORD
      );
    });
    // Aaret blev ikke fundet i store TIFF'er; de vaerker uden aar kigges paa igen.
    // Uden EXIF bruges nu filens oprettelsesdato; de uden aar kigges paa igen.
    engang('oprettetAar', () => {
      if (!this.db.all('PRAGMA table_info(works)').length) return;
      this.db.run('UPDATE works SET exif_checked=0 WHERE exif_year IS NULL');
    });
    engang('exifTiffIgen', () => {
      if (!this.db.all('PRAGMA table_info(works)').length) return;
      this.db.run('UPDATE works SET exif_checked=0 WHERE exif_year IS NULL');
    });
    // Retningsordene (horizontal, vertical, square) satte appen selv. De
    // bruges ikke mere, for kunden filtrerer paa Format; de automatiske
    // fjernes, Stefs egne bliver.
    if (this.db.all('PRAGMA table_info(keywords)').length) {
      this.db.run("DELETE FROM keywords WHERE manual=0 AND word IN ('horizontal', 'vertical', 'square')");
    }
    const kolonner = this.db.all('PRAGMA table_info(keywords)').map((k) => k.name);
    if (!kolonner.includes('manual')) {
      this.db.exec('ALTER TABLE keywords ADD COLUMN manual INTEGER NOT NULL DEFAULT 0');
    }
    // Seriens felter til shoppen (taksonomien series paa shop.stefg.art).
    // Skabelonen er tom indtil Stef vaelger den, saa en eksisterende term
    // i Woo ikke faar sin skabelon overskrevet af en standardvaerdi.
    const serieKolonner = this.db.all('PRAGMA table_info(series)').map((k) => k.name);
    for (const kol of ['intro', 'template', 'colour']) {
      if (!serieKolonner.includes(kol)) this.db.exec(`ALTER TABLE series ADD COLUMN ${kol} TEXT`);
    }
    // auto: serien er lavet af appen ud fra titlerne (autoSerier). Serier fra
    // foer kolonnen fandtes, og som ingen felter har, regnes for automatiske,
    // saa en serie paa ét vaerk som "Mur" kan ryddes op.
    if (!serieKolonner.includes('auto')) {
      this.db.exec('ALTER TABLE series ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');
      this.db.exec('UPDATE series SET auto=1 WHERE intro IS NULL AND template IS NULL AND colour IS NULL');
    }
    // En drejning man selv har lagt paa et billede, naar automatikken
    // tager fejl: 0, 90, 180 eller 270 grader med uret.
    const filKolonner = this.db.all('PRAGMA table_info(files)').map((k) => k.name);
    if (!filKolonner.includes('rotation')) {
      this.db.exec('ALTER TABLE files ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0');
    }
    // Aeldre versioner stakkede alle filer hvis navn begyndte med et andet
    // navn (Ild 9 1.CR2 under Ild 9.dng). De der ikke opfylder den nuvaerende
    // regel, gøres til egne billeder én gang.
    const version = Number(this.db.get('PRAGMA user_version')?.user_version ?? 0);
    if (version < 1) {
      this._afstakFejl();
      this.db.exec('PRAGMA user_version = 1');
    }
    // Arbejdstrin gælder kun godkendte billeder. Tidligere kunne alt faa
    // "Being edited", ogsaa ubedoemte filer, og det ryddes én gang.
    if (version < 2) {
      this.db.exec("UPDATE versions SET edited=0, finished=0 WHERE rating != 'godkendt'");
      this.db.exec('PRAGMA user_version = 2');
    }
    // Billeder med en fil i Edits har Edits, ogsaa naar programmet ikke kendes,
    // og det har originalen ogsaa (medmindre vaerket er faerdigt).
    if (version < 3) {
      this.db.exec(`UPDATE versions SET edited=1
        WHERE rating='godkendt' AND finished=0 AND file_id IN
          (SELECT id FROM files WHERE rel_path LIKE 'Approved/%/Edits/%')`);
      this.db.exec(`UPDATE versions SET edited=1
        WHERE rating='godkendt' AND finished=0 AND is_master=1 AND image_id IN
          (SELECT v.image_id FROM versions v JOIN files f ON f.id = v.file_id
           WHERE f.rel_path LIKE 'Approved/%/Edits/%')`);
      this.db.exec('PRAGMA user_version = 3');
    }
    // Optagetidspunktet fra EXIF, til filmstrippen. Hentes foerst naar det
    // skal bruges: NULL er ikke laest endnu, -1 er ingen dato i filen.
    const filKolonner2 = this.db.all('PRAGMA table_info(files)').map((k) => k.name);
    if (!filKolonner2.includes('taken_at')) {
      this.db.exec('ALTER TABLE files ADD COLUMN taken_at INTEGER');
    }
    // Hvilket program en version er redigeret i (Luminar Neo, Topaz Photo AI
    // ...). Navnene kommer fra editor-listen i appen, aldrig fra appen selv.
    const versionKolonner = this.db.all('PRAGMA table_info(versions)').map((k) => k.name);
    if (!versionKolonner.includes('editor')) {
      this.db.exec('ALTER TABLE versions ADD COLUMN editor TEXT');
    }
    // Produktets status i shoppen ('draft', 'publish' ...). Et publiceret
    // vaerk staar i fase 6 og ikke laengere i 3 til 5.
    const vaerkKolonner = this.db.all('PRAGMA table_info(works)').map((k) => k.name);
    if (!vaerkKolonner.includes('woo_status')) {
      this.db.exec('ALTER TABLE works ADD COLUMN woo_status TEXT');
    }
    // Fingeraftrykket af det, der sidst blev sendt til shoppen. Er vaerket
    // aendret siden, viser appen, at shoppen skal opdateres.
    if (!vaerkKolonner.includes('woo_aftryk')) {
      this.db.exec('ALTER TABLE works ADD COLUMN woo_aftryk TEXT');
    }
    // Formater Stef har slaaet fra i Crop for et vaerk (JSON-liste), saa
    // appen ved, at de ikke skal bruges.
    if (!vaerkKolonner.includes('formater_fra')) {
      this.db.exec('ALTER TABLE works ADD COLUMN formater_fra TEXT');
    }
    // Grunden til, at appen selv satte Photography (en raw-original eller
    // kameradata), eller '' naar der er kigget uden at finde noget. NULL:
    // ikke kigget endnu.
    if (!vaerkKolonner.includes('kamera')) {
      this.db.exec('ALTER TABLE works ADD COLUMN kamera TEXT');
    }
    // Vaegten i gram, og om shoppen har faaet den af appen.
    for (const kol of ['weight_g', 'weight_sent']) {
      if (!vaerkKolonner.includes(kol)) this.db.exec(`ALTER TABLE works ADD COLUMN ${kol} INTEGER`);
    }
    // Canvas-masteren: hvilken printmaster (forsiden) og hvilken fil kanterne
    // (den udvidede fil, eller den forstoerret i Gigapixel) den er lavet af,
    // saa den kan laves om, naar en af dem bliver ny.
    const kantKolonner = this.db.all('PRAGMA table_info(canvas_kanter)').map((c) => c.name);
    for (const [navn, type] of [
      ['master_kilde', 'TEXT'], ['kant_kilde', 'TEXT'], ['kant_kilde_mtime', 'INTEGER'],
      ['kant_forstoerret', 'INTEGER'], ['kant_dpi', 'INTEGER'], ['front_dpi', 'INTEGER'], ['kant_bredde', 'INTEGER'],
      // Den titel kanternes filer ligger under, og en beskaering der er kasseret.
      ['titel', 'TEXT'], ['kasseret', 'INTEGER'],
    ]) {
      if (!kantKolonner.includes(navn)) this.db.exec(`ALTER TABLE canvas_kanter ADD COLUMN ${navn} ${type}`);
    }
    // Keywords er altid med smaa bogstaver. Ord fra foer med store bliver
    // smaa; findes ordet allerede med smaa paa samme fil, bliver de ét.
    this._smaaKeywords();
    // grey er ikke et ord kunderne soeger paa: Claudes grey fjernes én gang.
    if (!this.getMeta('greyFjernet')) {
      this.db.run("DELETE FROM keywords WHERE word='grey' AND manual=0");
      this.setMeta('greyFjernet', '1');
    }
    // Shoppens kategorier for originaler er ikke soegeord: de fjernes én
    // gang fra alle filer, ogsaa dem Stef selv har lagt paa. Bagefter kan
    // han selv tilfoeje dem igen.
    if (!this.getMeta('kategoriOrdFjernet')) {
      this.db.run(
        `DELETE FROM keywords WHERE word IN (${[...KATEGORI_ORD].map(() => '?').join(',')})`,
        ...KATEGORI_ORD
      );
      this.setMeta('kategoriOrdFjernet', '1');
    }
    // nature paa naturbilleder, ogsaa dem der fik keywords foer reglen; og
    // den nature appen lagde paa bygninger, fjernes én gang.
    this._natureAfBygninger();
    this.naturePaa();
    // Det program et billede senest blev aabnet i, saa en fil der dukker op i
    // Edits kan faa det som status.
    this.db.exec(`CREATE TABLE IF NOT EXISTS editor_log(
      image_id INTEGER PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
      editor TEXT NOT NULL,
      opened_at INTEGER NOT NULL
    )`);
    // Gigapixel hed foer "Topaz Gigapixel AI" i appen.
    this.db.run("UPDATE versions SET editor='Topaz Gigapixel' WHERE editor='Topaz Gigapixel AI'");
    this.db.run("UPDATE editor_log SET editor='Topaz Gigapixel' WHERE editor='Topaz Gigapixel AI'");
    // De to trin var foer uafhaengige flag, saa et billede kunne staa som
    // baade under redigering og faerdigt. Faerdig vinder: det er det trin
    // man selv har sat sidst, og det er den tilstand der betyder noget.
    this.db.exec('UPDATE versions SET edited=0 WHERE edited=1 AND finished=1');
  }

  // Goer de versioner der er stakket ved en fejl til egne billeder. Kun
  // versioner med en egen fil (fundet ved en skanning) roeres, aldrig
  // virtuelle kopier. Filerne paa disken roeres ikke. Returnerer antallet.
  _afstakFejl() {
    const raekker = this.db.all(
      `SELECT v.id AS vid, v.rating, v.image_id, f.id AS fid, f.rel_path AS rel,
              m.rel_path AS master_rel, i.series_id
       FROM versions v
       JOIN files f ON f.id = v.file_id
       JOIN images i ON i.id = v.image_id
       JOIN files m ON m.id = i.master_file_id
       WHERE v.is_master = 0 AND v.file_id IS NOT NULL`
    );
    let antal = 0;
    this.db.transaction(() => {
      for (const r of raekker) {
        const stem = stemOf(posix.basename(r.rel));
        const mStem = stemOf(posix.basename(r.master_rel));
        // Samme navn og anden filtype hoerer sammen, og noget der slet ikke
        // begynder med originalens navn er flyttet af brugeren: begge lades.
        if (stem === mStem || !stem.startsWith(mStem)) continue;
        if (erRedigeretUdgave(stem.slice(mStem.length), extOf(r.rel), extOf(r.master_rel))) continue;
        const imageId = this.db.run(
          'INSERT INTO images(master_file_id, series_id, created_at) VALUES(?,?,?)',
          r.fid, r.series_id ?? null, this.now()
        ).lastInsertRowid;
        this.db.run(
          'INSERT INTO versions(image_id, file_id, name, is_master, rating, created_at) VALUES(?,NULL,?,1,?,?)',
          imageId, 'Original', r.rating, this.now()
        );
        this.db.run('DELETE FROM versions WHERE id=?', r.vid);
        antal += 1;
      }
    });
    return antal;
  }

  // Slaar den mappedrevne arbejdsgang til for et bibliotek, og finder Import.
  brugMappestruktur() {
    this.mappestyring = true;
    this._omdoebArbejdsmapper();
    const fundet = findImportMappe(this.root);
    if (fundet) {
      this.importMappe = fundet;
      this.inkluder = new Set([fundet, 'Approved', 'Candidate', 'Discarded']);
    }
  }

  // Arbejdsmapperne hed foer Originals og Masters. De omdoebes paa disken
  // til Original og Master, og stierne i kataloget foelger med, saa
  // bedoemmelser, serier og tekster bliver hos filerne. Findes den nye mappe
  // allerede, flyttes filerne over én ad gangen; en fil der allerede findes
  // dér, bliver liggende i den gamle mappe.
  _omdoebArbejdsmapper() {
    const approved = join(this.root, 'Approved');
    let vaerker;
    try {
      vaerker = readdirSync(approved, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return 0;
    }
    let antal = 0;
    for (const work of vaerker) {
      for (const [gammel, ny] of GAMLE_ARBEJDSMAPPER) {
        const fra = join(approved, work, gammel);
        if (!existsSync(fra)) continue;
        const til = join(approved, work, ny);
        try {
          if (!existsSync(til)) {
            renameSync(fra, til);
          } else {
            for (const navn of readdirSync(fra)) {
              if (!existsSync(join(til, navn))) renameSync(join(fra, navn), join(til, navn));
            }
            rmSync(join(fra, '.DS_Store'), { force: true });
            try { rmdirSync(fra); } catch { /* der ligger stadig noget */ }
          }
        } catch {
          continue;
        }
        const praefiks = `Approved/${work}/${gammel}/`;
        const rows = this.db.all(
          "SELECT id, rel_path FROM files WHERE rel_path LIKE ? ESCAPE '\\'", `${escapeLike(praefiks)}%`
        );
        for (const r of rows) {
          const nyRel = `Approved/${work}/${ny}/${r.rel_path.slice(praefiks.length)}`;
          if (!existsSync(this.abs(nyRel))) continue;
          try {
            this.db.run('UPDATE files SET rel_path=? WHERE id=?', nyRel, r.id);
            antal += 1;
          } catch {
            // Stien findes allerede i kataloget; skanningen rydder op.
          }
        }
      }
    }
    return antal;
  }

  _styredeTopmapper() {
    return [this.importMappe, 'Candidate', 'Discarded', 'Approved'];
  }

  _topFor(rating) {
    return rating === 'ubedomt' ? this.importMappe : BEDOEMMELSESMAPPE[rating];
  }

  abs(rel) {
    return join(this.root, rel);
  }

  now() {
    return Date.now();
  }

  // ---------- Scanning og synkronisering ----------

  // Koerer en fuld afstemning mellem disk og database. Idempotent, saa
  // watcheren kan kalde den ved enhver aendring. Den synkrone udgave bruges
  // af testene; appen bruger syncAsync, som ikke holder hovedprocessen.
  sync() {
    // Er drevet ikke tilsluttet, ligner biblioteket en tom mappe, og en
    // synkronisering ville markere hver eneste fil som forsvundet. Meld
    // fra og lad kataloget staa uroert, saa bedoemmelser, serier og
    // virtuelle kopier overlever at et drev er taget ud.
    if (!libraryAvailable(this.root)) {
      return { changed: 0, edited: 0, unavailable: true };
    }
    const res = this._afstem(new Map(walkImages(this.root, this.inkluder).map((f) => [f.rel, f])), null);
    this._ryddEfterSkanning();
    return res;
  }

  // Efter en skanning: tomme mapper i Import og Candidate, fx efter filer er
  // flyttet i Finder, slettes, naar de har vaeret tomme et stykke tid.
  _ryddEfterSkanning() {
    if (!this.inkluder) return;
    try {
      this.ryddTommeMapper({ minAlderMs: TOM_MAPPE_ALDER_MS });
    } catch {
      // En mappe der ikke kan slettes, maa ikke vaelte skanningen.
    }
  }

  // Det samme, men filsystemet laeses uden at blokere: mapperne, filernes
  // stoerrelse og tid, og hashen af de filer der er nye eller aendrede. Selve
  // afstemningen mod databasen er hurtig og koerer til sidst i ét stykke.
  async syncAsync() {
    if (!libraryAvailable(this.root)) {
      return { changed: 0, edited: 0, unavailable: true };
    }
    const liste = await walkImagesAsync(this.root, this.inkluder);
    const kendte = new Map(this.db.all('SELECT rel_path, size, mtime FROM files').map((r) => [r.rel_path, r]));
    const skalHashes = liste.filter((f) => {
      const k = kendte.get(f.rel);
      return !k || k.size !== f.size || k.mtime !== f.mtime;
    });
    const hashes = new Map();
    await mapGraense(skalHashes, 8, async (f) => {
      try {
        hashes.set(f.rel, await quickHashAsync(this.abs(f.rel), f.size));
      } catch {
        hashes.set(f.rel, null); // kunne ikke laeses; springes over
      }
    });
    // Drevet kan vaere taget ud mens der blev laest. Saa er listen tom, og
    // en afstemning ville markere alt som forsvundet.
    if (!libraryAvailable(this.root)) return { changed: 0, edited: 0, unavailable: true };
    const res = this._afstem(new Map(liste.map((f) => [f.rel, f])), hashes);
    this._ryddEfterSkanning();
    return res;
  }

  // hashes: forudberegnede hashes fra syncAsync, eller null.
  _afstem(disk, hashes) {
    const hashAf = (rel, size) => {
      if (hashes && hashes.has(rel)) {
        const h = hashes.get(rel);
        if (h === null) throw new Error('unreadable');
        return h;
      }
      return quickHash(this.abs(rel), size);
    };
    const dbFiles = this.db.all('SELECT * FROM files');
    const missing = [];
    const changedFileIds = [];
    const editedFileIds = [];

    this.db.transaction(() => {
      for (const row of dbFiles) {
        const d = disk.get(row.rel_path);
        if (!d) {
          // Listen over disken kan vaere aeldre end databasen: er filen
          // flyttet af appen, mens der blev skannet (fx en bedoemmelse),
          // staar den paa sin nye plads i databasen og paa disken, bare ikke
          // i listen. Den er ikke forsvundet.
          if (row.present && !existsSync(this.abs(row.rel_path))) missing.push(row);
          continue;
        }
        disk.delete(row.rel_path);
        if (!row.present) {
          this.db.run('UPDATE files SET present=1 WHERE id=?', row.id);
          changedFileIds.push(row.id);
        }
        if (d.size !== row.size || d.mtime !== row.mtime) {
          let hash = row.hash;
          try {
            hash = hashAf(row.rel_path, d.size);
          } catch {
            continue;
          }
          const contentChanged = d.size !== row.size || hash !== row.hash;
          this.db.run(
            'UPDATE files SET size=?, mtime=?, hash=? WHERE id=?',
            d.size, d.mtime, hash, row.id
          );
          if (contentChanged) {
            this._markEdited(row.id);
            editedFileIds.push(row.id);
            changedFileIds.push(row.id);
          }
        }
      }

      // Flytte-detektering: manglende fil + ny fil med samme signatur.
      const newEntries = [...disk.values()];
      const newBySig = new Map();
      for (const n of newEntries) {
        // Det samme den anden vej: en fil i listen, som appen har flyttet
        // siden, er ikke en ny fil.
        if (!existsSync(this.abs(n.rel))) {
          disk.delete(n.rel);
          continue;
        }
        let hash;
        try {
          hash = hashAf(n.rel, n.size);
        } catch {
          continue;
        }
        n.hash = hash;
        const sig = `${n.size}:${hash}`;
        if (!newBySig.has(sig)) newBySig.set(sig, []);
        newBySig.get(sig).push(n);
      }
      for (const m of missing) {
        const sig = `${m.size}:${m.hash}`;
        const cands = newBySig.get(sig);
        if (cands && cands.length) {
          const n = cands.shift();
          disk.delete(n.rel);
          this.db.run(
            'UPDATE files SET rel_path=?, mtime=?, present=1 WHERE id=?',
            n.rel, n.mtime, m.id
          );
          changedFileIds.push(m.id);
        } else {
          this.db.run('UPDATE files SET present=0 WHERE id=?', m.id);
        }
      }

      // Filerne pr. mappe, bygget én gang. Foer blev hver ny fil slaaet op
      // med en LIKE over alle filer i kataloget, saa en foerste skanning af
      // 15.000 billeder tog 11 sekunder og voksede med kvadratet.
      const mappeIndeks = this._mappeIndeks();
      // Resterende nye filer: stack paa eksisterende billede eller opret nyt.
      // Korteste stier foerst, saa grundfiler oprettes foer deres afledte
      // varianter og stacking rammer rigtigt ved foerste scanning.
      const nyeFiler = [...disk.values()].sort(
        (a, b) => a.rel.length - b.rel.length || a.rel.localeCompare(b.rel)
      );
      for (const n of nyeFiler) {
        if (n.hash === undefined) continue; // kunne ikke laeses
        const fileId = this.db.run(
          'INSERT INTO files(rel_path, size, mtime, hash, present, created_at) VALUES(?,?,?,?,1,?)',
          n.rel, n.size, n.mtime, n.hash, this.now()
        ).lastInsertRowid;

        const stackImage = this._findStackTarget(n.rel, mappeIndeks);
        if (stackImage) {
          this._stakSomVersion(stackImage, fileId, { ny: true });
        } else {
          const imageId = this.db.run(
            'INSERT INTO images(master_file_id, created_at) VALUES(?,?)',
            fileId, this.now()
          ).lastInsertRowid;
          this.db.run(
            'INSERT INTO versions(image_id, file_id, name, is_master, created_at) VALUES(?,NULL,?,1,?)',
            imageId, 'Original', this.now()
          );
        }
        this._indeksTilfoej(mappeIndeks, fileId, n.rel);
        changedFileIds.push(fileId);
      }
      if (this._tilknytArbejdsmapper()) changedFileIds.push(-1);
      if (this._importErUbedoemt()) changedFileIds.push(-1);
      if (this._retVersionsnavne()) changedFileIds.push(-1);
      if (this._kandidatRedigeringer()) changedFileIds.push(-1);
    });

    if (changedFileIds.length || missing.length) this.emit('changed');
    if (editedFileIds.length) this.emit('files-edited', editedFileIds);
    return { changed: changedFileIds.length, edited: editedFileIds.length, unavailable: false };
  }

  // Filen er aendret paa disken, saa billedet ligger til redigering igen.
  // Faerdig-maerket ryddes med: er der lige gemt en ny udgave, er arbejdet
  // ikke overstaaet, og de to trin kan ikke gaelde samtidig.
  _markEdited(fileId) {
    // Kun godkendte billeder har Edits. En aendret fil goer ikke et billede
    // "faerdigt" laengere, og har vi set hvilket program billedet blev aabnet
    // i, er det programmets navn statussen. Kendes det ikke, har billedet
    // Edits uden et programnavn: appen finder ikke selv paa et navn.
    const rows = this.db.all(
      `SELECT v.id, v.image_id, v.editor FROM versions v
       JOIN images i ON i.id = v.image_id
       WHERE v.rating='godkendt' AND (v.file_id=? OR (v.file_id IS NULL AND i.master_file_id=?))`,
      fileId, fileId
    );
    for (const r of rows) {
      const editor = r.editor || this._sidsteEditor(r.image_id);
      this.db.run(
        'UPDATE versions SET finished=0, edited=1, editor=? WHERE id=?',
        editor ?? null, r.id
      );
    }
  }

  // Finder det billede en ny, afledt fil hoerer til: samme mappe og et
  // stem der starter med et eksisterende billedes stem (fx
  // "IMG_1234-gigapixel.tif" hoerer til "IMG_1234.CR2").
  _mappeIndeks() {
    const indeks = new Map();
    for (const f of this.db.all('SELECT id, rel_path FROM files WHERE present=1')) {
      this._indeksTilfoej(indeks, f.id, f.rel_path);
    }
    return indeks;
  }

  _indeksTilfoej(indeks, id, relPath) {
    const dir = posix.dirname(relPath);
    const liste = indeks.get(dir);
    if (liste) liste.push({ id, rel_path: relPath });
    else indeks.set(dir, [{ id, rel_path: relPath }]);
  }

  // Gør filen til en version af billedet stackImage peger paa.
  _stakSomVersion(stackImage, fileId, { ny = false } = {}) {
    // En ny version arver originalens bedoemmelse. Er den godkendt, er
    // en fil i Edits "under redigering", og en fil i Master gør
    // billedet "faerdigt" (originalen faar det trin med).
    const arvet = this.db.get(
      'SELECT rating FROM versions WHERE image_id=? AND is_master=1', stackImage.imageId
    )?.rating ?? 'ubedomt';
    const godkendt = arvet === 'godkendt';
    const faerdig = godkendt && stackImage.kind === 'master';
    // Status er det program billedet senest blev aabnet i. Kendes det
    // ikke, faar filen ingen status; appen finder ikke selv paa et navn.
    const editor = godkendt && stackImage.kind === 'edit' ? this._sidsteEditor(stackImage.imageId) : null;
    this.db.run(
      'INSERT INTO versions(image_id, file_id, name, is_master, rating, edited, finished, editor, created_at) VALUES(?,?,?,0,?,?,?,?,?)',
      stackImage.imageId, fileId, stackImage.versionName, arvet,
      godkendt && stackImage.kind === 'edit' ? 1 : 0, faerdig ? 1 : 0, editor, this.now()
    );
    // Har billedet en redigering, har originalen den ogsaa, medmindre
    // vaerket er faerdigt.
    if (godkendt && stackImage.kind === 'edit') {
      this.db.run(
        'UPDATE versions SET edited=1, editor=COALESCE(editor, ?) WHERE image_id=? AND is_master=1 AND finished=0',
        editor, stackImage.imageId
      );
    }
    if (faerdig) {
      this.db.run(
        'UPDATE versions SET edited=0, finished=1 WHERE image_id=? AND is_master=1',
        stackImage.imageId
      );
      // En ny fil i Master: vaerket er blevet til. Teksterne kan skrives.
      if (ny) this.emit('ny-master', stackImage.imageId);
    }
  }

  // Mappen bestemmer: en fil i et vaerks Edits eller Master hoerer til
  // vaerkets original, ogsaa naar filen var i kataloget i forvejen og er
  // flyttet derind (saa den beholdt sin egen identitet som et ubedoemt
  // billede og dukkede op i Sort i stedet for i Edit). Returnerer antallet.
  _tilknytArbejdsmapper() {
    const filer = this.db.all(
      `SELECT id, rel_path FROM files WHERE present=1
         AND (rel_path LIKE 'Approved/%/Edits/%' OR rel_path LIKE 'Approved/%/Masters/%')`
    );
    let antal = 0;
    for (const f of filer) {
      const maal = this._arbejdsmappeMaal(f.rel_path);
      if (!maal) continue;
      const nu = this._imageForFile(f.id);
      if (!nu || nu.imageId === maal.imageId) continue;
      const egetBillede = this.db.get('SELECT id FROM images WHERE id=? AND master_file_id=?', nu.imageId, f.id);
      if (egetBillede) {
        // Filen var sit eget billede: det billede (og dets virtuelle kopier)
        // forsvinder, og filen bliver en version af vaerket.
        this.db.run('DELETE FROM images WHERE id=?', nu.imageId);
      } else {
        this.db.run('DELETE FROM versions WHERE file_id=?', f.id);
      }
      this._stakSomVersion(maal, f.id);
      antal += 1;
    }
    return antal;
  }

  // En version der engang var et billede for sig (fx en PSD der er flettet
  // ind i sit vaerk), hedder stadig "Original". Den faar sit navn fra filen:
  // det der staar efter originalens navn (*sketch+pencil*), ellers hele
  // filnavnet uden endelse. Returnerer antallet af omdoebte.
  // Med versionIds: de versioner faar navn efter billedets nuvaerende
  // original, fx efter en fletning (Sky-Pano-denoise-neo hedder denoise-neo
  // i Sky-Pano, ogsaa naar den foerst hed neo i Sky-Pano-denoise).
  _retVersionsnavne(versionIds = null) {
    const rows = this.db.all(
      `SELECT v.id, f.rel_path, mf.rel_path AS master_rel FROM versions v
       JOIN files f ON f.id = v.file_id
       JOIN images i ON i.id = v.image_id
       JOIN files mf ON mf.id = i.master_file_id
       WHERE v.is_master=0 AND ${versionIds == null ? "v.name='Original'" : `v.id IN (${versionIds.map(() => '?').join(',') || 'NULL'})`}`,
      ...(versionIds || [])
    );
    for (const r of rows) {
      const stem = stemOf(posix.basename(r.rel_path));
      const mStem = stemOf(posix.basename(r.master_rel));
      const rest = stem.startsWith(mStem) ? stem.slice(mStem.length).replace(/^[-_. ()]+|[)]+$/g, '') : '';
      this.db.run('UPDATE versions SET name=? WHERE id=?', rest || stem, r.id);
    }
    return rows.length;
  }

  // Kandidaternes filer i Candidate, pr. mappe og navn til foerste
  // bindestreg: { noegle -> [{ vid, rating, rel }] }.
  _kandidatGrupper() {
    const grupper = new Map();
    for (const r of this.db.all(
      `SELECT v.id AS vid, v.rating, f.rel_path FROM versions v
       JOIN images i ON i.id = v.image_id JOIN files f ON f.id = i.master_file_id
       WHERE v.is_master=1 AND f.present=1 AND f.rel_path LIKE 'Candidate/%'`
    )) {
      const k = `${posix.dirname(r.rel_path)}/${vaerkNavnFra(stemOf(posix.basename(r.rel_path))).toLowerCase()}`;
      if (!grupper.has(k)) grupper.set(k, []);
      grupper.get(k).push({ vid: r.vid, rating: r.rating, rel: r.rel_path });
    }
    return grupper;
  }

  // En ny fil ved siden af en kandidat, med samme navn til foerste
  // bindestreg (Strand-tp.tif ved Strand.cr2), er en redigering af den og
  // bliver selv kandidat. Returnerer antallet.
  _kandidatRedigeringer() {
    let antal = 0;
    for (const g of this._kandidatGrupper().values()) {
      if (!g.some((x) => x.rating === 'kandidat')) continue;
      for (const x of g) {
        if (x.rating !== 'ubedomt') continue;
        this.db.run("UPDATE versions SET rating='kandidat' WHERE id=?", x.vid);
        antal += 1;
      }
    }
    return antal;
  }

  // Godkendes eller kasseres en kandidat, foelger dens redigeringer i
  // Candidate med. Returnerer versionIds plus deres.
  medKandidatRedigeringer(versionIds) {
    const ids = new Set(versionIds);
    const grupper = [...this._kandidatGrupper().values()];
    for (const id of versionIds) {
      const g = grupper.find((x) => x.some((y) => y.vid === id));
      if (!g) continue;
      for (const y of g) if (y.rating === 'kandidat') ids.add(y.vid);
    }
    return [...ids];
  }

  // Mappen er sandheden: en fil i Import er ikke bedoemt og har ingen
  // versioner, ogsaa naar den er flyttet tilbage dertil i Finder for at
  // starte forfra. Bedoemmelsen, Edited, Finished og programmet nulstilles.
  // En redigering der laa som version af et andet billede, bliver sit eget
  // billede, og et billede hvis original ligger i Import, slipper sine
  // versioner: virtuelle kopier og versioner hvis fil er vaek, slettes, og
  // filer der ligger andre steder, bliver deres egne billeder.
  // Returnerer antallet af aendrede versioner.
  _importErUbedoemt() {
    if (!this.mappestyring || !this.importMappe) return 0;
    const praefiks = `${this.importMappe}/`;
    const iImport = (rel) => rel.startsWith(praefiks);
    let antal = 0;
    const egetBillede = (versionId, fileId, nulstil) => {
      const imageId = this.db.run('INSERT INTO images(master_file_id, created_at) VALUES(?,?)', fileId, this.now()).lastInsertRowid;
      this.db.run("UPDATE versions SET image_id=?, is_master=1, file_id=NULL, name='Original' WHERE id=?", imageId, versionId);
      if (nulstil) this.db.run("UPDATE versions SET rating='ubedomt', edited=0, finished=0, editor=NULL WHERE id=?", versionId);
      antal += 1;
    };
    // En version med sin egen fil i Import.
    for (const v of this.db.all(
      `SELECT v.id, v.file_id, f.rel_path FROM versions v JOIN files f ON f.id = v.file_id
       WHERE v.is_master=0 AND f.present=1`
    )) {
      if (iImport(v.rel_path) && !this.db.get('SELECT id FROM images WHERE master_file_id=?', v.file_id)) {
        egetBillede(v.id, v.file_id, true);
      }
    }
    // Et billede hvis original ligger i Import.
    for (const b of this.db.all(
      'SELECT i.id, f.rel_path FROM images i JOIN files f ON f.id = i.master_file_id WHERE f.present=1'
    )) {
      if (!iImport(b.rel_path)) continue;
      for (const v of this.db.all(
        `SELECT v.id, v.file_id, f.present, f.rel_path FROM versions v LEFT JOIN files f ON f.id = v.file_id
         WHERE v.image_id=? AND v.is_master=0`, b.id
      )) {
        if (v.file_id && v.present && !this.db.get('SELECT id FROM images WHERE master_file_id=?', v.file_id)) {
          egetBillede(v.id, v.file_id, iImport(v.rel_path));
        } else {
          this.db.run('DELETE FROM versions WHERE id=?', v.id);
          antal += 1;
        }
      }
      antal += this.db.run(
        `UPDATE versions SET rating='ubedomt', edited=0, finished=0, editor=NULL
         WHERE image_id=? AND is_master=1
           AND (rating != 'ubedomt' OR edited=1 OR finished=1 OR editor IS NOT NULL)`, b.id
      ).changes;
    }
    return antal;
  }

  // En fil i Edits eller Master i en arbejdsmappe hoerer til originalen i
  // samme arbejdsmappes Original, uanset hvad den hedder.
  _arbejdsmappeMaal(rel, indeks) {
    const am = arbejdsmappeFor(rel);
    if (!am || (am.del !== 'Edits' && am.del !== 'Masters')) return null;
    const originalDir = `Approved/${am.work}/Original`;
    const kandidater = indeks
      ? (indeks.get(originalDir) || [])
      : this.db.all(
        'SELECT id, rel_path FROM files WHERE present=1 AND rel_path LIKE ?',
        `${originalDir}/%`
      );
    for (const k of kandidater) {
      const owner = this._imageForFile(k.id);
      if (!owner) continue;
      const stem = stemOf(posix.basename(rel));
      const arbejdStem = am.work;
      const rest = stem.startsWith(arbejdStem) ? stem.slice(arbejdStem.length).replace(/^[-_. ()]+|[)]+$/g, '') : '';
      const versionName = am.del === 'Masters' ? 'Master' : (rest || stem);
      return { imageId: owner.imageId, versionName, kind: am.del === 'Masters' ? 'master' : 'edit' };
    }
    return null;
  }

  _findStackTarget(rel, indeks = null) {
    const iArbejdsmappe = this._arbejdsmappeMaal(rel, indeks);
    if (iArbejdsmappe) return iArbejdsmappe;
    const dir = posix.dirname(rel);
    const stem = stemOf(posix.basename(rel));
    const prefix = dir === '.' ? '' : `${dir}/`;
    const siblings = indeks
      ? (indeks.get(dir) || [])
      : this.db.all(
        `SELECT f.id, f.rel_path FROM files f
         WHERE f.present=1 AND f.rel_path LIKE ? AND f.rel_path NOT LIKE ?`,
        `${prefix}%`, `${prefix}%/%`
      );
    let best = null;
    for (const s of siblings) {
      if (s.rel_path === rel) continue; // ikke matche sig selv
      const sStem = stemOf(posix.basename(s.rel_path));
      if (sStem === stem) {
        // Samme navn, anden filtype: hoerer sammen, men kun naar billedet er
        // godkendt. Et billede der ikke er godkendt, har ingen versioner.
        if ((!best || sStem.length > best.stemLen) && this._ejerGodkendt(s.id)) {
          best = { fileId: s.id, stemLen: sStem.length, suffix: '' };
        }
      } else if (
        stem.startsWith(sStem) &&
        /^[-_. ()]/.test(stem.slice(sStem.length)) &&
        erRedigeretUdgave(stem.slice(sStem.length), extOf(rel), extOf(s.rel_path))
      ) {
        if ((!best || sStem.length > best.stemLen) && this._ejerGodkendt(s.id)) {
          best = { fileId: s.id, stemLen: sStem.length, suffix: stem.slice(sStem.length) };
        }
      }
    }
    if (!best) return null;
    const owner = this._imageForFile(best.fileId);
    if (!owner) return null;
    const suffix = best.suffix.replace(/^[-_. ()]+|[)]+$/g, '');
    const versionName = suffix || extOf(rel).toUpperCase();
    return { imageId: owner.imageId, versionName, kind: 'edit' };
  }

  // Er originalen til billedet som filen hoerer til godkendt? Kun et godkendt
  // billede har versioner.
  _ejerGodkendt(fileId) {
    const owner = this._imageForFile(fileId);
    if (!owner) return false;
    return this.db.get(
      'SELECT rating FROM versions WHERE image_id=? AND is_master=1', owner.imageId
    )?.rating === 'godkendt';
  }

  _imageForFile(fileId) {
    const asMaster = this.db.get('SELECT id FROM images WHERE master_file_id=?', fileId);
    if (asMaster) return { imageId: asMaster.id };
    const asVersion = this.db.get('SELECT image_id FROM versions WHERE file_id=?', fileId);
    if (asVersion) return { imageId: asVersion.image_id };
    return null;
  }

  // ---------- Liste og filtre ----------

  // Returnerer grid-raekker: en raekke pr. version.
  listVersions(filter = {}) {
    const where = ['f.present=1'];
    const params = [];
    if (filter.folder) {
      where.push("(f.rel_path LIKE ? ESCAPE '\\')");
      params.push(`${escapeLike(filter.folder)}/%`);
    }
    if (!filter.visKasserede) {
      where.push("v.rating != 'kasseret'");
    }
    if (filter.kunKasserede) {
      where.push("v.rating = 'kasseret'");
    }
    if (filter.kunGodkendte) where.push("v.rating = 'godkendt'");
    if (filter.kunKandidater) where.push("v.rating = 'kandidat'");
    if (filter.kunRedigerede) where.push('v.edited = 1');
    if (filter.kunFaerdige) where.push('v.finished = 1');
    if (filter.serieId) {
      where.push('i.series_id = ?');
      params.push(filter.serieId);
    }
    if (filter.keyword) {
      where.push('f.id IN (SELECT file_id FROM keywords WHERE word = ?)');
      params.push(filter.keyword);
    }
    if (filter.fileIds) {
      if (!filter.fileIds.length) return [];
      where.push(`f.id IN (${filter.fileIds.map(() => '?').join(',')})`);
      params.push(...filter.fileIds);
    }
    const order = 'f.mtime DESC';
    const rows = this.db.all(
      `SELECT v.id AS version_id, v.image_id, v.name AS version_name, v.is_master,
              v.rating, v.edited, v.finished, v.editor,
              f.id AS file_id, f.rel_path, f.mtime, f.size, f.rotation,
              i.series_id, s.name AS series_name,
              (SELECT COUNT(*) FROM versions v2 WHERE v2.image_id = v.image_id) AS version_count
       FROM versions v
       JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       LEFT JOIN series s ON s.id = i.series_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${order}, v.is_master DESC, v.id ASC`,
      ...params
    );
    // Ved soegning bevarer vi relevans-raekkefoelgen fra fileIds; ellers
    // sorteres navne naturligt (2 foer 19 foer 199) med dansk collator.
    if (filter.fileIds && filter.orderByFileIds) {
      const pos = new Map(filter.fileIds.map((id, idx) => [id, idx]));
      rows.sort((a, b) => (pos.get(a.file_id) ?? 1e9) - (pos.get(b.file_id) ?? 1e9));
    } else if (filter.sort !== 'dato') {
      // Efter filnavn, ikke hele stien: en bedoemmelse flytter filen til en
      // anden mappe, og billedet maa ikke hoppe til en ny plads i gitteret,
      // for saa mister man pladsen midt i en gennemgang.
      rows.sort((a, b) =>
        daCollator.compare(posix.basename(a.rel_path), posix.basename(b.rel_path))
        || daCollator.compare(a.rel_path, b.rel_path)
        || (b.is_master - a.is_master)
        || (a.version_id - b.version_id));
    }
    // Beskaeringen og programmet staar i filnavnet, saa de foelger med naar
    // filen omdoebes.
    for (const r of rows) {
      // En forstoerrelse i Edits har beskaeringens format i navnet
      // ("Roofs 2-3-giga.tif") og faar det samme maerke som den.
      const giga = this._gigaDele(r.rel_path);
      r.crop = beskaeringFraSti(r.rel_path) || (giga ? giga.token.replace('-', ':') : null);
      const editor = editorFraSti(r.rel_path);
      if (editor) {
        r.editor = editor;
        r.edited = 1;
      }
    }
    if (!filter.fase) return rows;
    const fase = Number(filter.fase);
    const ud = this._filtrerFase(rows, fase);
    // Fase 4: om der er en printfil, og hvor stor den er. Print files
    // skannes ikke, saa det slaas op paa disken.
    if (fase === 4) {
      const klar = this._faerdigeTilProduct(rows);
      for (const r of ud) {
        r.klar_product = klar.has(r.image_id);
        r.printfil = this._printfilInfo(r.rel_path);
        r.giga = Boolean(this._gigaDele(r.rel_path));
        // Kopien til Gigapixel ligger ogsaa i Edits, men er ikke stoerre.
        const st = r.giga ? null : this._nyesteGiga(this._printDele(r.rel_path)?.forstoerrelser || []);
        r.forstoerrelse = st && st.size > r.size ? st.rel_path : null;
        // Den nyeste -giga-fil, ogsaa naar den endnu ikke er stoerre (kopien
        // der er sendt til Gigapixel): listen viser dens maal.
        r.giga_fil = st ? { id: st.id, rel: st.rel_path, mtime: st.mtime, size: st.size } : null;
        r.for_stor = st ? this.gigaStatus(st) === 'stor' : false;
      }
    }
    // Kaeden master -> beskaering -> -giga -> printfil: er et led nyere end
    // det naeste, er det naeste lavet af en gammel udgave.
    if (fase === 3 || fase === 4) {
      for (const r of ud) {
        if (r.giga || !r.crop || r.crop === 'free') continue;
        const f = [];
        const master = this.masterFil(r.image_id);
        if (master && master.id !== r.file_id && master.mtime > r.mtime + FORAELDET_MS) f.push('master');
        if (fase === 4) {
          if (r.giga_fil && r.giga_fil.mtime + FORAELDET_MS < r.mtime) f.push('giga');
          const kilde = r.giga_fil && r.giga_fil.mtime > r.mtime ? r.giga_fil.mtime : r.mtime;
          if (r.printfil && r.printfil.mtime + FORAELDET_MS < kilde) f.push('print');
        }
        r.foraeldet = f.length ? { led: f, masterMtime: master?.mtime ?? null } : null;
      }
    }
    return ud;
  }

  // En beskaering i Master som print: vaerket, navnet uden format, formatet
  // ("2-3") og forstoerrelserne af den i Edits ("Desert 2-3-giga.tif" fra
  // Gigapixel, med eller uden bindestreg, store eller smaa bogstaver),
  // stoerste fil foerst. En fri beskaering har intet printformat.
  _printDele(rel) {
    const m = /^Approved\/([^/]+)\/Masters\/([^/]+)$/.exec(rel);
    if (!m) return null;
    const crop = beskaeringFraSti(rel);
    const token = crop && crop !== 'free' ? crop.replace(':', '-') : null;
    const base = stemOf(navnMedBeskaering(m[2], null));
    let forstoerrelser = [];
    if (token) {
      const start = `${base} ${token}`.toLowerCase();
      forstoerrelser = this.db.all(
        "SELECT id, rel_path, size, mtime FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\'",
        `Approved/${escapeLike(m[1])}/Edits/%`
      ).filter((f) => {
        const stem = stemOf(posix.basename(f.rel_path)).toLowerCase();
        return stem.startsWith(start) && /^[-_ ]*giga/.test(stem.slice(start.length));
      }).sort((a, b) => b.size - a.size);
    }
    return { work: m[1], base, token, forstoerrelser };
  }

  // Hele kaeden af en beskaering i Master: beskaeringen, dens -giga-filer i
  // Edits og dens printfil. Det er det minus i Crop fjerner.
  cropKaede(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    if (!f || !f.present) throw new Error('The crop is not available right now');
    const d = this._printDele(f.rel_path);
    if (!d || !d.token) throw new Error('Only crops in the Masters folder can be removed here');
    const filer = [{ rel: f.rel_path, art: 'crop' }];
    for (const g of d.forstoerrelser) filer.push({ rel: g.rel_path, art: 'giga' });
    const print = this._printfilInfo(f.rel_path);
    if (print) filer.push({ rel: print.rel, art: 'print' });
    // En printfil fra foer 0.41, da den var en PNG.
    const png = `Approved/${d.work}/Print files/${gammelPrintfilNavn(d.base, d.token)}`;
    if (existsSync(this.abs(png))) filer.push({ rel: png, art: 'print' });
    // Canvas-masteren (canvasKanter.mjs) hoerer ogsaa til beskaeringen.
    const canvas = `Approved/${d.work}/Print files/${d.base} ${d.token} canvas.tif`;
    if (existsSync(this.abs(canvas))) filer.push({ rel: canvas, art: 'print' });
    return filer;
  }

  // En forstoerrelse i Edits af en beskaering: "Desert 2-3-giga.tif", eller
  // det Gigapixel selv gemmer ("Desert 2-3-giga-gigapixel-4x.tif"). Navnet
  // uden format, og formatet. Det er den printfilen laves af.
  _gigaDele(rel) {
    const m = /^Approved\/([^/]+)\/Edits\/([^/]+)$/.exec(rel);
    if (!m) return null;
    const stem = stemOf(m[2]);
    const g = /^(.*\S)[ _](1-1|2-3|3-2|1-2|2-1)[-_ ]*giga/i.exec(stem);
    if (!g) return null;
    return { work: m[1], base: g[1], token: g[2] };
  }

  // ---------- For store forstoerrelser ----------

  // Det Gigapixel skal forstoerre til i formatet (token "2-3"), fra den
  // nuvaerende prisliste: det stoerste print ved 300 DPI.
  _gigaMaalFor(token) {
    return gigapixelMaal(token, stoersteLangside(String(token).replace('-', ':')));
  }

  // Alle -giga-filer i Edits: { id, rel_path, mtime, size, token }.
  gigaFiler() {
    return this.db.all(
      "SELECT id, rel_path, mtime, size FROM files WHERE present=1 AND rel_path LIKE 'Approved/%/Edits/%'"
    ).map((f) => ({ ...f, token: this._gigaDele(f.rel_path)?.token })).filter((f) => f.token);
  }

  // De -giga-filer, hvis pixelmaal ikke er maalt (eller er aendret siden).
  gigaUdenMaal() {
    const kendt = new Map(this.db.all('SELECT file_id, mtime FROM pixelmaal').map((x) => [x.file_id, x.mtime]));
    return this.gigaFiler().filter((f) => kendt.get(f.id) !== f.mtime);
  }

  gemPixelmaal(fileId, mtime, maal) {
    this.db.run(
      'INSERT INTO pixelmaal(file_id, mtime, bredde, hoejde) VALUES(?,?,?,?) ON CONFLICT(file_id) DO UPDATE SET mtime=excluded.mtime, bredde=excluded.bredde, hoejde=excluded.hoejde',
      fileId, mtime, maal?.bredde ?? null, maal?.hoejde ?? null
    );
  }

  // 'ok', 'lille' eller 'stor' for en -giga-fil ({ id, mtime, rel_path }),
  // eller null naar den ikke er maalt endnu.
  gigaStatus(f) {
    const pm = this.db.get('SELECT mtime, bredde, hoejde FROM pixelmaal WHERE file_id=?', f.id);
    if (!pm || pm.mtime !== f.mtime || !pm.bredde) return null;
    const token = this._gigaDele(f.rel_path)?.token;
    return token ? forstoerrelseStatus({ bredde: pm.bredde, hoejde: pm.hoejde }, this._gigaMaalFor(token)) : null;
  }

  // Er filen (absolut sti) en -giga, der er stoerre end maalet?
  erForStorGiga(abs) {
    const rel = String(abs).startsWith(`${this.root}/`) ? String(abs).slice(this.root.length + 1) : null;
    if (!rel) return false;
    const f = this.db.get('SELECT id, mtime, rel_path FROM files WHERE rel_path=? AND present=1', rel);
    return f ? this.gigaStatus(f) === 'stor' : false;
  }

  _nyesteGiga(liste) {
    return liste.reduce((m, g) => (!m || g.mtime > m.mtime ? g : m), null);
  }

  // Den -giga en printfil laves af: den nyeste, der ikke er for stor, helst
  // en der er stoerre end beskaeringen (kopien til Gigapixel er ikke).
  _gigaTilPrint(liste, kropBytes = 0) {
    const brugbare = liste.filter((g) => this.gigaStatus(g) !== 'stor')
      .sort((a, b) => b.mtime - a.mtime);
    return brugbare.find((g) => g.size > kropBytes) || brugbare[0] || null;
  }

  // Beskaeringerne i Masters, hvis nyeste -giga er stoerre end maalet:
  // rel_path pr. beskaering.
  _forStoreBeskaeringer() {
    return new Set(this.forStoreForstoerrelser().map((x) => x.rel));
  }

  // Til Print: { rel, fileId, giga, bytes } pr. beskaering med en for stor
  // nyeste forstoerrelse. bytes er alle dens for store -giga-filer.
  forStoreForstoerrelser() {
    const grupper = new Map();
    for (const g of this.gigaFiler()) {
      const d = this._gigaDele(g.rel_path);
      const noegle = `${d.work}|${d.base} ${d.token}`.toLowerCase();
      if (!grupper.has(noegle)) grupper.set(noegle, { d, filer: [] });
      grupper.get(noegle).filer.push(g);
    }
    const ud = [];
    for (const { d, filer } of grupper.values()) {
      const nyeste = this._nyesteGiga(filer);
      if (this.gigaStatus(nyeste) !== 'stor') continue;
      const start = `${d.base} ${d.token}`.toLowerCase();
      const krop = this.db.all(
        "SELECT id, rel_path FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\'",
        `Approved/${escapeLike(d.work)}/Masters/%`
      ).find((x) => stemOf(posix.basename(x.rel_path)).toLowerCase() === start);
      if (!krop) continue;
      const bytes = filer.filter((x) => this.gigaStatus(x) === 'stor').reduce((sum, x) => sum + x.size, 0);
      ud.push({ rel: krop.rel_path, fileId: krop.id, giga: nyeste.rel_path, bytes });
    }
    return ud.sort((a, b) => daCollator.compare(a.rel, b.rel));
  }

  // De for store -giga-filer til en beskaering (absolutte stier): de gaar
  // i papirkurven, naar beskaeringen sendes til Gigapixel igen.
  forStoreGigaerFor(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    const d = f ? this._printDele(f.rel_path) : null;
    if (!d?.token) return [];
    return d.forstoerrelser.filter((g) => this.gigaStatus(g) === 'stor').map((g) => this.abs(g.rel_path));
  }

  // Printfilen til en beskaering i Master eller en forstoerrelse i Edits:
  // { rel, bytes } eller null.
  _printfilInfo(rel) {
    const d = this._printDele(rel) || this._gigaDele(rel);
    if (!d || !d.token) return null;
    const printRel = `Approved/${d.work}/Print files/${printfilNavn(d.base, d.token)}`;
    try {
      const st = statSync(this.abs(printRel));
      return { rel: printRel, bytes: st.size, mtime: Math.floor(st.mtimeMs) };
    } catch {
      return null;
    }
  }

  // De -giga-filer der er nyere end deres printfil (eller ikke har en): dem
  // kan appen selv lave printfilen til, naar den har tjekket forstoerrelsen.
  autoPrintKandidater() {
    if (!this.mappestyring) return [];
    return this.listVersions({ fase: 4 })
      .filter((r) => r.giga && (!r.printfil || r.printfil.mtime < r.mtime))
      // En for stor forstoerrelse bliver aldrig til en printfil.
      .filter((r) => this.gigaStatus({ id: r.file_id, mtime: r.mtime, rel_path: r.rel_path }) !== 'stor')
      .map((r) => ({ versionId: r.version_id, rel: r.rel_path, mtime: r.mtime }));
  }

  // Hvad der skal til for at lave printfilen. Den laves af forstoerrelsen i
  // Edits (-giga), praecis den fil der er valgt. beskaering er filen i Master
  // den er lavet af, saa det kan ses om den faktisk er blevet stoerre.
  printMaal(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    if (!f || !f.present) throw new Error('The file is not available right now');
    const g = this._gigaDele(f.rel_path);
    if (g && this.gigaStatus(f) === 'stor') {
      throw new Error(`${posix.basename(f.rel_path)} is larger than the target. Enlarge the crop again in Gigapixel to the width in the right-hand column.`);
    }
    if (g) {
      const start = `${g.base} ${g.token}`.toLowerCase();
      const krop = this.db.all(
        "SELECT rel_path FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\'",
        `Approved/${escapeLike(g.work)}/Masters/%`
      ).find((x) => stemOf(posix.basename(x.rel_path)).toLowerCase() === start);
      return {
        kilde: this.abs(f.rel_path),
        mappe: join(this.root, 'Approved', g.work, 'Print files'),
        base: g.base,
        token: g.token,
        forstoerrelser: [],
        rotation: f.rotation || 0,
        beskaering: krop ? this.abs(krop.rel_path) : null,
      };
    }
    // En beskaering i Master: printfilen laves af dens stoerste -giga-fil,
    // aldrig af beskaeringen selv.
    const d = this._printDele(f.rel_path);
    if (d?.token) {
      const giga = this._gigaTilPrint(d.forstoerrelser, statSync(this.abs(f.rel_path)).size);
      if (!giga && d.forstoerrelser.length) {
        const st = this._nyesteGiga(d.forstoerrelser);
        throw new Error(`${posix.basename(st.rel_path)} is larger than the target. Enlarge the crop again in Gigapixel to the width in the right-hand column.`);
      }
      if (!giga) throw new Error('Not enlarged yet. Enlarge the crop in Gigapixel first; the print file is made from the -giga file.');
      const v2 = this.db.get('SELECT id FROM versions WHERE file_id=?', giga.id);
      if (v2) return this.printMaal(v2.id);
      throw new Error('The -giga file is not in the catalogue yet. Scan again.');
    }
    throw new Error('Print files are made from the enlargement in Edits (the file with -giga in its name)');
  }

  // ---------- Faser ----------
  //
  // 1 Sort: det der ikke er godkendt endnu (Import og Candidate).
  // 2 Edit: godkendte vaerker uden en master; originalen og redigeringerne.
  // 3 Crop: vaerker med en master; masteren og beskaeringerne.
  // 4 Print: beskaeringerne og forstoerrelserne, hver med sin printfil. Et
  // vaerk der kun saelges i sin egen form, faar en beskaering i det format.
  // 5 Product: vaerker med en master; én flise pr. vaerk. Det sidste tjek
  // foer shoppen.
  // 6 Shop: de vaerker der er publiceret i shoppen.
  // Fasen er ikke en status man saetter. Den foelger af mapperne.

  _mastersInfo() {
    const rows = this.db.all(
      `SELECT v.image_id, f.rel_path FROM versions v JOIN files f ON f.id = v.file_id
       WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'`
    );
    const medMaster = new Set();
    const medBeskaering = new Set();
    for (const r of rows) {
      if (!/^Approved\/[^/]+\/Masters\//.test(r.rel_path)) continue;
      medMaster.add(r.image_id);
      if (beskaeringFraSti(r.rel_path)) medBeskaering.add(r.image_id);
    }
    return { medMaster, medBeskaering };
  }

  // Vaerkerne der er publiceret i shoppen.
  _iShoppen() {
    return new Set(this.db.all("SELECT image_id FROM works WHERE woo_status='publish'").map((r) => r.image_id));
  }

  _skulpturer() {
    return new Set(this.db.all('SELECT image_id FROM works WHERE category=?', SKULPTUR).map((r) => r.image_id));
  }

  // Hoerer filen til en skulptur?
  _skulpturFil(fileId) {
    return Boolean(this.db.get(
      'SELECT 1 AS ok FROM versions v JOIN works w ON w.image_id = v.image_id WHERE v.file_id=? AND w.category=? LIMIT 1',
      fileId, SKULPTUR
    ));
  }

  // Vaerker der er faerdige i Crop og Print og derfor hoerer til i Product:
  // hvert af de fem formater er beskaaret eller slaaet fra, og hver
  // beskaering har en printfil der ikke er foraeldet (og er lavet af den
  // nuvaerende master). Et unikt vaerk (Paintings, Sculptures) saelges kun
  // som original og skal kun have én beskaering, uden printfil.
  _faerdigeTilProduct(rows) {
    const crops = this._productCrops(rows);
    const vaerker = new Map(this.db.all('SELECT image_id, category, formater_fra FROM works').map((w) => [w.image_id, w]));
    const faerdig = new Set();
    for (const imageId of new Set(rows.map((r) => r.image_id))) {
      if (!this._productGrunde(crops.get(imageId) || [], vaerker.get(imageId), imageId, true).length) faerdig.add(imageId);
    }
    return faerdig;
  }

  // Beskaeringerne i Master pr. vaerk, som Product kraever.
  _productCrops(rows) {
    const crops = new Map();
    for (const r of rows) {
      if (r.rating !== 'godkendt' || !r.crop || r.crop === 'free') continue;
      if (!/^Approved\/[^/]+\/Masters\//.test(r.rel_path)) continue;
      if (!crops.has(r.image_id)) crops.set(r.image_id, []);
      crops.get(r.image_id).push(r);
    }
    return crops;
  }

  // Hvorfor et vaerk ikke er i Product endnu: én linje pr. grund. Tom liste:
  // det er klar. foerste: stop ved den foerste grund (filteret).
  _productGrunde(liste, w, imageId, foerste = false) {
    const grunde = [];
    // En skulptur beskaeres ikke og trykkes ikke: masteren er nok.
    if (w?.category === SKULPTUR) return grunde;
    const master = this.masterFil(imageId);
    const frisk = (c) => !(master && master.id !== c.file_id && master.mtime > c.mtime + FORAELDET_MS);
    if (UNIQUE_CATEGORIES.has(w?.category)) {
      if (!liste.some(frisk)) {
        grunde.push(liste.length
          ? 'The crop is older than the master: crop it again (Crop)'
          : 'It is a unique work and needs one crop (Crop)');
      }
      return grunde;
    }
    let fra = [];
    try { fra = JSON.parse(w?.formater_fra || '[]'); } catch { fra = []; }
    const har = new Set(liste.map((c) => c.crop));
    for (const f of CROP_FORMATS) {
      if (!har.has(f) && !fra.includes(f)) {
        grunde.push(`${f} is neither cropped nor turned off (Crop)`);
        if (foerste) return grunde;
      }
    }
    const sorteret = [...liste].sort((a, b) => CROP_FORMATS.indexOf(a.crop) - CROP_FORMATS.indexOf(b.crop));
    for (const c of sorteret) {
      if (!frisk(c)) {
        grunde.push(`The ${c.crop} crop is older than the master: crop it again (Crop)`);
      } else {
        const print = this._printfilInfo(c.rel_path);
        if (!print) {
          grunde.push(`${c.crop} has no print file yet`);
        } else {
          const nyeste = (this._printDele(c.rel_path)?.forstoerrelser || []).reduce((m, g) => (!m || g.mtime > m.mtime ? g : m), null);
          if (nyeste && print.mtime + FORAELDET_MS < nyeste.mtime) {
            grunde.push(`The ${c.crop} print file is older than ${posix.basename(nyeste.rel_path)}: make the print file again`);
          } else if (print.mtime + FORAELDET_MS < c.mtime) {
            grunde.push(`The ${c.crop} print file is older than the crop: make the print file again`);
          }
        }
      }
      if (foerste && grunde.length) return grunde;
    }
    return grunde;
  }

  // Til panelet i Print: hvad der mangler, foer vaerket kommer i Product.
  hvorforIkkeProduct(imageId) {
    const rows = this.listVersions({ kunGodkendte: true }).filter((r) => r.image_id === imageId);
    const w = this.db.get('SELECT image_id, category, formater_fra, woo_status FROM works WHERE image_id = ?', imageId);
    const grunde = this._productGrunde(this._productCrops(rows).get(imageId) || [], w, imageId);
    return { klar: grunde.length === 0, iShoppen: w?.woo_status === 'publish', grunde };
  }

  _filtrerFase(rows, fase) {
    const { medMaster } = this._mastersInfo();
    const shop = this._iShoppen();
    const skulpturer = this._skulpturer();
    const iMaster = (r) => /^Approved\/[^/]+\/Masters\//.test(r.rel_path);
    const godk = (r) => r.rating === 'godkendt';
    switch (fase) {
      case 1: return rows.filter((r) => !godk(r));
      // Edit: godkendte vaerker uden master, og kandidaterne, som Stef kan
      // redigere for at afgoere om de er gode nok. De kan ikke blive master.
      case 2: return rows.filter((r) => (godk(r) && !medMaster.has(r.image_id)) || r.rating === 'kandidat');
      case 5:
      case 6: {
        // Én flise pr. vaerk: masteren uden et format i navnet, ellers den
        // foerste. Fase 5 er dem der ikke er publiceret endnu, fase 6 dem
        // der er.
        const valgt = new Map();
        // Product: foerst naar Crop og Print er faerdige.
        const faerdig = fase === 5 ? this._faerdigeTilProduct(rows) : null;
        for (const r of rows) {
          if (!godk(r) || !iMaster(r)) continue;
          if (shop.has(r.image_id) !== (fase === 6)) continue;
          if (faerdig && !faerdig.has(r.image_id)) continue;
          const nu = valgt.get(r.image_id);
          if (!nu || (nu.crop && !r.crop)) valgt.set(r.image_id, r);
        }
        const behold = new Set([...valgt.values()].map((r) => r.version_id));
        return rows.filter((r) => behold.has(r.version_id));
      }
      // Skulpturer hverken beskaeres eller trykkes, saa de springer Crop og
      // Print over.
      case 3: return rows.filter((r) => godk(r) && iMaster(r) && !shop.has(r.image_id) && !skulpturer.has(r.image_id));
      // Beskaeringerne i Master og forstoerrelserne af dem i Edits. Et
      // publiceret vaerk er kun med, saa laenge et format mangler sin
      // printfil, fx en ny beskaering lavet fra fase 6.
      // Ogsaa naar den nyeste forstoerrelse er stoerre end maalet (fx 1:1
      // efter at 120 x 120 cm forsvandt fra prislisten).
      case 4: {
        const forStor = this._forStoreBeskaeringer();
        return rows.filter((r) => godk(r) && !skulpturer.has(r.image_id)
          && ((iMaster(r) && r.crop && r.crop !== 'free') || this._gigaDele(r.rel_path))
          && (!shop.has(r.image_id) || !this._printfilInfo(r.rel_path) || forStor.has(r.rel_path)));
      }
      default: return rows;
    }
  }

  // Antal i hver fase: billeder i fase 1, vaerker i de andre.
  faseTal() {
    const { medMaster, medBeskaering } = this._mastersInfo();
    const shop = this._iShoppen();
    const skulpturer = this._skulpturer();
    const sort = this.db.get(
      `SELECT COUNT(*) AS c FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = i.master_file_id
       WHERE v.is_master=1 AND f.present=1 AND v.rating IN ('ubedomt', 'kandidat')`
    ).c;
    let edit = 0;
    let vaerker = 0;
    let online = 0;
    for (const r of this.db.all(
      `SELECT v.image_id FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = i.master_file_id
       WHERE v.is_master=1 AND f.present=1 AND v.rating='godkendt'`
    )) {
      if (!medMaster.has(r.image_id)) edit += 1;
      else if (shop.has(r.image_id)) online += 1;
      else if (!skulpturer.has(r.image_id)) vaerker += 1;
    }
    const print = [...medBeskaering].filter((id) => !shop.has(id) && !skulpturer.has(id)).length;
    edit += this.db.get(
      `SELECT COUNT(*) AS c FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = i.master_file_id
       WHERE v.is_master=1 AND f.present=1 AND v.rating='kandidat'`
    ).c;
    // Product: kun de vaerker der er faerdige i Crop og Print.
    const product = new Set(this.listVersions({ fase: 5 }).map((r) => r.image_id)).size;
    return { 1: sort, 2: edit, 3: vaerker, 4: print, 5: product, 6: online };
  }

  // Vaerkets master i Master: helst den uden et format i navnet.
  masterFil(imageId) {
    const filer = this.db.all(
      `SELECT f.id, f.rel_path, f.rotation, f.mtime FROM versions v JOIN files f ON f.id = v.file_id
       WHERE v.image_id=? AND f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'
       ORDER BY f.id`,
      imageId
    );
    return filer.find((f) => !beskaeringFraSti(f.rel_path)) || filer[0] || null;
  }

  // Navnene paa vaerkerne i fase 2 (godkendt, ingen master endnu), til
  // mapperne i sidepanelet.
  editVaerker() {
    const { medMaster } = this._mastersInfo();
    const navne = new Set();
    for (const r of this.db.all(
      `SELECT v.image_id, f.rel_path FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = i.master_file_id
       WHERE v.is_master=1 AND f.present=1 AND v.rating='godkendt'`
    )) {
      if (medMaster.has(r.image_id)) continue;
      const am = arbejdsmappeFor(r.rel_path);
      if (am) navne.add(am.work);
    }
    return [...navne].sort((a, b) => daCollator.compare(a, b));
  }

  // ---------- Filmstrip ----------

  // Alle billederne i Import, med undermapper, i samme raekkefoelge som
  // grid'et (efter navn eller nyeste foerst). Kandidaterne er med,
  // selv om de er flyttet til Candidate, og de kasserede naar de vises; ellers
  // ville et skud forsvinde fra rækken i det øjeblik det bedømmes. Uden en
  // Import-mappe er det filerne i filens egen mappe. Returnerer { omfang, billeder }.
  async filmstrip(fileId, { visKasserede = false, sort = 'navn' } = {}) {
    const f = this.getFile(fileId);
    if (!f) return { omfang: null, billeder: [] };
    const imp = this.importMappe;
    const iImport = Boolean(this.inkluder) && Boolean(imp);
    const dir = iImport ? imp : posix.dirname(f.rel_path);
    const prefix = dir === '.' ? '' : `${escapeLike(dir)}/`;
    let hvor;
    let params;
    if (iImport) {
      const toppe = [imp, 'Candidate', ...(visKasserede ? ['Discarded'] : [])];
      hvor = `(${toppe.map(() => "f.rel_path LIKE ? ESCAPE '\\'").join(' OR ')})`;
      params = toppe.map((t) => `${escapeLike(t)}/%`);
    } else {
      // Kun mappen selv, ikke dens undermapper.
      hvor = "f.rel_path LIKE ? ESCAPE '\\' AND f.rel_path NOT LIKE ? ESCAPE '\\'";
      params = [`${prefix}%`, `${prefix}%/%`];
    }
    const rows = this.db.all(
      `SELECT v.id AS version_id, v.rating, f.id AS file_id, f.rel_path, f.mtime, f.rotation, f.taken_at
       FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE f.present=1 AND v.is_master=1
         AND ${hvor}
         ${visKasserede ? '' : "AND v.rating != 'kasseret'"}`,
      ...params
    );
    // Samme raekkefoelge som grid'et: efter filnavn, eller nyeste foerst.
    if (sort === 'dato') {
      rows.sort((a, b) => b.mtime - a.mtime || a.version_id - b.version_id);
    } else {
      rows.sort((a, b) => daCollator.compare(posix.basename(a.rel_path), posix.basename(b.rel_path))
        || daCollator.compare(a.rel_path, b.rel_path) || a.version_id - b.version_id);
    }
    return { omfang: iImport ? 'import' : dir, billeder: rows };
  }

  // ---------- Fase 2 ----------

  // Vaerkets arbejdsmappe ("Desert") ud fra en hvilken som helst version.
  _vaerkFor(versionId) {
    const v = this.getVersion(versionId);
    if (!v) return null;
    const master = this.db.get(
      'SELECT f.rel_path FROM images i JOIN files f ON f.id = i.master_file_id WHERE i.id=?', v.image_id
    );
    const am = master ? arbejdsmappeFor(master.rel_path) : null;
    return am ? { imageId: v.image_id, work: am.work, v } : null;
  }

  // Én edit-fil, der skal i papirkurven for sig: en fil i vaerkets Edits,
  // eller en kandidats redigering ved siden af den i Candidate (navnet har
  // en endelse efter foerste bindestreg, og kandidaten selv er der). Kaster
  // en fejl for alt andet, saa originalen aldrig kan ryge den vej. Returnerer
  // { rel }.
  editTilSletning(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id ?? v.file_id) : null;
    if (!f || !f.present) throw new Error('The file is not available right now');
    if (/^Approved\/[^/]+\/Edits\//.test(f.rel_path)) {
      return { rel: f.rel_path };
    }
    if (f.rel_path.startsWith('Candidate/')) {
      const stem = stemOf(posix.basename(f.rel_path));
      const navn = vaerkNavnFra(stem);
      if (navn !== stem) {
        const dir = posix.dirname(f.rel_path);
        const kandidat = this.db.all(
          "SELECT rel_path FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\' AND id != ?",
          `${escapeLike(dir)}/%`, f.id
        ).some((r) => posix.dirname(r.rel_path) === dir
          && stemOf(posix.basename(r.rel_path)).toLowerCase() === navn.toLowerCase());
        if (kandidat) return { rel: f.rel_path };
      }
    }
    throw new Error('Only an edit can be deleted on its own. Discard the work to remove the original.');
  }

  // Ny titel: vaerkmappen og alle filer i den, hvis navn begynder med
  // vaerkets navn, faar den nye titel i stedet ("Desert 01 2-3.tif" ->
  // "Red 01 2-3.tif"). Planen viser, hvad der vil ske, og hvad der staar i
  // vejen; intet roeres. Returnerer null for et vaerk uden vaerkmappe.
  // Titel og filnavn er det samme: filer hvis navn begynder med mappens
  // navn, den gamle titel eller originalens navn til foerste bindestreg
  // (eller et af gamleNavne), faar den nye titel foran og beholder deres
  // endelser. Ogsaa naar mappen allerede har det nye navn.
  omdoebPlan(imageId, nyTitel, { gamleNavne = [] } = {}) {
    const master = this.db.get(
      'SELECT f.rel_path FROM images i JOIN files f ON f.id = i.master_file_id WHERE i.id=?', imageId
    );
    const am = master ? arbejdsmappeFor(master.rel_path) : null;
    const navn = String(nyTitel ?? '').replace(/[/\\:]/g, '-').replace(/\s+/g, ' ').trim();
    if (!am) return master ? this._loestOmdoebPlan(imageId, master.rel_path, navn, gamleNavne) : null;
    const work = am.work;
    const plan = { fra: work, til: navn, mappe: { fra: `Approved/${work}`, til: `Approved/${navn}` }, filer: [], problemer: [] };
    if (!navn) return { ...plan, filer: [] };
    const rod = join(this.root, 'Approved', work);
    if (!existsSync(rod)) {
      plan.problemer.push(`The folder Approved/${work} is not there`);
      return plan;
    }
    if (navn.toLowerCase() !== work.toLowerCase() && existsSync(join(this.root, 'Approved', navn))) {
      plan.problemer.push(`A work folder named ${navn} already exists`);
    }
    const titel = this.db.get('SELECT title FROM works WHERE image_id=?', imageId)?.title;
    // Masteren er opkaldt efter vaerket, som det hed da den blev lavet, saa
    // dens navn er ogsaa et gammelt navn (Ahl 23.tiff i Orange Sunset).
    const masterNavne = existsSync(join(rod, 'Masters'))
      ? readdirSync(join(rod, 'Masters')).filter((n) => !n.startsWith('.') && !beskaeringFraSti(`Approved/${work}/Masters/${n}`)).map((n) => stemOf(n))
      : [];
    const praefikser = [...new Set([work, titel, vaerkNavnFra(stemOf(posix.basename(master.rel_path))), ...masterNavne, ...gamleNavne]
      .map((n) => String(n ?? '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    // Navnet efter praefikset maa ikke fortsaette ordet ("Sky" er ikke
    // praefiks i "Skyline").
    const praefiksFor = (filnavn) => praefikser.find((p) => filnavn.toLowerCase().startsWith(p.toLowerCase())
      && !/\p{L}/u.test(filnavn.charAt(p.length)));
    const gaa = (dir, rel) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === '.DS_Store') continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        const p = e.isDirectory() ? null : praefiksFor(e.name);
        if (e.isDirectory()) gaa(join(dir, e.name), r);
        else if (p) {
          const nyNavn = navn + e.name.slice(p.length);
          if (nyNavn === e.name) continue;
          const ny = rel ? `${rel}/${nyNavn}` : nyNavn;
          if (nyNavn.toLowerCase() !== e.name.toLowerCase() && existsSync(join(dir, nyNavn))) {
            plan.problemer.push(`${r.split('/').slice(0, -1).concat(nyNavn).join('/')} already exists`);
          }
          if (plan.filer.some((f) => f.til.toLowerCase() === ny.toLowerCase())) {
            plan.problemer.push(`Two files would both be called ${ny}`);
          }
          plan.filer.push({ fra: r, til: ny });
        }
      }
    };
    gaa(rod, '');
    return plan;
  }

  // Et billede i Import eller Candidate (Sort, og kandidaterne i Edit) har
  // ingen vaerkmappe endnu: dets navn er filnavnet til foerste bindestreg,
  // og det er det, der bliver mappens navn, naar det godkendes. Titlen
  // omdoeber derfor filerne i dets egen mappe, der hedder som det
  // (Strand.cr2 og Strand-tp.tif), ikke undermapper.
  _loestOmdoebPlan(imageId, rel, navn, gamleNavne = []) {
    const imp = this.importMappe;
    const iSort = rel.startsWith('Candidate/') || (imp && rel.startsWith(`${imp}/`));
    if (!iSort) return null;
    const dir = posix.dirname(rel);
    const fra = vaerkNavnFra(stemOf(posix.basename(rel)));
    const plan = { fra, til: navn, mappe: null, dir, filer: [], problemer: [] };
    if (!navn) return plan;
    const abs = join(this.root, dir);
    if (!existsSync(abs)) {
      plan.problemer.push(`The folder ${dir} is not there`);
      return plan;
    }
    const titel = this.db.get('SELECT title FROM works WHERE image_id=?', imageId)?.title;
    const praefikser = [...new Set([fra, titel, ...gamleNavne].map((n) => String(n ?? '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    const praefiksFor = (filnavn) => praefikser.find((p) => filnavn.toLowerCase().startsWith(p.toLowerCase())
      && !/\p{L}/u.test(filnavn.charAt(p.length)));
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.isDirectory() || e.name.startsWith('.')) continue;
      const p = praefiksFor(e.name);
      if (!p) continue;
      const nyNavn = navn + e.name.slice(p.length);
      if (nyNavn === e.name) continue;
      if (nyNavn.toLowerCase() !== e.name.toLowerCase() && existsSync(join(abs, nyNavn))) {
        plan.problemer.push(`${dir}/${nyNavn} already exists`);
      }
      if (plan.filer.some((f) => f.til.toLowerCase() === nyNavn.toLowerCase())) {
        plan.problemer.push(`Two files would both be called ${nyNavn}`);
      }
      plan.filer.push({ fra: e.name, til: nyNavn });
    }
    return plan;
  }

  // Udfoerer planen: foerst filerne inde i mappen, saa mappen, saa
  // kataloget. Gaar noget galt undervejs, rulles det tilbage, saa der aldrig
  // ligger halvt omdoebte filer. Returnerer planen.
  omdoeb(imageId, nyTitel, valg = {}) {
    const plan = this.omdoebPlan(imageId, nyTitel, valg);
    if (!plan) throw new Error('This work has no work folder');
    if (plan.problemer.length) throw new Error(plan.problemer.join('. '));
    if (plan.dir) return this._loestOmdoeb(plan);
    if (plan.til === plan.fra && !plan.filer.length) return plan;
    const rod = join(this.root, 'Approved', plan.fra);
    const gjort = [];
    try {
      for (const f of plan.filer) {
        renameSync(join(rod, f.fra), join(rod, f.til));
        gjort.push(f);
      }
      if (plan.til !== plan.fra) renameSync(rod, join(this.root, 'Approved', plan.til));
    } catch (err) {
      for (const f of gjort.reverse()) {
        try { renameSync(join(rod, f.til), join(rod, f.fra)); } catch { /* bedste forsoeg */ }
      }
      throw new Error(`Nothing was renamed: ${String(err?.message || err).slice(0, 160)}`);
    }
    const nye = new Map(plan.filer.map((f) => [f.fra, f.til]));
    const praefiks = `Approved/${plan.fra}/`;
    const rows = this.db.all("SELECT id, rel_path FROM files WHERE rel_path LIKE ? ESCAPE '\\'", `${escapeLike(praefiks)}%`);
    this.db.transaction(() => {
      for (const r of rows) {
        const inde = r.rel_path.slice(praefiks.length);
        this.db.run('UPDATE files SET rel_path=? WHERE id=?', `Approved/${plan.til}/${nye.get(inde) ?? inde}`, r.id);
      }
      // Videoen ligger ogsaa i mappen og har faaet det nye navn.
      for (const w of this.db.all('SELECT video FROM works WHERE video IS NOT NULL')) {
        if (!w.video.startsWith(`${rod}/`)) continue;
        const inde = w.video.slice(rod.length + 1);
        this._videoFlyttet(w.video, join(this.root, 'Approved', plan.til, nye.get(inde) ?? inde));
      }
    });
    this.emit('changed');
    return plan;
  }

  _loestOmdoeb(plan) {
    const abs = join(this.root, plan.dir);
    const gjort = [];
    try {
      for (const f of plan.filer) {
        renameSync(join(abs, f.fra), join(abs, f.til));
        gjort.push(f);
      }
    } catch (err) {
      for (const f of gjort.reverse()) {
        try { renameSync(join(abs, f.til), join(abs, f.fra)); } catch { /* bedste forsoeg */ }
      }
      throw new Error(`Nothing was renamed: ${String(err?.message || err).slice(0, 160)}`);
    }
    this.db.transaction(() => {
      for (const f of plan.filer) {
        this.db.run('UPDATE files SET rel_path=? WHERE rel_path=?', `${plan.dir}/${f.til}`, `${plan.dir}/${f.fra}`);
        this._videoFlyttet(join(abs, f.fra), join(abs, f.til));
      }
    });
    if (plan.filer.length) this.emit('changed');
    return plan;
  }

  // En kopi af filen i vaerkets Edits, med programmets endelse:
  // "Desert.cr2" -> "Edits/Desert-neo.cr2". Returnerer den nye sti.
  kopiTilEdits(versionId, suffiks) {
    if (!/^[a-z]+$/.test(String(suffiks))) throw new Error('Unknown program');
    const vaerk = this._vaerkFor(versionId);
    if (!vaerk) {
      // En kandidat: kopien ligger ved siden af den i Candidate og hoerer
      // til den, til den er godkendt eller kasseret.
      const v = this.getVersion(versionId);
      const f = v ? this.getFile(v.effective_file_id) : null;
      if (v?.rating !== 'kandidat' || !f?.rel_path.startsWith('Candidate/')) {
        throw new Error('Only Approved works and candidates can be sent to an editor');
      }
      if (!f.present) throw new Error('The file is not available right now');
      const dest = uniquePath(join(this.root, posix.dirname(f.rel_path), `${stemOf(basename(f.rel_path))}-${suffiks}${extname(f.rel_path)}`));
      copyFileSync(this.abs(f.rel_path), dest);
      return dest;
    }
    const f = this.getFile(vaerk.v.effective_file_id);
    if (!f || !f.present) throw new Error('The file is not available right now');
    const ext = extname(f.rel_path);
    const stem = stemOf(basename(f.rel_path));
    const mappe = join(this.root, 'Approved', vaerk.work, 'Edits');
    mkdirSync(mappe, { recursive: true });
    const navn = join(mappe, `${stem}-${suffiks}${ext}`);
    // En -giga-kopi der aldrig blev forstoerret (samme stoerrelse som
    // beskaeringen), genbruges i stedet for at lave "… -giga 2".
    if (suffiks === 'giga' && existsSync(navn) && statSync(navn).size <= statSync(this.abs(f.rel_path)).size) {
      copyFileSync(this.abs(f.rel_path), navn);
      return navn;
    }
    const dest = uniquePath(navn);
    copyFileSync(this.abs(f.rel_path), dest);
    return dest;
  }

  // -giga-kopier i Edits, der er aeldre end alderMs og stadig ikke stoerre end
  // beskaeringen: Gigapixel forstoerrede dem aldrig. Returnerer de absolutte
  // stier; kalderen flytter dem i papirkurven.
  uforstoerredeGiga(alderMs = 24 * 60 * 60 * 1000, nu = Date.now()) {
    const ud = [];
    const edits = this.db.all(
      "SELECT rel_path, size, mtime FROM files WHERE present=1 AND rel_path LIKE 'Approved/%/Edits/%'"
    );
    for (const e of edits) {
      const g = this._gigaDele(e.rel_path);
      if (!g || nu - e.mtime < alderMs) continue;
      const start = `${g.base} ${g.token}`.toLowerCase();
      const krop = this.db.all(
        "SELECT rel_path, size FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\'",
        `Approved/${escapeLike(g.work)}/Masters/%`
      ).find((x) => stemOf(posix.basename(x.rel_path)).toLowerCase() === start);
      if (krop && e.size <= krop.size) ud.push(this.abs(e.rel_path));
    }
    return ud;
  }

  // Hvor en master af filen skal ligge, og hvad den skal hedde: vaerkets
  // Master, med navnet uden endelser ("IMG_1234-Denoise-tp.tif" -> "IMG_1234.tif").
  masterMaal(versionId) {
    const vaerk = this._vaerkFor(versionId);
    if (!vaerk) throw new Error('Only Approved works can get a master');
    const f = this.getFile(vaerk.v.effective_file_id);
    if (!f || !f.present) throw new Error('The file is not available right now');
    return {
      kilde: this.abs(f.rel_path),
      mappe: join(this.root, 'Approved', vaerk.work, 'Masters'),
      stem: masterNavn(stemOf(basename(f.rel_path)), vaerk.work),
    };
  }

  // Kassér et vaerk i fase 2: originalen gaar til Discarded som alle andre
  // kasserede, og redigeringerne fjernes fra kataloget. Returnerer de filer
  // og den arbejdsmappe der skal i papirkurven (det goer kalderen).
  // Hvad der sker, naar et vaerk kasseres: originalen til Discarded, og
  // alt andet i vaerkmappen (redigeringer, master, beskaeringer, printfiler)
  // i papirkurven sammen med mapperne. Intet roeres her.
  kasserPlan(versionId) {
    const vaerk = this._vaerkFor(versionId);
    if (!vaerk) throw new Error('Only approved works can be discarded this way');
    const original = this.db.get(
      'SELECT f.rel_path FROM images i JOIN files f ON f.id = i.master_file_id WHERE i.id=?', vaerk.imageId
    )?.rel_path ?? null;
    const mappe = join(this.root, 'Approved', vaerk.work);
    const filer = [];
    const ved = original ? videoVed(this.abs(original)) : null;
    const video = ved ? toRel(this.root, ved) : null;
    const gaa = (abs) => {
      let navne;
      try { navne = readdirSync(abs, { withFileTypes: true }); } catch { return; }
      for (const d of navne) {
        if (d.name === '.DS_Store') continue;
        const sti = join(abs, d.name);
        if (d.isDirectory()) gaa(sti);
        else filer.push(toRel(this.root, sti));
      }
    };
    gaa(mappe);
    return {
      imageId: vaerk.imageId,
      work: vaerk.work,
      original,
      // En skulpturs video foelger originalen til Discarded.
      tilPapirkurv: filer.filter((r) => r !== original && r !== video).sort((a, b) => daCollator.compare(a, b)),
      mappe: `Approved/${vaerk.work}`,
    };
  }

  // Kasserer hele vaerket, ogsaa et med en master: originalen gaar til
  // Discarded, og resten af vaerkets versioner forsvinder fra kataloget.
  // Selve vaerkmappen laegges i papirkurven af den der kalder.
  kasserVaerk(versionId) {
    const vaerk = this._vaerkFor(versionId);
    if (!vaerk) throw new Error('Only approved works can be discarded this way');
    const ekstra = this.db.all(
      `SELECT v.id AS vid, f.id AS fid, f.rel_path FROM versions v JOIN files f ON f.id = v.file_id
       WHERE v.image_id=? AND v.is_master=0`,
      vaerk.imageId
    );
    const alle = this.db.all('SELECT id FROM versions WHERE image_id=?', vaerk.imageId).map((r) => r.id);
    const tilPapirkurv = ekstra.filter((e) => existsSync(this.abs(e.rel_path))).map((e) => this.abs(e.rel_path));
    this.db.transaction(() => {
      for (const e of ekstra) {
        this.db.run('DELETE FROM versions WHERE id=?', e.vid);
        this.db.run('UPDATE files SET present=0 WHERE id=?', e.fid);
      }
    });
    // Originalen flyttes af den almindelige regel for kasserede.
    this.setRating(alle.filter((id) => !ekstra.some((e) => e.vid === id)), 'kasseret');
    return { imageId: vaerk.imageId, filer: tilPapirkurv, arbejdsmappe: join(this.root, 'Approved', vaerk.work) };
  }

  getVersion(versionId) {
    return this.db.get(
      `SELECT v.*, i.master_file_id, i.series_id,
              COALESCE(v.file_id, i.master_file_id) AS effective_file_id
       FROM versions v JOIN images i ON i.id = v.image_id WHERE v.id=?`,
      versionId
    );
  }

  getFile(fileId) {
    return this.db.get('SELECT * FROM files WHERE id=?', fileId);
  }

  // Arbejdsmappens undermappe (Original, Edits, Master, Print files) for et
  // godkendt billede, eller null hvis billedet ikke har en arbejdsmappe.
  workFolder(versionId, del = null) {
    if (del !== null && !ARBEJDSMAPPER.includes(del)) return null;
    const v = this.getVersion(versionId);
    if (!v) return null;
    const master = this.db.get(
      'SELECT f.rel_path FROM images i JOIN files f ON f.id = i.master_file_id WHERE i.id=?', v.image_id
    );
    const am = master ? arbejdsmappeFor(master.rel_path) : null;
    if (!am) return null;
    // Uden en undermappe er det vaerkets egen mappe.
    const abs = del ? join(this.root, 'Approved', am.work, del) : join(this.root, 'Approved', am.work);
    mkdirSync(abs, { recursive: true });
    return abs;
  }

  filePathForVersion(versionId) {
    const v = this.getVersion(versionId);
    if (!v) return null;
    const f = this.getFile(v.effective_file_id);
    return f ? this.abs(f.rel_path) : null;
  }

  // ---------- Status ----------

  // kandidat: motivet er godt, men der er noget teknisk galt (uskarphed,
  // farver), saa billedet skal en tur i editoren foer det kan afgoeres.
  // Det er en ventende beslutning, ikke en dom, og derfor sendes
  // kandidater aldrig til betalt analyse.
  setRating(versionIds, rating) {
    if (!['ubedomt', 'godkendt', 'kandidat', 'kasseret'].includes(rating)) {
      throw new Error(`Unknown rating: ${rating}`);
    }
    this.db.transaction(() => {
      for (const id of versionIds) {
        // Arbejdstrin findes kun paa godkendte billeder.
        if (rating === 'godkendt') this.db.run('UPDATE versions SET rating=? WHERE id=?', rating, id);
        else this.db.run('UPDATE versions SET rating=?, edited=0, finished=0, editor=NULL WHERE id=?', rating, id);
      }
    });
    if (this.mappestyring) this._placerBilleder(versionIds);
    this.emit('changed');
  }

  // Flytter originalen til den mappe bedoemmelsen peger paa. Kun originalen
  // (masterversionen) flyttes; redigeringer og masterfiler bliver i
  // arbejdsmappen. Returnerer de udfoerte flytninger.
  _placerBilleder(versionIds) {
    const moves = [];
    const set = new Set();
    for (const id of versionIds) {
      const v = this.db.get(
        `SELECT v.is_master, v.rating, i.id AS image_id, i.master_file_id AS fid
         FROM versions v JOIN images i ON i.id = v.image_id WHERE v.id=?`, id
      );
      if (!v || !v.is_master || set.has(v.image_id)) continue;
      set.add(v.image_id);
      const f = this.getFile(v.fid);
      if (!f || !f.present) continue;
      const mal = this._maalmappe(f.rel_path, v.rating);
      if (mal === null) continue;
      moves.push(...this.moveFiles([f.id], mal));
      if (v.rating === 'godkendt') {
        const arbejd = posix.dirname(mal);
        for (const del of ['Edits', 'Masters', 'Print files']) {
          mkdirSync(join(this.root, arbejd, del), { recursive: true });
        }
        // To filer med samme navn (fx en PNG fra AI og en PSD fra
        // Photoshop) er ét vaerk: den aeldste er originalen. Det samme med
        // et laengere navn (Fishy Fish sketch+pencil.psd).
        this._enOriginal(arbejdsmappeFor(`${mal}/x`).work);
        this.fletLaengereNavne();
      }
    }
    return moves;
  }

  // Ét vaerk har én original. Ligger der i en vaerkmappes Original flere
  // filer med samme navn og forskellig endelse (fx en PNG fra AI og en PSD
  // fra Photoshop), bliver den aeldste, og de andre flyttes til Edits som
  // redigeringer og flettes ind i originalens billede, som er godkendt. To
  // filer med samme navn og endelse (to forskellige billeder, som det andet
  // fik "2" bagpaa) roeres ikke. Returnerer antallet af filer der blev flyttet.
  _enOriginal(work) {
    const praefiks = `Approved/${work}/`;
    const originaler = this.db.all(
      "SELECT id, rel_path, mtime FROM files WHERE present=1 AND rel_path LIKE ? ESCAPE '\\'",
      `${escapeLike(praefiks)}Original/%`
    ).filter((f) => posix.dirname(f.rel_path) === `${praefiks}Original`);
    const grupper = new Map();
    // Filer med samme navn til foerste bindestreg er ét vaerk
    // (Desert.tif og Desert-denoise.tif); originalen er den uden endelser.
    const noegle = (f) => vaerkNavnFra(stemOf(posix.basename(f.rel_path))).toLowerCase();
    const harEndelse = (f) => (stemOf(posix.basename(f.rel_path)).toLowerCase() === noegle(f) ? 0 : 1);
    for (const f of originaler) {
      const k = noegle(f);
      if (!grupper.has(k)) grupper.set(k, []);
      grupper.get(k).push(f);
    }
    const billedeFor = (fileId) => this.db.get('SELECT id FROM images WHERE master_file_id=?', fileId)
      || this.db.get('SELECT image_id AS id FROM versions WHERE file_id=?', fileId);
    let flyttet = 0;
    for (const filer of grupper.values()) {
      if (filer.length < 2) continue;
      filer.sort((a, b) => harEndelse(a) - harEndelse(b) || a.mtime - b.mtime || a.id - b.id);
      const ejer = billedeFor(filer[0].id);
      if (!ejer) continue;
      mkdirSync(join(this.root, praefiks, 'Edits'), { recursive: true });
      for (const f of filer.slice(1)) {
        const fra = billedeFor(f.id);
        try {
          flyttet += this.moveFiles([f.id], `${praefiks}Edits`).length;
        } catch {
          continue; // Kan filen ikke flyttes nu (fx aaben), proeves det igen naeste gang.
        }
        if (fra && fra.id !== ejer.id) this._flet(fra.id, ejer.id);
      }
      this.db.run("UPDATE versions SET rating='godkendt' WHERE image_id=? AND rating != 'godkendt'", ejer.id);
      this.emit('changed');
    }
    return flyttet;
  }

  // Fletter et billede ind i et andet: dets versioner (ogsaa originalen,
  // som nu er en almindelig version med sin egen fil) flyttes over, og det
  // tomme billede fjernes. En serie flytter med, hvis det andet ingen har.
  _flet(fraId, tilId) {
    const fra = this.db.get('SELECT id, master_file_id, series_id FROM images WHERE id=?', fraId);
    const til = this.db.get('SELECT id, series_id FROM images WHERE id=?', tilId);
    if (!fra || !til || fraId === tilId) return;
    const flyttede = this.db.all('SELECT id FROM versions WHERE image_id=?', fraId).map((r) => r.id);
    this.db.transaction(() => {
      this.db.run(
        'UPDATE versions SET file_id=COALESCE(file_id, ?), is_master=0, image_id=? WHERE image_id=?',
        fra.master_file_id, tilId, fraId
      );
      if (!til.series_id && fra.series_id) this.db.run('UPDATE images SET series_id=? WHERE id=?', fra.series_id, tilId);
      this.db.run('UPDATE OR IGNORE work_crops SET image_id=? WHERE image_id=?', tilId, fraId);
      this.db.run('DELETE FROM works WHERE image_id=?', fraId);
      this.db.run('DELETE FROM images WHERE id=?', fraId);
    });
    // Den flettede original er nu en redigering: den faar sit navn med det
    // samme (denoise, denoise-neo) og ikke Original til naeste skanning.
    this._retVersionsnavne(flyttede);
  }

  // Alle vaerkmapper: én original hver. Koeres efter en skanning.
  rydDobbelteOriginaler() {
    const vaerker = new Set(this.db.all(
      "SELECT rel_path FROM files WHERE present=1 AND rel_path LIKE 'Approved/%/Original/%'"
    ).map((f) => arbejdsmappeFor(f.rel_path)?.work).filter(Boolean));
    let antal = 0;
    for (const w of vaerker) antal += this._enOriginal(w);
    antal += this.kortVaerkNavne();
    return antal + this.fletLaengereNavne();
  }

  // Et vaerk hvis navn har en bindestreg, faar navnet til den foerste
  // (*Blue Sky Sunset-Pano* -> *Blue Sky Sunset*): mappen omdoebes, og
  // filerne beholder deres navne. Kun et vaerk uden master, printfiler og
  // produkt i shoppen, og ikke naar et vaerk med det korte navn findes (det
  // flettes saa ind af fletLaengereNavne). Returnerer antallet af flyttede filer.
  kortVaerkNavne() {
    const vaerker = this._vaerkFiler();
    const egne = this._egneVaerker();
    const findes = new Set([...vaerker.keys()].map((n) => n.toLowerCase()));
    let flyttet = 0;
    for (const [w, d] of vaerker) {
      const kort = vaerkNavnFra(w);
      if (kort === w || egne.has(w) || !d.Original.length) continue;
      if (d.Masters.length || d['Print files'].length) continue;
      if (findes.has(kort.toLowerCase()) || existsSync(join(this.root, 'Approved', kort))) continue;
      const billede = this.db.get('SELECT id FROM images WHERE master_file_id=?', d.Original[0].id);
      if (billede && this.db.get('SELECT woo_product_id FROM works WHERE image_id=?', billede.id)?.woo_product_id) continue;
      try {
        for (const del of ARBEJDSMAPPER) {
          mkdirSync(join(this.root, 'Approved', kort, del), { recursive: true });
          if (d[del].length) flyttet += this.moveFiles(d[del].map((f) => f.id), `Approved/${kort}/${del}`).length;
        }
        this._fjernTomVaerkmappe(w);
        findes.add(kort.toLowerCase());
      } catch {
        // Kan en fil ikke flyttes nu (fx aaben), proeves det igen naeste gang.
      }
    }
    if (flyttet) this.emit('changed');
    return flyttet;
  }

  // Titel og filnavn er det samme: ved hver skanning faar filer i et vaerk,
  // hvis mappe hedder som titlen, titlen foran, naar de hedder et gammelt
  // navn (masteren og beskaeringerne efter en omdoebning i Finder). Mappen
  // roeres ikke her. Returnerer antallet af omdoebte filer.
  retFilnavne() {
    let antal = 0;
    for (const [w, d] of this._vaerkFiler()) {
      if (!d.Original.length) continue;
      const billede = this.db.get('SELECT id FROM images WHERE master_file_id=?', d.Original[0].id);
      if (!billede) continue;
      const titel = this.db.get('SELECT title FROM works WHERE image_id=?', billede.id)?.title;
      if (titel && titel.trim() !== w) continue;
      try {
        const plan = this.omdoebPlan(billede.id, w);
        if (!plan || plan.problemer.length || !plan.filer.length) continue;
        this.omdoeb(billede.id, w);
        antal += plan.filer.length;
      } catch {
        // Kan det ikke omdoebes nu (fx en aaben fil), proeves det igen naeste gang.
      }
    }
    return antal;
  }

  // Filerne i vaerkmapperne, pr. vaerk og del.
  _vaerkFiler() {
    const vaerker = new Map();
    for (const f of this.db.all(
      "SELECT id, rel_path, mtime FROM files WHERE present=1 AND rel_path LIKE 'Approved/%'"
    )) {
      const am = arbejdsmappeFor(f.rel_path);
      if (!am) continue;
      if (!vaerker.has(am.work)) vaerker.set(am.work, { Original: [], Edits: [], Masters: [], 'Print files': [] });
      vaerker.get(am.work)[am.del].push(f);
    }
    return vaerker;
  }

  // Vaerker der er skilt ud med "Make it a work of its own": de flettes
  // aldrig af sig selv igen.
  _egneVaerker() {
    try { return new Set(JSON.parse(this.getMeta('egneVaerker') || '[]')); } catch { return new Set(); }
  }

  // Et vaerk hvis navn er et andet vaerks navn plus flere ord, og hvis
  // original har en anden filtype, er en redigering af det andet: *Fishy
  // Fish sketch+pencil.psd* er Photoshop-arbejdet paa *Fishy Fish.png*. Dets
  // filer flyttes til det andet vaerks Edits, og billederne flettes. Ord
  // der kun er et tal (*Desert Canyon 04*), er et nyt vaerk i en serie, og
  // et vaerk med en master roeres ikke. Det samme gaelder et navn, hvor der
  // efter det andet vaerks navn kun staar kendte redigeringsendelser
  // (*Desert-denoise*, *Desert Pano*, *Desert_edit-tp*), ogsaa med samme
  // filtype. Returnerer antallet af flyttede filer.
  fletLaengereNavne() {
    const vaerker = this._vaerkFiler();
    const egne = this._egneVaerker();
    const navne = [...vaerker.keys()].sort((a, b) => b.length - a.length);
    const endelser = (w) => new Set(vaerker.get(w).Original.map((f) => extname(f.rel_path).toLowerCase()));
    let flyttet = 0;
    for (const w of navne) {
      const d = vaerker.get(w);
      if (egne.has(w) || !d.Original.length || d.Masters.length || d['Print files'].length) continue;
      const lille = w.toLowerCase();
      const harOriginal = (n) => n !== w && vaerker.get(n)?.Original.length;
      // Kun kendte endelser efter navnet: en redigering, uanset filtype. De
      // fjernes én ad gangen, og vaerket med det laengste navn der findes,
      // faar filen (Sky-Pano-denoise-neo -> Sky-Pano-denoise -> Sky-Pano).
      let v = null;
      for (const kandidat of [...navneUdenEndelser(w), vaerkNavnFra(w)]) {
        v = navne.find((n) => harOriginal(n) && n.toLowerCase() === kandidat.toLowerCase());
        if (v) break;
      }
      if (!v) {
        v = navne.find((n) => harOriginal(n) && lille.startsWith(`${n.toLowerCase()} `));
        if (!v) continue;
        const rest = w.slice(v.length + 1);
        const ew = endelser(w);
        const ev = endelser(v);
        if ([...ew].some((e) => ev.has(e))) continue;
        if (!erRedigeretUdgave(rest, [...ew][0], [...ev][0])) continue;
      }
      try {
        flyttet += this._fletVaerk(w, v);
      } catch {
        // Kan en fil ikke flyttes nu (fx aaben), proeves det igen naeste gang.
      }
      vaerker.delete(w);
    }
    return flyttet;
  }

  // Flytter vaerket fras originaler og redigeringer til vaerket tils Edits
  // og fletter billederne. Den tomme vaerkmappe slettes.
  _fletVaerk(fra, til) {
    const vaerker = this._vaerkFiler();
    const a = vaerker.get(fra);
    const b = vaerker.get(til);
    if (!a || !b?.Original.length) throw new Error(`The work «${til}» has no original`);
    if (a.Masters.length || a['Print files'].length) throw new Error(`«${fra}» already has a master, so it cannot be moved into another work`);
    const billedeFor = (fileId) => this._imageForFile(fileId)?.imageId ?? null;
    const ejer = billedeFor(b.Original[0].id);
    const fraBilleder = new Set([...a.Original, ...a.Edits].map((f) => billedeFor(f.id)).filter(Boolean));
    const flyttet = this.moveFiles([...a.Original, ...a.Edits].map((f) => f.id), `Approved/${til}/Edits`).length;
    for (const id of fraBilleder) if (id !== ejer) this._flet(id, ejer);
    this.db.run("UPDATE versions SET rating='godkendt' WHERE image_id=? AND rating != 'godkendt'", ejer);
    this._fjernTomVaerkmappe(fra);
    this.emit('changed');
    return flyttet;
  }

  // Sletter en vaerkmappe, hvis den og dens fire mapper er tomme.
  _fjernTomVaerkmappe(work) {
    const mappe = join(this.root, 'Approved', work);
    const tom = (abs) => {
      try { return readdirSync(abs).filter((n) => n !== '.DS_Store').length === 0; } catch { return true; }
    };
    if (!existsSync(mappe)) return;
    const under = readdirSync(mappe).filter((n) => n !== '.DS_Store');
    if (under.some((n) => !ARBEJDSMAPPER.includes(n) || !tom(join(mappe, n)))) return;
    rmSync(mappe, { recursive: true, force: true });
  }

  // Edit: en fil i vaerkets Edits bliver vaerkets original, og den der laa
  // i Original, flyttes til Edits. Filerne bytter plads; vaerket (billedet
  // med tekster, serie og navn) er det samme. Returnerer de nye stier.
  goerTilOriginal(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    if (!f?.present) throw new Error('The file is not available right now');
    const am = arbejdsmappeFor(f.rel_path);
    if (am?.del === 'Original') return { original: f.rel_path };
    if (am?.del !== 'Edits') throw new Error('Only a file in the work\'s Edits can become the original');
    const gammel = this.getFile(v.master_file_id);
    const edits = `Approved/${am.work}/Edits`;
    const original = `Approved/${am.work}/Original`;
    if (gammel?.present) this.moveFiles([gammel.id], edits);
    this.moveFiles([f.id], original);
    this.db.transaction(() => {
      // Billedet faar den nye fil som original, og versionen der pegede paa
      // den, peger nu paa den gamle original.
      this.db.run('UPDATE images SET master_file_id=? WHERE id=?', f.id, v.image_id);
      this.db.run('UPDATE versions SET file_id=? WHERE id=?', gammel ? gammel.id : null, versionId);
      if (gammel) {
        const stem = stemOf(posix.basename(gammel.rel_path));
        const nyStem = stemOf(posix.basename(f.rel_path));
        const rest = stem.startsWith(nyStem) ? stem.slice(nyStem.length).replace(/^[-_. ()]+|[)]+$/g, '') : '';
        this.db.run('UPDATE versions SET name=? WHERE id=?', rest || stem, versionId);
      } else {
        this.db.run('DELETE FROM versions WHERE id=?', versionId);
      }
    });
    this.emit('changed');
    return { original: this.getFile(f.id).rel_path, edit: gammel ? this.getFile(gammel.id).rel_path : null };
  }

  // Lægger en fil i et andet vaerks Edits. Er filen originalen i sit eget
  // vaerk, flyttes hele det vaerk med (originalen og redigeringerne).
  flytTilVaerk(versionId, til) {
    const v = this.getVersion(versionId);
    if (!v) throw new Error('The file is not in the catalogue');
    const f = this.getFile(v.effective_file_id);
    if (!f?.present) throw new Error('The file is not available right now');
    if (!this._vaerkFiler().get(til)?.Original.length) throw new Error(`The work «${til}» has no original`);
    const am = arbejdsmappeFor(f.rel_path);
    if (am?.work === til) return { flyttet: 0 };
    if (am?.del === 'Masters' || am?.del === 'Print files') throw new Error('A master, crop or print file cannot be moved to another work');
    const egne = this._egneVaerker();
    if (am) { egne.delete(am.work); this.setMeta('egneVaerker', JSON.stringify([...egne])); }
    if (am?.del === 'Original') return { flyttet: this._fletVaerk(am.work, til) };
    const flyttet = this.moveFiles([f.id], `Approved/${til}/Edits`).length;
    this._tilknytArbejdsmapper();
    this.db.run("UPDATE versions SET rating='godkendt' WHERE file_id=?", f.id);
    if (am) this._fjernTomVaerkmappe(am.work);
    this.emit('changed');
    return { flyttet };
  }

  // Det modsatte: en redigering i et vaerks Edits bliver et vaerk for sig,
  // med filen som original. Det huskes, saa den ikke flettes igen.
  egetVaerk(versionId) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    if (!f?.present) throw new Error('The file is not available right now');
    const am = arbejdsmappeFor(f.rel_path);
    if (am?.del !== 'Edits') throw new Error('Only a file in a work\'s Edits can become a work of its own');
    const navn = stemOf(posix.basename(f.rel_path)).replace(/[/\\:]/g, '-').trim();
    if (existsSync(join(this.root, 'Approved', navn))) throw new Error(`There is already a work called «${navn}»`);
    const maal = `Approved/${navn}/Original`;
    this.moveFiles([f.id], maal);
    for (const del of ['Edits', 'Masters', 'Print files']) mkdirSync(join(this.root, 'Approved', navn, del), { recursive: true });
    this.db.transaction(() => {
      this.db.run('DELETE FROM versions WHERE file_id=?', f.id);
      const imageId = this.db.run('INSERT INTO images(master_file_id, created_at) VALUES(?,?)', f.id, this.now()).lastInsertRowid;
      this.db.run(
        "INSERT INTO versions(image_id, file_id, name, is_master, rating, created_at) VALUES(?,NULL,'Original',1,'godkendt',?)",
        imageId, this.now()
      );
    });
    const egne = this._egneVaerker();
    egne.add(navn);
    this.setMeta('egneVaerker', JSON.stringify([...egne]));
    this.emit('changed');
    return { work: navn };
  }

  // Vaerkerne med en original, til "Move to work …".
  vaerkNavne() {
    return [...this._vaerkFiler()].filter(([, d]) => d.Original.length).map(([w]) => w)
      .sort((a, b) => daCollator.compare(a, b));
  }

  // Mappen en fil skal ligge i for en bedoemmelse, eller null hvis den allerede
  // ligger rigtigt eller ikke skal flyttes.
  _maalmappe(rel, rating) {
    const dir = posix.dirname(rel) === '.' ? '' : posix.dirname(rel);
    const topmappe = rel.split('/')[0];
    const styret = rel.includes('/') && this._styredeTopmapper().includes(topmappe);
    if (rating === 'godkendt') {
      if (arbejdsmappeFor(rel)?.del === 'Original') return null;
      const stem = vaerkNavnFra(stemOf(posix.basename(rel))).replace(/[/:\\]/g, '-');
      return `Approved/${stem}/Original`;
    }
    // En fil der ligger uden for de styrede mapper og ikke er bedoemt, bliver
    // hvor den er. Faar den en bedoemmelse, hentes mappens navn ind foran.
    if (rating === 'ubedomt' && !styret) return null;
    if (rating === 'kasseret') {
      // Alle kasserede ligger i Discarded i roden, i én mappe med samme navn
      // som den mappe filen kom fra (ved et vaerk: vaerkets navn).
      const navn = this._oprindelsesmappe(rel);
      const mal = navn ? `Discarded/${navn}` : 'Discarded';
      return mal === dir ? null : mal;
    }
    // Under Approved er der arbejdsmapper; tilbage gaar filen til roden af
    // den nye mappe, ellers bevares undermappen den kom fra.
    const under = topmappe === 'Approved' ? '' : (styret ? dir.split('/').slice(1).join('/') : dir);
    const top = this._topFor(rating);
    const mal = under ? `${top}/${under}` : top;
    return mal === dir ? null : mal;
  }

  // Navnet paa den mappe en fil kom fra, uden de styrede topmapper:
  // "Import/Ahl Strand/x.cr2" og "Ahl Strand/x.cr2" giver begge "Ahl Strand",
  // og "Approved/Desert/Original/x.cr2" giver vaerkets navn "Desert".
  _oprindelsesmappe(rel) {
    const am = arbejdsmappeFor(rel);
    if (am) return am.work;
    const dele = posix.dirname(rel) === '.' ? [] : posix.dirname(rel).split('/');
    if (dele.length && this._styredeTopmapper().includes(dele[0])) dele.shift();
    return dele.length ? dele[dele.length - 1] : '';
  }

  // Hvor langt et billede er i arbejdet. Det er ét trin ad gangen: enten
  // ligger billedet til redigering, eller ogsaa er det faerdigt. Foer stod
  // de to som hver sit flag, der kunne vaere taendt samtidig, og saa stod
  // der baade "being edited" og "finished" paa det samme billede. Begge
  // kolonner skrives nu i samme saetning, saa den tilstand ikke findes.
  setStage(versionIds, stage) {
    if (![null, 'edited', 'finished'].includes(stage)) {
      throw new Error(`Unknown workflow stage: ${stage}`);
    }
    const edited = stage === 'edited' ? 1 : 0;
    const finished = stage === 'finished' ? 1 : 0;
    this.db.transaction(() => {
      for (const id of versionIds) {
        // Kun godkendte billeder har et arbejdstrin; andre kan kun ryddes.
        if (stage === null) {
          this.db.run('UPDATE versions SET edited=0, finished=0, editor=NULL WHERE id=?', id);
        } else {
          this.db.run(
            "UPDATE versions SET edited=?, finished=? WHERE id=? AND rating='godkendt'",
            edited, finished, id
          );
        }
      }
    });
    this.emit('changed');
  }

  // Status under Edits: det program billedet er redigeret i. Kun godkendte
  // billeder har en, og navnet maa vaere et af de programmer appen kender.
  // null rydder den.
  setEditor(versionIds, editor) {
    const navn = editor == null ? null : String(editor).trim();
    if (editor != null && !navn) throw new Error('The editor needs a name');
    this.db.transaction(() => {
      for (const id of versionIds) {
        if (navn === null) {
          this.db.run('UPDATE versions SET editor=NULL, edited=0 WHERE id=?', id);
        } else {
          this.db.run(
            "UPDATE versions SET editor=?, edited=1, finished=0 WHERE id=? AND rating='godkendt'",
            navn, id
          );
        }
      }
    });
    this.emit('changed');
  }

  // Genskaber et helt trin, bruges af fortryd. Ingen regler, det er et
  // snapshot af en tilstand der har vaeret gyldig.
  restoreEdits(versionId, { edited, finished, editor }) {
    this.db.run(
      'UPDATE versions SET edited=?, finished=?, editor=? WHERE id=?',
      edited ? 1 : 0, finished ? 1 : 0, editor ?? null, versionId
    );
    this.emit('changed');
  }

  // Huskes naar et billede aabnes i et program, saa en fil der senere dukker
  // op i Edits faar det programmets navn som status.
  noteEditor(versionId, editor) {
    const v = this.getVersion(versionId);
    if (!v || !editor) return false;
    const master = this.db.get('SELECT rating FROM versions WHERE image_id=? AND is_master=1', v.image_id);
    if (master?.rating !== 'godkendt') return false;
    this.db.run(
      `INSERT INTO editor_log(image_id, editor, opened_at) VALUES(?,?,?)
       ON CONFLICT(image_id) DO UPDATE SET editor=excluded.editor, opened_at=excluded.opened_at`,
      v.image_id, String(editor), this.now()
    );
    return true;
  }

  _sidsteEditor(imageId) {
    return this.db.get('SELECT editor FROM editor_log WHERE image_id=?', imageId)?.editor ?? null;
  }

  // Beskaeringen paa en fil i Master: den staar i filnavnet, saa at saette den
  // omdoeber filen ("... 2-3.tif"), og null fjerner den. Returnerer den nye sti.
  setBeskaering(versionId, crop) {
    const v = this.getVersion(versionId);
    const f = v ? this.getFile(v.effective_file_id) : null;
    if (!f || !f.present) throw new Error('The file is not available right now');
    if (!/^Approved\/[^/]+\/Masters\//.test(f.rel_path)) {
      throw new Error('Only files in the Masters folder have a crop');
    }
    const nyt = navnMedBeskaering(basename(f.rel_path), crop ?? null);
    if (nyt === basename(f.rel_path)) return f.rel_path;
    const dir = join(this.root, posix.dirname(f.rel_path));
    const dest = uniquePath(join(dir, nyt));
    renameSync(this.abs(f.rel_path), dest);
    const rel = toRel(this.root, dest);
    this.db.run('UPDATE files SET rel_path=? WHERE id=?', rel, f.id);
    this.emit('changed');
    return rel;
  }

  // Dreje et billede et kvarter ad gangen. delta er 90 (med uret) eller -90;
  // 0 nulstiller. Returnerer den nye drejning.
  rotateFile(fileId, delta) {
    const f = this.getFile(fileId);
    if (!f) throw new Error('The file is not in the library');
    const ny = delta === 0 ? 0 : (((f.rotation || 0) + delta) % 360 + 360) % 360;
    if (ny % 90 !== 0) throw new Error('The rotation must be a multiple of 90 degrees');
    this.db.run('UPDATE files SET rotation=? WHERE id=?', ny, fileId);
    this.emit('changed');
    return ny;
  }

  stageOf(version) {
    if (!version) return null;
    if (version.finished) return 'finished';
    if (version.edited) return 'edited';
    return null;
  }

  // ---------- Virtuelle kopier ----------

  createVirtualCopy(versionId) {
    const v = this.getVersion(versionId);
    if (!v) throw new Error('Versionen findes ikke');
    const count = this.db.get(
      'SELECT COUNT(*) AS c FROM versions WHERE image_id=? AND is_master=0',
      v.image_id
    ).c;
    const name = `Kopi ${count + 1}`;
    // En kopi arver originalens bedoemmelse; kun godkendte billeder har versioner.
    const arvet = this.db.get(
      'SELECT rating FROM versions WHERE image_id=? AND is_master=1', v.image_id
    )?.rating ?? 'ubedomt';
    const r = this.db.run(
      'INSERT INTO versions(image_id, file_id, name, is_master, rating, created_at) VALUES(?,NULL,?,0,?,?)',
      v.image_id, name, arvet, this.now()
    );
    this.emit('changed');
    return r.lastInsertRowid;
  }

  renameVersion(versionId, name) {
    this.db.run('UPDATE versions SET name=? WHERE id=? AND is_master=0', name, versionId);
    this.emit('changed');
  }

  // Goer en virtuel kopi fysisk: kopierer masterfilen ved siden af
  // originalen, saa den kan redigeres separat. Returnerer den nye sti.
  materializeVersion(versionId) {
    const v = this.getVersion(versionId);
    if (!v) throw new Error('Versionen findes ikke');
    if (v.is_master || v.file_id) {
      return this.filePathForVersion(versionId);
    }
    const master = this.getFile(v.master_file_id);
    if (!master || !master.present) throw new Error('The master file is missing from disk');
    const srcAbs = this.abs(master.rel_path);
    const ext = extname(master.rel_path);
    const stem = stemOf(basename(master.rel_path));
    const destAbs = uniquePath(join(dirname(srcAbs), `${stem}_${slug(v.name)}${ext}`));
    copyFileSync(srcAbs, destAbs);
    const st = statSync(destAbs);
    const rel = toRel(this.root, destAbs);
    const fileId = this.db.run(
      'INSERT INTO files(rel_path, size, mtime, hash, present, created_at) VALUES(?,?,?,?,1,?)',
      rel, st.size, Math.floor(st.mtimeMs), quickHash(destAbs, st.size), this.now()
    ).lastInsertRowid;
    this.db.run('UPDATE versions SET file_id=? WHERE id=?', fileId, versionId);
    this.emit('changed');
    return destAbs;
  }

  // Sletter en virtuel kopi. Returnerer stien til en evt. fysisk kopi,
  // saa kalderen kan laegge den i papirkurven.
  deleteVersion(versionId) {
    const v = this.getVersion(versionId);
    if (!v) return null;
    if (v.is_master) throw new Error('Masterversionen kan ikke slettes');
    let fileAbs = null;
    if (v.file_id) {
      const f = this.getFile(v.file_id);
      if (f && f.present) fileAbs = this.abs(f.rel_path);
    }
    this.db.transaction(() => {
      this.db.run('DELETE FROM versions WHERE id=?', versionId);
      if (v.file_id) this.db.run('DELETE FROM files WHERE id=?', v.file_id);
    });
    this.emit('changed');
    return fileAbs;
  }

  listVersionsForImage(imageId) {
    return this.db.all(
      `SELECT v.*, COALESCE(v.file_id, i.master_file_id) AS effective_file_id,
              f.rel_path, f.mtime, f.rotation, f.size, f.present
       FROM versions v
       JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE v.image_id=? ORDER BY v.is_master DESC, v.id ASC`,
      imageId
    ).map((r) => ({ ...r, crop: beskaeringFraSti(r.rel_path) }));
  }

  // ---------- Serier ----------

  listSeries() {
    return this.db.all(
      `SELECT s.id, s.name, s.intro, s.template, s.colour, COUNT(i.id) AS image_count
       FROM series s LEFT JOIN images i ON i.series_id = s.id
       GROUP BY s.id ORDER BY s.name COLLATE NOCASE`
    );
  }

  createSeries(name, { auto = false } = {}) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('The series needs a name');
    const existing = this.db.get('SELECT id FROM series WHERE name=?', trimmed);
    if (existing) {
      // Stef vaelger eller laver selv en serie, appen lavede: nu er den Stefs.
      if (!auto) this.db.run('UPDATE series SET auto=0 WHERE id=?', existing.id);
      return existing.id;
    }
    return this.db.run('INSERT INTO series(name, auto) VALUES(?, ?)', trimmed, auto ? 1 : 0).lastInsertRowid;
  }

  assignSeries(imageIds, seriesId) {
    this.db.transaction(() => {
      for (const id of imageIds) {
        this.db.run('UPDATE images SET series_id=? WHERE id=?', seriesId ?? null, id);
      }
    });
    this.emit('changed');
  }

  // Seriens tre felter til shoppen: intro, skabelon (walkthrough eller
  // wall) og farve. Tomme felter er tomme; saa roeres de ikke i Woo.
  setSeriesShop(seriesId, patch) {
    const s = this.db.get('SELECT id FROM series WHERE id=?', seriesId);
    if (!s) throw new Error('That series does not exist');
    const rens = {
      intro: (v) => String(v ?? '').trim() || null,
      template(v) {
        const t = String(v ?? '').trim();
        if (!t) return null;
        if (!['walkthrough', 'wall'].includes(t)) throw new Error('The series template must be walkthrough or wall');
        return t;
      },
      colour(v) {
        const t = String(v ?? '').trim();
        if (!t) return null;
        const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
        if (!m) throw new Error('The colour must be a hex colour such as #dd9933');
        const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
        return `#${hex.toLowerCase()}`;
      },
    };
    const sets = [];
    const params = [];
    for (const [key, value] of Object.entries(patch || {})) {
      if (!rens[key]) throw new Error(`Unknown series field: ${key}`);
      sets.push(`${key}=?`);
      params.push(rens[key](value));
    }
    if (sets.length) this.db.run(`UPDATE series SET ${sets.join(', ')} WHERE id=?`, ...params, seriesId);
    this.emit('changed');
  }

  renameSeries(seriesId, name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('The series needs a name');
    const optaget = this.db.get('SELECT id FROM series WHERE name=? AND id<>?', trimmed, seriesId);
    if (optaget) throw new Error(`A series called "${trimmed}" already exists`);
    this.db.run('UPDATE series SET name=? WHERE id=?', trimmed, seriesId);
    this.emit('changed');
  }

  // Billederne beholdes; series_id nulstilles af sig selv, da images
  // peger paa series med ON DELETE SET NULL.
  deleteSeries(seriesId) {
    this.db.run('DELETE FROM series WHERE id=?', seriesId);
    this.emit('changed');
  }

  // ---------- Mapper og flytning ----------

  folderTree() {
    const dirs = walkDirs(this.root, this.inkluder);
    // Tallene ved hver mappe skal vise det samme som et klik paa mappen.
    // Derfor taelles versioner og ikke filer, og undermapper regnes med,
    // praecis som filteret goer. Foer blev der taldt filer i mappen selv,
    // saa tallet og det man saa efter klikket kunne vaere to forskellige.
    const raekker = this.db.all(
      `SELECT f.rel_path AS rel_path, v.rating AS rating, COUNT(*) AS antal
       FROM versions v
       JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE f.present = 1
       GROUP BY f.rel_path, v.rating`
    );
    const tomTaelling = () => ({ godkendt: 0, kandidat: 0, kasseret: 0, ubedomt: 0 });
    const perMappe = new Map();
    for (const r of raekker) {
      let dir = posix.dirname(r.rel_path);
      if (dir === '.') dir = '';
      // Tal med i mappen selv og i alle mapper over den.
      for (;;) {
        if (!perMappe.has(dir)) perMappe.set(dir, tomTaelling());
        const t = perMappe.get(dir);
        if (t[r.rating] !== undefined) t[r.rating] += r.antal;
        if (dir === '') break;
        const op = posix.dirname(dir);
        dir = op === '.' ? '' : op;
      }
    }
    const nyNode = (name, rel) => {
      const counts = perMappe.get(rel) || tomTaelling();
      const count = counts.godkendt + counts.kandidat + counts.kasseret + counts.ubedomt;
      return { name, rel, children: [], counts, count };
    };
    const rootNode = nyNode(basename(this.root), '');
    const byRel = new Map([['', rootNode]]);
    for (const rel of dirs) {
      const node = nyNode(posix.basename(rel), rel);
      byRel.set(rel, node);
      const parentRel = posix.dirname(rel);
      const parent = byRel.get(parentRel === '.' ? '' : parentRel) || rootNode;
      parent.children.push(node);
    }
    return rootNode;
  }

  createFolder(parentRel, name) {
    const safe = String(name || '').trim().replace(/[/:\\]/g, '-');
    if (!safe) throw new Error('Mappen skal have et navn');
    const abs = join(this.root, parentRel || '', safe);
    mkdirSync(abs, { recursive: true });
    this.emit('changed');
    return parentRel ? `${parentRel}/${safe}` : safe;
  }

  // Flytter filer til en anden mappe i biblioteket og opdaterer kataloget.
  // Returnerer de udfoerte flytninger, saa de kan fortrydes.
  moveFiles(fileIds, targetRel) {
    const targetAbs = join(this.root, targetRel || '');
    mkdirSync(targetAbs, { recursive: true });
    const moved = [];
    this.db.transaction(() => {
      for (const id of fileIds) {
        const f = this.getFile(id);
        if (!f || !f.present) continue;
        const srcAbs = this.abs(f.rel_path);
        const curDir = posix.dirname(f.rel_path);
        const fromDir = curDir === '.' ? '' : curDir;
        if (fromDir === (targetRel || '')) continue;
        const destAbs = uniquePath(join(targetAbs, basename(f.rel_path)));
        // En skulpturs video med samme navn foelger billedet.
        const video = videoVed(srcAbs);
        renameSync(srcAbs, destAbs);
        if (video) {
          const til = uniquePath(join(targetAbs, `${stemOf(basename(destAbs))}${extname(video)}`));
          try {
            renameSync(video, til);
            this._videoFlyttet(video, til);
          } catch { /* billedet er flyttet; videoen kan vaelges i Product */ }
        }
        const rel = toRel(this.root, destAbs);
        this.db.run('UPDATE files SET rel_path=? WHERE id=?', rel, id);
        moved.push({ fileId: id, fromDir, toDir: targetRel || '' });
      }
    });
    // En mappe i Import der er blevet tom, slettes.
    for (const fra of new Set(moved.map((m) => m.fromDir))) this._fjernTomMappe(fra);
    if (moved.length) this.emit('changed');
    return moved;
  }

  // Et vaerks valgte video har faaet en ny sti.
  _videoFlyttet(fra, til) {
    this.db.run('UPDATE works SET video=? WHERE video=?', til, fra);
  }

  // De mapper hvis tomme undermapper slettes: Import og Candidate.
  get _ryddeMapper() {
    return [this.importMappe, 'Candidate'];
  }

  // Sletter en mappe i Import eller Candidate hvis den er tom, og de mapper
  // over den der saa ogsaa bliver tomme, men aldrig Import eller Candidate
  // selv. Skjulte filer som .DS_Store taeller ikke med. Mapper andre steder
  // roeres aldrig.
  _fjernTomMappe(dirRel) {
    let dir = dirRel;
    const top = this._ryddeMapper.find((t) => dir?.startsWith(`${t}/`));
    if (!top) return;
    while (dir && dir !== top && dir.startsWith(`${top}/`)) {
      const abs = join(this.root, dir);
      try {
        const indhold = readdirSync(abs).filter((n) => n !== '.DS_Store');
        if (indhold.length) return;
        rmSync(join(abs, '.DS_Store'), { force: true });
        rmdirSync(abs);
      } catch {
        return;
      }
      dir = posix.dirname(dir);
    }
  }

  // Gennemgaar hele Import og Candidate og sletter de tomme mapper.
  // Returnerer antallet.
  // minAlderMs skaaner mapper der er aendret for nylig, fx en mappe man
  // lige har lavet med New folder og endnu ikke har lagt noget i.
  ryddTommeMapper({ minAlderMs = 0 } = {}) {
    const toppe = this._ryddeMapper;
    const graense = this.now() - minAlderMs;
    const mapper = walkDirs(this.root, new Set(toppe))
      .filter((d) => toppe.some((t) => d.startsWith(`${t}/`)))
      .sort((a, b) => b.length - a.length);
    for (const d of mapper) {
      const abs = join(this.root, d);
      if (!existsSync(abs)) continue;
      if (minAlderMs) {
        try {
          if (statSync(abs).mtimeMs > graense) continue;
        } catch {
          continue;
        }
      }
      this._fjernTomMappe(d);
    }
    const slettet = mapper.filter((d) => !existsSync(join(this.root, d))).length;
    if (slettet) this.emit('changed');
    return slettet;
  }

  // Flytter filer hvor ALLE tilknyttede versioner er kasserede til Discarded/.
  moveDiscarded() {
    const rows = this.db.all(
      `WITH alle AS MATERIALIZED (${effektiveFiler('1=1')}),
            levende AS MATERIALIZED (${effektiveFiler("v.rating != 'kasseret'")})
       SELECT f.id FROM files f
       JOIN alle a ON a.fid = f.id
       WHERE f.present=1 AND f.rel_path NOT LIKE '\\_kasseret/%' ESCAPE '\\'
         AND f.rel_path NOT LIKE 'Discarded/%'
         AND f.id NOT IN (SELECT fid FROM levende)`
    );
    // Hver fil til Discarded/<mappen den kom fra>.
    const grupper = new Map();
    for (const r of rows) {
      const f = this.getFile(r.id);
      const mal = this._maalmappe(f.rel_path, 'kasseret') ?? posix.dirname(f.rel_path);
      if (!grupper.has(mal)) grupper.set(mal, []);
      grupper.get(mal).push(r.id);
    }
    const moved = [];
    for (const [mal, ids] of grupper) moved.push(...this.moveFiles(ids, mal === '.' ? '' : mal));
    return moved;
  }

  // ---------- Embeddings og noegleord ----------

  // limit: indekseringen henter en bunke ad gangen. Foer hentes hele
  // ventelisten (op til alle billeder) for hver eneste fil, saa arbejdet
  // voksede med kvadratet paa bibliotekets stoerrelse.
  filesNeedingEmbedding(model, limit = null) {
    return this.db.all(
      `SELECT f.id, f.rel_path, f.mtime FROM files f
       WHERE f.present=1
       AND NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.file_id=f.id AND e.model=?)
       ${limit ? 'ORDER BY f.id LIMIT ?' : ''}`,
      ...(limit ? [model, limit] : [model])
    );
  }

  countNeedingEmbedding(model) {
    return this.db.get(
      `SELECT COUNT(*) AS c FROM files f
       WHERE f.present=1
       AND NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.file_id=f.id AND e.model=?)`,
      model
    ).c;
  }

  saveEmbedding(fileId, model, vec) {
    // En tom vektor er markeringen "kan ikke indekseres". node:sqlite binder
    // en tom buffer som NULL, og kolonnen er NOT NULL, saa markeringen
    // fik indekseringen til at kaste og stoppe paa den allerfoerste fil uden
    // forhaandsvisning. Den faar derfor én byte; dim=0 siger at den er tom.
    const buf = vec.length
      ? Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength)
      : Buffer.alloc(1);
    this.db.run(
      `INSERT INTO embeddings(file_id, model, dim, vec, indexed_at) VALUES(?,?,?,?,?)
       ON CONFLICT(file_id) DO UPDATE SET model=excluded.model, dim=excluded.dim,
         vec=excluded.vec, indexed_at=excluded.indexed_at`,
      fileId, model, vec.length, buf, this.now()
    );
  }

  // Kun indekset til soegningen. Noegleordene roeres ikke: kvitteringen i
  // keyword_runs bliver staaende, saa slettede ord kom aldrig igen.
  clearEmbedding(fileId) {
    this.db.run('DELETE FROM embeddings WHERE file_id=?', fileId);
  }

  allEmbeddings(model) {
    return this.db.all(
      `SELECT e.file_id, e.dim, e.vec FROM embeddings e
       JOIN files f ON f.id = e.file_id
       WHERE e.model=? AND f.present=1`,
      model
    );
  }

  // ---------- Koe til cloud-noegleord ----------

  // Kun godkendte billeder. Kandidater, kasserede og ubedoemte kommer
  // aldrig med, og det er her reglen haandhaeves: findes filen ikke i det
  // her resultat, bliver den heller ikke sendt afsted.
  //
  // En fil kan vaere den effektive fil for flere versioner. Er bare én af
  // dem godkendt, hoerer filen med; det er billedet der beskrives, og
  // versionerne deler motiv.
  // Kun masterne: noegleordene hoerer til vaerket i fase 5, og hver
  // redigering og original undervejs ville koste uden at blive brugt. Et
  // bibliotek uden mappestyring (kun i aeldre tests) har ingen Master-mapper.
  _kunMastre() {
    return this.mappestyring ? "AND f.rel_path LIKE 'Approved/%/Masters/%'" : '';
  }

  // En skulptur venter paa Stefs noter: ordene om materiale og form skal
  // komme derfra og ikke gaettes.
  _udenNoter() {
    return `AND NOT EXISTS (SELECT 1 FROM versions sv JOIN works sw ON sw.image_id = sv.image_id
              WHERE sv.file_id = f.id AND sw.category = '${SKULPTUR}' AND trim(COALESCE(sw.notes, '')) = '')`;
  }

  filesNeedingKeywords(limit = 5000) {
    return this.db.all(
      `WITH godkendte AS MATERIALIZED (${effektiveFiler("v.rating = 'godkendt'")})
       SELECT f.id, f.rel_path, f.mtime FROM files f
       JOIN godkendte g ON g.fid = f.id
       WHERE f.present=1 ${this._kunMastre()} ${this._udenNoter()}
         AND NOT EXISTS (SELECT 1 FROM keyword_runs r WHERE r.file_id = f.id)
       ORDER BY f.id LIMIT ?`,
      limit
    );
  }

  // Antal godkendte filer der venter. Bruges til knappen, saa der staar
  // hvor mange der bliver sendt, foer der trykkes.
  keywordQueueSize() {
    return this.db.get(
      `WITH godkendte AS MATERIALIZED (${effektiveFiler("v.rating = 'godkendt'")})
       SELECT COUNT(*) AS c FROM files f
       JOIN godkendte g ON g.fid = f.id
       WHERE f.present=1 ${this._kunMastre()} ${this._udenNoter()}
         AND NOT EXISTS (SELECT 1 FROM keyword_runs r WHERE r.file_id = f.id)`
    ).c;
  }

  // Filer der har mistet Claudes ord (foer 0.99.0 slettede en skiftet fil
  // dem): kvitteringen siger, at der blev lavet ord, men der er ingen af dem
  // tilbage. Ogsaa dem, hvor et nyt forsoeg ikke blev faerdigt. Seriens ord
  // (500) og appens egen nature (400) taeller ikke som Claudes.
  filerUdenClaudesOrd() {
    return this.db.all(
      `WITH godkendte AS MATERIALIZED (${effektiveFiler("v.rating = 'godkendt'")})
       SELECT f.id FROM files f
       JOIN godkendte g ON g.fid = f.id
       LEFT JOIN keyword_runs r ON r.file_id = f.id
       WHERE f.present=1 ${this._kunMastre()} ${this._udenNoter()}
         AND (r.file_id IS NULL OR r.words > 0)
         AND NOT EXISTS (SELECT 1 FROM keywords k WHERE k.file_id = f.id AND k.manual=0 AND k.score > 500)
       ORDER BY f.id`
    ).map((r) => r.id);
  }

  sletKvitteringer(fileIds) {
    for (const id of fileIds) this.db.run('DELETE FROM keyword_runs WHERE file_id=?', id);
  }

  // Har Stef selv fjernet det sidste af Claudes ord, er de ikke gaaet tabt.
  _husTomt(fileId) {
    if (this.db.get('SELECT 1 AS x FROM keywords WHERE file_id=? AND manual=0 AND score > 500', fileId)) return;
    this.db.run('UPDATE keyword_runs SET words=0 WHERE file_id=?', fileId);
  }

  // Ordforraadet der sendes med til Claude, saa den samme ting faar det
  // samme ord hver gang i stedet for wall paa ét billede og walls paa det
  // naeste. Stefs egne ord foerst: de er facit for hvad tingene hedder her.
  keywordVocabulary(limit = 300) {
    return this.db.all(
      `SELECT word, MAX(manual) AS manuel, COUNT(*) AS antal
       FROM keywords GROUP BY word
       ORDER BY manuel DESC, antal DESC, word LIMIT ?`,
      limit
    ).map((r) => r.word);
  }

  markKeywordRun(fileId, model, words) {
    this.db.run(
      `INSERT INTO keyword_runs(file_id, model, words, run_at) VALUES(?,?,?,?)
       ON CONFLICT(file_id) DO UPDATE SET model=excluded.model, words=excluded.words,
         run_at=excluded.run_at`,
      fileId, model, words, this.now()
    );
  }

  // Nulstiller kvitteringerne, saa alt godkendt kan koeres igennem igen,
  // fx paa en anden model. Ordene fra sidste koersel bliver staaende til
  // de bliver overskrevet, saa der ikke er et hul undervejs.
  clearKeywordRuns() {
    return this.db.run('DELETE FROM keyword_runs').changes;
  }

  // Analyse again for ét vaerk: kvitteringerne for vaerkets filer i
  // Masters (masteren og beskaeringerne) slettes, saa de koeres igen.
  // Returnerer antallet af filer.
  clearKeywordRunsForImage(imageId) {
    const filer = this.db.all(
      `SELECT DISTINCT f.id FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE v.image_id=? AND f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'`,
      imageId
    ).map((r) => r.id);
    for (const id of filer) this.db.run('DELETE FROM keyword_runs WHERE file_id=?', id);
    return filer.length;
  }

  // Claudes farveord paa en fil rettes efter de maalte farver (andele fra
  // farver.mjs). Stefs egne ord roeres ikke. Returnerer true ved en aendring.
  retFarveOrd(fileId, andele, retFarver) {
    const auto = this.db.all('SELECT word, score FROM keywords WHERE file_id=? AND manual=0', fileId);
    const egne = new Set(this.db.all('SELECT word FROM keywords WHERE file_id=? AND manual=1', fileId).map((r) => r.word));
    const rettet = retFarver(auto, andele, { fravalgt: this.farveFravalgt(fileId) })
      .filter((k) => !egne.has(k.word));
    const foer = new Set(auto.map((k) => k.word));
    const efter = new Set(rettet.map((k) => k.word));
    let aendret = false;
    for (const w of foer) if (!efter.has(w)) { this.db.run('DELETE FROM keywords WHERE file_id=? AND word=? AND manual=0', fileId, w); aendret = true; }
    for (const k of rettet) {
      if (foer.has(k.word)) continue;
      this.db.run('INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,0) ON CONFLICT(file_id, word) DO NOTHING', fileId, k.word, k.score ?? 0);
      aendret = true;
    }
    return aendret;
  }

  // Masters med keywords, hvis farver ikke er tjekket mod billedet efter
  // de nuvaerende regler (farverTjekket2: ogsaa farver Claude ikke naevnte).
  filerTilFarvetjek() {
    let tjekket = new Set();
    try { tjekket = new Set(JSON.parse(this.getMeta('farverTjekket2') || '[]')); } catch { /* tom */ }
    return this.db.all(
      `SELECT DISTINCT f.id, f.rel_path, f.mtime FROM keywords k JOIN files f ON f.id = k.file_id
       WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'`
    ).filter((f) => !tjekket.has(f.id) && !this._skulpturFil(f.id));
  }

  markerFarvetjek(fileIds) {
    let tjekket = new Set();
    try { tjekket = new Set(JSON.parse(this.getMeta('farverTjekket2') || '[]')); } catch { /* tom */ }
    for (const id of fileIds) tjekket.add(id);
    this.setMeta('farverTjekket2', JSON.stringify([...tjekket]));
  }

  // Farver Stef har fjernet fra en fil: de laegges ikke paa igen.
  farveFravalgt(fileId) {
    try { return new Set(JSON.parse(this.getMeta('farveFravalg') || '{}')[fileId] || []); } catch { return new Set(); }
  }

  _husFarveFravalg(fileIds, word) {
    const w = smaaOrd(word);
    if (!FARVER.includes(w) || !fileIds.length) return;
    let alle = {};
    try { alle = JSON.parse(this.getMeta('farveFravalg') || '{}'); } catch { alle = {}; }
    for (const id of fileIds) alle[id] = [...new Set([...(alle[id] || []), w])];
    this.setMeta('farveFravalg', JSON.stringify(alle));
  }

  // Titel og beskrivelse for vaerket en fil hoerer til (til keywords).
  vaerkTekstForFil(fileId) {
    const r = this.db.get(
      `SELECT w.title, w.description, w.notes, w.category, mf.rel_path FROM versions v JOIN images i ON i.id = v.image_id
       JOIN files mf ON mf.id = i.master_file_id LEFT JOIN works w ON w.image_id = i.id
       WHERE v.file_id=? OR (v.is_master=1 AND i.master_file_id=?) LIMIT 1`,
      fileId, fileId
    );
    if (!r) return {};
    const mappe = /^Approved\/([^/]+)\//.exec(r.rel_path)?.[1] || null;
    return {
      titel: (r.title || '').trim() || mappe,
      beskrivelse: (r.description || '').trim() || null,
      noter: (r.notes || '').trim() || null,
      kategori: r.category || null,
    };
  }

  // Masters med et naturord (og ikke animal) faar nature, medmindre Stef
  // har fjernet det fra filen. Med fileIds kun de filer. Returnerer antallet.
  naturePaa(fileIds = null) {
    const fravalgt = this._natureFravalgt();
    const filer = fileIds ?? this.db.all(
      "SELECT DISTINCT k.file_id AS id FROM keywords k JOIN files f ON f.id = k.file_id WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Masters/%'"
    ).map((r) => r.id);
    let antal = 0;
    const iMasters = (id) => /^Approved\/[^/]+\/Masters\//.test(this.db.get('SELECT rel_path FROM files WHERE id=?', id)?.rel_path || '');
    for (const id of filer) {
      // wood om en skulptur er materialet, ikke naturen.
      if (fravalgt.has(id) || !iMasters(id) || this._skulpturFil(id)) continue;
      const ord = new Set(this.db.all('SELECT word FROM keywords WHERE file_id=?', id).map((r) => r.word));
      if (ord.has('nature') || ord.has('animal')) continue;
      if ([...ord].some((w) => BYGGET_ORD.has(w))) continue;
      if (![...ord].some((w) => NATUR_ORD.has(w))) continue;
      antal += this.db.run(
        'INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,400,0) ON CONFLICT(file_id, word) DO NOTHING',
        id, 'nature'
      ).changes;
    }
    return antal;
  }

  // Appens egen nature (manual=0) paa en master med et bygget-ord fjernes.
  _natureAfBygninger() {
    if (this.getMeta('natureAfBygninger')) return 0;
    let n = 0;
    for (const r of this.db.all("SELECT file_id FROM keywords WHERE word='nature' AND manual=0")) {
      const ord = this.db.all('SELECT word FROM keywords WHERE file_id=?', r.file_id).map((k) => k.word);
      if (ord.some((w) => BYGGET_ORD.has(w))) {
        n += this.db.run("DELETE FROM keywords WHERE file_id=? AND word='nature' AND manual=0", r.file_id).changes;
      }
    }
    this.setMeta('natureAfBygninger', '1');
    return n;
  }

  _natureFravalgt() {
    try { return new Set(JSON.parse(this.getMeta('natureFravalgt') || '[]')); } catch { return new Set(); }
  }

  // Fjerner Stef nature fra en fil, kommer det ikke igen paa den.
  _husNatureFravalg(fileIds, word) {
    if (smaaOrd(word) !== 'nature' || !fileIds.length) return;
    const s = this._natureFravalgt();
    for (const id of fileIds) s.add(id);
    this.setMeta('natureFravalgt', JSON.stringify([...s]));
  }

  // Keywords med store bogstaver goeres smaa; et ord der saa findes to
  // gange paa samme fil, bliver ét (manuelt, hvis et af dem var).
  _smaaKeywords() {
    const store = this.db.all('SELECT file_id, word, score, manual FROM keywords')
      .filter((k) => k.word !== smaaOrd(k.word));
    if (!store.length) return 0;
    this.db.transaction(() => {
      for (const k of store) {
        const ny = smaaOrd(k.word);
        this.db.run('DELETE FROM keywords WHERE file_id=? AND word=?', k.file_id, k.word);
        if (!ny) continue;
        this.db.run(
          `INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,?)
           ON CONFLICT(file_id, word) DO UPDATE SET manual=MAX(manual, excluded.manual), score=MAX(score, excluded.score)`,
          k.file_id, ny, k.score, k.manual
        );
      }
    });
    return store.length;
  }

  // Gemmer automatiske noegleord; manuelt tilfoejede ord roeres aldrig.
  saveKeywords(fileId, entries) {
    this.db.transaction(() => {
      this.db.run('DELETE FROM keywords WHERE file_id=? AND manual=0', fileId);
      for (const { word, score } of entries) {
        const ord = smaaOrd(word);
        if (!ord || KATEGORI_ORD.has(ord)) continue;
        this.db.run(
          'INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,?,0) ON CONFLICT(file_id, word) DO NOTHING',
          fileId, ord, score
        );
      }
    });
    this.naturePaa([fileId]);
  }

  // ---------- Noegleord ----------
  //
  // At fjerne et ord er nu bare at fjerne det. Foer blev hver sletning
  // ogsaa gemt som en varig afvisning, saa ordet aldrig kunne komme igen
  // paa det billede. Det gav mening dengang appen selv gaettede og skulle
  // laere af rettelserne. Nu kommer ordene fra Claude, ingen laeser
  // afvisningerne, og de gjorde kun en oprydning uigenkaldelig uden at
  // det stod nogen steder.

  addKeyword(fileId, word) {
    const trimmed = smaaOrd(word);
    if (!trimmed) throw new Error('The keyword is empty');
    this.db.run(
      `INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,1000,1)
       ON CONFLICT(file_id, word) DO UPDATE SET manual=1, score=1000`,
      fileId, trimmed
    );
    this.emit('changed');
  }

  removeKeyword(fileId, word) {
    const claudes = this.db.run('DELETE FROM keywords WHERE file_id=? AND word=? AND manual=0 AND score > 500', fileId, word).changes;
    this.db.run('DELETE FROM keywords WHERE file_id=? AND word=?', fileId, word);
    if (claudes) this._husTomt(fileId);
    this._husNatureFravalg([fileId], word);
    this._husFarveFravalg([fileId], word);
    this.emit('changed');
  }

  // Fjerner et ord fra en bunke valgte billeder. Det er vejen til at rydde
  // et forkert ord op i én omgang: klik ordet i sidepanelet, marker de
  // billeder det er forkert paa, og fjern det derfra.
  // Er ordet et faelles serieord, som synkSerieOrd ville laegge paa filen
  // igen, hvis det kun blev fjernet her? Saa { serie, fileIds } med alle de
  // af seriens mastre der har ordet; ellers null.
  serieOrd(fileId, word) {
    const img = this.db.get(
      `SELECT i.id, i.series_id, s.name FROM versions v JOIN images i ON i.id = v.image_id
       JOIN series s ON s.id = i.series_id WHERE v.file_id=? OR i.master_file_id=? LIMIT 1`,
      fileId, fileId
    );
    if (!img) return null;
    const mastre = this.db.all('SELECT id FROM images WHERE series_id=?', img.series_id)
      .map((i) => this.masterFil(i.id))
      .filter(Boolean);
    const med = mastre.filter((m) => this.db.get('SELECT 1 AS ok FROM keywords WHERE file_id=? AND word=?', m.id, word));
    const andre = med.filter((m) => m.id !== fileId).length;
    if (andre < 2 || andre * 2 < mastre.length) return null;
    return { serie: img.name, antal: mastre.length, fileIds: med.map((m) => m.id) };
  }

  removeKeywordFromFiles(fileIds, word) {
    const trimmed = String(word || '').trim();
    if (!trimmed || !fileIds || !fileIds.length) return 0;
    let n = 0;
    this.db.transaction(() => {
      for (const id of fileIds) {
        const claudes = this.db.run('DELETE FROM keywords WHERE file_id=? AND word=? AND manual=0 AND score > 500', id, trimmed).changes;
        n += claudes + this.db.run('DELETE FROM keywords WHERE file_id=? AND word=?', id, trimmed).changes;
        if (claudes) this._husTomt(id);
      }
    });
    this._husNatureFravalg(fileIds, trimmed);
    this._husFarveFravalg(fileIds, trimmed);
    this.emit('changed');
    return n;
  }

  // Rydder alt appen selv har gaettet, og lader det Stef har skrevet ind
  // staa. Bruges naar de automatiske noegleord tages ud af drift, saa
  // chips og soegning ikke bliver ved med at vise gamle gaet.
  // Alle ord, ogsaa Stefs egne. Bruges kun ved skiftet til soegeord for
  // kunderne, som Stef har sagt ja til.
  clearAllKeywords() {
    const antal = this.db.run('DELETE FROM keywords').changes;
    if (antal) this.emit('changed');
    return antal;
  }

  clearAutoKeywords() {
    const antal = this.db.run('DELETE FROM keywords WHERE manual=0').changes;
    if (antal) this.emit('changed');
    return antal;
  }

  // Vaerkerne i en serie skal kunne findes paa de samme ord. Et ord som
  // mindst halvdelen af seriens vaerker har (og mindst to), faar resten af
  // serien ogsaa, som et automatisk ord paa vaerkets master. Hvert vaerk
  // beholder sine egne ord. Returnerer antallet af ord der blev lagt paa.
  synkSerieOrd() {
    let lagtPaa = 0;
    const serier = this.db.all(
      'SELECT series_id AS id FROM images WHERE series_id IS NOT NULL GROUP BY series_id HAVING COUNT(*) > 1'
    );
    for (const { id } of serier) {
      const mastre = this.db.all('SELECT id FROM images WHERE series_id=?', id)
        .map((i) => this.masterFil(i.id))
        .filter(Boolean);
      if (mastre.length < 2) continue;
      const ordPr = mastre.map((m) => new Set(this.keywordsForFile(m.id).map((k) => k.word)));
      const antal = new Map();
      for (const ord of ordPr) for (const w of ord) antal.set(w, (antal.get(w) || 0) + 1);
      // Farverne hoerer til det enkelte billede og deles ikke: ellers fik
      // hele Desert Canyon red, fordi to af vaerkerne havde det.
      const faelles = [...antal]
        .filter(([w, n]) => n >= 2 && n * 2 >= mastre.length && !FARVE_ORD.has(w) && !KATEGORI_ORD.has(w))
        .map(([w]) => w);
      mastre.forEach((m, i) => {
        for (const w of faelles) {
          if (ordPr[i].has(w)) continue;
          this.db.run(
            'INSERT INTO keywords(file_id, word, score, manual) VALUES(?,?,500,0) ON CONFLICT(file_id, word) DO NOTHING',
            m.id, w
          );
          lagtPaa += 1;
        }
      });
    }
    if (lagtPaa) this.emit('changed');
    return lagtPaa;
  }

  keywordsForFile(fileId) {
    return this.db.all(
      'SELECT word, score, manual FROM keywords WHERE file_id=? ORDER BY manual DESC, score DESC, word',
      fileId
    );
  }

  // Filer hvis noegleord (auto eller manuelle) indeholder teksten.
  filesWithKeywordLike(text) {
    const soegning = String(text || '').trim().toLowerCase();
    if (!soegning) return [];
    return this.db.all(
      `SELECT DISTINCT k.file_id FROM keywords k
       JOIN files f ON f.id = k.file_id
       WHERE f.present=1 AND lower(k.word) LIKE ? ESCAPE '\\'
       ORDER BY k.file_id`,
      `%${escapeLike(soegning)}%`
    ).map((r) => r.file_id);
  }

  // Tallet skal matche hvad et klik viser: kun filer der er den effektive
  // fil for mindst én ikke-kasseret version taelles med.
  //
  // Listen vises alfabetisk, saa et ord er til at finde. Udvalget sker
  // stadig paa antal: skulle der skaeres, er det de sjaeldneste ord der
  // ryger, ikke dem sidst i alfabetet. En alfabetisk graense ville lade
  // hele enden af alfabetet forsvinde uden varsel.
  topKeywords(limit = 500) {
    return this.db.all(
      `WITH levende AS MATERIALIZED (${effektiveFiler("v.rating != 'kasseret'")})
       SELECT word, antal FROM (
         SELECT k.word AS word, COUNT(DISTINCT k.file_id) AS antal
         FROM keywords k
         JOIN files f ON f.id = k.file_id AND f.present=1
         JOIN levende l ON l.fid = k.file_id
         GROUP BY k.word ORDER BY antal DESC, k.word LIMIT ?
       ) ORDER BY lower(word)`,
      limit
    );
  }

  getMeta(key) {
    const r = this.db.get('SELECT value FROM meta WHERE key=?', key);
    return r ? r.value : null;
  }

  setMeta(key, value) {
    this.db.run(
      'INSERT INTO meta(key, value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      key, value
    );
  }

  counts() {
    const total = this.db.get(
      `SELECT COUNT(*) AS c FROM versions v JOIN images i ON i.id=v.image_id
       JOIN files f ON f.id=COALESCE(v.file_id, i.master_file_id) WHERE f.present=1`
    ).c;
    const byRating = Object.fromEntries(
      this.db.all(
        `SELECT v.rating, COUNT(*) AS c FROM versions v JOIN images i ON i.id=v.image_id
         JOIN files f ON f.id=COALESCE(v.file_id, i.master_file_id)
         WHERE f.present=1 GROUP BY v.rating`
      ).map((r) => [r.rating, r.c])
    );
    const indexed = this.db.get(
      'SELECT COUNT(*) AS c FROM embeddings e JOIN files f ON f.id=e.file_id AND f.present=1'
    ).c;
    return { total, byRating, indexed };
  }
}

function escapeLike(s) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function toRel(root, abs) {
  const rel = abs.startsWith(root) ? abs.slice(root.length).replace(/^[/\\]/, '') : abs;
  return rel.split('\\').join('/');
}
