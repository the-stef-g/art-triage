// Vaerket: alt der hoerer til et billede foer det sendes til shoppen.
// Tekster rettes kun her; Woo er en kopi (docs/plan-shop.md). Alt gemmes
// i kataloget, saa det overlever genstart og genscanning.
import { basename } from 'node:path';
import { stemOf, beskaeringFraSti, vaerkNavnFra, extOf, RAW_EXTS } from './util.mjs';
import { statSync } from 'node:fs';
import { exifYear, exifKamera } from './exif.mjs';
import { rensMaal, MAAL_HJAELP } from './skulpturmaal.mjs';

// Aaret filen blev oprettet (birthtime), eller null hvor filsystemet ikke
// kender den (saa er den 0 eller mangler).
function oprettetAar(abs) {
  try {
    const ms = statSync(abs).birthtimeMs;
    return ms > 0 ? new Date(ms).getFullYear() : null;
  } catch {
    return null;
  }
}

export const CATEGORIES = ['Graphic Design', 'Photography', 'Paintings', 'Sculptures'];
// Unikke vaerker: ét eksemplar, mål og én pris. Resten sælges som print.
export const UNIQUE_CATEGORIES = new Set(['Paintings', 'Sculptures']);
export const TEMPLATES = ['spread', 'poster'];
// Bred- og hoejformat staar sammen, overalt i appen.
export const CROP_FORMATS = ['1:1', '3:2', '2:1', '2:3', '1:2'];
// Den korte tekst er vaek: der er kun én tekst, beskrivelsen. Gamle korte
// tekster ligger stadig i kataloget, men bruges ikke.
export const TEXT_FIELDS = ['description', 'alt_text'];

// Felter der kan rettes, og hvordan hvert ét gøres rent foer det gemmes.
// Alt der ikke staar her afvises, saa en tastefejl i UI'et ikke ender som
// en stille kolonne.
function tekst(v) {
  const s = String(v ?? '').trim();
  return s || null;
}

const FELTER = {
  title: tekst,
  year(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1000 || n > 2999) throw new Error('The year must be a four-digit year');
    return n;
  },
  category(v) {
    const s = tekst(v);
    if (s && !CATEGORIES.includes(s)) throw new Error(`Unknown category: ${s}`);
    return s;
  },
  technique: tekst,
  template(v) {
    if (!TEMPLATES.includes(v)) throw new Error(`Unknown template: ${v}`);
    return v;
  },
  section_colour(v) {
    const s = tekst(v);
    if (!s) return null;
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (!m) throw new Error('The colour must be a hex colour such as #c2410c');
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return `#${hex.toLowerCase()}`;
  },
  catalogue_number: tekst,
  video: tekst,
  prints: (v) => (v ? 1 : 0),
  dimensions: tekst,
  // Vaegten i hele gram; kun unikke vaerker sender den til shoppen.
  weight_g(v) {
    const s = tekst(v);
    if (!s) return null;
    const n = s.replace(/\s*g$/i, '');
    if (!/^\d{1,6}$/.test(n) || Number(n) < 1) throw new Error('The weight must be whole grams, such as 240');
    return Number(n);
  },
  price(v) {
    const s = tekst(v);
    if (!s) return null;
    const n = s.replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(n)) throw new Error('The price must be a number such as 1200 or 1200.50');
    // 0 ville goere vaerket gratis i shoppen.
    if (Number(n) === 0) throw new Error('A price of 0 would make the work free in the shop. Leave the field empty if it has no price');
    return n;
  },
  notes: tekst,
  description: tekst,
  short_text: tekst,
  alt_text: tekst,
};

// Titlen er filnavnet uden endelse, medmindre den er rettet.
// Seriens navn ud fra titlen: "Desert Canyon 04" -> "Desert Canyon". Kun
// et tal paa op til tre cifre efter et mellemrum taeller, og kameranavne
// som IMG_1234 og DSC01234 er aldrig en serie.
export function serieNavnFraTitel(title) {
  // Kun 01, 02, 03 og 04: kameraets numre (Ild 27, Mo'fire 56) er ikke serier.
  const m = /^(.*\S)\s+0[1-4]$/.exec(String(title || '').trim());
  if (!m) return null;
  const base = m[1].replace(/[-_.]+$/, '').trim();
  if (!/\p{L}/u.test(base)) return null;
  if (/^(img|dsc|dscf|dsc_|_mg|_dsc|pxl|mvimg|p\d)/i.test(base)) return null;
  return base;
}

