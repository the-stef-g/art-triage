// Session-laget: ejer det aabne bibliotek (database, katalog, thumbnails,
// watcher, indeksering) og registrerer alle IPC-handlers som UI'et kalder.
import { claudeFejl } from './claudeFejl.mjs';
import { ipcMain, dialog, shell, clipboard } from 'electron';
import { join, basename } from 'node:path';
import { existsSync, statSync, mkdirSync, watch as fsWatch } from 'node:fs';
import { cropMaster } from './crop.mjs';
import { lavMaster } from './master.mjs';
import { gigapixelMaal, lavPrintfil, pixelAreal, pixelMaal } from './printfil.mjs';
import { Igang } from './igang.mjs';
import { PRISLISTE, stoersteLangside } from './prisliste.mjs';
import { openDatabase } from './db.mjs';
import { Catalog } from './catalog.mjs';
import { Thumbnailer } from './thumbs.mjs';
import { watchLibrary } from './watcher.mjs';
import { detectEditors, openInApp, statusNavne } from './editors.mjs';
import { EDITOR_SUFFIKS, beskaeringFraSti } from './util.mjs';
import { SearchIndex, normalize } from './searchIndex.mjs';
import { Indexer, MODEL_ID } from './indexer.mjs';
import {
  ClaudeKeywords, KeywordRunner, KEYWORD_MODELS, DEFAULT_KEYWORD_MODEL, THUMB_SIZE, cirkaPris } from './keywords.mjs';
import { UndoManager } from './undo.mjs';
import { Works } from './works.mjs';
import { CanvasKanter, GAMMEL_MAPPE } from './canvasKanter.mjs';
import { ClaudeWorkTexts, TEXT_IMAGE_SIZE } from './workTexts.mjs';
import { farveTjek, kantLysstyrke, lilleFritlagt, retKontrast } from './kontrast.mjs';
import { TEKST_AFTRYK_FOERSTE, tekstAftryk } from './shoptekster.mjs';
import { SKULPTUR, erGennemsigtigt, medGraaKopi, videoTilMaster, videoVed } from './skulptur.mjs';
import {
  ShopClient, ShopSync, DEFAULT_SHOP_URL, vaerkAftryk, opgraderAftryk, opgraderAftrykV3, MAX_TAGS,
} from './shop.mjs';
import { debounce, dataDirFor, openFdCount } from './util.mjs';

// Mappe-overvaageren (fs.watch) faar sjaeldent fil-system-haendelser fra
// eksterne drev paa macOS, og Stefs billeder ligger netop eksternt. Den
// periodiske genskanning er derfor ikke et sikkerhedsnet men den baerende
// mekanisme: uden den dukker nye filer foerst op efter en genstart.
const RESCAN_MIN_MS = 90_000;
// Programmer der aabner filen selv, uden en kopi i Edits.
const UDEN_KOPI = new Set(['Luminar Neo']);
// Saa laenge staar et sendt vaerk i koeen, naar koeen er faerdig.
const KOE_RYD_MS = 5000;
// Et langsomt drev maa ikke ende med at skanne i et vaek. Naeste skanning
// planlaegges tidligst naar der er gaaet ti gange saa lang tid som den
// forrige tog, saa skanningen hoejst fylder en tiendedel af tiden.
const RESCAN_DUTY = 10;

// Engangsoprydning pr. bibliotek: de automatiske noegleord var
// systematisk skaeve og er taget ud af drift, saa de gamle gaet skal ud
// af databasen. Manuelle ord roeres ikke. Noeglen staar i meta, saa
// oprydningen kun koerer en gang.
const AUTOKW_RYDDET = 'autokw_ryddet';
// Engangsskift pr. bibliotek til soegeord for kunderne (motiv, aarstid,
// farver, retning) i stedet for katalogord som roof og brick: alle de
// gamle ord, ogsaa Stefs egne (det har han sagt ja til), og kvitteringerne
// slettes, saa mastrene faar nye ord.
const KUNDEORD = 'kundeord_v1';
// En -giga-fil skal have ligget stille saa laenge, foer appen laver
// printfilen af den: Gigapixel kan vaere ved at skrive den.
const AUTO_PRINT_RO_MS = 5000;
// Det der ikke maa afbrydes halvvejs. Lukkes appen, mens noget af det er i
// gang, spoerger den foerst.
const ARBEJDE = {
  'shop:send': 'sending to the shop',
  'shop:publish': 'publishing in the shop',
  'shop:remove': 'taking a product off the shop',
  'shop:updateAllPrints': 'updating all prints in the shop',
  'shop:updateTexts': 'updating the shop texts',
  'print:make': 'making print files',
  'crop:save': 'saving a crop',
  'crop:delete': 'removing a crop',
  'work:omdoeb': 'renaming the files of a work',
  'work:flytTil': 'moving a file to another work',
  'work:goerTilOriginal': 'changing the original of a work',
  'work:egetVaerk': 'making a work of its own',
  'ser:writeIntro': 'writing texts with Claude',
  'work:discard': 'discarding a work',
  'edit:makeMaster': 'making a master',
  'edit:slet': 'deleting an edit',
  'edit:send': 'copying to an editor',
  'work:writeTexts': 'writing texts with Claude',
  'work:auto': 'writing texts with Claude',
};

// En Gigapixel-fil der stadig skrives, tjekkes igen efter saa lang tid.
const STILLE_VENT_MS = 4000;

// Det Gigapixel skal forstoerre til (det stoerste print ved 300 DPI), saa
// printfilen ikke laves af en forstoerrelse der er stoerre end det.
const medPrintMaal = (maal) => ({
  ...maal, maalPx: gigapixelMaal(maal.token, stoersteLangside(maal.token.replace('-', ':'))),
});

export class AppSession {
  constructor({ settings, ai, rasterizeSvg, log = () => {} }) {
    // Printfiler og canvas-mastre i gang: en ring paa linjen i Print.
    this.printIgang = new Igang((liste) => this.broadcast('printIgang', { liste }));
    this.settings = settings;
    this.log = log;
    this.ai = ai;
    this.rasterizeSvg = rasterizeSvg;
    this.win = null;
    this.db = null;
    this.catalog = null;
    this.thumbs = null;
    this.watcher = null;
    this.searchIndex = null;
    this.indexer = null;
    this.kwRunner = null;
    this.kwService = null;
    this.textService = null;
    this.scanTimer = null;
    this.scanning = false;
    this.driveMissing = false;
    this.lastScanMs = 0;
    // -giga-filer (sti og mtime) appen allerede har set paa, saa en fil
    // der ikke er forstoerret, eller som ikke kunne bruges, ikke proeves
    // igen foer den aendres.
    this.autoPrintSet = new Set();
    // Det der er i gang lige nu (navn -> antal), til spoergsmaalet ved Quit.
    this.igang = new Map();
    // Koeen til shoppen: vaerkerne sendes ét ad gangen i raekkefoelge.
    this.koe = [];
    this.koeNr = 0;
    this.koeKoerer = false;
    this.koeFremdrift = null;
    this.koeStart = null;
    this.autoPrintKoerer = false;
    this.autoPrintTimer = null;

    // Billedmodellen er klar foer tekstmodellen. Indekseringen skal ikke
    // vente paa soegningen, saa den startes her og ikke naar alt er klar.
    this.ai.on('image-ready', ({ modelId }) => {
      if (!this.indexer) return;
      // AI-vinduet melder hvilken model det faktisk fik indlaest;
      // katalog og soegeindeks skal foelge med.
      if (modelId) {
        this.searchIndex.setModel(modelId);
        this.indexer.setModel(modelId);
      }
      this.indexer.kick();
    });
    this.ai.on('status', (status) => {
      this.broadcast('ai', { status });
    });
  }

  setWindow(win) {
    this.win = win;
  }

