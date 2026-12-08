import { useEffect, useRef, useState } from 'react';
import { invoke, onEvent } from '../api';
import { naesteTilGodkendelse } from '../kantNav';

// Canvas-kanter (electron/lib/canvasKanter.mjs): listen i sidebjaelken i
// 4 Print, og panelet for den valgte beskaering i inspektoeren.

const STATUS_NAVN = {
  missing: 'Missing', ready: 'Ready for AI', review: 'Needs review', approved: 'Approved', notNeeded: 'Not needed',
};
// Den synlige side af lærredet; de sidste 0,2 cm af kanten gaar om bag
// paa blindrammen.
const SIDE_CM = 3.8;
const RAEKKEFOELGE = ['review', 'ready', 'missing', 'approved'];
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

// valgt er beskaeringen der vises i sektionens eget panel (et vaerk der
// ikke staar i Print-listen, fx i Product eller Shop); onVaelg faar et
// element fra listen.
export function CanvasKanterSektion({
  onVaelg, valgt = null, onLuk = null, onError = null, tasterRef = null,
}) {
  const data = useKanter();
  const [besked, setBesked] = useState(null);
  const [aaben, setAaben] = useState('review');
  const [busy, setBusy] = useState(false);
  const goer = async (navn, fn) => {
    setBusy(true);
    try {
      setBesked({ ok: true, tekst: await fn() });
    } catch (err) {
      setBesked({ ok: false, tekst: `${navn}: ${fejlTekst(err)}` });
    } finally {
      setBusy(false);
    }
  };
  const gemTal = (felt) => (e) => {
    const v = Number(String(e.target.value).replace(',', '.'));
    if (Number.isFinite(v) && v >= 0 && v !== data?.[felt]) invoke('kanter:indstillinger', { patch: { [felt]: v } }).catch(() => {});
  };
  if (!data) return null;
  const grupper = RAEKKEFOELGE.map((s) => [s, data.liste.filter((x) => x.status === s)]);
  return (
    <section className="canvas-kanter">
      <h3>Canvas edges</h3>
      <p className="tom">
        Each photograph&apos;s crop is expanded by {data.kantCm} cm on every side for the canvas wrap, by Firefly outside the app.
        The front stays the original. Other works need no edges.
      </p>
      <ul className="kant-antal">
        {grupper.map(([s, l]) => (
          <li key={s} className={`kant-status-${s}`}>
            <button
              className={`lille ${aaben === s ? 'aktiv' : ''}`}
              onClick={() => setAaben(aaben === s ? null : s)}
            >
              {STATUS_NAVN[s]} <span className="antal">{l.length}</span>
            </button>
          </li>
        ))}
      </ul>
      {aaben && (
        <ul className="kant-liste">
          {(grupper.find(([s]) => s === aaben)?.[1] || []).map((x) => (
            <li key={`${x.imageId}-${x.format}`}>
              <button
                className={`link ${valgt && valgt.imageId === x.imageId && valgt.format === x.format ? 'aktiv' : ''}`}
                onClick={() => onVaelg?.(x)}
                title={x.fejl || ''}
              >
                {x.navn}{x.fejl ? ' ⚠︎' : ''}{x.flyttet ? ' · moved' : ''}
              </button>
            </li>
          ))}
          {!(grupper.find(([s]) => s === aaben)?.[1] || []).length && (
            <li className="tom">{aaben === 'review' ? 'All canvas edges reviewed' : 'None'}</li>
          )}
        </ul>
      )}
      <div className="knapraekke">
        <button
          disabled={busy || !data.antal.ready}
          onClick={() => goer('Not copied', async () => {
            const n = await invoke('kanter:kopierKlar');
            return `Copied ${n} name${n === 1 ? '' : 's'} ready for AI`;
          })}
          title="Copy the names of every crop that is Ready for AI, one per line, to give to Claude"
        >
          Copy ready list
        </button>
        <button
          disabled={busy}
          onClick={() => goer('Not checked', async () => {
            const { tjekket } = await invoke('kanter:tjek');
            return tjekket ? `Checked ${tjekket} expanded file${tjekket === 1 ? '' : 's'}` : 'Nothing new in the folder';
          })}
        >
          Check folder
        </button>
        <button
          disabled={busy}
          onClick={() => goer('Not prepared', async () => {
            const { lavet } = await invoke('kanter:forbered');
            return lavet ? `Made ${lavet} input file${lavet === 1 ? '' : 's'}` : 'Every crop has its input';
          })}
          title="Make input.jpg and job.json for every crop that has none, or whose crop is newer"
        >
          Prepare canvas edges
        </button>
      </div>
      {besked && <p className={`shop-fremdrift ${besked.ok ? 'ok' : 'fejl'}`} role="status">{besked.ok ? '✓' : '✕'} {besked.tekst}</p>}
      {valgt && (
        <div className="kant-sektion-panel">
          <div className="kant-sektion-top">
            <strong>{data.liste.find((x) => x.imageId === valgt.imageId && x.format === valgt.format)?.navn || ''}</strong>
            <button className="lille" onClick={() => onLuk?.()} title="Close">×</button>
          </div>
          <CanvasKantPanel
            imageId={valgt.imageId}
            format={valgt.format}
            onError={onError}
            onGaaTil={onVaelg}
            tasterRef={tasterRef}
          />
        </div>
      )}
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
    </section>
  );
}