// For en original i en vaerkmappe er det vaerkets navn (mappen), som er
// filnavnet til foerste bindestreg: Blue Sky Sunset-Pano.dng -> Blue Sky Sunset.
export function defaultTitle(relPath) {
  const vaerk = /^Approved\/([^/]+)\/Original\/[^/]+$/.exec(String(relPath || ''));
  if (vaerk) return vaerk[1];
  // Foer godkendelsen (Import og Candidate) er vaerkets navn filnavnet til
  // foerste bindestreg, det mappen kommer til at hedde (Golden Hour-paint).
  if (!String(relPath || '').startsWith('Approved/')) return vaerkNavnFra(stemOf(basename(relPath)));
  return stemOf(basename(relPath));
}

// Katalognummeret er tallet sidst i titlen: "Desert Canyon 04" -> "04".
// Foranstillede nuller bevares, for det er sådan titlen skrives.
export function trailingNumber(title) {
  const m = /(\d+)\s*$/.exec(String(title || ''));
  return m ? m[1] : null;
}

export class Works {
  constructor(catalog) {
    this.catalog = catalog;
    this.db = catalog.db;
  }

  _image(imageId) {
    const row = this.db.get(
      `SELECT i.id, i.series_id, s.name AS series_name, s.intro AS series_intro,
              s.template AS series_template, s.colour AS series_colour,
              f.rel_path, f.id AS file_id
       FROM images i
       JOIN files f ON f.id = i.master_file_id
       LEFT JOIN series s ON s.id = i.series_id
       WHERE i.id=?`,
      imageId
    );
    if (!row) throw new Error('That image does not exist');
    return row;
  }

  // Raekken oprettes foerste gang. EXIF-aaret slaas op én gang og husker,
  // at der er kigget, saa et eksternt drev ikke skal laeses ved hver visning.
  // Uden EXIF (et vaerk uden kamera, fx en PNG) bruges originalens
  // oprettelsesdato, den Finder viser under "Oprettet".
  _ensure(img) {
    let row = this.db.get('SELECT * FROM works WHERE image_id=?', img.id);
    if (!row) {
      this.db.run('INSERT INTO works(image_id, updated_at) VALUES(?,?)', img.id, this.catalog.now());
      row = this.db.get('SELECT * FROM works WHERE image_id=?', img.id);
    }
    if (!row.exif_checked) {
      const file = this.catalog.getFile(img.file_id);
      if (file?.present) {
        const abs = this.catalog.abs(file.rel_path);
        const year = exifYear(abs) ?? oprettetAar(abs);
        this.db.run('UPDATE works SET exif_year=?, exif_checked=1 WHERE image_id=?', year, img.id);
        row = { ...row, exif_year: year, exif_checked: 1 };
      }
    }
    return row;
  }

  // Godkendt og faerdig: først da er billedet et vaerk der kan sendes.
  isEligible(imageId) {
    return Boolean(this.db.get(
      "SELECT 1 AS ok FROM versions WHERE image_id=? AND rating='godkendt' AND finished=1 LIMIT 1",
      imageId
    ));
  }

  // Filen der sendes til Claude: den foerste godkendte og faerdige version,
  // originalen foerst. Det er den udgave Stef har gjort faerdig, ikke
  // noedvendigvis masteren.
  // Filen der viser vaerket: masteren i Master (den uden et format i
  // navnet), ikke originalen i Original, som kan vaere en RAW-fil. Den
  // bruges til shoppens hovedbillede og til teksterne fra Claude.
  imageFile(imageId) {
    const master = this.catalog.masterFil(imageId);
    if (master) {
      const f = this.catalog.getFile(master.id);
      if (f?.present) return f;
    }
    return this.db.get(
      `SELECT f.* FROM versions v
       JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE v.image_id=? AND v.rating='godkendt' AND v.finished=1 AND f.present=1
       ORDER BY v.is_master DESC, v.id LIMIT 1`,
      imageId
    ) || null;
  }