  broadcast(type, payload = {}) {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('evt', { type, ...payload });
    }
  }

  // Alle synkroniseringer gaar gennem her, uanset om de kommer fra
  // watcheren, fra uret eller fra "Skan igen"-knappen. To skanninger maa
  // aldrig koere oven i hinanden: en fuld gennemgang af et stort
  // bibliotek paa et eksternt drev tager tid, og to ad gangen ville bare
  // traekke hinanden ned.
  //
  // Kommer der en anmodning, mens en skanning koerer (watcheren, Scan again,
  // en ny master), koeres én skanning mere bagefter, og den der spurgte,
  // venter paa den. Foer blev anmodningen bare droppet, og en ny fil blev
  // foerst set ved uret 90 sekunder senere.
  runSync(reason = 'auto') {
    if (!this.catalog) return Promise.resolve({ skipped: true, reason });
    if (this.syncIgang) {
      this.syncNaeste ??= this.syncIgang.catch(() => {}).then(() => {
        this.syncNaeste = null;
        return this.runSync(reason);
      });
      return this.syncNaeste;
    }
    this.syncIgang = this._koerSync(reason).finally(() => { this.syncIgang = null; });
    return this.syncIgang;
  }

  async _koerSync(reason) {
    this.scanning = true;
    const start = Date.now();
    const katalog = this.catalog;
    let res;
    try {
      res = await katalog.syncAsync();
    } catch {
      // En enkelt mislykket skanning maa ikke vaelte noget; uret proever igen.
      res = { changed: 0, edited: 0, unavailable: false };
    } finally {
      this.scanning = false;
    }
    this.lastScanMs = Date.now() - start;
    this._reportDrive(Boolean(res.unavailable));
    // Vaerker med et nummer sidst i titlen samles i serier.
    if (!res.unavailable && katalog === this.catalog && this.works) {
      try {
        // Ét vaerk, én original: to filer med samme navn i Original flettes.
        const flyttet = katalog.rydDobbelteOriginaler();
        if (flyttet) this.log(`one original per work (same name, or the name plus more words): ${flyttet} file(s) moved to Edits`);
        // Titel og filnavn er det samme.
        const omdoebt = katalog.retFilnavne();
        if (omdoebt) this.log(`file names follow the title: ${omdoebt} file(s) renamed`);
        const fulgte = this.works.foelgFinderNavne();
        if (fulgte) this.log(`titles: ${fulgte} work(s) follow a name changed in Finder`);
        const antal = this.works.autoSerier();
        if (antal) this.log(`auto series: ${antal} work(s)`);
        for (const u of this.works.udtaget || []) this.log(`series: ${u.titel} taken out of ${u.serie} (the title does not fit)`);
        // En serie deler de ord de fleste af dens vaerker har.
        const ord = katalog.synkSerieOrd();
        if (ord) this.log(`series keywords: ${ord} added`);
        // Et vaerk i en serie faar seriens kategori.
        this.works.synkSerieKategori();
        // Et vaerk uden kategori med en raw-original eller kameradata er et
        // fotografi.
        for (const x of this.works.autoFotografi()) this.log(`category: ${x.titel}: Photography (${x.grund})`);
        // Et fotografi faar teknikken Photography, naar den er tom.
        this.works.photographyTeknik();
        // Teksterne skal naevne serien, og serien skal have sine felter.
        this._serieTekster();
        this._serieFelter();
      } catch (err) {
        this.log(`auto series failed: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
    if (!res.unavailable && katalog === this.catalog) {
      try {
        this._opgraderAftryk();
      } catch (err) {
        this.log(`shop fingerprints failed: ${String(err?.message || err).slice(0, 200)}`);
      }
      this._autoPrint().catch((err) => this.log(`auto print failed: ${String(err?.message || err).slice(0, 200)}`));
      this._kanterAuto();
      this._farvetjek().catch((err) => this.log(`colour check failed: ${String(err?.message || err).slice(0, 200)}`));
    }
    if (!res.unavailable && katalog === this.catalog) {
      this._rydGiga().catch((err) => this.log(`-giga clean-up failed: ${String(err?.message || err).slice(0, 200)}`));
    }
    return { ...res, skipped: false, reason, varighed: this.lastScanMs };
  }

  // Holder styr paa det der er i gang, saa Quit kan spoerge foerst.
  async _arbejde(navn, fn) {
    this.igang.set(navn, (this.igang.get(navn) || 0) + 1);
    try {
      return await fn();
    } finally {
      const n = (this.igang.get(navn) || 1) - 1;
      if (n > 0) this.igang.set(navn, n);
      else this.igang.delete(navn);
    }
  }

  // Det der ikke er faerdigt, i ord til spoergsmaalet ved Quit.
  igangListe() {
    const l = [...this.igang.keys()];
    if (this.kwRunner?.running) l.push('writing keywords with Claude');
    const venter = this.koe.filter((k) => k.status === 'venter').length;
    if (venter) l.push(`${venter} work${venter === 1 ? '' : 's'} waiting in the shop queue`);
    return [...new Set(l)];
  }

  // Billed-id'erne paa vaerker i shoppen, der er aendret siden de sidst
  // blev sendt.
  _aendredeVaerker() {
    const ud = new Set();
    if (!this.works || !this.catalog) return ud;
    for (const { image_id: id } of this.catalog.db.all('SELECT image_id FROM works WHERE woo_product_id IS NOT NULL')) {
      try {
        if (this._medShop(this.works.get(id)).shopAendret) ud.add(id);
      } catch {
        // Et vaerk der ikke kan laeses lige nu (fx filen er vaek), springes over.
      }
    }
    return ud;
  }

  // Er vaerket aendret i appen, siden det sidst blev sendt til shoppen?
  // shopAendret er null for et vaerk, der ikke er sendt.
  _medShop(work) {
    if (!work?.wooProductId) return { ...work, shopAendret: null };
    return { ...work, shopAendret: this._aftryk(work) !== work.wooAftryk };
  }

  _aftryk(work) {
    const works = this.requireWorks();
    const fil = works.imageFile(work.imageId);
    const ord = fil ? this.catalog.keywordsForFile(fil.id).map((k) => k.word).slice(0, MAX_TAGS) : [];
    return vaerkAftryk(work, { works, catalog: this.catalog, ord });
  }

  // Én gang: aftrykkene fra foer 0.73.0 (se opgraderAftryk i shop.mjs).
  _opgraderAftryk() {
    const n = opgraderAftryk({ catalog: this.catalog, works: this.works });
    if (n) this.log(`shop fingerprints: ${n} stored`);
    // 0.87.0: en ny prisliste markerer ikke laengere vaerkerne som aendret.
    const v3 = opgraderAftrykV3({ catalog: this.catalog, works: this.works });
    if (v3) this.log(`shop fingerprints: ${v3} no longer count the price list`);
  }

  // En fils maal i pixels, husket saa laenge filen ikke aendres.
  async _filMaal(catalog, id, mtime) {
    this.maalCache ??= new Map();
    const noegle = `${id}|${mtime}`;
    if (!this.maalCache.has(noegle)) {
      const f = catalog.getFile(id);
      this.maalCache.set(noegle, f ? await pixelMaal(catalog.abs(f.rel_path)) : null);
    }
    return this.maalCache.get(noegle);
  }

  // Masterens bredde / hoejde, som billedet vises. null uden en master der
  // ikke selv er en beskaering, eller naar den ikke kan laeses.
  async _masterForhold(imageId) {
    const catalog = this.requireCatalog();
    const f = catalog.masterFil(imageId);
    if (!f || beskaeringFraSti(f.rel_path)) return null;
    const m = await this._filMaal(catalog, f.id, f.mtime);
    if (!m?.bredde || !m?.hoejde) return null;
    return (f.rotation || 0) % 180 ? m.hoejde / m.bredde : m.bredde / m.hoejde;
  }

  // Fase 4: naar Gigapixel har gemt en forstoerrelse, laver appen selv
  // printfilen. Foerst naar filen har ligget stille et ojeblik, og kun naar
  // den er stoerre end beskaeringen: ellers er det bare kopien, der blev
  // sendt til Gigapixel.
  // Maaler pixelmaalene paa de -giga-filer der ikke er maalt, saa for store
  // forstoerrelser kan vises i Print (ogsaa vaerker i shoppen).
  async _maalGigaer() {
    const catalog = this.catalog;
    if (!catalog) return;
    let n = 0;
    for (const f of catalog.gigaUdenMaal()) {
      const maal = await pixelMaal(catalog.abs(f.rel_path));
      if (!maal) continue;
      catalog.gemPixelmaal(f.id, f.mtime, maal);
      n++;
    }
    if (!n) return;
    const forStore = catalog.forStoreForstoerrelser();
    const gb = forStore.reduce((s, x) => s + x.bytes, 0) / 1e9;
    this.log(`enlargements: measured ${n}; ${forStore.length} larger than the target (${gb.toFixed(1)} GB)`);
    this.broadcast('changed');
  }

  async _autoPrint() {
    if (this.autoPrintKoerer || !this.catalog) return;
    this.autoPrintKoerer = true;
    const catalog = this.catalog;
    let igen = false;
    try {
      // Foerst maalene, saa en for stor forstoerrelse ikke bliver valgt.
      await this._maalGigaer().catch((err) => this.log(`measuring enlargements failed: ${String(err?.message || err).slice(0, 200)}`));
      const venter = new Set();
      for (const k of catalog.autoPrintKandidater()) {
        const noegle = `${k.rel}|${k.mtime}`;
        if (this.autoPrintSet.has(noegle)) continue;
        let nu;
        try {
          nu = Math.floor(statSync(catalog.abs(k.rel)).mtimeMs);
        } catch {
          continue;
        }
        let maal;
        try {
          maal = medPrintMaal(catalog.printMaal(k.versionId));
        } catch {
          continue;
        }
        // Linjen i Print er beskaeringens.
        const linje = maal.beskaering ? maal.beskaering.slice(catalog.root.length + 1) : k.rel;
        // Filen er aendret siden skanningen, eller den er lige gemt.
        if (nu !== k.mtime || Date.now() - nu < AUTO_PRINT_RO_MS) {
          igen = true;
          venter.add(linje);
          this.printIgang.saet(linje, 'venter');
          continue;
        }
        const areal = await pixelAreal(maal.kilde);
        if (!areal) {
          igen = true;
          venter.add(linje);
          this.printIgang.saet(linje, 'venter');
          continue;
        }
        this.printIgang.saet(linje, null);
        this.autoPrintSet.add(noegle);
        if (maal.beskaering && areal <= await pixelAreal(maal.beskaering)) continue;
        const navn = k.rel.split('/').pop();
        try {
          const res = await this._arbejde('making print files', () => this.printIgang.koer(linje, () => lavPrintfil(maal)));
          await this._fjernGammelPrintfil(res);
          const rel = res.path.slice(catalog.root.length + 1);
          this.log(`auto print: ${rel} from ${navn}`);
          this._logKlarTilProduct(k.versionId);
          this.broadcast('besked', { tekst: `Print file made from ${navn}: ${rel.split('/').pop()} (${res.bredde} × ${res.hoejde} px)` });
          this.broadcast('changed');
        } catch (err) {
          const tekst = String(err?.message || err).slice(0, 200);
          this.log(`auto print failed for ${navn}: ${tekst}`);
          this.broadcast('besked', { tekst: `No print file made from ${navn}: ${tekst}` });
        }
      }
      // Det der ikke venter laengere (slettet, eller lavet), faar ingen ring.
      this.printIgang.rydVenter(venter, (n) => !n.includes('|'));
    } finally {
      this.autoPrintKoerer = false;
    }
    if (igen) {
      clearTimeout(this.autoPrintTimer);
      this.autoPrintTimer = setTimeout(() => {
        this._autoPrint().catch(() => {});
      }, AUTO_PRINT_RO_MS);
    }
  }

  // Melder kun naar tilstanden skifter, saa statuslinjen ikke blinker
  // ved hver eneste skanning.
  _reportDrive(missing) {
    if (missing === this.driveMissing) return;
    this.driveMissing = missing;
    this.broadcast('drev', { missing, root: this.catalog?.root ?? null });
  }

  // Kaeder sig selv frem i stedet for at bruge et fast interval, saa et
  // langsomt drev automatisk faar laengere mellem skanningerne.
  _scheduleScan() {
    clearTimeout(this.scanTimer);
    const delay = Math.max(RESCAN_MIN_MS, (this.lastScanMs || 0) * RESCAN_DUTY);
    this.scanTimer = setTimeout(async () => {
      await this.runSync('ur');
      this._scheduleScan();
    }, delay);
    // Uret maa hverken holde appen vaagen eller forsinke en afslutning.
    this.scanTimer.unref?.();
  }

  _stopScanTimer() {
    clearTimeout(this.scanTimer);
    this.scanTimer = null;
  }

  async openLibrary(root) {
    await this.closeLibrary();
    const dataDir = dataDirFor(root);
    this.db = await openDatabase(join(dataDir, 'katalog.sqlite'));
    this.catalog = new Catalog(this.db, root);
    this.catalog.brugMappestruktur();
    this.thumbs = new Thumbnailer({
      cacheDir: join(dataDir, 'cache'),
      rasterizeSvg: this.rasterizeSvg,
      onInfo: (tekst) => this.log(`preview ${tekst}`),
      rotationFor: (id) => this.catalog?.getFile(id)?.rotation || 0,
      // Hvert trin der svigter staar i loggen, ogsaa naar et senere trin
      // redder forhaandsvisningen.
      onError: ({ stage, file, message }) => this.log(`preview ${stage} (${file}): ${message}`),
    });
    // Statuslinjen viser hvor mange forhaandsvisninger der fejlede.
    this.thumbs.onFailedChange = debounce((failed) => this.broadcast('thumbs', { failed }), 300);
    this.searchIndex = new SearchIndex(this.catalog, MODEL_ID);
    this.works = new Works(this.catalog);
    this._flytKanterMappe();
    this.kanter = new CanvasKanter({ catalog: this.catalog, works: this.works, indstillinger: this.settings.data.canvasKanter || {},
      papirkurv: (sti) => shell.trashItem(sti), log: (tekst) => this.log(tekst) });
    this.kanter.igang = this.printIgang;
    this._kanterFlytIndhold();
    this._kanterWatch();
    this.undoMgr = new UndoManager(this.catalog, {
      trash: (abs) => shell.trashItem(abs),
      works: this.works,
      onChange: (u, r) => this.onUndoChange?.(u, r),
    });
    this.onUndoChange?.(null, null);
    // Et andet bibliotek: dets vaerker har andre numre.
    if (!this.koeKoerer) { this.koe = []; this.koeStart = null; this._koeMeld(); }
    this.indexer = new Indexer({
      catalog: this.catalog,
      thumbs: this.thumbs,
      ai: this.ai,
      searchIndex: this.searchIndex,
    });

    const sendChanged = debounce(() => this.broadcast('changed'), 150);
    this.catalog.on('changed', () => {
      sendChanged();
      if (this.indexer) this.indexer.kick();
    });
    this.catalog.on('files-edited', (fileIds) => {
      this.indexer.invalidateFiles(fileIds);
    });
    this.indexer.on('progress', (progress) => this.broadcast('index', { progress }));
    // Naar et vaerk faar sin master, skrives teksterne af sig selv. Ikke ved
    // den foerste skanning efter aabning: dér ville hver master i biblioteket
    // ellers blive sendt til Claude paa én gang.
    this.autoTeksterKlar = false;
    this.catalog.on('ny-master', (imageId) => {
      if (this.autoTeksterKlar) this._nytVaerk(imageId);
    });

    this.driveMissing = false;
    this.lastScanMs = 0;
    await this.runSync('aabning');
    this.autoTeksterKlar = true;
    this.tjekShopFormatSnart();
    if (this.catalog.getMeta(KUNDEORD) !== '1') {
      try {
        this.catalog.clearAllKeywords();
        this.catalog.clearKeywordRuns();
        this.catalog.setMeta(KUNDEORD, '1');
        this.log('keywords: switched to customer search words; masters get new words');
      } catch (err) {
        this.log(`keyword switch failed: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
    // Mastere uden noegleord faar dem nu; kun mastere, saa det er til at overse.
    if (this.settings.data.claudeKey && this.catalog.keywordQueueSize() > 0) {
      try {
        this._keywordRunner().start();
      } catch (err) {
        this.log(`auto keywords at opening failed: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
    // Foerste aabning efter at de automatiske noegleord blev taget ud af
    // drift: fjern de gamle gaet, saa chips og soegning ikke bliver ved
    // med at vise dem. Stefs egne ord staar uroert.
    if (this.catalog.getMeta(AUTOKW_RYDDET) !== '1') {
      try {
        const antal = this.catalog.clearAutoKeywords();
        this.catalog.setMeta(AUTOKW_RYDDET, '1');
        if (antal) this.broadcast('besked', { tekst: `Removed ${antal} automatic keywords` });
      } catch {
        // proever igen ved naeste aabning; flaget er ikke sat
      }
    }
    // Watcheren beholdes: paa interne diske er den oejeblikkelig. Paa
    // eksterne drev tier den, og der er det uret nedenfor der leverer.
    this.watcher = watchLibrary(root, () => this.runSync('watcher'), {
      onError: (err) => this.log(`watcher: ${err?.message || err}`),
    });
    this.log(`library opened: ${this.catalog.db.engine}, open files: ${openFdCount()}`);
    this._scheduleScan();
    this.settings.rememberLibrary(root);
    this.broadcast('library', { root });
    this.indexer.kick();
    return { root };
  }

  // Hurtig, synkron lukning til quit: venter ikke paa watcheren.
  closeQuick() {
    this._stopScanTimer();
    try { this.indexer?.stop(); } catch { /* ligegyldigt ved quit */ }
    try { this.kwRunner?.stop(); } catch { /* ligegyldigt ved quit */ }
    this.kwRunner = null;
    if (this.watcher) {
      this.watcher.close().catch(() => {});
      this.watcher = null;
    }
    try { this.db?.close(); } catch { /* ligegyldigt ved quit */ }
    this.db = null;
    this.catalog = null;
    this.thumbs = null;
    this.searchIndex = null;
    this.indexer = null;
    this.works = null;
    this._stopKanterWatch();
    this.kanter = null;
  }

  async closeLibrary() {
    this._stopScanTimer();
    if (this.watcher) {
      await this.watcher.close().catch(() => {});
      this.watcher = null;
    }
    if (this.indexer) {
      this.indexer.stop();
      this.indexer = null;
    }
    // Koeren peger paa det gamle katalog og skal ikke skrive videre i det
    // efter et biblioteksskift.
    if (this.kwRunner) {
      this.kwRunner.stop();
      this.kwRunner = null;
    }
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // luk maa ikke vaelte appen
      }
      this.db = null;
    }
    this.catalog = null;
    this.thumbs = null;
    this.searchIndex = null;
    this.undoMgr = null;
    this.onUndoChange?.(null, null);
    this.works = null;
    this._stopKanterWatch();
    this.kanter = null;
  }

  // ---------- Canvas-kanter ----------
  //
  // Mappen med kanterne ligger uden for biblioteket (Claude i Cowork skal
  // kunne naa den), saa den har sin egen watcher: en udvidet fil, der
  // kommer tilbage, tjekkes af sig selv.
  // 0.83.0: arbejdsmappen til canvas-kanter ligger i biblioteket (Canvas
  // edges). Stod indstillingen paa den gamle standard, ryddes den, og
  // indholdet flyttes én gang, naar kanterne er sat op.
  _flytKanterMappe() {
    this._kanterFlyt = null;
    if (this.catalog.getMeta('kanterFlyttet')) return;
    const nu = this.settings.data.canvasKanter || {};
    if (nu.mappe && nu.mappe !== GAMMEL_MAPPE) {
      this.catalog.setMeta('kanterFlyttet', '1');
      return;
    }
    if (nu.mappe) {
      const { mappe, ...rest } = nu; // eslint-disable-line no-unused-vars
      this.settings.data.canvasKanter = rest;
      this.settings.save();
    }
    this._kanterFlyt = GAMMEL_MAPPE;
  }

  _kanterFlytIndhold() {
    const fra = this._kanterFlyt;
    this._kanterFlyt = null;
    if (!fra) return;
    try {
      const res = this.kanter.flytFra(fra);
      this.log(`canvas edges: moved ${fra} to ${this.kanter.mappe} (${res.filer} moved, ${res.eksporter} exports to Print files, ${res.blev} left where they were)`);
      this.catalog.setMeta('kanterFlyttet', '1');
    } catch (err) {
      this.log(`canvas edges: could not move ${fra}: ${err.message}`);
    }
  }

  _kanterWatch() {
    this._stopKanterWatch();
    if (!this.kanter) return;
    try {
      mkdirSync(this.kanter.mappe, { recursive: true });
      const tjek = debounce(() => this._kanterAuto({ kunTjek: true }), 1500);
      this.kanterWatcher = fsWatch(this.kanter.mappe, { recursive: true, persistent: false }, (_e, navn) => {
        if (navn && (/expanded\.png$/i.test(String(navn)) || /canvas-giga/i.test(String(navn)))) tjek();
      });
      this.kanterWatcher.on('error', () => {});
    } catch (err) {
      this.log(`canvas edges: cannot watch ${this.kanter.mappe}: ${String(err?.message || err).slice(0, 200)}`);
    }
  }

  _stopKanterWatch() {
    try { this.kanterWatcher?.close(); } catch { /* ligegyldigt */ }
    this.kanterWatcher = null;
  }

  // Efter hver scanning: input til nye beskaeringer, og et tjek af de
  // udvidede filer, der er kommet.
  async _kanterAuto({ kunTjek = false } = {}) {
    if (!this.kanter) return;
    // Koerer den allerede, koeres den igen bagefter, saa en ny kategori
    // eller printfil ikke bliver glemt.
    if (this.kanterKoerer) {
      this.kanterIgen = this.kanterIgen === 'fuld' || !kunTjek ? 'fuld' : 'tjek';
      return;
    }
    this.kanterKoerer = true;
    const kanter = this.kanter;
    try {
      // Vaerker der har faaet et nyt navn, tager deres kanter med.
      const flyttet = kanter.foelgTitler();
      for (const x of flyttet) this.log(`canvas edges: ${x.fra} -> ${x.til}`);
      const lavet = kunTjek ? 0 : await kanter.forbered();
      if (!kunTjek) {
        // Vaerker omdoebt foer 0.95.0: kanterne ligger under det gamle navn.
        const fundet = await kanter.reparer();
        for (const x of fundet) this.log(`canvas edges: found the files of ${x.til} (${x.formater.join(', ')}) in ${x.fra}`);
        flyttet.push(...fundet);
        // Mapperne rejected/ fra foer 0.95.0, én gang og efter reparationen.
        if (!this.catalog.getMeta('kanterRejectedRyddet')) {
          const res = await kanter.rydRejected();
          if (res.filer) this.log(`canvas edges: old rejected folders to the Trash (${res.filer} files, ${Math.round(res.bytes / 1e6)} MB)`);
          if (res.ok) this.catalog.setMeta('kanterRejectedRyddet', '1');
        }
      }
      // Beskaeringer der er kasseret, sendes ikke til Firefly.
      const ryddet = await kanter.ryd();
      for (const x of ryddet) this.log(`canvas edges: ${x.titel} ${x.format} removed; its files to the Trash`);
      const tjekket = await kanter.tjek();
      // Canvas-mastre laves om, naar forsiden eller kanterne er blevet nye
      // (Gigapixel). En fil der stadig skrives, tages om lidt.
      const mastre = await kanter.opdaterMastre();
      if (lavet) this.log(`canvas edges: ${lavet} input file${lavet === 1 ? '' : 's'} made`);
      if (tjekket) this.log(`canvas edges: ${tjekket} expanded file${tjekket === 1 ? '' : 's'} checked`);
      for (const m of mastre.lavet) this.log(`canvas edges: ${m.navn} made from ${m.kilde}`);
      if (lavet || tjekket || flyttet.length || ryddet.length || mastre.lavet.length) this.broadcast('kanter');
      if (mastre.venter) {
        clearTimeout(this.kanterVentTimer);
        this.kanterVentTimer = setTimeout(() => this._kanterAuto({ kunTjek: true }), STILLE_VENT_MS);
      }
    } catch (err) {
      this.log(`canvas edges failed: ${String(err?.message || err).slice(0, 200)}`);
    } finally {
      this.kanterKoerer = false;
      const igen = this.kanterIgen;
      this.kanterIgen = null;
      if (igen) this._kanterAuto({ kunTjek: igen === 'tjek' });
    }
  }

  requireKanter() {
    if (!this.kanter) throw new Error('No library is open');
    return this.kanter;
  }

  requireCatalog() {
    if (!this.catalog) throw new Error('No library is open');
    return this.catalog;
  }

  requireWorks() {
    this.requireCatalog();
    return this.works;
  }

  // ---------- Cloud-noegleord ----------

  keywordModel() {
    const valgt = this.settings.data.claudeModel;
    return KEYWORD_MODELS.some((m) => m.id === valgt) ? valgt : DEFAULT_KEYWORD_MODEL;
  }

  // Kaldes naar noeglen eller modellen skifter, saa naeste koersel bygger
  // en ny klient i stedet for at bruge den gamle noegle.
  resetKeywordService() {
    this.kwService = null;
    this.textService = null;
  }

  _keywordRunner() {
    const catalog = this.requireCatalog();
    const apiKey = this.settings.data.claudeKey;
    if (!apiKey) throw new Error('No Claude API key yet. Add it under Help.');
    if (!this.kwService || this.kwService.model !== this.keywordModel()) {
      this.kwService = new ClaudeKeywords({ apiKey, model: this.keywordModel() });
    }
    if (!this.kwRunner) {
      this.kwRunner = new KeywordRunner({ catalog, thumbs: this.thumbs, service: this.kwService });
      // Noegleordene skrives loebende, saa chips og soegning skal med.
      // Opdateringen daempes her i stedet for i kataloget, saa 1200
      // gemte ord ikke bliver til 1200 gennemtegninger af UI'et.
      const sendChanged = debounce(() => this.broadcast('changed'), 400);
      this.kwRunner.on('progress', (progress) => {
        this.broadcast('kw', { progress });
        if (progress.phase === 'koerer' || progress.phase === 'faerdig') sendChanged();
      });
    }
    this.kwRunner.service = this.kwService;
    return this.kwRunner;
  }

  // Tekster til vaerket. Foer noget sendes: vaerket skal vaere godkendt og
  // faerdigt, og har Stef rettet i en tekst, spoerges der foer den
  // overskrives. Svaret uden overwrite koster ingenting.
  // Et vaerk er lige blevet til (en ny fil i Master). Skabelonen saettes
  // efter formatet, og med en Claude-noegle skrives teksterne og
  // noegleordene, i baggrunden og én ad gangen.
  _nytVaerk(imageId) {
    this.autoBehandlet = this.autoBehandlet || new Set();
    if (this.autoBehandlet.has(imageId)) return;
    this.autoBehandlet.add(imageId);
    this.autoTekstKoe = (this.autoTekstKoe || Promise.resolve()).then(async () => {
      try {
        await this._skabelonEfterFormat(imageId);
      } catch (err) {
        this.log(`template from format failed: ${String(err?.message || err).slice(0, 200)}`);
      }
      if (!this.settings.data.claudeKey) return;
      try {
        this._keywordRunner().start();
      } catch (err) {
        this.log(`auto keywords failed: ${String(err?.message || err).slice(0, 200)}`);
      }
      try {
        // Serien foerst, saa Claude kan naevne den i teksterne.
        this.requireWorks().autoSerier();
      } catch (err) {
        this.log(`auto series failed: ${String(err?.message || err).slice(0, 200)}`);
      }
      try {
        const work = this.requireWorks().get(imageId);
        if (!work.eligible || work.description || work.altText) return;
        // En skulpturs tekster skrives ud fra Stefs noter, saa de venter,
        // til der er nogen og Stef trykker Write texts.
        if (work.category === SKULPTUR && !work.notes) return;
        await this._arbejde('writing texts with Claude', () => this.writeWorkTexts({ imageId }));
        this.log(`texts written for new work: ${work.effective.title}`);
        this.broadcast('besked', { tekst: `Texts written for ${work.effective.title}` });
        this.broadcast('changed');
      } catch (err) {
        this.log(`auto texts failed: ${String(err?.message || err).slice(0, 200)}`);
        this.broadcast('besked', { tekst: `The texts could not be written: ${String(err?.message || err).slice(0, 160)}` });
      }
    });
  }

  // Claudes farveord paa masters fra foer farvetjekket rettes én gang efter
  // billedets egne farver. Koerer i baggrunden, én fil ad gangen.
  async _farvetjek() {
    if (this.farvetjekKoerer || !this.catalog || !this.thumbs) return;
    // Ikke i testkoerslerne paa Linux (ART_TRIAGE_DISABLE_AI): der faar
    // ekstra sharp-arbejde i baggrunden GLib-fejlen til at ramme oftere.
    if (process.env.ART_TRIAGE_DISABLE_AI) return;
    this.farvetjekKoerer = true;
    try {
      const { maalFarver, retFarver } = await import('./farver.mjs');
      const filer = this.catalog.filerTilFarvetjek();
      let rettet = 0;
      for (const f of filer) {
        if (!this.catalog) break;
        try {
          const thumb = await this.thumbs.ensure(f.id, f.mtime, this.catalog.abs(f.rel_path), THUMB_SIZE);
          if (thumb && this.catalog.retFarveOrd(f.id, await maalFarver(thumb), retFarver)) rettet += 1;
        } catch {
          // Kan filen ikke maales nu, proeves den igen naeste gang.
          continue;
        }
        this.catalog.markerFarvetjek([f.id]);
      }
      if (rettet) {
        this.log(`colour check: ${rettet} master(s) had a colour that hardly shows in the picture`);
        this.broadcast('changed');
      }
    } finally {
      this.farvetjekKoerer = false;
    }
  }

  // -giga-kopier, som Gigapixel aldrig forstoerrede paa et doegn, i
  // papirkurven. Den naeste faste skanning fjerner dem fra kataloget.
  async _rydGiga() {
    const filer = this.catalog.uforstoerredeGiga();
    if (!filer.length) return;
    for (const f of filer) {
      await shell.trashItem(f);
      this.log(`-giga: ${f.slice(this.catalog.root.length + 1)} was never enlarged; moved to the Trash`);
    }
  }

  _tekstService(apiKey = this.settings.data.claudeKey) {
    if (!this.textService || this.textService.model !== this.keywordModel() || this.textService.apiKey !== apiKey) {
      this.textService = new ClaudeWorkTexts({ apiKey, model: this.keywordModel() });
    }
    return this.textService;
  }

  // Seriens felter: en tom skabelon bliver Wall, og med en Claude-
  // noegle skriver Claude introen og vaelger farven til serier med tom intro
  // og mindst to vaerker med tekster. Koeres efter vaerkernes tekster i
  // samme koe, saa introen bygger paa de nye beskrivelser. En farve Stef
  // har valgt, roeres ikke. Hver serie proeves én gang pr. session.
  _serieFelter() {
    if (!this.works) return;
    try {
      const n = this.works.standardSkabelon();
      if (n) this.log(`series: ${n} series got the template wall`);
    } catch (err) {
      this.log(`series template failed: ${String(err?.message || err).slice(0, 200)}`);
    }
    if (!this.settings.data.claudeKey) return;
    this.serieIntroForsoegt = this.serieIntroForsoegt || new Set();
    this.autoTekstKoe = (this.autoTekstKoe || Promise.resolve()).then(async () => {
      let serier;
      try {
        serier = this.requireWorks().serierUdenIntro().filter((x) => !this.serieIntroForsoegt.has(x.id));
      } catch (err) {
        this.log(`series intro failed: ${String(err?.message || err).slice(0, 200)}`);
        return;
      }
      for (const serie of serier) {
        this.serieIntroForsoegt.add(serie.id);
        try {
          const res = await this._arbejde('writing texts with Claude', () => this._tekstService().writeSeries(serie.navn, serie.vaerker));
          const nu = this.requireCatalog().listSeries().find((x) => x.id === serie.id);
          if (!nu || nu.intro) continue;
          const patch = { intro: res.serie.intro };
          if (res.serie.colour && !nu.colour) patch.colour = retKontrast(res.serie.colour);
          this.requireCatalog().setSeriesShop(serie.id, patch);
          this._husIntro(serie.id, res.serie.intro);
          this.log(`series intro written for ${serie.navn} ($${res.cost.toFixed(4)})`);
          this.broadcast('besked', { tekst: `Intro written for the series ${serie.navn}` });
          this.broadcast('changed');
        } catch (err) {
          this.log(`series intro failed for ${serie.navn}: ${String(err?.message || err).slice(0, 200)}`);
        }
      }
    });
  }

  // Den intro Claude sidst skrev til en serie. Er introen en anden nu, har
  // Stef rettet i den, og Write intro spoerger, foer den overskrives.
  _husIntro(seriesId, intro) {
    this.settings.data.claudeIntros = { ...(this.settings.data.claudeIntros || {}), [seriesId]: intro };
    this.settings.save();
  }

  // Printfilen var en PNG foer 0.41; naar JPEG'en er lavet, gaar den i
  // papirkurven, saa der kun er én printfil pr. beskaering.
  // En linje i loggen, naar en printfil goer et vaerk klar til Product.
  _logKlarTilProduct(versionId) {
    try {
      const catalog = this.requireCatalog();
      const v = catalog.getVersion(versionId);
      if (!v) return;
      const svar = catalog.hvorforIkkeProduct(v.image_id);
      if (svar.klar && !svar.iShoppen) this.log(`product: image ${v.image_id} is ready for Product`);
    } catch { /* kun loggen */ }
  }

  async _fjernGammelPrintfil(res) {
    if (!res?.gammel) return;
    try {
      await shell.trashItem(res.gammel);
      this.log(`print: old PNG ${basename(res.gammel)} to the Trash`);
    } catch (err) {
      this.log(`print: could not remove the old PNG: ${String(err?.message || err).slice(0, 160)}`);
    }
  }

  // Vaerker i en serie, hvis tekster ikke er skrevet til den serie (og som
  // Stef ikke selv har rettet i), faar teksterne skrevet om, én ad gangen
  // i samme koe som de nye vaerker. Hvert vaerk proeves én gang pr. session.
  _serieTekster() {
    if (!this.settings.data.claudeKey || !this.works) return;
    this.serieForsoegt = this.serieForsoegt || new Set();
    let ids;
    try {
      ids = this.works.tekstUdenSerie().filter((id) => !this.serieForsoegt.has(id));
    } catch (err) {
      this.log(`series texts failed: ${String(err?.message || err).slice(0, 200)}`);
      return;
    }
    for (const imageId of ids) {
      this.serieForsoegt.add(imageId);
      this.autoTekstKoe = (this.autoTekstKoe || Promise.resolve()).then(async () => {
        try {
          const work = this.requireWorks().get(imageId);
          if (work.editedTexts.length) return;
          await this._arbejde('writing texts with Claude', () => this.writeWorkTexts({ imageId }));
          this.log(work.seriesName
            ? `texts written again for the series ${work.seriesName}: ${work.effective.title}`
            : `texts written again without a series: ${work.effective.title}`);
          this.broadcast('changed');
        } catch (err) {
          this.log(`series texts failed: ${String(err?.message || err).slice(0, 200)}`);
        }
      });
    }
  }

  // Videoen ved siden af en fil, ellers ved siden af vaerkets original
  // (billedet kan vaere en redigering i Edits). null uden en.
  _skulpturVideo(versionId) {
    const catalog = this.requireCatalog();
    const v = catalog.getVersion(versionId);
    if (!v) return null;
    for (const id of [v.effective_file_id, v.master_file_id]) {
      const f = id ? catalog.getFile(id) : null;
      const video = f?.present ? videoVed(catalog.abs(f.rel_path)) : null;
      if (video) return video;
    }
    return null;
  }

  // Videofilen til et vaerk, til visningen i Product. Kun den fil der staar
  // i kataloget kan hentes, aldrig en sti udefra.
  videoFor(imageId) {
    const v = this.catalog?.db.get('SELECT video FROM works WHERE image_id=?', imageId)?.video;
    return v && existsSync(v) ? v : null;
  }

  // Bredformat bliver til skabelonen spread, hoejformat og kvadratisk til
  // poster. Formatet er masterens, som den vises (EXIF-retning og egen
  // drejning med).
  async _skabelonEfterFormat(imageId) {
    const catalog = this.requireCatalog();
    const master = catalog.masterFil(imageId);
    if (!master) return;
    const sharp = (await import('sharp')).default;
    const meta = await sharp(catalog.abs(master.rel_path), { failOn: 'none' }).metadata();
    if (!meta.width || !meta.height) return;
    let [b, h] = [meta.width, meta.height];
    if (meta.orientation >= 5) [b, h] = [h, b];
    if ((((master.rotation || 0) % 180) + 180) % 180 === 90) [b, h] = [h, b];
    this.requireWorks().save(imageId, { template: b > h ? 'spread' : 'poster' });
  }

  // Lysstyrken langs en skulpturs kant, maalt én gang pr. udgave af filen.
  // null for alt uden gennemsigtig baggrund, og hvis filen ikke kan laeses.
  async _kantLys(file) {
    this.kantLys = this.kantLys || new Map();
    const key = `${file.id}:${file.mtime}`;
    if (!this.kantLys.has(key)) {
      try {
        this.kantLys.set(key, await kantLysstyrke(this.catalog.abs(file.rel_path)));
      } catch (err) {
        this.log(`contrast not measured: ${String(err?.message || err).slice(0, 160)}`);
        return null;
      }
    }
    return this.kantLys.get(key);
  }

  // Sektionsfarven mod skulpturen og mod teksten, og den naermeste farve i
  // samme tone, der er god til begge. null, naar der ikke er noget at sige.
  async workKontrast(imageId) {
    const work = this.requireWorks().get(imageId);
    if (work.category !== SKULPTUR || !work.sectionColour) return null;
    const file = this.requireWorks().imageFile(imageId);
    const kant = file ? await this._kantLys(file) : null;
    if (kant === null) return null;
    return { ...farveTjek(work.sectionColour, kant), forslag: retKontrast(work.sectionColour, kant) };
  }

  // Alle skulpturer, hvis farve ikke opfylder reglen, med den gamle og den
  // nye farve. Kun en oversigt: intet aendres her. medBillede: et lille
  // fritlagt billede til dialogen, saa skulpturen ses direkte paa farven.
  async farverAtRette({ medBillede = false } = {}) {
    const works = this.requireWorks();
    const ud = [];
    for (const { image_id: imageId } of this.catalog.db.all(
      'SELECT image_id FROM works WHERE category=? AND section_colour IS NOT NULL ORDER BY image_id', SKULPTUR
    )) {
      try {
        const work = works.get(imageId);
        if (!work.eligible) continue;
        const t = await this.workKontrast(imageId);
        if (!t || t.ok || t.forslag === work.sectionColour) continue;
        const fil = works.imageFile(imageId);
        ud.push({
          imageId, titel: work.effective.title, foer: work.sectionColour, efter: t.forslag,
          skulpturOk: t.skulpturOk, tekstOk: t.tekstOk,
          billede: medBillede ? await lilleFritlagt(this.catalog.abs(fil.rel_path)).catch(() => null) : null,
        });
      } catch (err) {
        this.log(`section colour not checked: ${String(err?.message || err).slice(0, 160)}`);
      }
    }
    return ud;
  }

  // Gemmer de farver, Stef har set og sagt ja til. Er en farve aendret
  // imens, roeres den ikke.
  retFarver(valg) {
    const works = this.requireWorks();
    let rettet = 0;
    for (const { imageId, foer, efter } of valg) {
      if (works.get(imageId).sectionColour !== foer) continue;
      works.save(imageId, { section_colour: efter });
      rettet += 1;
    }
    if (rettet) {
      this.broadcast('farver', { rettede: valg.map((v) => v.imageId) });
      this.broadcast('changed');
    }
    return { rettet };
  }

  async writeWorkTexts({ imageId, overwrite = false }) {
    const works = this.requireWorks();
    const work = works.get(imageId);
    if (!work.eligible) throw new Error('Only approved, finished works can get texts');
    const apiKey = this.settings.data.claudeKey;
    if (!apiKey) throw new Error('No Claude API key yet. Add it under Help.');
    if (work.editedTexts.length && !overwrite) {
      return { needsConfirm: true, edited: work.editedTexts };
    }
    const file = works.imageFile(imageId);
    if (!file) throw new Error('The image file is not available right now');
    const preview = await this.thumbs.previewFor(
      file.id, file.mtime, this.catalog.abs(file.rel_path), TEXT_IMAGE_SIZE
    );
    if (!preview) {
      const grund = this.thumbs.lastError ? ` (${this.thumbs.lastError.slice(0, 160)})` : '';
      this.log(`write texts: no preview for ${file.rel_path}${grund}`);
      throw new Error(`A preview of the image could not be made${grund}. The details are in the log under Help > Show AI log.`);
    }
    const thumbPath = preview.path;
    this._tekstService(apiKey);
    this.broadcast('wt', { phase: 'koerer', cost: null });
    try {
      const abs = this.catalog.abs(file.rel_path);
      const skriv = (sti) => this.textService.write(sti, work);
      // En skulptur sendes paa neutral graa. Kun kopien; filen roeres ikke.
      const res = work.category === SKULPTUR && await erGennemsigtigt(abs)
        ? await medGraaKopi(abs, TEXT_IMAGE_SIZE, file.rotation, skriv)
        : await skriv(thumbPath);
      let saved = works.saveGeneratedTexts(imageId, res.texts);
      // Sektionsfarven fra Claude, kun hvis Stef ikke selv har valgt en.
      if (res.texts.section_colour && !saved.sectionColour) {
        // Den rettes, saa teksten kan laeses, og en skulptur staar tydeligt.
        const kant = work.category === SKULPTUR ? await this._kantLys(file) : null;
        saved = works.save(imageId, { section_colour: retKontrast(res.texts.section_colour, kant) });
      }
      this.broadcast('wt', { phase: 'faerdig', cost: res.cost });
      // Skulpturens soegeord har ventet paa noterne; nu kan de laves.
      if (work.category === SKULPTUR && work.notes) this._keywordRunner().start();
      return { work: saved, warnings: res.warnings, cost: res.cost };
    } catch (err) {
      this.broadcast('wt', { phase: 'fejl', cost: null });
      throw err;
    }
  }

  // ---------- Shop ----------

  shopStatus() {
    const d = this.settings.data;
    return {
      harWoo: Boolean(d.wooKey && d.wooSecret),
      harWp: Boolean(d.wpUser && d.wpPassword),
      url: d.shopUrl || DEFAULT_SHOP_URL,
      // Shoppens faste tekster er andre i appen end dem, der sidst blev sendt.
      teksterAendret: (d.shopTeksterSendt || TEKST_AFTRYK_FOERSTE) !== tekstAftryk(),
      // Resultatet af seneste formattjek: true, false eller null (aldrig
      // tjekket). Kun et tjek der fandt en forskel spaerrer for afsendelse.
      formatOk: d.shopFormatOk ?? null,
      formatProblems: d.shopFormatProblems || [],
    };
  }

  // imageId: vaerket fremdriften hoerer til, saa den vises ved det rigtige.
  _shop(imageId = null, status = null) {
    const works = this.requireWorks();
    const d = this.settings.data;
    return new ShopSync({
      catalog: this.catalog,
      works,
      client: new ShopClient({
        baseUrl: d.shopUrl || DEFAULT_SHOP_URL,
        wooKey: d.wooKey, wooSecret: d.wooSecret, wpUser: d.wpUser, wpPassword: d.wpPassword,
      }),
      status: status || ((tekst) => this.broadcast('shopFremdrift', { tekst, imageId })),
    });
  }

  // ---------- Koeen til shoppen ----------
  // Hvert vaerk i koeen: { id, imageId, titel, status, besked, tid, kobl,
  // existing }. status er venter, sender, sendt, sprunget eller fejl.
  // Koersel er dem der er lagt i, siden koeen sidst var tom, saa
  // fremdriften kan sige "vaerk 2 af 4".
  koeTilstand() {
    return {
      vaerker: this.koe,
      koerer: this.koeKoerer,
      fremdrift: this.koeFremdrift,
      start: this.koeStart,
    };
  }

  _koeMeld() {
    this.broadcast('shopKoe', this.koeTilstand());
  }

  koeTilfoej(imageIds, { kobl = null } = {}) {
    const works = this.requireWorks();
    let lagt = 0;
    for (const imageId of imageIds) {
      if (this.koe.some((k) => k.imageId === imageId && (k.status === 'venter' || k.status === 'sender'))) continue;
      let titel;
      try { titel = works.get(imageId).effective.title; } catch { continue; }
      // Et vaerk der er sendt foer, staar kun én gang: den nye ligger sidst.
      this.koe = this.koe.filter((k) => k.imageId !== imageId);
      this.koeNr += 1;
      this.koe.push({ id: this.koeNr, imageId, titel, status: 'venter', besked: null, tid: null, kobl: imageIds.length === 1 ? kobl : null, existing: null, koersel: true });
      lagt += 1;
    }
    if (!this.koeKoerer) this.koeStart = null;
    this._koeMeld();
    this._koeKoer();
    return { lagt };
  }

  koeFjern(id) {
    this.koe = this.koe.filter((k) => !(k.id === id && k.status !== 'sender'));
    this._koeMeld();
    return this.koeTilstand();
  }

  koeRyd() {
    this.koe = this.koe.filter((k) => k.status === 'venter' || k.status === 'sender');
    this._koeMeld();
    return this.koeTilstand();
  }

  _ordFil(imageId) {
    try { return this.requireWorks().imageFile(imageId)?.id ?? null; } catch { return null; }
  }

  // Er vaerkets soegeord ved at blive lavet lige nu?
  _ordPaaVej(imageId) {
    if (!this.kwRunner?.running) return false;
    const id = this._ordFil(imageId);
    return id !== null && this.kwRunner.skalLave(id);
  }

  _ordMangler(imageId) {
    const id = this._ordFil(imageId);
    return id !== null && this.catalog.filesNeedingKeywords().some((f) => f.id === id);
  }

  async _koeKoer() {
    if (this.koeKoerer) return;
    this.koeKoerer = true;
    // Det der er sendt foer denne koersel, taeller ikke med i "2 af 4".
    for (const k of this.koe) if (k.status !== 'venter') k.koersel = false;
    this.koeStart = Date.now();
    try {
      for (;;) {
        const venter = this.koe.filter((x) => x.status === 'venter');
        if (!venter.length) break;
        // Et vaerk, hvis soegeord er ved at blive lavet, venter paa dem; de
        // andre gaar foran.
        for (const x of venter) {
          const paaVej = this._ordPaaVej(x.imageId);
          if (x.venterOrd && !paaVej && this._ordMangler(x.imageId)) {
            x.status = 'fejl';
            x.besked = 'Nothing was sent: the keywords were not finished. Analyse the work again, or press Try again to send it as it is.';
            x.tid = Date.now();
          }
          if (Boolean(x.venterOrd) !== paaVej) { x.venterOrd = paaVej; this._koeMeld(); }
        }
        const k = venter.find((x) => x.status === 'venter' && !x.venterOrd);
        if (!k) {
          await new Promise((r) => { setTimeout(r, 300); });
          continue;
        }
        await this._koeSend(k);
      }
    } finally {
      this.koeKoerer = false;
      this.koeFremdrift = null;
      this._koeMeld();
      // Koeen rydder selv: de sendte vaerker forsvinder efter et oejeblik.
      // Sprunget over og fejl bliver staaende med aarsagen.
      clearTimeout(this.koeRydTimer);
      this.koeRydTimer = setTimeout(() => {
        if (this.koeKoerer) return;
        const foer = this.koe.length;
        this.koe = this.koe.filter((k) => k.status !== 'sendt' || k.advarsel);
        if (this.koe.length !== foer) this._koeMeld();
      }, KOE_RYD_MS);
      this.koeRydTimer.unref?.();
    }
  }

  async _koeSend(k) {
    k.status = 'sender';
    const start = Date.now();
    this.koeFremdrift = { id: k.id, imageId: k.imageId, tekst: 'Starting', del: 0, dele: 1, start };
    this._koeMeld();
    // Bytes kommer tit; bundlinjen og listen behoever dem ikke hurtigere end
    // et par gange i sekundet.
    let sidst = 0;
    const status = (tekst, ekstra = {}) => {
      this.koeFremdrift = { id: k.id, imageId: k.imageId, tekst, start, ...ekstra };
      this.broadcast('shopFremdrift', { tekst, imageId: k.imageId });
      const nu = Date.now();
      if (ekstra.bytes != null && ekstra.bytes < ekstra.total && nu - sidst < 250) return;
      sidst = nu;
      this._koeMeld();
    };
    this.log(`shop: sending ${k.titel}`);
    try {
      this._requireFormat();
      const res = await this._arbejde('sending to the shop', () => this._shopCall((shop) => {
        const s = this._shop(k.imageId, status);
        return s.send(k.imageId, { kobl: k.kobl });
      }, k.imageId));
      if (res.needsConfirm) {
        const e = res.existing;
        k.status = 'sprunget';
        k.existing = e;
        k.besked = `The shop already has a product called «${e.name}» (product ${e.id}, ${e.status}). Nothing was sent, so no duplicate was made.`;
        this.log(`shop: ${k.titel} skipped (a product with the same name, ${e.id})`);
      } else {
        k.status = 'sendt';
        k.besked = res.created ? `Created draft product ${res.productId}` : `Updated product ${res.productId}`;
        // Uden pris siges det ogsaa i koeen, hvis det var en forglemmelse.
        const adv = [res.advarsel, res.udenPris ? 'Sent without a price, so the site shows it as Not for sale.' : null].filter(Boolean).join(' ');
        if (adv) { k.advarsel = adv; this.log(`shop: ${k.titel}: ${adv}`); }
        k.productId = res.productId;
        this.log(`shop: ${k.titel} sent (product ${res.productId})`);
      }
    } catch (err) {
      k.status = 'fejl';
      k.besked = String(err?.message || err).replace(/^Error: /, '');
      this.log(`shop: ${k.titel} not sent: ${k.besked.slice(0, 200)}`);
    }
    k.tid = Date.now();
    k.varighed = k.tid - start;
    this.koeFremdrift = null;
    this.broadcast('changed');
    this._koeMeld();
  }

  // Et tjek der har fundet en forskel mellem shoppen og det format vi
  // skriver, spaerrer for afsendelse til det er rettet. Et tjek der ikke er
  // koert, eller som passede, spaerrer ikke.
  _requireFormat() {
    const d = this.settings.data;
    if (d.shopFormatOk === false) {
      throw new Error(`The shop's field format has changed: ${(d.shopFormatProblems || []).slice(0, 3).join('; ')}. Run Check shop format again once it is fixed.`);
    }
  }

  // Samme maade at melde fremdrift paa som tekster og noegleord.
  // Tjekker at ACPT-felterne paa produkt 20 stadig ser ud som dem appen
  // skriver, og husker resultatet. Koerer af sig selv naar biblioteket
  // aabnes og naar WooCommerce-noeglen gemmes. En forskel spaerrer for
  // afsendelse og meldes i bundlinjen; ellers hoerer Stef intet.
  async tjekShopFormat({ stille = false } = {}) {
    const res = await this._shopCall(async (shop) => {
      const { name, problems } = await shop.checkFormat();
      this.settings.data.shopFormatOk = problems.length === 0;
      this.settings.data.shopFormatProblems = problems;
      this.settings.save();
      return { name, problems };
    });
    this.broadcast('shopStatus', this.shopStatus());
    if (res.problems.length) {
      this.broadcast('besked', {
        tekst: `The shop's product format has changed, so Send to shop is locked: ${res.problems.slice(0, 2).join('; ')}`,
      });
    } else if (!stille) {
      this.broadcast('besked', { tekst: `The shop format matches (${res.name})` });
    }
    return res;
  }

  // I baggrunden og kun med en noegle. Kan shoppen ikke naas, roeres det
  // seneste resultat ikke: det er ikke en forskel i formatet.
  tjekShopFormatSnart() {
    if (!this.shopStatus().harWoo) return;
    this.tjekShopFormat({ stille: true }).catch((err) => {
      this.log(`shop format check skipped: ${String(err?.message || err).slice(0, 200)}`);
    });
    // Hvilke vaerker der er publiceret, som shoppen ser det nu: de staar i
    // fase 6.
    this._shopCall((shop) => shop.opdaterStatus())
      .then(({ aendret }) => {
        if (aendret) {
          this.log(`shop status: ${aendret} work(s) changed`);
          this.broadcast('changed');
        }
      })
      .catch((err) => this.log(`shop status skipped: ${String(err?.message || err).slice(0, 200)}`));
  }

  async _shopCall(fn, imageId = null) {
    this.broadcast('shop', { phase: 'koerer' });
    try {
      const res = await fn(this._shop(imageId));
      this.broadcast('shop', { phase: 'faerdig' });
      return res;
    } catch (err) {
      this.broadcast('shop', { phase: 'fejl' });
      throw err;
    }
  }

  keywordStatus() {
    const mangler = this.catalog ? this.catalog.filerUdenClaudesOrd().length : 0;
    return {
      // Billeder uden Claudes ord, som burde have dem, og hvad de cirka koster.
      mangler,
      manglerPris: cirkaPris(mangler, this.keywordModel()),
      harKey: Boolean(this.settings.data.claudeKey),
      model: this.keywordModel(),
      modeller: KEYWORD_MODELS.map((m) => ({ id: m.id, navn: m.navn })),
      koe: this.catalog ? this.catalog.keywordQueueSize() : 0,
      koerer: Boolean(this.kwRunner?.running),
      progress: this.kwRunner?.progress ?? null,
    };
  }

  // Fritekst-soegning: foerst filer hvis noegleord matcher teksten
  // (auto eller manuelle), dernaest semantiske match fra indekset.
  async runSearch(text) {
    const catalog = this.requireCatalog();
    const keywordIds = catalog.filesWithKeywordLike(text);
    let semantiske = [];
    let advarsel = null;
    if (this.ai.textReady) {
      this.searchIndex.ensureLoaded();
      if (this.searchIndex.size()) {
        const qvec = normalize(await this.ai.embedText(text));
        semantiske = this.searchIndex.query(qvec).map((h) => h.fileId);
      }
    } else if (!keywordIds.length) {
      advarsel = 'Search is ready once the AI model has downloaded';
    }
    const set = new Set(keywordIds);
    const fileIds = [...keywordIds, ...semantiske.filter((id) => !set.has(id))];
    if (!fileIds.length && advarsel) return { error: advarsel };
    return { fileIds };
  }

  registerIpc() {
    // En kendt fejl fra Claude bliver en kort sætning i bundlinjen; den
    // fulde fejl staar i loggen.
    const handle = (channel, fn) => {
      ipcMain.handle(channel, async (_event, payload) => {
        try {
          return await (ARBEJDE[channel]
            ? this._arbejde(ARBEJDE[channel], () => fn(payload ?? {}))
            : fn(payload ?? {}));
        } catch (err) {
          const venlig = claudeFejl(err);
          if (!venlig) throw err;
          this.log(`${channel}: Claude error: ${String(err?.message || err).slice(0, 400)}`);
          throw new Error(venlig);
        }
      });
    };

    handle('lib:choose', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Choose the Stef G Art folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return null;
      return this.openLibrary(res.filePaths[0]);
    });
    handle('lib:open', async ({ root }) => this.openLibrary(root));
    // Mapper der er omdoebt eller slettet vises ikke som seneste bibliotek.
    handle('lib:recent', () => (this.settings.data.recentLibraries || []).filter((r) => existsSync(r.root ?? r)));
    handle('lib:current', () => (this.catalog ? { root: this.catalog.root } : null));
    // "Skan igen": naar drevet lige er tilsluttet igen, eller naar der er
    // lagt filer i mappen og man ikke gider vente paa uret.
    handle('lib:rescan', async () => {
      this.requireCatalog();
      const res = await this.runSync('manuel');
      if (!res.skipped) this.indexer?.kick();
      return res;
    });
    handle('lib:driveStatus', () => ({
      missing: this.driveMissing,
      root: this.catalog?.root ?? null,
    }));

    handle('img:list', async (filter) => {
      const catalog = this.requireCatalog();
      let searchInfo = null;
      const effective = { ...filter };
      if (filter.search && filter.search.trim()) {
        const result = await this.runSearch(filter.search.trim());
        if (result.error) {
          searchInfo = { error: result.error };
          effective.fileIds = [];
        } else {
          effective.fileIds = result.fileIds;
          effective.orderByFileIds = true;
          searchInfo = { matched: result.fileIds.length };
        }
      }
      let rows = catalog.listVersions(effective);
      // Vaerker i shoppen, der er aendret i appen siden de sidst blev sendt:
      // et maerke paa fliserne i Product og Shop, og tallet paa fanen.
      const aendrede = this._aendredeVaerker();
      const fase = Number(filter?.fase);
      if (fase === 5 || fase === 6) {
        for (const r of rows) if (aendrede.has(r.image_id)) r.shopAendret = true;
        if (filter.kunAendrede) rows = rows.filter((r) => aendrede.has(r.image_id));
      }
      // Print: masterens proportioner, saa vaerkets originale beskaering
      // kan staa foerst.
      if (fase === 4) for (const r of rows) r.master_forhold = await this._masterForhold(r.image_id);
      return {
        rows,
        counts: catalog.counts(),
        faseTal: catalog.faseTal(),
        aendrede: aendrede.size,
        editVaerker: fase === 2 ? catalog.editVaerker() : null,
        searchInfo,
      };
    });

    handle('img:imageVersions', ({ imageId }) =>
      this.requireCatalog().listVersionsForImage(imageId));
    handle('img:setRating', ({ versionIds, rating }) => {
      const catalog = this.requireCatalog();
      // En kandidats redigeringer i Candidate foelger med, naar den
      // godkendes eller kasseres.
      const ids = rating === 'godkendt' || rating === 'kasseret' ? catalog.medKandidatRedigeringer(versionIds) : versionIds;
      this.undoMgr.beforeRatings(ids);
      catalog.setRating(ids, rating);
    });
    // Status under Edits er navnet paa et af de programmer appen kender
    // (Luminar Neo, Topaz Photo AI ...). Appen opfinder aldrig et nyt.
    handle('img:setEditor', ({ versionIds, editor }) => {
      const catalog = this.requireCatalog();
      if (editor != null) {
        const kendte = statusNavne(this.settings.data.customEditors);
        if (!kendte.includes(editor)) throw new Error(`Unknown editor: ${editor}`);
      }
      this.undoMgr.beforeStage(versionIds);
      catalog.setEditor(versionIds, editor ?? null);
    });
    handle('img:setStage', ({ versionIds, stage }) => {
      const catalog = this.requireCatalog();
      this.undoMgr.beforeStage(versionIds);
      catalog.setStage(versionIds, stage ?? null);
    });
    handle('img:virtualCopy', ({ versionId }) => {
      const nyId = this.requireCatalog().createVirtualCopy(versionId);
      this.undoMgr.afterVirtualCopy(nyId);
      return nyId;
    });
    handle('img:renameVersion', ({ versionId, name }) => {
      const catalog = this.requireCatalog();
      this.undoMgr.beforeRename(versionId);
      catalog.renameVersion(versionId, name);
    });
    handle('img:deleteVersion', async ({ versionId }) => {
      const fileAbs = this.requireCatalog().deleteVersion(versionId);
      if (fileAbs) await shell.trashItem(fileAbs).catch(() => {});
    });
    // Manuel drejning naar automatikken tager fejl. delta er 90, -90 eller 0.
    handle('img:rotate', ({ fileIds, delta }) => {
      const catalog = this.requireCatalog();
      if (![90, -90, 180, 0].includes(delta)) throw new Error('Unknown rotation');
      const ids = Array.isArray(fileIds) ? fileIds : [];
      for (const fileId of ids) {
        catalog.rotateFile(fileId, delta);
        this.thumbs?.forgetFile(fileId);
      }
      this.log(`rotate: ${ids.length} file(s) by ${delta} degrees`);
      return { antal: ids.length };
    });
    // Filmstrip: de andre skud i samme mappe, i den raekkefoelge de er taget.
    // Fase 2: en fil i et andet vaerk, eller et vaerk for sig.
    handle('work:goerTilOriginal', async ({ versionId }) => {
      const catalog = this.requireCatalog();
      const imageId = catalog.getVersion(versionId)?.image_id;
      const foer = imageId ? catalog.db.get('SELECT master_file_id FROM images WHERE id=?', imageId)?.master_file_id : null;
      const res = catalog.goerTilOriginal(versionId);
      if (res.edit) this.undoMgr?.afterNyOriginal(imageId, foer);
      this.log(`work: ${res.original} is the original${res.edit ? `, ${res.edit} is an edit` : ''}`);
      await this.runSync('ny original');
      return res;
    });
    handle('work:navne', () => this.requireCatalog().vaerkNavne());
    handle('work:flytTil', async ({ versionId, work }) => {
      const res = this.requireCatalog().flytTilVaerk(versionId, work);
      this.log(`work: file moved into ${work} (${res.flyttet} file(s))`);
      await this.runSync('flyt til vaerk');
      return res;
    });
    handle('work:egetVaerk', async ({ versionId }) => {
      const res = this.requireCatalog().egetVaerk(versionId);
      this.log(`work: ${res.work} is a work of its own`);
      await this.runSync('eget vaerk');
      return res;
    });
    handle('img:filmstrip', ({ fileId, visKasserede, sort }) =>
      this.requireCatalog().filmstrip(fileId, { visKasserede: Boolean(visKasserede), sort }));

    // Fase 2: en kopi til et program. Kopien faar programmets endelse
    // (-neo, -tp, -ps) og ligger i vaerkets Edits, saa resultatet ogsaa
    // gemmes dér, og statussen kan ses af navnet.
    // En kopi pr. fil, og alle aabnes i programmet paa én gang.
    handle('edit:send', async ({ versionId, versionIds, program }) => {
      const catalog = this.requireCatalog();
      const suffiks = EDITOR_SUFFIKS[program];
      if (!suffiks) throw new Error(`Unknown program: ${program}`);
      const app = detectEditors(this.settings.data.customEditors).find((e) => e.label === program);
      if (!app) throw new Error(`${program} was not found in Applications`);
      const ids = Array.isArray(versionIds) && versionIds.length ? versionIds : [versionId];
      // Luminar Neo faar filen selv: Stef eksporterer en .tif fra Neo til
      // Edits, saa en kopi ville bare ligge der overflødig.
      if (UDEN_KOPI.has(program)) {
        const filer = ids.map((id) => catalog.filePathForVersion(id)).filter(Boolean);
        if (!filer.length) throw new Error('The file is not available right now');
        for (const f of filer) this.log(`edit: open in ${program} without a copy -> ${f.slice(catalog.root.length + 1)}`);
        await openInApp(app.appPath, filer);
        return { rel: filer[0].slice(catalog.root.length + 1), antal: filer.length, kopi: false };
      }
      // Sendes en beskaering igen, fordi forstoerrelsen er for stor, gaar
      // den for store i papirkurven, saa den nye kopi faar det rene navn.
      if (suffiks === 'giga') {
        for (const id of ids) {
          for (const gammel of catalog.forStoreGigaerFor(id)) {
            await shell.trashItem(gammel);
            this.log(`gigapixel: ${gammel.slice(catalog.root.length + 1)} was larger than the target; moved to the Trash`);
          }
        }
        if (ids.length) await this.runSync('for store forstoerrelser');
      }
      const filer = ids.map((id) => catalog.kopiTilEdits(id, suffiks));
      for (const dest of filer) this.log(`edit: copy for ${program} -> ${dest.slice(catalog.root.length + 1)}`);
      await this.runSync('kopi til editor');
      await openInApp(app.appPath, filer);
      return { rel: filer[0].slice(catalog.root.length + 1), antal: filer.length, kopi: true };
    });

    // Fase 2, sidste skridt: den faerdige redigering bliver master.
    // skulptur: vaerket er en skulptur. Det faar kategorien Sculptures, og
    // videoen ved siden af billedet kommer med i Masters. Kategorien
    // saettes foer skanningen, saa vaerket gaar direkte til Product.
    handle('edit:skulpturVideo', ({ versionId }) => {
      const video = this._skulpturVideo(versionId);
      return video ? basename(video) : null;
    });
    handle('edit:makeMaster', async ({ versionId, skulptur = false }) => {
      const catalog = this.requireCatalog();
      const video = skulptur ? this._skulpturVideo(versionId) : null;
      const res = await lavMaster(catalog.masterMaal(versionId));
      if (skulptur) {
        const patch = { category: SKULPTUR };
        if (video) {
          patch.video = videoTilMaster(video, res.path);
          this.log(`master: ${patch.video.slice(catalog.root.length + 1)}`);
        }
        this.requireWorks().save(catalog.getVersion(versionId).image_id, patch);
      }
      this.log(`master: ${res.path.slice(catalog.root.length + 1)}${res.konverteret ? ' (converted to TIFF)' : ''}`);
      this.undoMgr?.afterNyFil(res.path.slice(catalog.root.length + 1), 'master');
      await this.runSync('master');
      return { rel: res.path.slice(catalog.root.length + 1), konverteret: res.konverteret, skulptur };
    });

    // Fase 4: printfiler til Prodigi, én pr. markeret forstoerrelse i Edits.
    // Prislisten: version, dato og det stoerste print i hvert format.
    // For store forstoerrelser: en linje pr. beskaering, og pladsen de tager.
    handle('print:forStore', () => {
      const liste = this.requireCatalog().forStoreForstoerrelser();
      return { liste, bytes: liste.reduce((s, x) => s + x.bytes, 0) };
    });
    // Det der er i gang lige nu (ringen i Print).
    handle('print:igang', () => ({ liste: this.printIgang.liste() }));
    handle('print:prisliste', () => ({ version: PRISLISTE.version, dato: PRISLISTE.date }));
    // Maalene paa filerne i pixels, og hvad Gigapixel skal forstoerre til.
    // Gemmes pr. fil og mtime, saa listen ikke laeser filerne hver gang.
    handle('print:maal', async ({ filer = [] }) => {
      const catalog = this.requireCatalog();
      const ud = {};
      for (const { id, mtime } of filer) ud[id] = await this._filMaal(catalog, id, mtime);
      // Den lange side af det stoerste print i hvert format, fra prislisten.
      const langsider = Object.fromEntries(['1-1', '2-3', '3-2', '1-2', '2-1']
        .map((t) => [t, stoersteLangside(t.replace('-', ':'))]));
      return { maal: ud, langsider };
    });
    handle('print:make', async ({ versionIds }) => {
      const catalog = this.requireCatalog();
      const ids = Array.isArray(versionIds) ? versionIds : [];
      const lavet = [];
      for (const id of ids) {
        const maal = medPrintMaal(catalog.printMaal(id));
        const linje = maal.beskaering ? maal.beskaering.slice(catalog.root.length + 1) : maal.kilde.slice(catalog.root.length + 1);
        const res = await this.printIgang.koer(linje, () => lavPrintfil(maal));
        await this._fjernGammelPrintfil(res);
        this._logKlarTilProduct(id);
        lavet.push({
          rel: res.path.slice(catalog.root.length + 1),
          bytes: res.bytes,
          format: res.token.replace('-', ':'),
          bredde: res.bredde,
          hoejde: res.hoejde,
          // Er -giga-filen stoerre end beskaeringen? Ellers er det bare
          // kopien der blev sendt til Gigapixel.
          forstoerret: !maal.beskaering || res.bredde * res.hoejde > await pixelAreal(maal.beskaering),
        });
      }
      this.log(`print: ${lavet.length} print file(s)`);
      this.broadcast('changed');
      return lavet;
    });

    // Fase 2: kassér et vaerk. Originalen gaar til Discarded, og redigeringerne
    // og den tomme arbejdsmappe gaar i papirkurven.
    // Kassér et vaerk i fase 2-5: planen foerst, saa dialogen kan vise den.
    handle('work:discardPlan', ({ versionId }) => {
      const plan = this.requireCatalog().kasserPlan(versionId);
      const w = this.works?.get(plan.imageId);
      return { ...plan, titel: w?.effective?.title ?? plan.work, productId: w?.wooProductId ?? null, status: w?.wooStatus ?? null };
    });
    handle('work:discard', async ({ versionId }) => {
      const catalog = this.requireCatalog();
      const plan = catalog.kasserPlan(versionId);
      const w = this.works?.get(plan.imageId);
      if (w?.wooStatus === 'publish') {
        throw new Error('The work is published on the site. Take it off with Remove from shop first.');
      }
      // Shoppen foerst: kan produktet ikke fjernes, kasseres intet.
      if (w?.wooProductId) {
        const res = await this._shopCall((shop) => shop.slet(plan.imageId), plan.imageId);
        this.log(`discard work: product ${res.productId} moved to the Trash in the shop`);
      }
      const kantMappe = this.kanter?.egenMappeFor(plan.imageId);
      const { filer, arbejdsmappe } = catalog.kasserVaerk(versionId);
      if (existsSync(arbejdsmappe)) await shell.trashItem(arbejdsmappe);
      else for (const f of filer) await shell.trashItem(f).catch(() => {});
      this.log(`discard work: ${plan.work}, ${plan.tilPapirkurv.length} file(s) and the work folder to the Trash`);
      if (kantMappe && await this.kanter?.sletVaerk(plan.imageId, kantMappe)) this.log(`discard work: ${kantMappe} to the Trash`);
      await this.runSync('kassering');
      this.broadcast('changed');
      return { filer: plan.tilPapirkurv.length, productId: w?.wooProductId ?? null };
    });

    // Beskaeringen paa en fil i Master. Den staar i filnavnet, saa filen
    // omdoebes, og etiketten foelger med.
    handle('img:setCrop', ({ versionId, crop }) => {
      const catalog = this.requireCatalog();
      const v = catalog.getVersion(versionId);
      const foer = v ? beskaeringFraSti(catalog.getFile(v.effective_file_id)?.rel_path || '') : null;
      const rel = catalog.setBeskaering(versionId, crop ?? null);
      // Kanterne til det gamle format passer ikke til det nye.
      if (foer && foer !== crop) this.kanter?.kasser(v.image_id, foer);
      this.log(`crop label: ${rel}`);
      return { rel };
    });
    // Beskaering. Kun et faerdigt vaerk kan beskaeres, altsaa en fil i Master,
    // og resultatet er en ny fil i Master.
    handle('crop:save', async ({ versionId, rect, ratio }) => {
      const catalog = this.requireCatalog();
      const v = catalog.getVersion(versionId);
      const f = v ? catalog.getFile(v.effective_file_id) : null;
      if (!f || !f.present) throw new Error('The file is not available right now');
      if (!/^Approved\/[^/]+\/Masters\//.test(f.rel_path)) {
        throw new Error('Only finished works can be cropped: the file must be in the Masters folder');
      }
      if (!rect || ![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.w <= 0 || rect.h <= 0) {
        throw new Error('The crop is empty');
      }
      const res = await cropMaster({
        kilde: catalog.abs(f.rel_path), rect, rotation: f.rotation || 0, ratio,
      });
      this.log(`crop: ${f.rel_path} -> ${res.path.slice(catalog.root.length + 1)}${res.bit8 ? ' (8 bit)' : ''}`);
      this.undoMgr?.afterNyFil(res.path.slice(catalog.root.length + 1), 'beskæring');
      // Den nye fil bliver en version af vaerket med det samme.
      await this.runSync('beskaering');
      return { rel: res.path.slice(catalog.root.length + 1), bit8: res.bit8 };
    });
    // Minus paa formatknappen i Crop: hele kaeden i papirkurven, altsaa
    // beskaeringen, dens -giga-filer og dens printfil. crop:kaede viser foerst
    // hvilke filer det er, saa der kan spoerges.
    handle('crop:kaede', ({ versionId }) => {
      const catalog = this.requireCatalog();
      const filer = catalog.cropKaede(versionId);
      const kanter = this.kanter?.filer(catalog.getVersion(versionId).image_id, beskaeringFraSti(filer[0].rel)) || [];
      return [...filer, ...kanter.map((fil) => ({ rel: fil, art: 'kant' }))];
    });
    // Én edit-fil i papirkurven; originalen og de andre edits bliver.
    handle('edit:slet', async ({ versionId }) => {
      const catalog = this.requireCatalog();
      const { rel } = catalog.editTilSletning(versionId);
      await shell.trashItem(catalog.abs(rel));
      this.log(`edit: ${rel} to the Trash`);
      await this.runSync('edit slettet');
      return { rel };
    });
    // slaaFra: formatet slaas ogsaa fra for vaerket, saa Crop ikke
    // foreslaar det igen.
    handle('crop:delete', async ({ versionId, slaaFra = false }) => {
      const catalog = this.requireCatalog();
      const filer = catalog.cropKaede(versionId);
      let fraTekst = '';
      const v = catalog.getVersion(versionId);
      const format = beskaeringFraSti(filer[0].rel);
      if (slaaFra) {
        if (v && format && format !== 'free') {
          this.requireWorks().saetFormatFra(v.image_id, format, true);
          fraTekst = `; ${format} turned off`;
        }
      }
      for (const f of filer) {
        const abs = catalog.abs(f.rel);
        if (existsSync(abs)) await shell.trashItem(abs);
      }
      // Kanternes filer foelger med i papirkurven efter skanningen (_kanterAuto).
      this.kanter?.kasser(v.image_id, format);
      this.log(`crop: ${filer.map((f) => f.rel).join(', ')} to the Trash${fraTekst}`);
      await this.runSync('beskaering');
      return { filer };
    });
    // Aabner en af arbejdsmappens undermapper i Finder.
    // Canvas-kanter (canvasKanter.mjs).
    handle('kanter:oversigt', async () => {
      const ud = this.requireKanter().oversigt();
      for (const x of ud.liste) if (x.gigapixel) x.masterForhold = await this._masterForhold(x.imageId);
      return ud;
    });
    handle('kanter:mangler', ({ imageId }) => (this.kanter ? this.kanter.mangler(imageId) : []));
    handle('kanter:vaerk', ({ imageId }) => (this.kanter ? this.kanter.vaerk(imageId) : []));
    handle('kanter:hvorfor', ({ imageId }) => (this.kanter ? this.kanter.hvorfor(imageId) : []));
    handle('kanter:indstillinger', ({ patch = null } = {}) => {
      const nu = { ...(this.settings.data.canvasKanter || {}) };
      if (patch) {
        for (const k of ['mappe', 'kantCm', 'margenCm']) if (k in patch) nu[k] = patch[k];
        this.settings.data.canvasKanter = nu;
        this.settings.save();
        if (this.kanter) {
          this.kanter.saet(nu);
          this._kanterWatch();
          this._kanterAuto();
        }
        this.broadcast('kanter');
      }
      const k = this.kanter || new CanvasKanter({ catalog: null, works: null, indstillinger: nu });
      return { mappe: k.mappe, kantCm: k.kantCm, margenCm: k.margenCm };
    });
    handle('kanter:vaelgMappe', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Choose the canvas edges folder (the one Claude can reach; Canvas edges in the library by default)',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return null;
      this.settings.data.canvasKanter = { ...(this.settings.data.canvasKanter || {}), mappe: res.filePaths[0] };
      this.settings.save();
      if (this.kanter) {
        this.kanter.saet(this.settings.data.canvasKanter);
        this._kanterWatch();
        this._kanterAuto();
      }
      this.broadcast('kanter');
      return res.filePaths[0];
    });
    handle('kanter:forbered', () => this._arbejde('preparing canvas edges', async () => {
      const kanter = this.requireKanter();
      const lavet = await kanter.forbered();
      const tjekket = await kanter.tjek();
      this.log(`canvas edges: prepared (${lavet} input, ${tjekket} checked)`);
      this.broadcast('kanter');
      return { lavet, tjekket };
    }));
    handle('kanter:tjek', async () => {
      const tjekket = await this.requireKanter().tjek();
      if (tjekket) this.broadcast('kanter');
      return { tjekket };
    });
    handle('kanter:preview', ({ imageId, format, langside }) => this.requireKanter().preview(imageId, format, langside));
    handle('kanter:godkend', ({ imageId, format }) => this._arbejde('making a canvas master', async () => {
      const res = await this.requireKanter().godkend(imageId, format);
      this.log(`canvas edges: approved ${basename(res.fil)} (${res.bredde} × ${res.hoejde}, ${res.bit16 ? 16 : 8} bit)`);
      this.broadcast('kanter');
      return res;
    }));
    // Kanterne til Gigapixel: en kopi af den udvidede fil i vaerkets mappe i
    // Canvas edges, aabnet i Gigapixel, og bredden paa udklipsholderen.
    handle('catalog:hvorforIkkeProduct', ({ imageId }) => this.requireCatalog().hvorforIkkeProduct(imageId));
    handle('kanter:gigapixel', async ({ items = [] }) => {
      const kanter = this.requireKanter();
      const app = detectEditors(this.settings.data.customEditors).find((e) => e.label === 'Topaz Gigapixel');
      if (!app) throw new Error('Topaz Gigapixel was not found in Applications');
      const ud = await kanter.tilGigapixel(items);
      if (!ud.length) return { antal: 0 };
      if (ud[0].maal) clipboard.writeText(String(ud[0].maal.bredde));
      for (const x of ud) this.log(`canvas edges: to Gigapixel -> ${basename(x.fil)}${x.maal ? ` (target ${x.maal.bredde} × ${x.maal.hoejde})` : ''}`);
      await openInApp(app.appPath, ud.map((x) => x.fil));
      this.broadcast('kanter');
      return { antal: ud.length, bredde: ud[0].maal?.bredde ?? null };
    });
    handle('kanter:afvis', async ({ imageId, format }) => {
      await this.requireKanter().afvis(imageId, format);
      this.log(`canvas edges: rejected image ${imageId} ${format}`);
      this.broadcast('kanter');
      return true;
    });
    handle('kanter:eksporter', ({ imageId, format, stoerrelse }) => this._arbejde('exporting a canvas file', async () => {
      const res = await this.requireKanter().eksporter(imageId, format, stoerrelse);
      this.log(`canvas edges: exported ${basename(res.fil)} (${res.bredde} × ${res.hoejde}, ${res.bytes} bytes, JPEG quality ${res.kvalitet ?? 'lowest'})`);
      // Den gamle TIFF med samme navn (foer 0.91.0) i papirkurven.
      if (res.gammel) {
        try {
          await shell.trashItem(res.gammel);
          this.log(`canvas edges: old TIFF ${basename(res.gammel)} to the Trash`);
        } catch (err) {
          this.log(`canvas edges: could not remove the old TIFF: ${String(err?.message || err).slice(0, 160)}`);
        }
      }
      return res;
    }));
    handle('kanter:kopierKlar', () => {
      const navne = this.requireKanter().klarListe();
      clipboard.writeText(navne.join('\n'));
      return navne.length;
    });
    // Viser en eksporteret canvas-fil i Finder. Kun filer i et vaerks
    // Print files, som eksporten laver dem.
    handle('kanter:visFil', ({ fil }) => {
      const kanter = this.requireKanter();
      const sti = String(fil || '');
      const tilladt = kanter.beskaeringer().some((b) => sti.startsWith(`${b.printFiles}/`) || sti.startsWith(`${b.printFiles}\\`));
      if (!tilladt || !existsSync(sti)) throw new Error('The canvas file is not there any more');
      shell.showItemInFolder(sti);
      return true;
    });
    handle('kanter:aabn', async ({ imageId = null, format = null } = {}) => {
      const kanter = this.requireKanter();
      let dir = kanter.mappe;
      if (imageId != null) {
        const b = kanter.beskaeringer(imageId).find((x) => !format || x.format === format);
        if (b) dir = b.mappe;
      }
      mkdirSync(dir, { recursive: true });
      const fejl = await shell.openPath(dir);
      if (fejl) throw new Error(fejl);
      return true;
    });
    handle('img:openWorkFolder', async ({ versionId, del = null }) => {
      const abs = this.requireCatalog().workFolder(versionId, del);
      if (!abs) throw new Error('This image has no work folder. Only Approved images do.');
      await shell.openPath(abs);
    });
    // Kun teksten, fx bredden til Gigapixel, saa den kan saettes ind med Cmd+V.
    handle('app:copy', ({ text }) => { clipboard.writeText(String(text ?? '')); });
    handle('img:reveal', ({ versionId }) => {
      const p = this.requireCatalog().filePathForVersion(versionId);
      if (p) shell.showItemInFolder(p);
    });

    handle('ser:list', () => this.requireCatalog().listSeries());
    handle('ser:create', ({ name }) => this.requireCatalog().createSeries(name));
    handle('ser:assign', ({ imageIds, seriesId }) => {
      const catalog = this.requireCatalog();
      this.undoMgr.beforeSeries(imageIds);
      catalog.assignSeries(imageIds, seriesId ?? null);
      if (seriesId) catalog.db.run('UPDATE series SET auto=0 WHERE id=?', seriesId);
      catalog.synkSerieOrd();
      this.works?.synkSerieKategori();
      this._serieTekster();
      this._serieFelter();
    });
    // Write intro: Claude skriver seriens intro igen med det samme, ogsaa naar
    // den har én. Har Stef rettet i den, spoerges der foerst (needsConfirm).
    // En farve der er valgt, roeres ikke.
    handle('ser:writeIntro', async ({ seriesId, overwrite = false }) => {
      if (!this.settings.data.claudeKey) throw new Error('Add your Claude API key under Help first');
      const serie = this.requireWorks().serieTilIntro(seriesId);
      const claudes = this.settings.data.claudeIntros?.[serie.id];
      if (!overwrite && serie.intro.trim() && serie.intro !== claudes) return { needsConfirm: true };
      const res = await this._arbejde('writing texts with Claude', () => this._tekstService().writeSeries(serie.navn, serie.vaerker));
      const nu = this.requireCatalog().listSeries().find((x) => x.id === serie.id);
      const patch = { intro: res.serie.intro };
      if (res.serie.colour && !nu?.colour) patch.colour = retKontrast(res.serie.colour);
      this.requireCatalog().setSeriesShop(serie.id, patch);
      this._husIntro(serie.id, res.serie.intro);
      this.log(`series intro written again for ${serie.navn} ($${res.cost.toFixed(4)})`);
      this.broadcast('changed');
      return { intro: res.serie.intro, cost: res.cost };
    });
    handle('ser:setShop', ({ seriesId, patch }) => this.requireCatalog().setSeriesShop(seriesId, patch));
    handle('ser:rename', ({ seriesId, name }) => {
      const res = this.requireCatalog().renameSeries(seriesId, name);
      this.requireCatalog().db.run('UPDATE series SET auto=0 WHERE id=?', seriesId);
      this._serieTekster();
      return res;
    });
    handle('ser:delete', ({ seriesId }) => this.requireCatalog().deleteSeries(seriesId));

    handle('fold:tree', () => this.requireCatalog().folderTree());
    handle('fold:create', ({ parentRel, name }) =>
      this.requireCatalog().createFolder(parentRel, name));
    handle('fold:move', ({ fileIds, targetRel }) => {
      const moves = this.requireCatalog().moveFiles(fileIds, targetRel);
      this.undoMgr.afterMoves(moves);
      return moves.length;
    });
    handle('fold:cleanup', () => {
      const catalog = this.requireCatalog();
      const moves = catalog.moveDiscarded();
      this.undoMgr.afterMoves(moves);
      // Tomme mapper i Import og Candidate slettes ogsaa.
      const tomme = catalog.ryddTommeMapper();
      if (tomme) this.log(`clean up: removed ${tomme} empty folder(s) in ${catalog.importMappe} and Candidate`);
      return moves.length;
    });

    // Fortryd og gentag; bagefter skannes, saa filer der er lagt i
    // papirkurven eller flyttet, er vaek fra kataloget.
    handle('app:undo', async () => {
      const navn = this.undoMgr ? await this.undoMgr.undo() : null;
      if (navn) { this.log(`undo: ${navn}`); await this.runSync('fortryd'); }
      return navn;
    });
    handle('app:redo', async () => {
      const navn = this.undoMgr ? await this.undoMgr.redo() : null;
      if (navn) { this.log(`redo: ${navn}`); await this.runSync('fortryd'); }
      return navn;
    });

    handle('ed:list', () => detectEditors(this.settings.data.customEditors));
    handle('ed:statusNames', () => statusNavne(this.settings.data.customEditors));
    handle('ed:open', async ({ versionId, appPath }) => {
      const catalog = this.requireCatalog();
      const v = catalog.getVersion(versionId);
      if (!v) throw new Error('That version does not exist');
      const filePath = (!v.is_master && !v.file_id)
        ? catalog.materializeVersion(versionId)
        : catalog.filePathForVersion(versionId);
      if (!filePath) throw new Error('The file does not exist on disk');
      await openInApp(appPath || null, filePath);
      // Husk hvilket program billedet blev aabnet i, saa en fil der dukker op
      // i Edits faar det som status. Aabnet i standardprogrammet: intet navn.
      if (appPath) {
        const editor = detectEditors(this.settings.data.customEditors).find((e) => e.appPath === appPath);
        if (editor) catalog.noteEditor(versionId, editor.label);
      }
      return { filePath };
    });
    handle('ed:pick', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Choose app',
        defaultPath: '/Applications',
        properties: ['openFile'],
        filters: process.platform === 'darwin' ? [{ name: 'Apps', extensions: ['app'] }] : [],
      });
      if (res.canceled || !res.filePaths.length) return null;
      this.settings.addCustomEditor(res.filePaths[0]);
      return res.filePaths[0];
    });

    // Cloud-noegleord. Kun godkendte billeder kommer med; udvaelgelsen
    // sker i catalog.filesNeedingKeywords, saa der ikke findes en vej
    // udenom herfra.
    handle('kw:status', () => this.keywordStatus());
    handle('kw:run', () => {
      this._keywordRunner().start();
      return this.keywordStatus();
    });
    handle('kw:stop', () => {
      this.kwRunner?.stop();
      return this.keywordStatus();
    });
    handle('kw:setModel', ({ model }) => {
      if (!KEYWORD_MODELS.some((m) => m.id === model)) throw new Error(`Unknown model: ${model}`);
      this.settings.data.claudeModel = model;
      this.settings.save();
      this.resetKeywordService();
      return this.keywordStatus();
    });
    // Kør alt godkendt igennem igen, fx efter et modelskift. De gamle ord
    // bliver staaende til de bliver overskrevet.
    // Analyse again for ét vaerk: dets master og beskaeringer sendes til
    // Claude igen. Claudes ord skiftes ud; Stefs egne bliver.
    handle('kw:analyseWork', ({ imageId }) => {
      const antal = this.requireCatalog().clearKeywordRunsForImage(imageId);
      if (!antal) throw new Error('The work has no files in Masters yet');
      const w = this.requireWorks().get(imageId);
      if (w.category === SKULPTUR && !w.notes) throw new Error('Write your notes about the sculpture first: the keywords are made from them');
      this._keywordRunner().start();
      this.log(`keywords: analysing ${antal} file(s) of image ${imageId} again`);
      return { antal };
    });
    // De billeder, der har mistet Claudes ord, og kun dem.
    handle('kw:lavManglende', () => {
      const catalog = this.requireCatalog();
      const runner = this._keywordRunner();
      const ids = catalog.filerUdenClaudesOrd();
      if (ids.length) {
        catalog.sletKvitteringer(ids);
        runner.start({ kun: ids });
        this.log(`keywords: writing missing words for ${ids.length} file(s)`);
      }
      return this.keywordStatus();
    });
    handle('kw:reanalyse', () => {
      const antal = this.requireCatalog().clearKeywordRuns();
      return { antal, ...this.keywordStatus() };
    });

    handle('kw:top', ({ limit } = {}) => this.requireCatalog().topKeywords(Number(limit) > 0 ? Math.min(Number(limit), 20000) : undefined));
    handle('kw:forFile', ({ fileId }) => this.requireCatalog().keywordsForFile(fileId));
    // Ingen genberegning laengere: appen gaetter ikke selv noegleord, saa
    // det der staar, er det Stef selv har skrevet ind.
    handle('kw:add', ({ fileId, word }) => this.requireCatalog().addKeyword(fileId, word));
    handle('kw:remove', ({ fileId, word }) => this.requireCatalog().removeKeyword(fileId, word));
    handle('kw:serieOrd', ({ fileId, word }) => this.requireCatalog().serieOrd(fileId, word));
    handle('kw:removeFromFiles', ({ fileIds, word }) =>
      this.requireCatalog().removeKeywordFromFiles(fileIds, word));

    // Vaerket: tekster og shop-felter pr. billede (docs/plan-shop.md).
    handle('work:get', ({ imageId }) => this._medShop(this.requireWorks().get(imageId)));
    handle('work:save', ({ imageId, patch }) => {
      const ud = this._medShop(this.requireWorks().save(imageId, patch));
      if (patch && ('section_colour' in patch || 'category' in patch)) this.broadcast('farver');
      // Kategorien afgoer, om vaerket faar canvas-kanter (kun fotografier).
      if (patch && 'category' in patch) {
        this.broadcast('kanter');
        // Et nyt fotografi faar sine opgaver til Firefly med det samme.
        if (this.kanter) {
          const hvorfor = this.kanter.hvorfor(imageId);
          if (ud.category === 'Photography' && hvorfor.length) {
            this.log(`canvas edges: ${ud.effective?.title}: ${hvorfor.join('; ')}`);
          }
          this._kanterAuto();
        }
      } else if (patch && 'title' in patch) this._kanterAuto();
      return ud;
    });
    // Ny titel: hvad der vil blive omdoebt, og selve omdoebningen.
    // Crop: formater der er slaaet fra for et vaerk.
    handle('work:formaterFra', ({ imageId }) => this.requireWorks().formaterFra(imageId));
    handle('work:saetFormatFra', ({ imageId, format, fra }) => {
      const ud = this.requireWorks().saetFormatFra(imageId, format, Boolean(fra));
      // job.json skal vaere rigtig, foer Cowork startes.
      this._kanterAuto();
      this.broadcast('kanter');
      return ud;
    });
    handle('work:omdoebPlan', ({ imageId, title }) => this.requireCatalog().omdoebPlan(imageId, title));
    handle('work:omdoeb', async ({ imageId, title }) => {
      this.undoMgr?.beforeOmdoebVaerk(imageId);
      const plan = this.requireCatalog().omdoeb(imageId, title);
      this.log(plan.dir
        ? `rename: ${plan.dir}/${plan.fra} -> ${plan.til} (${plan.filer.length} file(s))`
        : `rename: Approved/${plan.fra} -> Approved/${plan.til} (${plan.filer.length} file(s))`);
      const work = this.requireWorks().save(imageId, { title });
      await this.runSync('omdoebt');
      return this._medShop(this.requireWorks().get(imageId) || work);
    });
    handle('work:pickVideo', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Choose video',
        properties: ['openFile'],
        filters: [{ name: 'Video', extensions: ['mp4', 'm4v', 'mov', 'webm'] }],
      });
      return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
    });
    handle('shop:status', () => this.shopStatus());
    handle('shop:koe', () => this.koeTilstand());
    // Billed-id'erne paa de vaerker i shoppen, der er aendret siden de sidst
    // blev sendt: Update all changed laegger dem i koeen.
    handle('shop:aendrede', () => [...this._aendredeVaerker()]);
    handle('shop:koeTilfoej', ({ imageIds, kobl = null }) => this.koeTilfoej(imageIds, { kobl }));
    handle('shop:koeFjern', ({ id }) => this.koeFjern(id));
    handle('shop:koeRyd', () => this.koeRyd());
    // Statussen i shoppen bestemmer om vaerket staar i fase 5 eller 6, saa
    // listerne hentes igen bagefter.
    handle('shop:send', async ({ imageId, kobl = null }) => {
      this._requireFormat();
      if (this._ordPaaVej(imageId)) throw new Error('The keywords are being written. Send the work when they are done.');
      const titel = this.requireWorks().get(imageId).effective.title;
      this.log(`shop: sending ${titel}`);
      try {
        const res = await this._shopCall((shop) => shop.send(imageId, { kobl }), imageId);
        this.log(res.needsConfirm ? `shop: ${titel} waits for an answer (a product with the same name)` : `shop: ${titel} sent (product ${res.productId})`);
        this.broadcast('changed');
        return res;
      } catch (err) {
        this.log(`shop: ${titel} not sent: ${String(err?.message || err).slice(0, 200)}`);
        throw err;
      }
    });
    // Update all prints: varianter og priser paa alle printprodukter.
    handle('shop:updateAllPrints', async () => {
      this._requireFormat();
      const res = await this._shopCall((shop) => shop.opdaterAlleVarianter());
      this.broadcast('changed');
      return res;
    });
    // Update print prices in shop: kun priserne paa varianterne.
    handle('shop:updatePrintPrices', async () => {
      const res = await this._shopCall((shop) => shop.opdaterPrintpriser());
      this.log(`shop: print prices ${res.version}: ${res.aendredeVarianter} variant(s) on ${res.aendredeProdukter} of ${res.produkter} product(s) changed, ${res.rigtige} already right, ${res.ukendte} not in the price list, ${res.slaaetFra} turned off (private)`);
      for (const [navn, n] of Object.entries(res.prMateriale)) this.log(`shop:   ${navn}: ${n.aendret} changed, ${n.rigtige} already right`);
      for (const e of res.eksempler) {
        this.log(`shop:   ${e.produkt} (${e.productId}): ${e.aendringer.map((x) => `${x.variant} ${x.foer} -> ${x.efter}`).join('; ')}`);
      }
      return res;
    });
    // Turn off retired sizes: varianter i stoerrelser listen ikke har mere bliver private.
    handle('shop:turnOffRetired', async () => {
      const res = await this._shopCall((shop) => shop.slaaUdgaaedeFra());
      this.log(`shop: turned off ${res.varianter} retired variant(s) on ${res.produkter} product(s) (private), ${res.allerede} were already off`
        + (Object.keys(res.prStoerrelse).length ? `: ${Object.entries(res.prStoerrelse).map(([k, n]) => `${k} ${n}`).join(', ')}` : ''));
      return res;
    });
    // Check print variants: laeser kun. Make all prints identical retter dem.
    const logTjek = (t) => {
      this.log(`shop: print variants: ${t.ens} of ${t.produkter} product(s) match price list ${t.version}`);
      for (const r of t.afvigende) {
        this.log(`shop:   ${r.navn} (${r.productId}${r.kendt ? '' : ', not in the app'}): missing ${r.mangler.length}, extra ${r.overskud.length}, wrong ${r.forkert.length}`
          + `${r.mangler.length ? ` | missing: ${r.mangler.join('; ')}` : ''}${r.overskud.length ? ` | extra: ${r.overskud.join('; ')}` : ''}${r.forkert.length ? ` | wrong: ${r.forkert.join('; ')}` : ''}`);
      }
    };
    handle('shop:checkPrintVariants', async () => {
      const res = await this._shopCall((shop) => shop.tjekPrintvarianter());
      logTjek(res);
      return res;
    });
    handle('shop:makePrintsIdentical', async ({ productIds } = {}) => {
      this._requireFormat();
      const res = await this._shopCall((shop) => shop.goerPrintEns((productIds || []).map(Number)));
      this.log(`shop: made ${res.rettet} print product(s) identical to the price list`);
      logTjek(res.tjek);
      this.broadcast('changed');
      return res;
    });
    handle('shop:updateTexts', async () => {
      const res = await this._shopCall((shop) => shop.opdaterTekster());
      // Kun naar alt kom med; ellers bliver knappen ved med at have farve.
      if (!res.advarsler.length) {
        this.settings.data.shopTeksterSendt = tekstAftryk();
        this.settings.save();
        this.broadcast('shopStatus', this.shopStatus());
      }
      return res;
    });
    // Lowercase all tags: shoppens tags med store bogstaver bliver smaa.
    handle('shop:smaaTags', async () => {
      const res = await this._shopCall((shop) => shop.smaaTags());
      this.log(`shop: ${res.rettet} tag(s) made lowercase${res.sprunget.length ? `, skipped: ${res.sprunget.join(', ')}` : ''}`);
      return res;
    });
    handle('shop:remove', async ({ imageId }) => {
      const res = await this._shopCall((shop) => shop.fjern(imageId), imageId);
      this.log(`shop: product of image ${imageId} made a draft again`);
      this.broadcast('changed');
      return res;
    });
    handle('shop:publish', async ({ imageId }) => {
      const res = await this._shopCall((shop) => shop.publish(imageId), imageId);
      this.log(`shop: product of image ${imageId} published`);
      this.broadcast('changed');
      return res;
    });
    // Tjekker at ACPT-felterne paa produkt 20 stadig ser ud som dem vi
    // skriver, og husker resultatet.
    handle('shop:checkFormat', () => this.tjekShopFormat());
    handle('work:kontrast', ({ imageId }) => this.workKontrast(imageId));
    handle('work:farverAtRette', (valg) => this.farverAtRette(valg));
    handle('work:retFarver', ({ valg }) => this.retFarver(valg));
    handle('work:writeTexts', (payload) => this.writeWorkTexts(payload));
    // Et vaerk der aabnes i Product uden tekster (fx en master fra foer
    // teksterne blev skrevet af sig selv) faar det samme som et nyt vaerk.
    // Kun med en Claude-noegle, saa skabelonen ikke saettes om ved hvert kig.
    handle('work:auto', ({ imageId }) => {
      if (!this.settings.data.claudeKey) return { started: false };
      const work = this.requireWorks().get(imageId);
      if (!work.eligible || work.description || work.altText) return { started: false };
      this._nytVaerk(imageId);
      return { started: true };
    });
    handle('work:setCrop', ({ imageId, versionId, format }) =>
      this.requireWorks().setCrop(imageId, versionId, format ?? null));

    // Forhaandsvisninger der ikke kunne laves, og en knap der proever dem igen.
    handle('thumbs:status', () => ({ failed: this.thumbs ? this.thumbs.failed.size : 0 }));
    handle('thumbs:retry', () => {
      if (!this.thumbs) return { antal: 0 };
      const antal = this.thumbs.retryFailed();
      this.log(`retry failed previews: ${antal}`);
      // Et nyt tal i adressen faar fliserne til at spoerge igen.
      this.broadcast('thumbs', { failed: 0, retry: Date.now() });
      return { antal };
    });

    handle('search:status', () => ({
      ai: this.ai.status,
      index: this.indexer ? this.indexer.progress : null,
    }));
    handle('app:counts', () => this.requireCatalog().counts());
  }
}
