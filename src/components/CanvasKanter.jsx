import { useEffect, useRef, useState } from 'react';
import { invoke, onEvent, thumbUrl } from '../api';
import { aabnCanvas } from '../canvasFane';
import { naesteTilGodkendelse } from '../kantNav';
import { IGANG_TEKST, usePrintIgang } from '../printIgang';

// Canvas-kanter (electron/lib/canvasKanter.mjs): fanen Canvas med listen og
// den valgte beskaering stort, linjen i 4 Print og Canvas file i Product
// og Shop.

const STATUS_NAVN = {
  missing: 'Missing', ready: 'Ready for AI', review: 'Needs review', approved: 'Approved', notNeeded: 'Not needed',
  ask: 'Is this a photograph?',
};
// Den synlige side af lærredet; de sidste 0,2 cm af kanten gaar om bag
// paa blindrammen.
const SIDE_CM = 3.8;
const fejlTekst = (err) => String(err?.message || err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '');

// Oversigten, hentet igen naar kanterne eller kataloget aendres.
export function useKanter() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    const hent = () => invoke('kanter:oversigt').then((d) => { if (live) setData(d); }).catch(() => {});
    hent();
    const af = onEvent((evt) => { if (evt.type === 'kanter' || evt.type === 'changed') hent(); });
    return () => { live = false; af?.(); };
  }, []);
  return data;
}

// Kantbredden i cm, som Crop tegner lærredets kant med.
export function useKantCm() {
  const [cm, setCm] = useState(4);
  useEffect(() => {
    const hent = () => invoke('kanter:indstillinger').then((s) => setCm(s.kantCm)).catch(() => {});
    hent();
    return onEvent((evt) => { if (evt.type === 'kanter') hent(); });
  }, []);
  return cm;
}