  // Beskaeringerne til shoppen er filerne i Master hvis navn har et format
  // ("... 2-3.tif"). Den foerste fil pr. format vinder. Aeldre markeringer
  // lavet i haanden (work_crops) gaelder stadig for de formater, ingen fil har.
  cropsFor(imageId) {
    const fraFiler = this.db.all(
      `SELECT v.id AS vid, f.rel_path FROM versions v
       JOIN images i ON i.id = v.image_id
       JOIN files f ON f.id = COALESCE(v.file_id, i.master_file_id)
       WHERE v.image_id=? AND f.present=1 ORDER BY v.id`,
      imageId
    );
    const out = new Map();
    for (const r of fraFiler) {
      const format = beskaeringFraSti(r.rel_path);
      if (format && CROP_FORMATS.includes(format) && !out.has(format)) out.set(format, r.vid);
    }
    for (const r of this.db.all('SELECT format, version_id FROM work_crops WHERE image_id=?', imageId)) {
      if (!out.has(r.format)) out.set(r.format, r.version_id);
    }
    return [...out].map(([format, versionId]) => ({ format, versionId }))
      .sort((a, b) => CROP_FORMATS.indexOf(a.format) - CROP_FORMATS.indexOf(b.format));
  }

  get(imageId) {
    const img = this._image(imageId);
    const row = this._ensure(img);
    const title = row.title || defaultTitle(img.rel_path);
    const generated = parseGenerated(row.generated);
    return {
      imageId,
      title: row.title,
      year: row.year,
      category: row.category,
      // Grunden, naar appen selv satte Photography ('raw original x.CR2').
      kategoriFra: row.category === 'Photography' && row.kamera ? row.kamera : null,
      technique: row.technique,
      template: row.template,
      sectionColour: row.section_colour,
      catalogueNumber: row.catalogue_number,
      video: row.video,
      // Ikke et valg: alle vaerker saelges som print, undtagen de unikke
      // (malerier og skulpturer), som saelges som originalen.
      prints: !UNIQUE_CATEGORIES.has(row.category),
      dimensions: row.dimensions,
      weight: row.weight_g ?? null,
      weightSent: row.weight_sent ?? null,
      price: row.price,
      notes: row.notes,
      description: row.description,
      shortText: row.short_text,
      altText: row.alt_text,
      wooProductId: row.woo_product_id,
      wooStatus: row.woo_status ?? null,
      wooAftryk: row.woo_aftryk ?? null,
      crops: this.cropsFor(imageId),
      seriesId: img.series_id,
      seriesName: img.series_name,
      series: img.series_id ? {
        id: img.series_id,
        name: img.series_name,
        intro: img.series_intro,
        template: img.series_template,
        colour: img.series_colour,
      } : null,
      // Det der faktisk bruges, naar feltet er tomt.
      effective: {
        title,
        year: row.year ?? row.exif_year ?? null,
        catalogueNumber: row.catalogue_number || trailingNumber(title),
      },
      unique: UNIQUE_CATEGORIES.has(row.category),
      eligible: this.isEligible(imageId),
      editedTexts: editedTexts(row, generated),
      // Den serie teksterne blev skrevet til ('' uden serie, null for tekster
      // skrevet foer det blev husket), og om beskrivelsen mangler serien.
      textsSeries: generated._serie ?? null,
      serieIkkeITekst: Boolean(img.series_name && row.description
        && !row.description.toLowerCase().includes(img.series_name.toLowerCase())),
      // Uden serie: beskrivelsen naevner en serie alligevel.
      serieUdenSerie: Boolean(!img.series_name && naevnerSerie(row.description)),
    };
  }