// En enkel 3D-visning af lærredet: forsiden, hoejre side og toppen, set
// skraat, paa en lys flade, saa en moerk kant kan ses. Siderne er de
// inderste 3,8 cm af filens kanter, i forhold til forsiden ved den mindste
// stoerrelse. Bredden foelger billedet over den.
function Laerred({ vis, mindste }) {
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
  const maksH = 420;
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
  row = null, imageId = null, format = null, onError, onGaaTil = null, tasterRef = null,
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
    invoke('kanter:preview', { imageId: st.imageId, format: st.format })
      .then((v) => { if (live) setVis(v); })
      .catch(() => {});
    return () => { live = false; };
  }, [iid, fmt, visNoegle]); // eslint-disable-line react-hooks/exhaustive-deps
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
        <h4>Canvas edges</h4>
        <p className="tom">No canvas edges for this crop: the work is not sold as prints, the format has no canvas, or it is turned off.</p>
      </>
    );
  }
  const ingenFlere = !data.antal.review && st.status !== 'review' && st.status !== 'notNeeded';
  const eksport = <KantEksport st={st} onError={onError} />;
  if (st.status === 'notNeeded') {
    return (
      <div className="kant-panel">
        <h4>Canvas edges</h4>
        <p className="kant-status kant-status-notNeeded">Not needed</p>
        <p className="tom">The work is not a photograph, so Prodigi&apos;s image wrap uses the outer {data.kantCm} cm as the sides.</p>
        {eksport}
      </div>
    );
  }
  return (
    <div className="kant-panel">
      <h4>Canvas edges</h4>
      <p className={`kant-status kant-status-${st.status}`}>
        {STATUS_NAVN[st.status]}
        {st.kant ? ` · ${st.kant} px on each side of the ${st.input?.bredde} × ${st.input?.hoejde} px input (${st.mindste.bredde} × ${st.mindste.hoejde} cm)` : ''}
      </p>
      {st.status === 'missing' && <p className="tom">The input is made by itself after a scan, or with Prepare canvas edges in the sidebar.</p>}
      {st.status === 'ready' && !st.fejl && (
        <p className="tom">Waiting for Firefly: save the result as «{st.navn} expanded.png» in the work&apos;s folder.</p>
      )}
      {st.fejl && <p className="kant-fejl">✕ {st.fejl}</p>}
      {st.flyttet && (
        <p className="kant-advarsel">⚠︎ The front has moved (difference {st.afvigelse}); there may be a step at the edge.</p>
      )}
      {st.status === 'review' && !st.flyttet && st.afvigelse != null && (
        <p className="tom">The front matches the input (difference {st.afvigelse}).</p>
      )}
      {vis && (
        <div className="kant-vis">
          <div className="kant-hel" style={{ aspectRatio: vis.forhold }}>
            <img src={vis.url} alt={`${st.navn} expanded`} />
            <div className="kant-front" style={{ left: `${vis.front.x}%`, right: `${vis.front.x}%`, top: `${vis.front.y}%`, bottom: `${vis.front.y}%` }} />
          </div>
          <Laerred vis={vis} mindste={st.mindste} />
        </div>
      )}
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
        <p className="tom kant-genveje">A approve &amp; next · R reject &amp; next · ↑ ↓ previous / next to review</p>
      )}
      {ingenFlere && <p className="kant-faerdig">✓ All canvas edges reviewed</p>}
      {st.status === 'approved' && (
        <>
          <p className="tom">{st.canvasMaster ? `${st.canvasMaster.split(/[\\/]/).pop()} in Print files. Only for print, never sent to the shop.` : 'The canvas master is missing.'}</p>
          {eksport}
        </>
      )}
    </div>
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
            {st.status !== 'approved' && st.status !== 'notNeeded' ? ' (approve the edges under 4 Print first)' : ''}
          </p>
          {(st.status === 'approved' || st.status === 'notNeeded') && <KantEksport st={st} onError={onError} />}
        </div>
      ))}
    </div>
  );
}
