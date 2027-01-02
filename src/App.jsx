import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, onEvent, harBro, setThumbRetry, thumbUrl } from './api';
import Welcome from './components/Welcome';
import Toolbar from './components/Toolbar';
import Sidebar from './components/Sidebar';
import Grid from './components/Grid';
import Inspector, { SletCropDialog } from './components/Inspector';
import StatusBar, { MIN_KOLONNER, MAX_KOLONNER } from './components/StatusBar';
import Filmstrip from './components/Filmstrip';
import EditStrip from './components/EditStrip';
import KasserDialog from './components/KasserDialog';
import MasterDialog from './components/MasterDialog';
import ProduktVisning from './components/SkulpturVisning';
import SletEditDialog from './components/SletEditDialog';
import CropStrip from './components/CropStrip';
import PrintList from './components/PrintList';
import { CanvasFane, CanvasKantPanel, useKanter } from './components/CanvasKanter';
import { FORMAT_ORDEN, kantNoegle, lavPrintGrupper, printLinjer } from './printGrupper';
import { START as FOLD_START, linjeEfterLuk, naesteFold, vaerkTilstand } from './printFold';
import { usePrintMaal } from './usePrintMaal';
import { AABN_CANVAS } from './canvasFane';
import SortBjaelke from './components/SortBjaelke';
import { PreviewOverlay, NameModal } from './components/Overlay';
import { FASEFARVE, CANVAS_FARVE, faneForGenvej } from './faser';
import { formatBytes, erEditFil } from './util';

// Hvor laenge en besked staar i bundlinjen.
const BESKED_MS = 30_000;

// Fasen huskes, saa appen aabner hvor man slap.
const gemtFase = () => {
  const n = Number(localStorage.getItem('fase'));
  return n >= 1 && n <= 6 ? n : 1;
};
const defaultFilter = {
  folder: null, search: '', visKasserede: false, kunKasserede: false,
  kunKandidater: false, kunAendrede: false, serieId: null, keyword: null, sort: 'navn', fase: 1,
};
const startFilter = () => ({ ...defaultFilter, fase: gemtFase() });

// Crop: stakkene der er lukket (vaerkernes image_id), husket mellem
// sessionerne. Uden adgang til localStorage er alle aabne.
const LUKKEDE_STAKKE = 'cropLukkedeStakke';
function hentLukkede() {
  try {
    return new Set(JSON.parse(localStorage.getItem(LUKKEDE_STAKKE) || '[]'));
  } catch {
    return new Set();
  }
}
function gemLukkede(saet) {
  try {
    localStorage.setItem(LUKKEDE_STAKKE, JSON.stringify([...saet]));
  } catch {
    // ignoreres; stakken er bare aaben naeste gang
  }
}

// Print: vaerkerne der er klappet sammen, med de linjer der manglede da.
const PRINT_LUKKEDE = 'printLukkede';
function hentPrintLukkede() {
  try {
    return new Map(JSON.parse(localStorage.getItem(PRINT_LUKKEDE) || '[]'));
  } catch {
    return new Map();
  }
}