  // Samler vaerker i serier ud fra titlen: alle vaerker med en master og
  // ingen serie, hvis titel ender paa et nummer, kommer i serien med
  // titlens navn uden nummeret. En ny serie laves kun, naar mindst to vaerker
  // deler navnet; en serie der findes, kan ogsaa et enkelt vaerk komme i. En
  // automatisk serie med kun ét vaerk (fx "Mur" til "Mur 2") fjernes igen.
  // En serie Stef selv har givet, roeres ikke. Returnerer antallet af vaerker
  // der fik en serie.
  autoSerier() {
    // Serier kommer kun fra titlen (Stef laver dem ikke selv laengere), saa
    // alle serier er automatiske, ogsaa dem han valgte foer 0.74.0.
    this.db.run('UPDATE series SET auto=1 WHERE auto=0');
    // Et vaerk hvis titel ikke laengere passer til dets serie (fx efter en
    // ny titel), tages ud af den. udtaget siger hvilke, til loggen.
    this.udtaget = [];
    for (const r of this.db.all(
      `SELECT i.id AS image_id, s.name, f.rel_path, w.title FROM images i
       JOIN series s ON s.id = i.series_id AND s.auto = 1
       JOIN files f ON f.id = i.master_file_id
       LEFT JOIN works w ON w.image_id = i.id`
    )) {
      const navn = serieNavnFraTitel(r.title || defaultTitle(r.rel_path));
      if (!navn || navn.toLowerCase() !== r.name.toLowerCase()) {
        this.catalog.assignSeries([r.image_id], null);
        this.udtaget.push({ titel: r.title || defaultTitle(r.rel_path), serie: r.name });
      }
    }
    const rows = this.db.all(
      `SELECT i.id AS image_id, f.rel_path, w.title FROM images i
       JOIN files f ON f.id = i.master_file_id
       LEFT JOIN works w ON w.image_id = i.id
       WHERE i.series_id IS NULL AND f.present=1
         AND EXISTS (SELECT 1 FROM versions v JOIN files mf ON mf.id = v.file_id
                     WHERE v.image_id = i.id AND mf.present=1 AND mf.rel_path LIKE 'Approved/%/Masters/%')`
    );
    const grupper = new Map();
    for (const r of rows) {
      const navn = serieNavnFraTitel(r.title || defaultTitle(r.rel_path));
      if (!navn) continue;
      if (!grupper.has(navn)) grupper.set(navn, []);
      grupper.get(navn).push(r.image_id);
    }
    let antal = 0;
    for (const [navn, ids] of grupper) {
      const findes = this.db.get('SELECT id FROM series WHERE name=? COLLATE NOCASE', navn);
      if (!findes && ids.length < 2) continue;
      this.catalog.assignSeries(ids, findes ? findes.id : this.catalog.createSeries(navn, { auto: true }));
      antal += ids.length;
    }
    this._rydEnligeSerier();
    return antal;
  }

  // Automatiske serier med ét eller ingen vaerk. Kun naar serien hedder det
  // samme som vaerkets titel uden nummer, saa en serie med et andet navn
  // bliver staaende.
  _rydEnligeSerier() {
    const serier = this.db.all(
      `SELECT s.id, s.name, COUNT(i.id) AS antal, MIN(i.id) AS image_id FROM series s
       LEFT JOIN images i ON i.series_id = s.id
       WHERE s.auto = 1 GROUP BY s.id HAVING COUNT(i.id) <= 1`
    );
    for (const s of serier) {
      // En automatisk serie med ét vaerk er ingen serie.
      if (s.antal === 1) this.catalog.assignSeries([s.image_id], null);
      this.catalog.deleteSeries(s.id);
    }
  }