// Spoergsmaalet til et vaerk uden kategori: Yes gemmer Photography, No
// Graphic Design, som kategorien i 5 Product. Ved Yes laver appen selv
// opgaverne til Firefly.
export function FotoSpoergsmaal({ imageId, onError = null }) {
  const [busy, setBusy] = useState(false);
  const svar = async (category) => {
    setBusy(true);
    try {
      await invoke('work:save', { imageId, patch: { category } });
    } catch (err) {
      onError?.(fejlTekst(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="foto-spoerg">
      <button className="lille" disabled={busy} onClick={() => svar('Photography')} title="Save the category Photography, and make the work ready for Firefly">Yes</button>
      <button className="lille" disabled={busy} onClick={() => svar('Graphic Design')} title="Save the category Graphic Design: it needs no canvas edges">No</button>
    </span>
  );
}

const flertal = (n, ord) => `${n} ${ord}${n === 1 ? '' : 's'}`;

// Firefly-linjen: hvor kanterne bliver malet. Det er ikke én bestemt
// samtale, men en hvilken som helst Cowork-opgave i Claude-appen.
function FireflyHjaelp() {
  return (
    <p className="tom kant-firefly">
      It needs the Adobe for creativity connector and access to the Canvas edges folder. Any new task will do;
      if Adobe stops after about an hour, connect it again and write <strong>lav kanterne</strong> again.
    </p>
  );
}

// Det naeste skridt, og kun det: vaerker der skal svares paa, kanter der
// skal godkendes, og hvad der venter paa Firefly. Appen goer selv
// opgaverne klar og tjekker mappen.
export function KantNaeste({ data, onVaelg = null, onError = null }) {
  if (!data) return null;
  const af = (s) => data.liste.filter((x) => x.status === s);
  const review = af('review');
  const ready = af('ready');
  const afvist = ready.filter((x) => x.fejl).length;
  const missing = af('missing');
  // Et vaerk spoerges kun én gang, ikke pr. beskaering.
  const spoerg = [...new Map(af('ask').map((x) => [x.imageId, x])).values()];
  const vaerker = (l) => new Set(l.map((x) => x.imageId)).size;
  const intet = !review.length && !ready.length && !missing.length;
  return (
    <div className="kant-naeste">
      {spoerg.length > 0 && (
        <div className="kant-spoerg">
          <p><strong>Is this a photograph?</strong> Only photographs get canvas edges.</p>
          <ul>
            {spoerg.map((x) => (
              <li key={x.imageId}>
                <span>{x.titel}</span>
                <FotoSpoergsmaal imageId={x.imageId} onError={onError} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {review.length > 0 && (
        <p className="kant-skridt">
          <span>{flertal(review.length, 'canvas edge')} to review.</span>
          <button className="primaer" onClick={() => onVaelg?.(review[0])} title="Open the first one. A approves, R rejects, ↑ ↓ go between them.">Review</button>
        </p>
      )}
      {ready.length > 0 && (
        <>
          <p className="kant-skridt">
            {flertal(vaerker(ready), 'work')} ({flertal(ready.length, 'crop')}) {vaerker(ready) === 1 ? 'is' : 'are'} waiting for Firefly.
            Start a Cowork task in the Claude app and write <strong>lav kanterne</strong>.
            {afvist > 0 && ` ${afvist} of them will be made again.`}
          </p>
          <FireflyHjaelp />
        </>
      )}
      {missing.length > 0 && <p className="kant-skridt tom">Getting {flertal(missing.length, 'crop')} ready for Firefly …</p>}
      {intet && !spoerg.length && <p className="kant-skridt kant-faerdig">All canvas edges are done.</p>}
    </div>
  );
}

// Mappen, kanten og margenen, og hvad det hele er. Staar under Details.
function KantDetaljer({ data }) {
  const gemTal = (felt) => (e) => {
    const v = Number(String(e.target.value).replace(',', '.'));
    if (Number.isFinite(v) && v >= 0 && v !== data?.[felt]) invoke('kanter:indstillinger', { patch: { [felt]: v } }).catch(() => {});
  };
  return (
    <details className="kant-detaljer">
      <summary>Details</summary>
      <p className="tom">
        Each photograph&apos;s crop is expanded by {data.kantCm} cm on every side for the canvas wrap, by Firefly outside the app
        (a Cowork task in the Claude app, with the skill stefg-canvas-kanter).
        The front stays the original. Other works need no edges. The app prepares the work for Firefly and checks the folder by itself.
      </p>
      <div className="kant-indstil">
        <label className="kant-mappe">
          Folder
          <span className="sti" title={data.mappe}>{data.mappe}</span>
        </label>
        <div className="knapraekke">
          <button className="lille" onClick={() => invoke('kanter:vaelgMappe').catch(() => {})}>Choose …</button>
          <button className="lille" onClick={() => invoke('kanter:aabn').catch(() => {})}>Show in Finder</button>
        </div>
        <div className="kant-tal">
          <label>
            Edge (cm)
            <input key={`k${data.kantCm}`} type="number" step="0.1" min="0.5" defaultValue={data.kantCm} onBlur={gemTal('kantCm')} />
          </label>
          <label>
            Extra margin (cm)
            <input key={`m${data.margenCm}`} type="number" step="0.1" min="0" defaultValue={data.margenCm} onBlur={gemTal('margenCm')} />
          </label>
        </div>
      </div>
    </details>
  );
}

// Print: kun en linje, og et link til fanen Canvas.
export function KantLinje() {
  const data = useKanter();
  if (!data) return null;
  const a = data.antal || {};
  const spoerg = new Set(data.liste.filter((x) => x.status === 'ask').map((x) => x.imageId)).size;
  const dele = [
    a.review ? `${a.review} to review` : null,
    a.ready ? `${a.ready} waiting for Firefly` : null,
    spoerg ? `${spoerg} to answer (is it a photograph?)` : null,
  ].filter(Boolean);
  return (
    <p className="kant-linje">
      <span><strong>Canvas edges:</strong> {dele.length ? dele.join(' · ') : 'all done'}</span>
      <button className="link" onClick={() => aabnCanvas()}>Open Canvas</button>
    </p>
  );
}

// Kanterne gennem Gigapixel. Kanterne til en canvas-master er Firefly-
// udvidelsen af beskaeringen i 2560 px; Gigapixel forstoerrer dem, saa
// kanterne faar samme oploesning som forsiden. Appen laver canvas-masteren
// om af sig selv, naar den forstoerrede fil ligger i mappen.
export const kantGigaTekst = (g) => {
  if (!g) return null;
  const cm = g.maal?.cm ? ` at ${g.maal.cm.bredde} × ${g.maal.cm.hoejde} cm` : '';
  if (g.status === 'stor') {
    const fil = g.forStor ? `${g.forStor.navn} is ${g.forStor.bredde} px wide` : `The edges are ${g.kantBredde ?? '?'} px wide`;
    return `Too large: ${fil}; the target is ${g.maal?.bredde} px. Enlarge again in Gigapixel to ${g.maal?.bredde} px wide`;
  }
  return g.forstoerret
    ? `Edges enlarged in Gigapixel (${g.kantDpi ?? '?'} DPI${cm})`
    : `Edges not enlarged in Gigapixel (${g.kantDpi ?? '?'} DPI${cm}; the front has ${g.frontDpi ?? '?'})`;
};

export async function sendKanterTilGigapixel(items, onError) {
  try {
    return await invoke('kanter:gigapixel', { items: items.map((x) => ({ imageId: x.imageId, format: x.format })) });
  } catch (err) {
    onError?.(err);
    return null;
  }
}

// Print: de godkendte kanter der skal gennem Gigapixel (i alle faser, ogsaa
// vaerker der allerede er i shoppen), og de forstoerrede for vaerkerne i
// listen. Markeringen er den aktive linje (én ad gangen, delt med listen
// over: et klik her fjerner markeringen deroppe og omvendt).
export function KantGigaLinjer({ rows = [], onError = null, aktiv = null, onAktiv = null, linjerRef = null }) {
  const data = useKanter();
  const igang = usePrintIgang();
  const [busy, setBusy] = useState(false);
  const boksRef = useRef(null);
  const aktivNoegle = aktiv ? `${aktiv.imageId}|${aktiv.format}` : null;
  // Pilene i Print gaar fra beskaeringerne ned i linjerne: den aktive rulles
  // ind i billedet.
  useEffect(() => {
    if (!aktivNoegle) return;
    boksRef.current?.querySelector('.kant-giga-linje.aktiv')?.scrollIntoView({ block: 'nearest' });
  }, [aktivNoegle]);
  const iListen = new Set(rows.map((r) => r.image_id));
  const linjer = (data?.liste || []).filter((x) => x.status === 'approved' && x.gigapixel
    && (!x.gigapixel.forstoerret || x.gigapixel.status !== 'ok' || iListen.has(x.imageId)));
  if (linjerRef) linjerRef.current = linjer.map((x) => ({ imageId: x.imageId, format: x.format }));
  if (!linjer.length) return null;
  const noegle = (x) => `${x.imageId}|${x.format}`;
  const valgt = linjer.find((x) => noegle(x) === aktivNoegle) || null;
  const mangler = linjer.filter((x) => !x.gigapixel.forstoerret || x.gigapixel.status === 'stor' || x.gigapixel.status === 'lille');
  const send = async () => {
    if (!valgt || busy) return;
    setBusy(true);
    await sendKanterTilGigapixel([valgt], onError);
    setBusy(false);
  };
  return (
    <div className="kant-giga" ref={boksRef}>
      <div className="kant-giga-top">
        <strong>Canvas edges for Gigapixel</strong>
        <span className="tom">
          {mangler.length ? `${mangler.length} not enlarged yet. Gigapixel saves next to them and the app makes the canvas master again.` : 'All enlarged.'}
        </span>
        <span className="kant-giga-knapper">
          <button
            className="primaer lille"
            disabled={busy || !valgt}
            onClick={send}
            title={valgt ? 'Open the edge in Topaz Gigapixel. The target width is copied.' : 'Select a line first'}
          >
            {busy ? 'Opening …' : 'Enlarge in Gigapixel'}
          </button>
        </span>
      </div>
      {linjer.map((x) => {
        const g = x.gigapixel;
        const trin = igang.get(noegle(x));
        const exp = x.input && x.kant ? { bredde: x.input.bredde + 2 * x.kant, hoejde: x.input.hoejde + 2 * x.kant } : null;
        return (
          <div
            key={noegle(x)}
            role="row"
            className={`print-linje kant-giga-linje ${noegle(x) === aktivNoegle ? 'valgt aktiv' : ''}`}
            onClick={() => onAktiv?.({ imageId: x.imageId, format: x.format })}
          >
            <img src={thumbUrl(x.thumb.fileId, x.thumb.mtime, 512, x.thumb.rotation)} alt="" draggable={false} />
            <span className="navn">
              <span className="navn-linje">
                {x.navn} canvas
                <span className="badge beskaering">{x.format}</span>
              </span>
            </span>
            <span className="tal">{exp ? `${exp.bredde} × ${exp.hoejde}` : '–'}</span>
            <span className="tal">{g.maal ? `${g.maal.bredde} × ${g.maal.hoejde}` : '–'}</span>
            <span
              className={`tal ${g.status === 'stor' ? 'for-stor' : g.status === 'ok' ? 'ok' : g.forstoerret ? 'halv' : 'mangler'}`}
              title={g.status === 'stor' ? kantGigaTekst(g) : undefined}
            >
              {g.status === 'stor' ? `✕ Too large${g.forStor ? ` (${g.forStor.bredde} px)` : ''}`
                : g.status === 'ok' ? `✓ ${g.kantDpi ?? ''} DPI`
                  : g.forstoerret ? `○ ${g.kantDpi ?? ''} DPI` : g.sendt ? 'Not yet' : 'Not sent'}
            </span>
            <span className={x.canvasMaster ? 'ok' : 'mangler'}>
              {x.canvasMaster ? `✓ ${x.canvasMaster.split(/[\\/]/).pop()}` : (trin ? null : '○')}
              {trin && <span className="arbejder" role="status" title={trin === 'laver' ? IGANG_TEKST.laverCanvas : IGANG_TEKST.venter} aria-label={trin === 'laver' ? IGANG_TEKST.laverCanvas : IGANG_TEKST.venter} />}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// Et vaerks panel i Print: status og et link til beskaeringen i Canvas.
export function KantKort({ row }) {
  const data = useKanter();
  if (!data || !row) return null;
  const st = data.liste.find((x) => x.imageId === row.image_id && x.format === row.crop);
  return (
    <div className="kant-panel">
      <h4>Canvas edges</h4>
      {st ? (
        <p className={`kant-status kant-status-${st.status}`}>
          {STATUS_NAVN[st.status]}{' '}
          {st.status !== 'notNeeded' && <button className="link" onClick={() => aabnCanvas(st)}>Open in Canvas</button>}
        </p>
      ) : <KantHvorfor imageId={row.image_id} />}
    </div>
  );
}

const FILTRE = [
  ['all', 'All'], ['review', 'Needs review'], ['ready', 'Ready for AI'], ['missing', 'Missing'], ['approved', 'Approved'],
];
const laesGemt = (noegle, standard) => {
  try { return localStorage.getItem(noegle) || standard; } catch { return standard; }
};
const gemLokalt = (noegle, v) => {
  try { localStorage.setItem(noegle, v); } catch { /* kun en bekvemmelighed */ }
};
const samme = (a, b) => a && b && a.imageId === b.imageId && a.format === b.format;

// Fanen Canvas: til venstre det naeste skridt og listen, i midten den
// valgte beskaering stort. start er en beskaering et link aabnede.
export function CanvasFane({ onError = null, tasterRef = null, start = null }) {
  const data = useKanter();
  const [filter, setFilter] = useState(null);
  const [valgt, setValgt] = useState(start ? { imageId: start.imageId, format: start.format } : null);
  const [visning, setVisning] = useState(() => laesGemt('canvas.visning', 'begge'));
  const panelTaster = useRef(null);
  const listeRef = useRef(null);
  useEffect(() => {
    if (start) {
      setValgt({ imageId: start.imageId, format: start.format });
      setFilter('all');
    }
  }, [start]);
  // Fra start: Needs review, naar der er nogen.
  useEffect(() => {
    if (data && filter == null) setFilter(data.antal?.review ? 'review' : 'all');
  }, [data, filter]);
  const alle = data ? data.liste.filter((x) => x.status !== 'notNeeded') : [];
  const synlige = filter && filter !== 'all' ? alle.filter((x) => x.status === filter) : alle;
  // Kun en beskaering i filteret vises: den valgte, ellers den foerste i
  // filteret. Er filteret tomt (Needs review 0), er midten tom.
  const aktuel = (valgt && synlige.find((x) => samme(x, valgt))) || synlige[0] || null;
  const vaelg = (x) => { if (x) setValgt({ imageId: x.imageId, format: x.format }); };
  useEffect(() => {
    listeRef.current?.querySelector('.kant-raekke.aktiv')?.scrollIntoView({ block: 'nearest' });
  }, [aktuel?.imageId, aktuel?.format]);
  // A og R gaar til panelet; pilene gaar gennem listen, som den staar.
  const tasterNu = (taste) => {
    const k = taste.length === 1 ? taste.toLowerCase() : taste;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      if (!synlige.length) return true;
      const i = synlige.findIndex((x) => samme(x, aktuel));
      const ny = i < 0 ? 0 : (i + (k === 'ArrowDown' ? 1 : -1) + synlige.length) % synlige.length;
      vaelg(synlige[ny]);
      return true;
    }
    return panelTaster.current?.(taste) || false;
  };
  const tasterNuRef = useRef(tasterNu);
  tasterNuRef.current = tasterNu;
  useEffect(() => {
    if (!tasterRef) return undefined;
    const fn = (taste) => tasterNuRef.current(taste);
    tasterRef.current = fn;
    return () => { if (tasterRef.current === fn) tasterRef.current = null; };
  }, [tasterRef]);
  if (!data) return <div className="canvas-fane-tom tom">Loading canvas edges …</div>;
  const antal = (f) => (f === 'all' ? alle.length : alle.filter((x) => x.status === f).length);
  const skiftVisning = (v) => { setVisning(v); gemLokalt('canvas.visning', v); };
  return (
    <>
      <aside className="canvas-venstre canvas-kanter">
        <h3>Canvas edges</h3>
        <KantNaeste data={data} onVaelg={(x) => { setFilter('review'); vaelg(x); }} onError={onError} />
        <div className="kant-filtre">
          {FILTRE.map(([f, navn]) => (
            <button key={f} className={`lille ${filter === f ? 'aktiv' : ''}`} onClick={() => setFilter(f)}>
              {navn} <span className="antal">{antal(f)}</span>
            </button>
          ))}
        </div>
        <ul className="kant-raekker" ref={listeRef}>
          {synlige.map((x) => (
            <li key={`${x.imageId}-${x.format}`}>
              <button
                className={`kant-raekke ${samme(x, aktuel) ? 'aktiv' : ''}`}
                onClick={() => vaelg(x)}
                title={x.fejl || ''}
              >
                {x.thumb?.fileId
                  ? <img src={thumbUrl(x.thumb.fileId, x.thumb.mtime, 128, x.thumb.rotation)} alt="" loading="lazy" />
                  : <span className="kant-raekke-tom" />}
                <span className="kant-raekke-tekst">
                  <span className="kant-raekke-navn">{x.titel} <span className="tom">{x.format}</span></span>
                  <span className={`kant-status kant-status-${x.status}`}>
                    {STATUS_NAVN[x.status]}{x.fejl ? ' ⚠︎' : ''}{x.flyttet ? ' · moved' : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!synlige.length && (
            <li className="tom">{filter === 'review' ? 'All canvas edges reviewed' : 'None'}</li>
          )}
        </ul>
        <KantDetaljer data={data} />
      </aside>
      <section className="canvas-midte">
        {aktuel ? (
          <>
            <div className="canvas-midte-top">
              <h2>{aktuel.titel} <span className="tom">{aktuel.format}</span></h2>
              <div className="kant-visning" role="group" aria-label="Show">
                {[['flad', 'Flat'], ['3d', '3D'], ['begge', 'Both']].map(([v, navn]) => (
                  <button key={v} className={`lille ${visning === v ? 'aktiv' : ''}`} onClick={() => skiftVisning(v)}>{navn}</button>
                ))}
              </div>
            </div>
            <CanvasKantPanel
              imageId={aktuel.imageId}
              format={aktuel.format}
              onError={onError}
              onGaaTil={vaelg}
              tasterRef={panelTaster}
              stor
              visning={visning}
            />
          </>
        ) : !alle.length ? (
          <p className="tom canvas-fane-tom">No canvas edges yet. Photographs with crops in Masters get them.</p>
        ) : filter === 'review' ? (
          <div className="canvas-fane-tom">
            <p className="kant-faerdig">✓ All canvas edges reviewed</p>
            {data.antal.ready > 0 && <p className="tom">{data.antal.ready} waiting for Firefly.</p>}
          </div>
        ) : (
          <p className="tom canvas-fane-tom">None here.</p>
        )}
      </section>
    </>
  );
}

// En enkel 3D-visning af lærredet: forsiden, hoejre side og toppen, set
// skraat, paa en lys flade, saa en moerk kant kan ses. Siderne er de
// inderste 3,8 cm af filens kanter, i forhold til forsiden ved den mindste
// stoerrelse. Bredden foelger billedet over den.
function Laerred({ vis, mindste, maksH = 420 }) {
  const ref = useRef(null);
  const [bredde, setBredde] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const maal = () => setBredde(el.clientWidth);
    maal();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(maal);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fx = vis.front.x / 100;
  const fy = vis.front.y / 100;
  // Forsidens forhold og dybden i forhold til forsidens korte side.
  const frontForhold = (vis.forhold * (1 - 2 * fx)) / (1 - 2 * fy);
  const kortCm = mindste ? Math.min(mindste.bredde, mindste.hoejde) : 30;
  const dybdeAfKort = SIDE_CM / kortCm;
  const luft = 24;
  const plads = Math.max(120, (bredde || 300) - 2 * luft);
  // Forsiden plus siden skal kunne vaere i bredden; et hoejt format holdes
  // nede i hoejden.
  const kortAfBredde = Math.min(1, 1 / frontForhold);
  let fw = plads / (1 + dybdeAfKort * kortAfBredde);
  if (fw / frontForhold > maksH) fw = maksH * frontForhold;
  const front = { w: fw, h: fw / frontForhold };
  const dybde = Math.max(4, Math.min(front.w, front.h) * dybdeAfKort);
  // Hele den udvidede fil i samme maalestok som forsiden.
  const B = front.w / (1 - 2 * fx);
  const H = front.h / (1 - 2 * fy);
  const bg = (x, y) => ({
    backgroundImage: `url(${vis.url})`,
    backgroundSize: `${B}px ${H}px`,
    backgroundPosition: `${-x}px ${-y}px`,
  });
  return (
    <div className="laerred-scene" ref={ref} style={{ height: front.h + dybde + 2 * luft }}>
      <div className="laerred" style={{ width: front.w, height: front.h }}>
        <div className="laerred-front" style={{ width: front.w, height: front.h, ...bg(B * fx, H * fy) }} />
        <div
          className="laerred-side"
          style={{ width: dybde, height: front.h, left: front.w, ...bg(B * fx + front.w, H * fy) }}
        />
        <div
          className="laerred-top"
          style={{ width: front.w, height: dybde, top: -dybde, ...bg(B * fx, H * fy - dybde) }}
        />
      </div>
    </div>
  );
}

// Eksporten til én stoerrelse: valget og knappen, og bagefter maalene.
export function KantEksport({ st, onError }) {
  const [stoerrelse, setStoerrelse] = useState('');
  const [besked, setBesked] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setBesked(null); setStoerrelse(''); }, [st.imageId, st.format]);
  const valgt = stoerrelse ? st.stoerrelser.find((x) => `${x.bredde}x${x.hoejde}` === stoerrelse) : null;
  const eksporter = async () => {
    setBusy(true);
    setBesked(null);
    try {
      const res = await invoke('kanter:eksporter', { imageId: st.imageId, format: st.format, stoerrelse: valgt });
      const advarsler = [
        res.lavOpl ? `only ${res.dpi} DPI, under 300` : null,
        res.forStor ? 'over Prodigi\'s 300 MB' : null,
      ].filter(Boolean);
      setBesked({
        ok: !advarsler.length,
        navn: res.fil.split(/[\\/]/).pop(),
        fil: res.fil,
        tekst: `${res.cm.bredde} × ${res.cm.hoejde} cm${res.kantCm ? ` + ${String(res.kantCm).replace('.', ',')} cm edge` : ', no extra edge'}`
          + ` · ${res.bredde} × ${res.hoejde} px · ${res.dpi} DPI · ${Math.max(1, Math.round(res.bytes / 1e6))} MB`
          + (advarsler.length ? ` · ${advarsler.join(' · ')}` : ''),
      });
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="knapraekke kant-eksport">
        <select value={stoerrelse} onChange={(e) => setStoerrelse(e.target.value)}>
          <option value="">Size …</option>
          {st.stoerrelser.map((x) => (
            <option key={`${x.bredde}x${x.hoejde}`} value={`${x.bredde}x${x.hoejde}`}>{x.bredde} × {x.hoejde} cm</option>
          ))}
        </select>
        <button
          disabled={busy || !valgt || (st.status === 'approved' && !st.canvasMaster)}
          onClick={eksporter}
          title={st.status === 'notNeeded'
            ? "The crop at this size and 300 DPI, without extra edge, saved in the work's Print files"
            : "The front plus the edge on every side at this size and 300 DPI, saved in the work's Print files"}
        >
          {busy ? 'Exporting …' : 'Export canvas file'}
        </button>
      </div>
      {besked && (
        <p className={`shop-fremdrift ${besked.ok ? 'ok' : 'fejl'}`} role="status">
          {besked.ok ? '✓' : '⚠︎'} {besked.navn} in Print files<br />{besked.tekst}
        </p>
      )}
      {besked?.fil && (
        <div className="knapraekke">
          <button className="lille" onClick={() => invoke('kanter:visFil', { fil: besked.fil }).catch(onError)}>
            Show file
          </button>
        </div>
      )}
    </>
  );
}

// Panelet for én beskaering: i inspektoeren i 4 Print (row) og i Canvas
// edges selv (imageId og format), saa vaerker i Product og Shop kan
// godkendes. onGaaTil faar den naeste i Needs review.
export function CanvasKantPanel({
  row = null, imageId = null, format = null, onError, onGaaTil = null, tasterRef = null, stor = false, visning = 'begge',
}) {
  const data = useKanter();
  const [vis, setVis] = useState(null);
  const [busy, setBusy] = useState(false);
  const iid = imageId ?? row?.image_id;
  const fmt = format ?? row?.crop;
  const st = data?.liste.find((x) => x.imageId === iid && x.format === fmt) || null;
  const visNoegle = st ? `${st.status}|${st.afvigelse}|${st.kant}` : null;
  useEffect(() => {
    setVis(null);
    if (!st || (st.status !== 'review' && st.status !== 'approved')) return undefined;
    let live = true;
    invoke('kanter:preview', { imageId: st.imageId, format: st.format, langside: stor ? 2400 : 1400 })
      .then((v) => { if (live) setVis(v); })
      .catch(() => {});
    return () => { live = false; };
  }, [iid, fmt, visNoegle, stor]); // eslint-disable-line react-hooks/exhaustive-deps
  // Godkend eller afvis, og gaa videre til den naeste i Needs review.
  const noegle = { imageId: iid, format: fmt };
  const gaaTil = (x) => { if (x) onGaaTil?.(x); };
  const handling = async (kanal, videre) => {
    if (!st || busy) return;
    const naeste = videre ? naesteTilGodkendelse(data?.liste, noegle, 1, true) : null;
    setBusy(true);
    try {
      await invoke(kanal, { imageId: st.imageId, format: st.format });
      gaaTil(naeste);
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };
  // Tasterne i 4 Print (App kalder dem): A og R kun paa en beskaering der
  // skal godkendes, pilene i Needs review-listen. true = brugt.
  const tasterNu = (taste) => {
    if (!st || st.status !== 'review' || busy) return false;
    const k = taste.length === 1 ? taste.toLowerCase() : taste;
    if (k === 'a') { handling('kanter:godkend', true); return true; }
    if (k === 'r') { handling('kanter:afvis', true); return true; }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      const x = naesteTilGodkendelse(data?.liste, noegle, k === 'ArrowDown' ? 1 : -1);
      if (x) gaaTil(x);
      return true;
    }
    return false;
  };
  const tasterNuRef = useRef(tasterNu);
  tasterNuRef.current = tasterNu;
  useEffect(() => {
    if (!tasterRef) return undefined;
    const fn = (taste) => tasterNuRef.current(taste);
    tasterRef.current = fn;
    return () => { if (tasterRef.current === fn) tasterRef.current = null; };
  }, [tasterRef]);
  if (!data) return null;
  if (!st) {
    return (
      <>
        {!stor && <h4>Canvas edges</h4>}
        <KantHvorfor imageId={iid} />
      </>
    );
  }
  if (st.status === 'ask') {
    return (
      <div className="kant-panel">
        {!stor && <h4>Canvas edges</h4>}
        <p className="kant-status kant-status-ask">
          <strong>Is this a photograph?</strong> <FotoSpoergsmaal imageId={st.imageId} onError={onError} />
        </p>
        <p className="tom">Only photographs get canvas edges. The answer is saved as the work&apos;s category, as in Product.</p>
      </div>
    );
  }
  const ingenFlere = !data.antal.review && st.status !== 'review' && st.status !== 'notNeeded';
  const eksport = <KantEksport st={st} onError={onError} />;
  if (st.status === 'notNeeded') {
    return (
      <div className="kant-panel">
        {!stor && <h4>Canvas edges</h4>}
        <p className="kant-status kant-status-notNeeded">Not needed</p>
        <p className="tom">The work is not a photograph, so Prodigi&apos;s image wrap uses the outer {data.kantCm} cm as the sides.</p>
        {eksport}
      </div>
    );
  }
  return (
    <div className="kant-panel">
      {!stor && <h4>Canvas edges</h4>}
      <p className={`kant-status kant-status-${st.status}`}>
        {STATUS_NAVN[st.status]}
        {st.kant ? ` · ${st.kant} px on each side of the ${st.input?.bredde} × ${st.input?.hoejde} px input (${st.mindste.bredde} × ${st.mindste.hoejde} cm)` : ''}
      </p>
      {st.status === 'missing' && <p className="tom">The app is getting it ready for Firefly by itself.</p>}
      {st.status === 'ready' && !st.fejl && (
        <p className="tom">Waiting for Firefly: write <strong>lav kanterne</strong> in a Cowork task in the Claude app.</p>
      )}
      {st.fejl && <p className="kant-fejl">✕ {st.fejl}</p>}
      {st.flyttet && (
        <p className="kant-advarsel">⚠︎ The front has moved (difference {st.afvigelse}); there may be a step at the edge.</p>
      )}
      {st.status === 'review' && !st.flyttet && st.afvigelse != null && (
        <p className="tom">The front matches the input (difference {st.afvigelse}).</p>
      )}
      {vis && (
        <div className={stor ? `kant-vis stor vis-${visning}` : 'kant-vis'}>
          {(!stor || visning !== '3d') && (
            <div
              className="kant-hel"
              style={stor
                ? { aspectRatio: vis.forhold, width: `min(100%, calc(var(--kant-hoejde) * ${vis.forhold}))` }
                : { aspectRatio: vis.forhold }}
            >
              <img src={vis.url} alt={`${st.navn} expanded`} />
              <div className="kant-front" style={{ left: `${vis.front.x}%`, right: `${vis.front.x}%`, top: `${vis.front.y}%`, bottom: `${vis.front.y}%` }} />
            </div>
          )}
          {(!stor || visning !== 'flad') && (
            <Laerred vis={vis} mindste={st.mindste} maksH={stor ? Math.max(300, (typeof window === 'undefined' ? 900 : window.innerHeight) - 340) : 420} />
          )}
        </div>
      )}
      {stor && !vis && (st.status === 'review' || st.status === 'approved') && <p className="tom">Loading the preview …</p>}
      <div className="knapraekke">
        {st.status === 'review' && (
          <>
            <button
              className="primaer"
              disabled={busy}
              onClick={() => handling('kanter:godkend', true)}
              title="Approve and go to the next to review (A)"
            >
              {busy ? 'Making the canvas master …' : 'Approve & next'}
            </button>
            <button
              disabled={busy}
              onClick={() => handling('kanter:godkend', false)}
              title="Make the canvas master: the edges scaled up, with the print master on top as the front"
            >
              Approve
            </button>
            <button
              className="fare"
              disabled={busy}
              onClick={() => handling('kanter:afvis', true)}
              title="Reject and go to the next to review (R)"
            >
              Reject & next
            </button>
          </>
        )}
        {(st.status === 'review' || st.status === 'approved') && (
          <button
            className="fare"
            disabled={busy}
            onClick={() => handling('kanter:afvis', false)}
            title="Move the expanded file to rejected/ and make it Ready for AI again"
          >
            Reject
          </button>
        )}
        <button className="lille" onClick={() => invoke('kanter:aabn', { imageId: st.imageId, format: st.format }).catch(onError)}>
          Open folder
        </button>
      </div>
      {st.status === 'review' && (
        <p className="tom kant-genveje">A approve &amp; next · R reject &amp; next · ↑ ↓ previous / next in the list</p>
      )}
      {ingenFlere && <p className="kant-faerdig">✓ All canvas edges reviewed</p>}
      {st.status === 'approved' && (
        <>
          <p className="tom">{st.canvasMaster ? `${st.canvasMaster.split(/[\\/]/).pop()} in Print files. Only for print, never sent to the shop.` : 'The canvas master is missing.'}</p>
          {st.gigapixel && (
            <p className={st.gigapixel.status === 'stor' ? 'kant-advarsel kant-giga-status for-stor'
              : st.gigapixel.forstoerret ? 'tom kant-giga-status' : 'kant-advarsel kant-giga-status'}
            >
              {st.gigapixel.status === 'stor' ? '✕ ' : st.gigapixel.forstoerret ? '✓ ' : '⚠︎ '}{kantGigaTekst(st.gigapixel)}
              {st.gigapixel.frontKilde ? ` · Front: ${st.gigapixel.frontKilde}` : ''}
              {(!st.gigapixel.forstoerret || st.gigapixel.status === 'stor') && (
                <>
                  {' '}
                  <button className="link" disabled={busy} onClick={() => sendKanterTilGigapixel([st], onError)}>Enlarge in Gigapixel</button>
                </>
              )}
            </p>
          )}
          {eksport}
        </>
      )}
    </div>
  );
}

// Hvorfor en beskaering ikke har kanter, fra appen selv.
function KantHvorfor({ imageId }) {
  const [grunde, setGrunde] = useState(null);
  useEffect(() => {
    let live = true;
    if (imageId == null) return undefined;
    const hent = () => invoke('kanter:hvorfor', { imageId }).then((l) => { if (live) setGrunde(l); }).catch(() => {});
    hent();
    const af = onEvent((evt) => { if (evt.type === 'kanter' || evt.type === 'changed') hent(); });
    return () => { live = false; af?.(); };
  }, [imageId]);
  if (!grunde) return null;
  if (!grunde.length) return <p className="tom">No canvas edges for this crop.</p>;
  return (
    <ul className="kant-hvorfor">
      {grunde.map((g) => <li key={g}>{g}</li>)}
    </ul>
  );
}

// Canvas file i Product og Shop: hver beskaering paa vaerket med dens
// status, og eksporten for de godkendte og dem der ikke har brug for kant.
export function CanvasFil({ imageId, onError }) {
  const [liste, setListe] = useState(null);
  useEffect(() => {
    let live = true;
    const hent = () => invoke('kanter:vaerk', { imageId })
      .then((l) => { if (live) setListe(Array.isArray(l) ? l : []); })
      .catch(() => {});
    hent();
    const af = onEvent((evt) => { if (evt.type === 'kanter' || evt.type === 'changed') hent(); });
    return () => { live = false; af?.(); };
  }, [imageId]);
  if (!liste?.length) return null;
  return (
    <div className="canvas-fil">
      <h4>Canvas file</h4>
      {liste.map((st) => (
        <div key={st.format} className="canvas-fil-linje">
          <p className={`kant-status kant-status-${st.status}`}>
            {st.format} · {STATUS_NAVN[st.status]}
            {st.status === 'ask' ? ' (choose the category: is it a photograph?)' : ''}
            {st.status !== 'approved' && st.status !== 'notNeeded' && st.status !== 'ask' ? ' (approve the edges in Canvas first)' : ''}
            {st.status !== 'notNeeded' && <>{' '}<button className="link" onClick={() => aabnCanvas(st)}>Open in Canvas</button></>}
          </p>
          {(st.status === 'approved' || st.status === 'notNeeded') && <KantEksport st={st} onError={onError} />}
        </div>
      ))}
    </div>
  );
}