export default function App() {
  const [library, setLibrary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [filter, setFilter] = useState(startFilter);
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState(null);
  const [faseTal, setFaseTal] = useState(null);
  const [editVaerker, setEditVaerker] = useState(null);
  const [aendrede, setAendrede] = useState(0); // vaerker i shoppen, aendret siden sidst
  const [searchInfo, setSearchInfo] = useState(null);
  const [tree, setTree] = useState(null);
  const [series, setSeries] = useState([]);
  const [editors, setEditors] = useState([]);
  const [statusNavne, setStatusNavne] = useState([]);
  const [topKeywords, setTopKeywords] = useState([]);
  const [aiStatus, setAiStatus] = useState(null);
  const [indexProgress, setIndexProgress] = useState(null);
  const [selected, setSelected] = useState([]); // version_id'er der er markeret
  // Det aktive billede inde i markeringen: det man staar paa, og det
  // inspektoeren viser. Foer var det bare sidste element i selected, og
  // saa skulle listen vendes for at flytte fokus, hvilket ikke kunne
  // baere at pilene skal kunne gaa rundt inde i en markering.
  const [active, setActive] = useState(null);
  // Sort er der, hvor billederne bedoemmes: der er den store visning
  // standard. Mellemrum og Escape skifter stadig til gitteret.
  const [showPreview, setShowPreview] = useState(() => gemtFase() === 1);
  const [modal, setModal] = useState(null);
  const actRef = useRef(null);
  // Kassér et vaerk: planen, mens dialogen staar fremme.
  const [kasser, setKasser] = useState(null);
  // Master: dialogen der spoerger, om titlen er i orden.
  const [masterSpoerg, setMasterSpoerg] = useState(null);
  // Crop: minus paa en beskaering i filmstriben, mens dialogen staar fremme.
  const [stripSlet, setStripSlet] = useState(null);
  // Edit: én edit-fil i papirkurven, mens dialogen staar fremme.
  const [editSlet, setEditSlet] = useState(null);
  const [fejl, setFejl] = useState(null);
  const [appInfo, setAppInfo] = useState(null);
  const [drev, setDrev] = useState(null); // {missing, root} naar drevet skifter tilstand
  const [skanner, setSkanner] = useState(false);
  const [thumbStatus, setThumbStatus] = useState({ failed: 0 }); // forhaandsvisninger der fejlede
  const [thumbRev, setThumbRev] = useState(0);
  const [shop, setShop] = useState(null); // shop-noegler og om formatet er tjekket
  const [textStatus, setTextStatus] = useState(null); // vaerk-tekster: koerer, seneste pris
  // Taeller op hver gang tekster er skrevet, ogsaa i baggrunden, saa
  // vaerk-panelet henter dem.
  const [tekstRev, setTekstRev] = useState(0);
  const [kwStatus, setKwStatus] = useState(null); // cloud-noegleord: noegle, model, koe
  // Taeller op ved hver katalog-aendring. Inspektoeren henter noegleord om
  // paa den, saa ord der bliver skrevet mens man kigger paa billedet, ogsaa
  // dukker op med det samme.
  const [dataRev, setDataRev] = useState(0);
  // Antal billeder i bredden. Gemmes lokalt, saa den staar hvor man
  // efterlod den naeste gang appen aabnes.
  const [kolonner, setKolonner] = useState(() => {
    const gemt = Number(localStorage.getItem('kolonner'));
    return gemt >= MIN_KOLONNER && gemt <= MAX_KOLONNER ? gemt : 5;
  });

  const filterRef = useRef(filter);
  filterRef.current = filter;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const activeRef = useRef(active);
  activeRef.current = active;
  const columnsRef = useRef(4);
  const modalOpenRef = useRef(false);
  // Fanen Canvas er ikke en fase: den staar oven paa fasen, som bliver
  // staaende bagved, og husker sig selv til naeste gang appen aabnes.
  // kantStart er den beskaering et link ("Open in Canvas") aabnede.
  const kantTasterRef = useRef(null);
  // Print: canvas-linjen pilene eller et klik har valgt under beskaeringerne
  // ({ imageId, format }), og linjerne i deres raekkefoelge.
  const [printKant, setPrintKant] = useState(null);
  const printKantRef = useRef(null);
  printKantRef.current = printKant;
  const printLinjerRef = useRef([]);
  // Vaerkerne der er klappet sammen, og beskaeringerne der kan ses.
  const [printLukkede, setPrintLukkede] = useState(hentPrintLukkede);
  const printLukkedeRef = useRef(printLukkede);
  printLukkedeRef.current = printLukkede;
  const printFoldRef = useRef(FOLD_START);
  const printRowsRef = useRef([]);
  const [canvasFane, setCanvasFane] = useState(() => {
    try { return localStorage.getItem('fane') === 'canvas'; } catch { return false; }
  });
  const [kantStart, setKantStart] = useState(null);
  const canvasFaneRef = useRef(canvasFane);
  canvasFaneRef.current = canvasFane;
  useEffect(() => {
    try { localStorage.setItem('fane', canvasFane ? 'canvas' : ''); } catch { /* kun en bekvemmelighed */ }
  }, [canvasFane]);
  useEffect(() => {
    const aabn = (e) => {
      if (e.detail) setKantStart({ imageId: e.detail.imageId, format: e.detail.format, n: Date.now() });
      setShowPreview(false);
      setCanvasFane(true);
    };
    window.addEventListener(AABN_CANVAS, aabn);
    return () => window.removeEventListener(AABN_CANVAS, aabn);
  }, []);
  modalOpenRef.current = Boolean(modal) || Boolean(masterSpoerg);
  const showPreviewRef = useRef(false);
  showPreviewRef.current = showPreview;
  // Udgangspunktet for en omraade-markering. Den ligger her og ikke i
  // grid'et, saa Skift+klik og Skift+piletast regner fra det samme sted.
  const ankerRef = useRef(0);
  // Et billede der skal vaelges naar listen er hentet igen, fx efter et klik
  // i filmstrimlen paa et billede fra en anden mappe end den man star i.
  const ventendeValgRef = useRef(null);

  // Beskeden i bundlinjen. Én timer: en ny besked fjerner den gamles timer,
  // saa en aeldre besked aldrig visker en nyere ud efter et oejeblik.
  // ms = 0 bliver staaende til naeste besked. Alle andre staar i 30
  // sekunder, saa der er tid til at laese dem; et klik fjerner dem foer.
  const beskedTimer = useRef(null);
  const visBesked = useCallback((tekst, ms = BESKED_MS) => {
    if (ms) ms = BESKED_MS;
    clearTimeout(beskedTimer.current);
    beskedTimer.current = null;
    setFejl(tekst);
    if (tekst != null && ms) beskedTimer.current = setTimeout(() => setFejl(null), ms);
  }, []);
  // Electron saetter "Error invoking remote method 'x': Error: " foran en
  // fejl fra hovedprocessen; det er ikke til Stef.
  const visFejl = useCallback((err) => visBesked(
    String(err?.message || err).replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '')
  ), [visBesked]);
  const fjernBesked = useCallback(() => visBesked(null, 0), [visBesked]);

  // Crop: alle raekker (master og beskaeringer) og de lukkede stakke. En
  // lukket stak viser kun masteren, saa pilene springer beskaeringerne over.
  const raaCropRef = useRef([]);
  const lukkedeRef = useRef(hentLukkede());
  const [lukkede, setLukkede] = useState(lukkedeRef.current);
  const visCrop = (alle, luk) => alle.filter((r) => !r.crop || !luk.has(r.image_id));
  // Aabner eller lukker et vaerks stak. Lukkes den, mens en af dens
  // beskaeringer er valgt, gaar valget til masteren.
  const skiftStak = (imageId) => {
    const ny = new Set(lukkedeRef.current);
    const lukker = !ny.has(imageId);
    if (lukker) ny.add(imageId); else ny.delete(imageId);
    lukkedeRef.current = ny;
    setLukkede(ny);
    gemLukkede(ny);
    const vis = visCrop(raaCropRef.current, ny);
    setRows(vis);
    const aktiv = raaCropRef.current.find((r) => r.version_id === activeRef.current);
    if (lukker && aktiv?.crop && aktiv.image_id === imageId) {
      const master = vis.find((r) => r.image_id === imageId && !r.crop);
      if (master) {
        setSelected([master.version_id]);
        setActive(master.version_id);
      }
    } else {
      const synlige = new Set(vis.map((r) => r.version_id));
      setSelected((sel) => sel.filter((id) => synlige.has(id)));
    }
  };
  const skiftStakRef = useRef(skiftStak);
  skiftStakRef.current = skiftStak;

  // Hver liste der hentes, faar et nummer. Et svar der ikke er det nyeste
  // (fx Edits liste, der naar frem efter et skift til Crop), smides vaek.
  const listeNr = useRef(0);
  const refreshEn = useCallback(async () => {
    const nr = ++listeNr.current;
    const fase = filterRef.current.fase;
    try {
      const res = await invoke('img:list', filterRef.current);
      if (nr !== listeNr.current || fase !== filterRef.current.fase) return;
      // Husk det fokuserede indeks fra den gamle liste: forsvinder hele
      // markeringen (fx efter kassering), markeres billedet paa samme
      // plads i den nye liste, altsaa det naeste foto.
      const gamleRows = rowsRef.current;
      const gammeltIdx = gamleRows.findIndex((r) => r.version_id === activeRef.current);
      // I Print staar forstoerrelserne paa beskaeringens linje, ikke for sig.
      // Vaerkerne staar samlet, saa Skift+klik og Skift+pil foelger listen.
      if (filterRef.current.fase === 4) {
        const f = filterRef.current;
        res.rows = lavPrintGrupper(res.rows.filter((r) => !r.giga), [], { sort: f.sort, soeger: Boolean(f.search?.trim()) })
          .flatMap((g) => g.rows);
      }
      // I Crop er hver master en stak med sine beskaeringer lige efter sig,
      // i formaternes raekkefoelge. Masteren viser formaterne, roede hvis
      // beskaeringen er aeldre end den.
      if (filterRef.current.fase === 3) {
        const ORDEN = FORMAT_ORDEN;
        const grupper = new Map();
        // Crop viser kun filer fra vaerkernes Masters.
        res.rows = res.rows.filter((r) => /^Approved\/[^/]+\/Masters\//.test(r.rel_path));
        for (const r of res.rows) {
          const g = grupper.get(r.image_id) || { master: null, crops: [] };
          if (r.crop) g.crops.push(r);
          else if (!g.master) g.master = r;
          grupper.set(r.image_id, g);
        }
        const ud = [];
        for (const g of grupper.values()) {
          g.crops.sort((x, y) => ORDEN.indexOf(x.crop) - ORDEN.indexOf(y.crop));
          if (g.master) {
            ud.push({
              ...g.master,
              crops: {
                antal: g.crops.length,
                foraeldet: g.crops.some((c) => c.foraeldet),
                formater: g.crops.map((c) => ({ format: c.crop, foraeldet: Boolean(c.foraeldet) })),
              },
            });
          }
          ud.push(...g.crops);
        }
        raaCropRef.current = ud;
        res.rows = visCrop(ud, lukkedeRef.current);
      }
      setRows(res.rows);
      setCounts(res.counts);
      setFaseTal(res.faseTal || null);
      setEditVaerker(res.editVaerker || null);
      setAendrede(res.aendrede || 0);
      setSearchInfo(res.searchInfo);
      const valid = new Set(res.rows.map((r) => r.version_id));
      const beholdt = selectedRef.current.filter((id) => valid.has(id));
      const kanSes = (r) => filterRef.current.fase !== 4 || !printLukkedeRef.current.has(r.image_id);
      let nyValg = beholdt;
      let nyAktiv = valid.has(activeRef.current) ? activeRef.current : null;
      if (!beholdt.length && gammeltIdx >= 0 && res.rows.length) {
        // I Print vaelges kun en linje, der kan ses: ellers ville et vaerk,
        // der er klappet sammen, aabne sig.
        const idx = Math.min(gammeltIdx, res.rows.length - 1);
        const r = [...res.rows.slice(idx), ...res.rows.slice(0, idx).reverse()].find(kanSes);
        nyValg = r ? [r.version_id] : [];
        nyAktiv = r ? r.version_id : null;
      } else if (!nyAktiv && beholdt.length) {
        // Det aktive billede forsvandt, men resten af markeringen staar.
        nyAktiv = beholdt[0];
      }
      // Er intet markeret, markeres det foerste billede, saa der altid er
      // noget i kolonnen til hoejre.
      // En aktiv canvas-kant i Print er ogsaa en markering.
      const kantAktiv = filterRef.current.fase === 4 && printKantRef.current;
      const foerste = res.rows.find(kanSes);
      if (!nyValg.length && !nyAktiv && foerste && !kantAktiv) {
        nyValg = [foerste.version_id];
        nyAktiv = nyValg[0];
        ankerRef.current = 0;
      }
      const venter = ventendeValgRef.current;
      // Er billedet heller ikke i hele fase 1 (fx et kasseret billede, mens
      // de kasserede er skjult), opgives det, saa det ikke dukker op senere.
      if (venter && !valid.has(venter) && !filterRef.current.folder) ventendeValgRef.current = null;
      if (venter && valid.has(venter)) {
        ventendeValgRef.current = null;
        nyValg = [venter];
        nyAktiv = venter;
        ankerRef.current = res.rows.findIndex((r) => r.version_id === venter);
      }
      setSelected(nyValg);
      setActive(nyAktiv);
    } catch (err) {
      if (nr === listeNr.current) visFejl(err);
    }
  }, [visFejl]);

  // Meldinger kommer i byger: en rettelse, en genskanning og
  // noeglesordskoeren kan melde 'changed' i traek. Hver hentning er alle
  // billederne, saa en hentning der allerede koerer faar kun ét ekstra
  // gennemløb til sidst i stedet for ét pr. besked.
  const refreshKoerer = useRef(false);
  const refreshIgen = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshKoerer.current) {
      refreshIgen.current = true;
      return;
    }
    refreshKoerer.current = true;
    try {
      do {
        refreshIgen.current = false;
        await refreshEn();
      } while (refreshIgen.current);
    } finally {
      refreshKoerer.current = false;
    }
  }, [refreshEn]);

  // Hver del af sidepanelet hentes for sig. Med et samlet Promise.all
  // ville ét fejlende kald tage mappetraeet, serierne og noegleordene med
  // sig og efterlade panelet halvtomt uden at sige hvorfor.
  const refreshMeta = useCallback(async () => {
    const dele = [
      ['fold:tree', setTree],
      ['ser:list', setSeries],
      ['kw:top', setTopKeywords],
      ['kw:status', setKwStatus],
    ];
    const svar = await Promise.allSettled(dele.map(([kanal]) => invoke(kanal)));
    let foersteFejl = null;
    svar.forEach((r, i) => {
      if (r.status === 'fulfilled') dele[i][1](r.value);
      else if (!foersteFejl) foersteFejl = r.reason;
    });
    if (foersteFejl) visFejl(foersteFejl);
  }, [visFejl]);

  // Det der ikke aendrer sig af at kataloget aendrer sig: installerede
  // editors (laeser /Applications) og shop-noegler. Hentes kun naar et
  // bibliotek aabnes, ikke ved hver aendring.
  const refreshFast = useCallback(async () => {
    invoke('ed:list').then(setEditors).catch(() => {});
    invoke('ed:statusNames').then(setStatusNavne).catch(() => {});
    invoke('shop:status').then(setShop).catch(() => {});
    invoke('thumbs:status').then(setThumbStatus).catch(() => {});
  }, []);

  // Sidepanelets tal er tungere at regne end selve listen. Den foerste
  // besked henter med det samme, saa mappetallene staar rigtigt med det
  // samme; kommer der flere mens det koerer, faar de ét ekstra gennemloeb til
  // sidst i stedet for ét hver.
  const metaKoerer = useRef(false);
  const metaIgen = useRef(false);
  const refreshMetaSnart = useCallback(async () => {
    if (metaKoerer.current) {
      metaIgen.current = true;
      return;
    }
    metaKoerer.current = true;
    try {
      do {
        metaIgen.current = false;
        await refreshMeta();
      } while (metaIgen.current);
    } finally {
      metaKoerer.current = false;
    }
  }, [refreshMeta]);

  // Ved opstart: genaabn seneste bibliotek hvis muligt.
  useEffect(() => {
    if (!harBro) return;
    invoke('app:info').then(setAppInfo).catch(() => {});
    (async () => {
      const cur = await invoke('lib:current');
      const rec = await invoke('lib:recent');
      setRecent(rec || []);
      if (cur) setLibrary(cur);
      else if (rec && rec.length) {
        try {
          setLibrary(await invoke('lib:open', { root: rec[0] }));
        } catch {
          // mappen findes maaske ikke laengere; vis velkomstskaermen
        }
      }
    })();
  }, []);

  useEffect(() => onEvent((evt) => {
    if (evt.type === 'changed') {
      refresh();
      refreshMetaSnart();
      setDataRev((n) => n + 1);
    } else if (evt.type === 'thumbs') {
      setThumbStatus((s) => ({ ...s, failed: evt.failed }));
      if (evt.retry) {
        setThumbRetry(evt.retry);
        setThumbRev(evt.retry);
      }
    } else if (evt.type === 'genvej') {
      // Edit-menuen: Scan again, Clean up og Switch library.
      if (evt.cmd === 'rescan') { actRef.current?.rescan(); return; }
      if (evt.cmd === 'cleanup') { actRef.current?.cleanup(); return; }
      if (evt.cmd === 'switch-library') { actRef.current?.chooseLibrary(); return; }
      if (evt.cmd === 'hf-token') {
        // Hjaelp-menuen: indtast/ret Hugging Face-token.
        invoke('app:info').then((info) => {
          setAppInfo(info);
          setModal({
            title: 'Hugging Face token',
            value: info?.hfToken || '',
            placeholder: 'hf_...',
            onSubmit: (token) => invoke('app:setHfToken', { token }).catch(visFejl),
          });
        }).catch(visFejl);
        return;
      }
      if (evt.cmd === 'retry-previews') {
        invoke('thumbs:retry')
          .then((r) => visFejl(r.antal ? `Retrying ${r.antal} failed preview${r.antal === 1 ? '' : 's'}` : 'No failed previews to retry'))
          .catch(visFejl);
        return;
      }
      // Noeglerne vises aldrig igen efter de er gemt: de ligger i
      // indstillingerne, ikke i UI'et. Feltet starter derfor tomt, men
      // siger om der er en noegle, og OK paa et tomt felt beholder den.
      if (evt.cmd === 'woo-key' || evt.cmd === 'wp-key') {
        const woo = evt.cmd === 'woo-key';
        invoke('shop:status').then((st) => {
          const gemt = woo ? st.harWoo : st.harWp;
          setModal({
            title: woo ? 'WooCommerce key' : 'WordPress application password',
            value: '',
            placeholder: gemt
              ? 'Saved. Type a new one to replace it'
              : (woo ? 'ck_…  cs_…' : 'username:application password'),
            onSubmit: (key) => {
              if (!key.trim() && gemt) return undefined;
              return invoke(woo ? 'app:setWooKey' : 'app:setWpKey', { key })
                .then(() => invoke('shop:status').then(setShop))
                .catch(visFejl);
            },
          });
        }).catch(visFejl);
        return;
      }
      if (evt.cmd === 'claude-key') {
        invoke('kw:status').then((st) => {
          const gemt = Boolean(st?.harKey);
          setModal({
            title: 'Claude API key',
            value: '',
            placeholder: gemt ? 'Saved. Type a new one to replace it' : 'sk-ant-...',
            onSubmit: (key) => {
              if (!key.trim() && gemt) return undefined;
              return invoke('app:setClaudeKey', { key })
                .then(() => invoke('kw:status').then(setKwStatus))
                .catch(visFejl);
            },
          });
        }).catch(visFejl);
        return;
      }
      // Cmd+Z / Skift+Cmd+Z fra menuen: tekstfelter faar tekst-fortryd,
      // ellers fortrydes seneste katalog-handling.
      const el = document.activeElement;
      const iTekstfelt = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (iTekstfelt) {
        document.execCommand(evt.cmd === 'redo' ? 'redo' : 'undo');
      } else {
        invoke(evt.cmd === 'redo' ? 'app:redo' : 'app:undo')
          .then((navn) => visBesked(navn ? `${evt.cmd === 'redo' ? 'Redone' : 'Undone'}: ${navn}` : 'Nothing to undo', 3000))
          .catch(visFejl);
      }
    } else if (evt.type === 'index') {
      setIndexProgress(evt.progress);
      if (evt.progress?.phase === 'faerdig') refreshMeta();
    } else if (evt.type === 'ai') {
      setAiStatus(evt.status);
    } else if (evt.type === 'kw') {
      setKwStatus((s) => (s ? { ...s, progress: evt.progress, koerer: evt.progress.phase === 'koerer' } : s));
      if (evt.progress?.phase === 'fejl' && evt.progress.fejl) visFejl(evt.progress.fejl);
      if (['faerdig', 'fejl', 'stoppet'].includes(evt.progress?.phase)) invoke('kw:status').then(setKwStatus).catch(() => {});
    } else if (evt.type === 'wt') {
      setTextStatus((s) => ({ koerer: evt.phase === 'koerer', cost: evt.cost ?? s?.cost ?? null }));
      if (evt.phase === 'faerdig') setTekstRev((n) => n + 1);
    } else if (evt.type === 'drev') {
      setDrev({ missing: evt.missing, root: evt.root });
    } else if (evt.type === 'shopStatus') {
      // Formattjekket koerer af sig selv; resultatet kommer her.
      const { type: _type, ...status } = evt;
      setShop(status);
    } else if (evt.type === 'besked') {
      visBesked(evt.tekst, 6000);
    } else if (evt.type === 'library') {
      setLibrary({ root: evt.root });
    }
  }), [refresh, refreshMeta, refreshMetaSnart, visFejl]);

  // Et nyt bibliotek henter alt. Et nyt filter henter kun listen: sidepanelet
  // haenger ikke paa filteret.
  useEffect(() => {
    if (!library) return;
    refreshMeta();
    refreshFast();
    invoke('search:status').then((s) => {
      setAiStatus(s.ai);
      setIndexProgress(s.index);
    }).catch(() => {});
  }, [library, refreshMeta, refreshFast]);

  useEffect(() => {
    if (!library) return;
    refresh();
  }, [library, filter, refresh]);

  const focusedRow = rows.find((r) => r.version_id === active) || null;
  // En beskaering valgt i Print slipper canvas-linjen, og et faseskift ogsaa.
  useEffect(() => { if (active != null) setPrintKant(null); }, [active]);
  useEffect(() => { setPrintKant(null); }, [filter.fase]);
  // Print: vaerkerne samlet, og linjerne i den viste raekkefoelge til pilene.
  const kanter = useKanter(filter.fase === 4);
  const printGrupper = useMemo(
    () => (filter.fase === 4
      ? lavPrintGrupper(rows, kanter?.liste, { sort: filter.sort, soeger: Boolean(filter.search?.trim()), aktivKant: printKant })
      : []),
    [filter.fase, filter.sort, filter.search, rows, kanter, printKant]
  );
  const printTilstand = usePrintMaal(rows, dataRev, filter.fase === 4);
  const printAabne = useMemo(() => printGrupper.filter((g) => !printLukkede.has(g.imageId)), [printGrupper, printLukkede]);
  const printRows = useMemo(() => printAabne.flatMap((g) => g.rows), [printAabne]);
  printLinjerRef.current = printLinjer(printAabne);
  printRowsRef.current = printRows;
  const printVaerker = useMemo(
    () => printGrupper.map((g) => vaerkTilstand(g, (r) => printTilstand(r).status)),
    [printGrupper, printTilstand]
  );
  // Vaerkerne markeringen er i: de klappes aldrig sammen af sig selv.
  const printAktive = useMemo(() => {
    if (filter.fase !== 4) return new Set();
    const valgte = new Set([...selected, active]);
    const ud = new Set(rows.filter((r) => valgte.has(r.version_id)).map((r) => r.image_id));
    if (active == null && printKant) ud.add(printKant.imageId);
    return ud;
  }, [filter.fase, rows, selected, active, printKant]);
  // Et faerdigt vaerk klapper sammen, naar markeringen gaar fra det, og
  // aabner igen, naar der kommer en linje, der skal laves.
  useEffect(() => {
    if (filter.fase !== 4) {
      printFoldRef.current = FOLD_START;
      return;
    }
    const ny = naesteFold({ ...printFoldRef.current, lukkede: printLukkede }, printVaerker, printAktive);
    printFoldRef.current = ny;
    if (ny.lukkede !== printLukkede) setPrintLukkede(ny.lukkede);
  }, [filter.fase, printVaerker, printAktive, printLukkede]);
  useEffect(() => {
    try { localStorage.setItem(PRINT_LUKKEDE, JSON.stringify([...printLukkede])); } catch { /* aabne naeste gang */ }
    // Skift+klik og Skift+pil regner fra den aktive linje, som den staar nu.
    if (filterRef.current.fase === 4) ankerRef.current = Math.max(0, printRowsRef.current.findIndex((r) => r.version_id === activeRef.current));
  }, [printLukkede]);
  const vaelgPrintLinje = (linje) => {
    setPrintKant(linje?.kant ? { imageId: linje.kant.imageId, format: linje.kant.format } : null);
    setSelected(linje?.row ? [linje.row.version_id] : []);
    setActive(linje?.row ? linje.row.version_id : null);
  };
  // Luk vaerker i haanden. Er markeringen i et af dem, gaar den til den
  // naeste linje, der kan ses.
  const lukPrint = (ids) => {
    const saet = new Set(ids);
    if (!saet.size) return;
    const aktivId = active == null ? printKant?.imageId : focusedRow?.image_id;
    if (saet.has(aktivId)) {
      const linje = linjeEfterLuk(printGrupper, printLukkede, saet, aktivId);
      vaelgPrintLinje(linje);
    } else {
      const skjult = new Set(rows.filter((r) => saet.has(r.image_id)).map((r) => r.version_id));
      setSelected((sel) => sel.filter((id) => !skjult.has(id)));
    }
    setPrintLukkede((l) => {
      const ny = new Map(l);
      for (const v of printVaerker) if (saet.has(v.id)) ny.set(v.id, v.mangler);
      return ny;
    });
  };
  const skiftPrint = (id) => {
    if (!printLukkede.has(id)) { lukPrint([id]); return; }
    setPrintLukkede((l) => { const ny = new Map(l); ny.delete(id); return ny; });
  };
  // Product og Shop har deres eget layout: vaerkerne smalt til venstre,
  // formularen bred i midten og shoppen til hoejre.
  const produktLayout = filter.fase === 5 || filter.fase === 6;
  const [shopNode, setShopNode] = useState(null);
  // Crop: vaerkerne smalt til venstre og beskaeringen i midten.
  const cropLayout = filter.fase === 3;
  const [cropNode, setCropNode] = useState(null);
  // Filmstriben i Crop og listen i Print er én raekke eller kolonne: op og
  // ned flytter ogsaa ét. Grid'et saetter selv tallet, naar det vises igen.
  useEffect(() => {
    if (cropLayout || filter.fase === 4) columnsRef.current = 1;
  }, [cropLayout, filter.fase]);

  // Slaar det aktive billede op via refs, saa tastaturgenvejene
  // (registreret en gang) altid ser den aktuelle tilstand.
  const getFocused = () => rowsRef.current.find((r) => r.version_id === activeRef.current) || null;

  // ---------- Handlinger ----------

  const act = {
    chooseLibrary: async () => {
      try {
        const res = await invoke('lib:choose');
        if (res) {
          setLibrary(res);
          setFilter(startFilter());
          setSelected([]);
        }
      } catch (err) { visFejl(err); }
    },
    openLibrary: async (root) => {
      try {
        setLibrary(await invoke('lib:open', { root }));
        setFilter(startFilter());
        setSelected([]);
      } catch (err) { visFejl(err); }
    },
    // Bedoemmelse og arbejdstrin gaelder kun det aktive billede, ogsaa
    // naar der er flere markeret. De to er en vurdering af ét billede,
    // truffet mens man kigger paa det. Ramte de hele markeringen, kunne
    // man ikke gaa en markering igennem og bedoemme billederne hver for
    // sig, og et enkelt tastetryk kunne aendre tyve billeder man ikke
    // havde set paa. Serie, mappeflytning og noegleordsoprydning gaelder
    // stadig hele markeringen: de er netop bunkearbejde.
    setRating: (rating) => {
      const f = getFocused();
      if (f) invoke('img:setRating', { versionIds: [f.version_id], rating }).catch(visFejl);
    },
    // Status under Edits: navnet paa det program billedet er redigeret i.
    // Kun for godkendte billeder, og kun navne appen kender.
    setEditor: (editor) => {
      const f = getFocused();
      if (!f) return;
      // Gaelder alle markerede godkendte billeder, ellers det aktive.
      const valgte = new Set(selectedRef.current);
      const rows = valgte.size > 1
        ? rowsRef.current.filter((r) => valgte.has(r.version_id) && r.rating === 'godkendt')
        : (f.rating === 'godkendt' ? [f] : []);
      if (!rows.length) return;
      invoke('img:setEditor', { versionIds: rows.map((r) => r.version_id), editor }).catch(visFejl);
    },
    rotate: (delta) => {
      const f = getFocused();
      if (f) invoke('img:rotate', { fileIds: [f.file_id], delta }).catch(visFejl);
    },
    // Skift fase. Mappe, serie, noegleord og visning hoerer til den fase
    // man kom fra, saa de nulstilles; soegning og sortering bliver.
    setFase: (fase) => {
      localStorage.setItem('fase', String(fase));
      setCanvasFane(false);
      setShowPreview(fase === 1);
      // En fases liste maa aldrig tegnes i en anden fases udseende (Edits
      // liste i Crops filmstrimmel efterlod "spoegelsesbilleder"), saa den
      // toemmes, til den nye fases liste er hentet.
      if (filterRef.current.fase !== fase) setRows([]);
      setFilter((f) => (f.fase === fase ? f : {
        ...f, fase, folder: null, serieId: null, keyword: null,
        kunKandidater: false, kunKasserede: false, visKasserede: false, kunAendrede: false,
      }));
    },
    // Fase 2: en kopi i vaerkets Edits med programmets endelse, aabnet i programmet.
    // Fase 4: alle de markerede beskaeringer til Gigapixel paa én gang.
    // -giga-filerne blandt dem er allerede forstoerrelser og sendes ikke.
    sendToEditor: async (program) => {
      const f = getFocused();
      if (!f) return;
      // Én fil ad gangen: Gigapixel er besvaerlig med flere.
      const ids = [f.version_id];
      try {
        const res = await invoke('edit:send', { versionIds: ids, program });
        visBesked(!res.kopi
          ? `Opened ${res.rel.split('/').pop()} in ${program}. Export your result to the work's Edits folder.`
          : res.antal > 1
            ? `Copied ${res.antal} crops to Edits and opened them in ${program}`
            : `Copied to ${res.rel} and opened in ${program}`, res.kopi ? 5000 : 7000);
      } catch (err) { visFejl(err); }
    },
    // Det sidste i fase 2: den markerede fil bliver vaerkets master, og
    // vaerket gaar videre til fase 3.
    // Foerst spoerges der, om titlen er i orden (MasterDialog).
    makeMaster: () => {
      const f = getFocused();
      if (!f) return;
      setMasterSpoerg({ versionId: f.version_id, imageId: f.image_id });
    },
    // Fase 4: en printfil til Prodigi for hver markeret -giga-fil, ellers den aktive.
    makePrintFiles: async () => {
      const f = getFocused();
      if (!f) return;
      const valgte = selectedRef.current.length > 1 ? selectedRef.current : [f.version_id];
      visBesked(`Making ${valgte.length} print file${valgte.length === 1 ? '' : 's'} …`, 0);
      try {
        const res = await invoke('print:make', { versionIds: valgte });
        const bytes = res.reduce((sum, r) => sum + r.bytes, 0);
        // Det skal ikke kunne overses, hvis en printfil ikke er lavet af en
        // forstoerrelse.
        const ikke = res.filter((r) => !r.forstoerret);
        const advarsel = ikke.length
          ? ` Not larger than the crop, so not enlarged yet: ${ikke.map((r) => r.rel.split('/').pop()).join(', ')}.`
          : '';
        visBesked((res.length === 1
          ? `Print file saved as ${res[0].rel} (${res[0].bredde} × ${res[0].hoejde} px, ${formatBytes(bytes)})`
          : `${res.length} print files saved in Print files (${formatBytes(bytes)} in all)`) + advarsel, ikke.length ? 10000 : 7000);
      } catch (err) { visFejl(err); }
    },
    // Edit, Crop og Product: kassér hele vaerket, ogsaa et med en master. En dialog viser
    // foerst, hvad der sker: originalen til Discarded, resten af vaerkmappen
    // i papirkurven, og produktet ud af shoppen.
    discardWork: async () => {
      const f = getFocused();
      if (!f) return;
      try {
        const plan = await invoke('work:discardPlan', { versionId: f.version_id });
        setKasser({ plan, versionId: f.version_id });
      } catch (err) { visFejl(err); }
    },
    // Én edit-fil i papirkurven (efter dialogen), ikke hele vaerket.
    sletEdit: () => {
      const f = getFocused();
      if (!f || !erEditFil(f.rel_path)) return;
      setEditSlet({ versionId: f.version_id, rel: f.rel_path });
    },
    editIn: async (appPath, versionId = getFocused()?.version_id) => {
      if (!versionId) return;
      try {
        await invoke('ed:open', { versionId, appPath });
      } catch (err) { visFejl(err); }
    },
    editInOther: async () => {
      try {
        const appPath = await invoke('ed:pick');
        const f = getFocused();
        if (appPath && f) {
          await invoke('ed:open', { versionId: f.version_id, appPath });
          setEditors(await invoke('ed:list'));
        }
      } catch (err) { visFejl(err); }
    },
    reveal: () => {
      const f = getFocused();
      if (f) invoke('img:reveal', { versionId: f.version_id }).catch(visFejl);
    },
    deleteVersion: (versionId) => {
      const ok = window.confirm('Delete the virtual copy? Any physical copy goes to the Trash.');
      if (ok) invoke('img:deleteVersion', { versionId }).catch(visFejl);
    },
    renameVersion: (versionId, currentName) => {
      setModal({
        title: 'Rename version',
        value: currentName,
        onSubmit: (name) => invoke('img:renameVersion', { versionId, name }).catch(visFejl),
      });
    },
    newFolder: () => {
      setModal({
        title: 'New folder',
        placeholder: 'Folder name',
        onSubmit: (name) =>
          invoke('fold:create', { parentRel: filterRef.current.folder || '', name }).catch(visFejl),
      });
    },
    moveTo: (fileIds, targetRel) => {
      invoke('fold:move', { fileIds, targetRel }).catch(visFejl);
    },
    rescan: async () => {
      setSkanner(true);
      try {
        const res = await invoke('lib:rescan');
        if (res?.unavailable) {
          visBesked('The drive is not connected. Your images are not gone, the catalogue is untouched.', 5000);
        } else if (res?.skipped) {
          visBesked('A scan is already running', 5000);
        } else {
          visBesked(res?.changed ? `Found ${res.changed} new or changed files` : 'No changes found', 5000);
        }
      } catch (err) { visFejl(err); } finally { setSkanner(false); }
    },
    cleanup: async () => {
      try {
        const n = await invoke('fold:cleanup');
        visBesked(n ? `Moved ${n} discarded files to Discarded` : 'No files to move', 4000);
      } catch (err) { visFejl(err); }
    },
    // Fjern et noegleord fra de markerede billeder. Det er vejen til at
    // rydde et forkert ord op i én omgang: klik ordet i sidepanelet,
    // marker de billeder det er forkert paa, og fjern det derfra. Ordet
    // bliver ikke udelukket; det maa gerne komme igen paa andre billeder.
    removeKeywordFromSelected: async (word) => {
      const fileIds = [...new Set(rowsRef.current
        .filter((r) => selectedRef.current.includes(r.version_id))
        .map((r) => r.file_id))];
      if (!fileIds.length) {
        visBesked(`Select the images «${word}» is wrong for first. Cmd+A selects them all.`, 6000);
        return;
      }
      try {
        const antal = await invoke('kw:removeFromFiles', { fileIds, word });
        visBesked(`Removed «${word}» from ${antal} images`, 4000);
      } catch (err) { visFejl(err); }
    },
    // ---- Cloud-noegleord ----
    kwRun: async () => {
      try {
        setKwStatus(await invoke('kw:run'));
      } catch (err) { visFejl(err); }
    },
    kwStop: async () => {
      try {
        setKwStatus(await invoke('kw:stop'));
      } catch (err) { visFejl(err); }
    },
    kwSetModel: async (model) => {
      try {
        setKwStatus(await invoke('kw:setModel', { model }));
      } catch (err) { visFejl(err); }
    },
    kwLavManglende: async () => {
      try {
        setKwStatus(await invoke('kw:lavManglende'));
      } catch (err) { visFejl(err); }
    },
    kwReanalyse: async () => {
      const ok = window.confirm(
        'Send every master to Claude again?\n\n'
        + 'This costs money once more. The words you typed yourself are not touched.'
      );
      if (!ok) return;
      try {
        const res = await invoke('kw:reanalyse');
        setKwStatus(res);
        visBesked(`${res.antal} images are queued again`, 6000);
      } catch (err) { visFejl(err); }
    },
  };
  // Menuen kalder handlingerne udefra; refen har altid de nyeste.
  actRef.current = act;

  // ---------- Tastaturgenveje ----------

  useEffect(() => {
    const onKey = (e) => {
      if (modalOpenRef.current) return;
      const t = e.target;
      const iFelt = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      // Tabulator flytter fokus rundt mellem knapperne, og det staar i
      // vejen for et arbejde der foregaar med mus og bogstavgenveje.
      // Felter beholder tabulator, saa man kan gaa fra soegefeltet videre.
      if (e.key === 'Tab' && !iFelt) {
        e.preventDefault();
        return;
      }
      // Escape lukker forstoerrelsen naar den er aaben, og roerer ikke
      // markeringen. Er den lukket, er Escape vejen ud af multi-select.
      // Rammer den begge dele paa én gang, mister man markeringen hver
      // gang man lukker et stort billede.
      if (e.key === 'Escape' && showPreviewRef.current) {
        setShowPreview(false);
        return;
      }
      // Cmd+1 til Cmd+7 skifter fane, ogsaa inde i et tekstfelt. Feltet
      // forlades foerst, saa det der er skrevet, bliver gemt. Cmd+4 er
      // Canvas, som ikke er en fase; Print, Product og Shop er Cmd+5 til 7.
      if ((e.metaKey || e.ctrlKey) && /^[1-7]$/.test(e.key)) {
        e.preventDefault();
        if (iFelt) document.activeElement?.blur();
        const fane = faneForGenvej(Number(e.key));
        if (fane === 'canvas') {
          setShowPreview(false);
          setKantStart(null);
          setCanvasFane(true);
        } else if (fane != null) act.setFase(fane);
        return;
      }
      if (iFelt) return;
      // Fanen Canvas: A, R og pilene (fanen afgoer det og svarer true,
      // naar tasten er brugt). Ingen af fasernes taster virker her.
      if (canvasFaneRef.current) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && kantTasterRef.current?.(e.key)) e.preventDefault();
        return;
      }
      // I Print er det kun de linjer, der kan ses.
      const rs = filterRef.current.fase === 4 ? printRowsRef.current : rowsRef.current;
      const sel = selectedRef.current;
      const idx = rs.findIndex((r) => r.version_id === activeRef.current);
      // Markering og aktivt billede er to ting, som i Lightroom. Pilene
      // flytter det aktive billede; de laver ikke om paa markeringen.
      //
      // Staar der flere markerede, gaar pilene rundt inde i markeringen.
      // Foer sprang de ud af den og efterlod ét billede markeret, saa en
      // markering ikke kunne gennemgaas billede for billede uden at gaa
      // i stykker. Er der kun ét eller ingen, gaar pilene gennem hele
      // grid'et og tager markeringen med.
      //
      // Med Skift udvides markeringen fra ankeret. Der stopper den ved
      // enderne: et ombrud dér ville pludselig markere hele biblioteket.
      const move = (delta, udvid = false) => {
        e.preventDefault();
        // Print er en liste: pilene foelger den, som den ses (vaerkets
        // beskaeringer, dets canvas-kanter, det naeste vaerk), og stopper
        // ved enderne.
        const iPrint = filterRef.current.fase === 4;
        // En canvas-kant kan ikke vaere del af en markering med flere.
        if (iPrint && udvid && activeRef.current == null) return;
        if (iPrint && !udvid && sel.length <= 1) {
          const linjer = printLinjerRef.current;
          if (!linjer.length) return;
          // En aktiv beskaering og en aktiv canvas-kant udelukker hinanden.
          const pk = activeRef.current == null ? kantNoegle(printKantRef.current) : null;
          const nu = linjer.findIndex((l) => (pk
            ? l.kant && kantNoegle(l.kant) === pk
            : l.row && l.row.version_id === activeRef.current));
          const til = nu < 0 ? (delta > 0 ? 0 : linjer.length - 1) : nu + delta;
          if (til < 0 || til >= linjer.length) return;
          const { row, kant } = linjer[til];
          if (kant) {
            setSelected([]);
            setActive(null);
            setPrintKant({ imageId: kant.imageId, format: kant.format });
          } else {
            ankerRef.current = Math.max(0, rs.findIndex((r) => r.version_id === row.version_id));
            setPrintKant(null);
            setSelected([row.version_id]);
            setActive(row.version_id);
          }
          return;
        }
        if (!rs.length) return;
        const fra = idx < 0 ? 0 : idx;

        if (udvid) {
          const next = Math.max(0, Math.min(rs.length - 1, fra + delta));
          const anker = Math.max(0, Math.min(rs.length - 1, ankerRef.current));
          setSelected(rs.slice(Math.min(anker, next), Math.max(anker, next) + 1)
            .map((r) => r.version_id));
          setActive(rs[next].version_id);
          return;
        }

        if (sel.length > 1) {
          // Inden for markeringen, i grid'ets raekkefoelge. Op og ned kan
          // ikke ramme en raekke praecist her, saa de flytter ét skridt i
          // den retning; alt andet ville springe uforudsigeligt rundt.
          const iValg = rs.filter((r) => sel.includes(r.version_id));
          const nuIdx = iValg.findIndex((r) => r.version_id === activeRef.current);
          const skridt = delta > 0 ? 1 : -1;
          const naeste = (((nuIdx < 0 ? 0 : nuIdx) + skridt) % iValg.length + iValg.length)
            % iValg.length;
          setActive(iValg[naeste].version_id);
          return;
        }

        const next = (((fra + delta) % rs.length) + rs.length) % rs.length;
        ankerRef.current = next;
        setSelected([rs[next].version_id]);
        setActive(rs[next].version_id);
      };
      // Hop til et bestemt sted, uden at gaa rundt ved enderne. Med Skift
      // udvides markeringen fra ankeret, som med pilene.
      const fraIdx = () => (idx < 0 ? 0 : idx);
      const hop = (til, udvid = false) => {
        e.preventDefault();
        if (!rs.length) return;
        const maal = Math.max(0, Math.min(rs.length - 1, til));
        if (udvid) {
          const anker = Math.max(0, Math.min(rs.length - 1, ankerRef.current));
          setSelected(rs.slice(Math.min(anker, maal), Math.max(anker, maal) + 1).map((r) => r.version_id));
        } else {
          ankerRef.current = maal;
          setSelected([rs[maal].version_id]);
        }
        setActive(rs[maal].version_id);
      };
      // Hvor mange der staar paa en skaerm: i grid'et hele raekker, i
      // Print-listen linjer, i Crop-filmstriben en bredde.
      const sideStoerrelse = () => {
        const maal = (felt, enhed, akse) => {
          const f = document.querySelector(felt);
          const en = document.querySelector(enhed);
          if (!f || !en) return null;
          const fs = akse === 'x' ? f.clientWidth : f.clientHeight;
          const es = akse === 'x' ? en.offsetWidth : en.offsetHeight;
          return es ? Math.max(1, Math.floor(fs / es)) : null;
        };
        const f = filterRef.current.fase;
        if (f === 3) return maal('.crop-strip', '.crop-strip .film-billede', 'x') || 5;
        if (f === 4) return maal('.print-liste', '.print-linje:not(.hoved)', 'y') || 10;
        const raekker = maal('.grid-omraade', '.grid-omraade .tile', 'y') || 3;
        return raekker * (columnsRef.current || 1);
      };
      const fase = filterRef.current.fase;
      // Bogstaverne foelger de engelske ord paa knapperne: A approve,
      // C candidate, X discard, U unrated. Bedoemmelsen hoerer til fase 1;
      // i fase 2 kasserer X hele vaerket, efter et spoergsmaal.
      switch (e.key.toLowerCase()) {
        case 'a':
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault();
            setSelected(rs.map((r) => r.version_id));
            // Det aktive billede beholdes, saa man bliver staaende hvor
            // man var, nu bare med alt markeret omkring sig.
            if (idx < 0 && rs.length) {
              ankerRef.current = 0;
              setActive(rs[0].version_id);
            }
          } else if (fase === 1 || (fase === 2 && rs[idx]?.rating === 'kandidat')) {
            act.setRating('godkendt');
          }
          break;
        case 'c': if (fase === 1) act.setRating('kandidat'); break;
        case 'x':
          // X paa én edit-fil sletter kun den, ikke originalen og de andre.
          if (fase <= 2 && idx >= 0 && selectedRef.current.length <= 1 && erEditFil(rs[idx].rel_path)) act.sletEdit();
          else if (fase === 1 || (fase === 2 && rs[idx]?.rating === 'kandidat')) act.setRating('kasseret');
          else if (fase === 2 || fase === 3 || fase === 5) act.discardWork();
          break;
        case 'u': if (fase === 1) act.setRating('ubedomt'); break;
        // S aabner og lukker stakken i Crop, som i Lightroom.
        case 's':
          if (fase === 3 && !e.metaKey && !e.ctrlKey && idx >= 0) skiftStakRef.current(rs[idx].image_id);
          break;
        // [ og ] er svaere at ramme paa et dansk tastatur, saa L og R gør det samme.
        case ' ': e.preventDefault(); if (idx >= 0) setShowPreview((p) => !p); break;
        // Foerste Escape forlader multi-select og beholder det aktive
        // billede, saa pilene fortsaetter derfra. Anden Escape rydder.
        case 'escape':
          if (sel.length > 1 && activeRef.current) {
            setSelected([activeRef.current]);
            ankerRef.current = idx < 0 ? 0 : idx;
          } else {
            setSelected([]);
            setActive(null);
          }
          break;
        case 'arrowleft': move(-1, e.shiftKey); break;
        case 'arrowright': move(1, e.shiftKey); break;
        case 'arrowup': move(-columnsRef.current, e.shiftKey); break;
        case 'arrowdown': move(columnsRef.current, e.shiftKey); break;
        // Page Up og Page Down: en skaermfuld; Home og End: foerste og sidste.
        case 'pageup': hop(fraIdx() - sideStoerrelse(), e.shiftKey); break;
        case 'pagedown': hop(fraIdx() + sideStoerrelse(), e.shiftKey); break;
        case 'home': hop(0, e.shiftKey); break;
        case 'end': hop(rs.length - 1, e.shiftKey); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!harBro) {
    return <div className="velkomst"><h1>Stef G Art</h1><p>This app must run inside Electron.</p></div>;
  }
  if (!library) {
    return <Welcome recent={recent} onChoose={act.chooseLibrary} onOpen={act.openLibrary} />;
  }

  return (
    <div className="app" style={{ '--accent': (canvasFane ? CANVAS_FARVE : FASEFARVE[filter.fase]) || undefined }}>
      <Toolbar
        filter={filter}
        setFilter={setFilter}
        searchInfo={searchInfo}
        faseTal={faseTal}
        aendrede={aendrede}
        act={act}
        harValg={selected.length > 0}
        version={appInfo?.version}
        canvasAktiv={canvasFane}
        onCanvas={() => { setShowPreview(false); setKantStart(null); setCanvasFane(true); }}
      />
      {/* Sort: bedoemmelsen, filen og titlen i en bjaelke under fanerne. */}
      {!canvasFane && filter.fase === 1 && (
        <SortBjaelke row={focusedRow} selectedCount={selected.length} act={act} onError={visFejl} filter={filter} setFilter={setFilter} />
      )}
      {canvasFane ? (
        <div className="hoved canvas-hoved">
          <CanvasFane onError={visFejl} tasterRef={kantTasterRef} start={kantStart} />
        </div>
      ) : (
      <div className={produktLayout ? 'hoved produkt' : cropLayout ? 'hoved beskaer' : filter.fase === 4 ? 'hoved print' : filter.fase === 1 ? 'hoved sort' : filter.fase === 2 ? 'hoved edit' : 'hoved'}>
        <Sidebar
          tree={tree}
          series={series}
          topKeywords={topKeywords}
          filter={filter}
          setFilter={setFilter}
          onMoveTo={(fileIds, rel) => act.moveTo(fileIds, rel)}
          onRemoveFromSelected={act.removeKeywordFromSelected}
          kwStatus={kwStatus}
          act={act}
          fase={filter.fase}
          aendrede={aendrede}
          shop={shop}
          editVaerker={editVaerker}
        />
        {/* Midterfeltet baerer baade grid'et og forstoerrelsen, saa den
            store visning holder sig inden for de to kolonner. */}
        <div className="midte">
          <div className="grid-felt">
          {cropLayout ? (
            <CropStrip
              rows={rows}
              lukkede={lukkede}
              onStak={skiftStak}
              active={active}
              thumbRev={thumbRev}
              onSelect={(versionId, i) => {
                ankerRef.current = i;
                setSelected([versionId]);
                setActive(versionId);
              }}
              onSlet={async (r) => {
                try {
                  const filer = await invoke('crop:kaede', { versionId: r.version_id });
                  setStripSlet({ c: { format: r.crop, versionId: r.version_id }, filer });
                } catch (err) { visFejl(err); }
              }}
            />
          ) : filter.fase === 4 ? (
            <PrintList
              rows={rows}
              grupper={printGrupper}
              selected={selected}
              active={active}
              setSelected={setSelected}
              setActive={(id) => { setPrintKant(null); setActive(id); }}
              ankerRef={ankerRef}
              thumbRev={thumbRev}
              dataRev={dataRev}
              synlige={printRows}
              lukkede={printLukkede}
              tilstand={printTilstand}
              onFold={skiftPrint}
              onLukFaerdige={() => lukPrint(printVaerker.filter((v) => v.faerdig && !printLukkede.has(v.id)).map((v) => v.id))}
              onAabnAlle={() => setPrintLukkede(new Map())}
              kanLukke={printVaerker.some((v) => v.faerdig && !printLukkede.has(v.id))}
              aktivKant={active == null ? printKant : null}
              onAktivKant={(x) => { setSelected([]); setActive(null); setPrintKant(x); }}
            />
          ) : (
          <Grid
            rows={rows}
            selected={selected}
            active={active}
            setSelected={setSelected}
            setActive={setActive}
            focusIndex={rows.findIndex((r) => r.version_id === active)}
            harSoegning={Boolean((filter.search && filter.search.trim()) || filter.keyword)}
            onOpenPreview={() => setShowPreview(true)}
            onColumns={(c) => { columnsRef.current = c; }}
            ankerRef={ankerRef}
            columns={produktLayout ? 4 : cropLayout ? 2 : kolonner}
            thumbRev={thumbRev}
          />
          )}
          {showPreview && focusedRow && (
            <PreviewOverlay
              row={focusedRow}
              onClose={() => setShowPreview(false)}
            />
          )}
          </div>
          {/* Fase 2: Edits billeder i samme raekkefoelge som grid'et. */}
          {filter.fase === 2 && (
            <EditStrip
              rows={rows}
              active={active}
              thumbRev={thumbRev}
              onSelect={(versionId, i) => {
                ankerRef.current = i;
                setSelected([versionId]);
                setActive(versionId);
              }}
            />
          )}
          {/* Fase 1: Import i samme raekkefoelge som grid'et. Den staar
              under baade grid'et og den store visning. */}
          {filter.fase === 1 && focusedRow && (
            <Filmstrip
              row={focusedRow}
              rows={rows}
              visKasserede={filter.visKasserede}
              sort={filter.sort}
              dataRev={dataRev}
              thumbRev={thumbRev}
              onSelect={(versionId, iGrid) => {
                if (!iGrid) {
                  // Billedet er ikke i den visning man star i: vis hele fase 1.
                  ventendeValgRef.current = versionId;
                  setFilter((f) => ({
                    ...f, folder: null, serieId: null, keyword: null, search: '', kunKandidater: false,
                  }));
                  return;
                }
                const i = rows.findIndex((r) => r.version_id === versionId);
                if (i >= 0) ankerRef.current = i;
                setSelected([versionId]);
                setActive(versionId);
              }}
            />
          )}
        </div>
        {filter.fase === 1 ? null : filter.fase === 4 && printKant ? (
          <aside className="inspector print-kant">
            <CanvasKantPanel imageId={printKant.imageId} format={printKant.format} onError={visFejl} gigaKnap />
          </aside>
        ) : (
        <Inspector
          row={focusedRow}
          fase={filter.fase}
          selectedCount={selected.length}
          valgteVaerker={(filter.fase === 5 || filter.fase === 6) && selected.length > 1
            ? [...new Set(rows.filter((r) => selected.includes(r.version_id)).map((r) => r.image_id))]
            : []}
          activeKeyword={filter.keyword}
          editors={editors}
          statusNavne={statusNavne}
          series={series}
          act={act}
          dataRev={dataRev}
          tekstRev={tekstRev}
          hasKey={Boolean(kwStatus?.harKey)}
          shop={shop}
          onShop={(besked) => {
            visFejl(besked);
            invoke('shop:status').then(setShop).catch(() => {});
          }}
          onError={visFejl}
          shopNode={produktLayout ? shopNode : null}
          cropNode={cropLayout ? cropNode : null}
        />
        )}
        {cropLayout && <div className="crop-midte" ref={setCropNode} />}
        {/* Product og Shop: teksterne i midten, og her til hoejre billedet,
            tjeklisten og shopknapperne, som bruges til sidst. */}
        {produktLayout && (
          <aside className="inspector produkt-hoejre">
            {focusedRow && (
              <ProduktVisning row={focusedRow} dataRev={dataRev} />
            )}
            <div ref={setShopNode} />
          </aside>
        )}
      </div>
      )}
      <StatusBar
        aiStatus={aiStatus}
        indexProgress={indexProgress}
        fejl={fejl}
        onFjernBesked={fjernBesked}
        drevMangler={Boolean(drev?.missing)}
        kwStatus={kwStatus}
        textStatus={textStatus}
        thumbStatus={thumbStatus}
        onRetryPreviews={() => invoke('thumbs:retry').catch(visFejl)}
      />
      {editSlet && (
        <SletEditDialog
          rel={editSlet.rel}
          onCancel={() => setEditSlet(null)}
          onOk={async () => {
            const { versionId, rel } = editSlet;
            setEditSlet(null);
            try {
              await invoke('edit:slet', { versionId });
              visBesked(`Moved ${rel.split('/').pop()} to the Trash`, 7000);
            } catch (err) { visFejl(err); }
          }}
        />
      )}
      {stripSlet && (
        <SletCropDialog
          slet={stripSlet}
          onCancel={() => setStripSlet(null)}
          onOk={async ({ slaaFra = false } = {}) => {
            const { c, filer } = stripSlet;
            setStripSlet(null);
            try {
              await invoke('crop:delete', { versionId: c.versionId, slaaFra });
              visBesked(`Moved ${filer.length} file${filer.length === 1 ? '' : 's'} to the Trash`, 7000);
            } catch (err) { visFejl(err); }
          }}
        />
      )}
      {masterSpoerg && (
        <MasterDialog
          imageId={masterSpoerg.imageId}
          versionId={masterSpoerg.versionId}
          onCancel={() => setMasterSpoerg(null)}
          onOk={async (_titel, { skulptur = false } = {}) => {
            const { versionId } = masterSpoerg;
            setMasterSpoerg(null);
            try {
              const res = await invoke('edit:makeMaster', { versionId, skulptur });
              visBesked(`Master saved as ${res.rel}${res.konverteret ? ' (converted to TIFF)' : ''}. The work is now in ${skulptur ? 'Product' : 'Crop'}.`, 7000);
            } catch (err) { visFejl(err); }
          }}
        />
      )}
      {kasser && (
        <KasserDialog
          plan={kasser.plan}
          onCancel={() => setKasser(null)}
          onOk={async () => {
            const { versionId, plan } = kasser;
            setKasser(null);
            visBesked(`Discarding ${plan.titel} …`, 0);
            try {
              const res = await invoke('work:discard', { versionId });
              visBesked(`Discarded ${plan.titel}: the original is in Discarded, ${res.filer} file${res.filer === 1 ? '' : 's'} in the Trash${res.productId ? `, product ${res.productId} out of the shop` : ''}.`, 7000);
            } catch (err) { visFejl(err); }
          }}
        />
      )}
      {modal && (
        <NameModal
          title={modal.title}
          value={modal.value}
          placeholder={modal.placeholder}
          onSubmit={(v) => { modal.onSubmit(v); setModal(null); }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