  // patch bruger de samme navne som kolonnerne. Ukendte felter afvises.
  // Omdoeber Stef vaerkets mappe eller originalens fil i Finder, foelger
  // titlen med, hvis den var det gamle navn (eller aldrig er sat). En titel
  // der er skrevet i appen og er en anden, roeres ikke. Appen husker hvert
  // vaerks mappe og original fra skanning til skanning. Returnerer antallet
  // af titler der fulgte med.
  foelgFinderNavne() {
    let sidst = {};
    try { sidst = JSON.parse(this.catalog.getMeta('vaerkNavneSidst') || '{}'); } catch { sidst = {}; }
    const nu = {};
    let antal = 0;
    const rows = this.db.all(
      `SELECT i.id, f.id AS file_id, f.rel_path, w.title FROM images i
       JOIN files f ON f.id = i.master_file_id
       LEFT JOIN works w ON w.image_id = i.id
       WHERE f.present=1 AND f.rel_path LIKE 'Approved/%/Original/%'`
    );
    const ens = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
    for (const r of rows) {
      const m = /^Approved\/([^/]+)\/Original\/([^/]+)$/.exec(r.rel_path);
      if (!m) continue;
      const stem = stemOf(m[2]);
      nu[r.id] = { mappe: m[1], fil: r.file_id, stem };
      const f = sidst[r.id];
      if (!f) continue;
      let ny = null;
      const gammelt = (navn) => !String(r.title ?? '').trim() || ens(r.title, navn);
      if (f.mappe !== m[1]) {
        // Mappen er omdoebt: titlen bliver mappens navn.
        if (gammelt(f.mappe) || ens(r.title, vaerkNavnFra(f.stem))) ny = m[1];
      } else if (f.fil === r.file_id && f.stem !== stem) {
        // Samme fil med et nyt navn: titlen bliver filens navn til foerste bindestreg.
        if (gammelt(f.mappe) || ens(r.title, vaerkNavnFra(f.stem))) ny = vaerkNavnFra(stem);
      }
      if (ny) {
        if (!ens(r.title, ny)) {
          this.save(r.id, { title: ny });
          antal += 1;
        }
        // Titel og filnavn er det samme: mappen og filerne faar navnet ogsaa.
        try {
          const plan = this.catalog.omdoeb(r.id, ny, { gamleNavne: [f.mappe, r.title, vaerkNavnFra(f.stem)] });
          if (plan.til !== plan.fra) nu[r.id].mappe = plan.til;
          const original = plan.filer.find((x) => x.fra === `Original/${m[2]}`);
          if (original) nu[r.id].stem = stemOf(original.til.split('/').pop());
        } catch {
          // Kan det ikke omdoebes nu (fx en fil med det navn findes), bliver filerne som de er.
        }
      }
    }
    this.catalog.setMeta('vaerkNavneSidst', JSON.stringify(nu));
    return antal;
  }

  save(imageId, patch) {
    const img = this._image(imageId);
    const foer = this._ensure(img);
    const nyKategori = patch && 'category' in patch ? FELTER.category(patch.category) : foer.category;
    const sets = [];
    const params = [];
    for (const [key, value] of Object.entries(patch || {})) {
      const rens = FELTER[key];
      if (!rens) throw new Error(`Unknown work field: ${key}`);
      let ren = rens(value);
      // Skulpturers maal har en fast form, for sitet regner paa dem.
      if (key === 'dimensions' && ren && nyKategori === 'Sculptures') {
        ren = rensMaal(ren);
        if (!ren) throw new Error(`The dimensions of a sculpture must be written as ${MAAL_HJAELP}`);
      }
      sets.push(`${key}=?`);
      params.push(ren);
    }
    if (sets.length) {
      sets.push('updated_at=?');
      params.push(this.catalog.now(), imageId);
      this.db.run(`UPDATE works SET ${sets.join(', ')} WHERE image_id=?`, ...params);
    }
    // Kategorien foelger serien: alle seriens vaerker faar den samme.
    if (patch && 'category' in patch && img.series_id) {
      const kategori = FELTER.category(patch.category);
      for (const { id } of this.db.all('SELECT id FROM images WHERE series_id=? AND id != ?', img.series_id, imageId)) {
        this._ensure(this._image(id));
        this.db.run('UPDATE works SET category=?, updated_at=? WHERE image_id=?', kategori, this.catalog.now(), id);
      }
    }
    // Stef har valgt selv: appen gaetter ikke igen, og grunden fra kameraet
    // gaelder ikke laengere.
    if (patch && 'category' in patch) this.db.run("UPDATE works SET kamera='' WHERE image_id=?", imageId);
    if (patch && 'category' in patch) this.photographyTeknik();
    return this.get(imageId);
  }

  // Vaerker i en serie uden kategori faar seriens (den de fleste af dens
  // vaerker har). Returnerer antallet der fik en.
  // Et fotografi har teknikken Photography: er Technique tom paa et vaerk
  // i Photography, saettes den. En teknik Stef har skrevet, roeres ikke.
  // Returnerer antallet.
  photographyTeknik() {
    return this.db.run(
      `UPDATE works SET technique='Photography', updated_at=?
       WHERE category='Photography' AND (technique IS NULL OR trim(technique)='')`,
      this.catalog.now()
    ).changes || 0;
  }

  // Et vaerk uden kategori, der tydeligt er et fotografi, faar Photography:
  // en af dets filer er en raw-fil, eller originalen (eller en anden af
  // dets filer) har kameradata i EXIF (Make/Model). Kun vaerker i Approved,
  // og hvert vaerk kigges paa én gang (kolonnen kamera), saa et valg Stef
  // senere traeffer, aldrig overskrives. Returnerer [{ imageId, titel, grund }].
  autoFotografi() {
    const rk = this.db.all(
      `SELECT i.id, i.master_file_id FROM images i LEFT JOIN works w ON w.image_id=i.id
       WHERE (w.category IS NULL OR trim(w.category)='') AND w.kamera IS NULL
         AND EXISTS (SELECT 1 FROM versions v JOIN files f ON f.id=COALESCE(v.file_id, i.master_file_id)
                     WHERE v.image_id=i.id AND f.present=1 AND f.rel_path LIKE 'Approved/%')`
    );
    const ud = [];
    for (const r of rk) {
      const img = this._image(r.id);
      this._ensure(img);
      const filer = this.db.all(
        `SELECT DISTINCT f.id, f.rel_path, f.present FROM files f
         WHERE f.id=? OR f.id IN (SELECT file_id FROM versions WHERE image_id=? AND file_id IS NOT NULL)
         ORDER BY f.id=? DESC, f.id`,
        r.master_file_id, r.id, r.master_file_id
      );
      let grund = '';
      const raw = filer.find((f) => RAW_EXTS.has(extOf(f.rel_path)));
      if (raw) grund = `raw original ${basename(raw.rel_path)}`;
      for (const f of filer) {
        if (grund) break;
        if (!f.present) continue;
        const k = exifKamera(this.catalog.abs(f.rel_path));
        if (k) grund = `camera data: ${k.navn}`;
      }
      if (grund) {
        this.db.run("UPDATE works SET category='Photography', kamera=?, updated_at=? WHERE image_id=?", grund, this.catalog.now(), r.id);
        ud.push({ imageId: r.id, titel: this.get(r.id).effective?.title, grund });
      } else {
        this.db.run("UPDATE works SET kamera='' WHERE image_id=?", r.id);
      }
    }
    if (ud.length) this.photographyTeknik();
    return ud;
  }

  synkSerieKategori() {
    let antal = 0;
    const serier = this.db.all('SELECT DISTINCT series_id AS id FROM images WHERE series_id IS NOT NULL');
    for (const { id } of serier) {
      const ids = this.db.all('SELECT id FROM images WHERE series_id=?', id).map((r) => r.id);
      for (const i of ids) this._ensure(this._image(i));
      const rk = this.db.all(
        `SELECT image_id, category FROM works WHERE image_id IN (${ids.map(() => '?').join(',')})`, ...ids
      );
      const tal = new Map();
      for (const r of rk) if (r.category) tal.set(r.category, (tal.get(r.category) || 0) + 1);
      if (!tal.size) continue;
      const kategori = [...tal].sort((a, b) => b[1] - a[1])[0][0];
      for (const r of rk) {
        if (r.category) continue;
        this.db.run('UPDATE works SET category=?, updated_at=? WHERE image_id=?', kategori, this.catalog.now(), r.image_id);
        antal += 1;
      }
    }
    return antal;
  }

  // Markerer en version som en beskaering, eller fjerner markeringen med
  // format=null. Formatet flytter med, hvis en anden version havde det.
  setCrop(imageId, versionId, format) {
    this._image(imageId);
    const v = this.db.get('SELECT image_id FROM versions WHERE id=?', versionId);
    if (!v || v.image_id !== imageId) throw new Error('That version does not belong to this image');
    if (format !== null && format !== undefined && !CROP_FORMATS.includes(format)) {
      throw new Error(`Unknown crop format: ${format}`);
    }
    this.db.transaction(() => {
      this.db.run('DELETE FROM work_crops WHERE version_id=?', versionId);
      if (format) {
        this.db.run('DELETE FROM work_crops WHERE image_id=? AND format=?', imageId, format);
        this.db.run(
          'INSERT INTO work_crops(version_id, image_id, format) VALUES(?,?,?)',
          versionId, imageId, format
        );
      }
    });
    return this.cropsFor(imageId);
  }

  // Claudes udkast gemmes sammen med en kopi af det der blev genereret.
  // Saa kan appen senere se, om Stef har rettet i en tekst, og spoerge
  // foer den overskrives.
  saveGeneratedTexts(imageId, texts) {
    const img = this._image(imageId);
    this._ensure(img);
    const generated = {};
    const sets = [];
    const params = [];
    for (const field of TEXT_FIELDS) {
      if (texts[field] === undefined) continue;
      const clean = tekst(texts[field]);
      generated[field] = clean;
      sets.push(`${field}=?`);
      params.push(clean);
    }
    if (!sets.length) return this.get(imageId);
    // Serien teksterne er skrevet til, saa de kan skrives om, naar den skifter.
    generated._serie = img.series_name || '';
    const old = parseGenerated(this.db.get('SELECT generated FROM works WHERE image_id=?', imageId).generated);
    this.db.run(
      `UPDATE works SET ${sets.join(', ')}, generated=?, updated_at=? WHERE image_id=?`,
      ...params, JSON.stringify({ ...old, ...generated }), this.catalog.now(), imageId
    );
    return this.get(imageId);
  }

  // Vaerker i en serie, hvis tekster er skrevet af Claude til en anden serie
  // (eller foer serien blev husket) og ikke rettet af Stef: de skal skrives
  // om, saa serien kommer med.
  tekstUdenSerie() {
    const ids = this.db.all(
      `SELECT i.id FROM images i JOIN works w ON w.image_id = i.id
       WHERE w.description IS NOT NULL AND w.description != ''`
    ).map((r) => r.id);
    return ids.filter((id) => {
      const w = this.get(id);
      if (!w.eligible || w.editedTexts.length) return false;
      if (w.seriesName) return w.textsSeries !== w.seriesName;
      // Uden serie: teksterne blev skrevet til en serie, vaerket ikke
      // laengere er i, eller de naevner en serie alligevel (Claude fandt
      // paa "the series Genus" ud fra en titel).
      return Boolean(w.textsSeries) || naevnerSerie(w.description);
    });
  }

  // Serier med tom intro og mindst to vaerker med en beskrivelse: dem kan
  // Claude skrive introen og vaelge farven til. Returnerer
  // [{ id, navn, vaerker: [{ titel, beskrivelse, farve }] }].
  serierUdenIntro() {
    const serier = this.db.all(
      "SELECT id, name FROM series WHERE intro IS NULL OR intro = '' ORDER BY id"
    );
    const ud = [];
    for (const s of serier) {
      const ids = this.db.all('SELECT id FROM images WHERE series_id=? ORDER BY id', s.id).map((r) => r.id);
      const vaerker = ids.map((id) => this.get(id))
        .filter((w) => w.description)
        .map((w) => ({ titel: w.effective.title, beskrivelse: w.description, farve: w.sectionColour || null }));
      if (vaerker.length >= 2) ud.push({ id: s.id, navn: s.name, vaerker });
    }
    return ud;
  }

  // Én serie til Write intro: dens vaerker med en beskrivelse. Knappen
  // virker, saa snart ét vaerk i serien har en.
  serieTilIntro(seriesId) {
    const s = this.db.get('SELECT id, name, intro FROM series WHERE id=?', seriesId);
    if (!s) throw new Error('The series does not exist');
    const ids = this.db.all('SELECT id FROM images WHERE series_id=? ORDER BY id', s.id).map((r) => r.id);
    const vaerker = ids.map((id) => this.get(id))
      .filter((w) => w.description)
      .map((w) => ({ titel: w.effective.title, beskrivelse: w.description, farve: w.sectionColour || null }));
    if (!vaerker.length) throw new Error('Write the texts of a work in the series first: the intro is written from them');
    return { id: s.id, navn: s.name, intro: s.intro || '', vaerker };
  }

  // En serie uden skabelon faar Wall, som shoppen ogsaa giver en ny.
  // Returnerer antallet af serier der fik den.
  standardSkabelon() {
    return this.db.run("UPDATE series SET template='wall' WHERE template IS NULL OR template = ''").changes || 0;
  }

  // Formater der er slaaet fra i Crop for vaerket.
  formaterFra(imageId) {
    const row = this._ensure(this._image(imageId));
    try {
      const l = JSON.parse(row.formater_fra || '[]');
      return Array.isArray(l) ? l.filter((f) => CROP_FORMATS.includes(f)) : [];
    } catch {
      return [];
    }
  }

  saetFormatFra(imageId, format, fra) {
    if (!CROP_FORMATS.includes(format)) throw new Error(`Unknown crop format: ${format}`);
    const nu = new Set(this.formaterFra(imageId));
    if (fra) nu.add(format); else nu.delete(format);
    const l = CROP_FORMATS.filter((f) => nu.has(f));
    this.db.run('UPDATE works SET formater_fra=?, updated_at=? WHERE image_id=?', JSON.stringify(l), this.catalog.now(), imageId);
    return l;
  }

  // Woo-produktets id gemmes, saa der aldrig laves dubletter.
  setWooProductId(imageId, id) {
    this._ensure(this._image(imageId));
    this.db.run('UPDATE works SET woo_product_id=?, updated_at=? WHERE image_id=?', id ?? null, this.catalog.now(), imageId);
    if (id == null) this.setWooStatus(imageId, null);
  }

  // Produktets status i shoppen, som shoppen sidst meldte den. 'publish'
  // flytter vaerket til fase 6.
  setWooStatus(imageId, status) {
    this.db.run('UPDATE works SET woo_status=? WHERE image_id=?', status ?? null, imageId);
  }

  // Om produktet i shoppen har en vaegt fra appen, saa den kun fjernes dér,
  // naar det er appen, der har sat den.
  setVaegtSendt(imageId, sendt) {
    this.db.run('UPDATE works SET weight_sent=? WHERE image_id=?', sendt ? 1 : null, imageId);
  }

  setWooAftryk(imageId, aftryk) {
    this.db.run('UPDATE works SET woo_aftryk=? WHERE image_id=?', aftryk ?? null, imageId);
  }

  // Seriens vaerker der har et produkt i shoppen: { imageId, productId }.
  serieProdukter(seriesId) {
    return this.db.all(
      `SELECT w.image_id, w.woo_product_id FROM works w JOIN images i ON i.id = w.image_id
       WHERE i.series_id=? AND w.woo_product_id IS NOT NULL ORDER BY w.image_id`,
      seriesId
    ).map((r) => ({ imageId: r.image_id, productId: r.woo_product_id }));
  }

  // Vaerkerne der har et produkt i shoppen: { imageId, productId, status }.
  medProdukt() {
    return this.db.all('SELECT image_id, woo_product_id, woo_status FROM works WHERE woo_product_id IS NOT NULL')
      .map((r) => ({ imageId: r.image_id, productId: r.woo_product_id, status: r.woo_status }));
  }
}

function parseGenerated(json) {
  try {
    return json ? JSON.parse(json) : {};
  } catch {
    return {};
  }
}

// Tekster der staar der og ikke er det Claude skrev. En tekst uden
// "genereret" kopi er skrevet i haanden og regnes som rettet.
// Naevner teksten en serie? Bruges kun paa vaerker uden serie.
export function naevnerSerie(tekst) {
  return /\bseries\b/i.test(String(tekst || ''));
}

function editedTexts(row, generated) {
  const out = [];
  for (const field of TEXT_FIELDS) {
    const nu = row[field];
    if (nu && nu !== generated[field]) out.push(field);
  }
  return out;
}
