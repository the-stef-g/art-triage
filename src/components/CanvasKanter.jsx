import { useEffect, useState } from 'react';
import { invoke, onEvent } from '../api';

// Canvas-kanter (electron/lib/canvasKanter.mjs): listen i sidebjaelken i
// 4 Print, og panelet for den valgte beskaering i inspektoeren.

const STATUS_NAVN = {
  missing: 'Missing', ready: 'Ready for AI', review: 'Needs review', approved: 'Approved',
};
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

export function CanvasKanterSektion({ onVaelg }) {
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
        Each crop is expanded by {data.kantCm} cm on every side for the canvas wrap, by Firefly outside the app.
        The front stays the original.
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
              <button className="link" onClick={() => onVaelg?.(x.versionId)} title={x.fejl || ''}>
                {x.navn}{x.fejl ? ' ⚠︎' : ''}{x.flyttet ? ' · moved' : ''}
              </button>
            </li>
          ))}
          {!(grupper.find(([s]) => s === aaben)?.[1] || []).length && <li className="tom">None</li>}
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
// skraat. Siderne er filens kanter.
function Laerred({ vis }) {
  const B = 220;
  const H = B / vis.forhold;
  const fx = vis.front.x / 100;
  const fy = vis.front.y / 100;
  // Forsiden i den udvidede fil, i procent af hele filen.
  const front = { w: B * (1 - 2 * fx), h: H * (1 - 2 * fy) };
  const dybde = Math.max(8, front.w * (fx / (1 - 2 * fx)));
  const bg = (x, y) => ({
    backgroundImage: `url(${vis.url})`,
    backgroundSize: `${B}px ${H}px`,
    backgroundPosition: `${-x}px ${-y}px`,
  });
  return (
    <div className="laerred-scene" style={{ height: front.h + dybde + 30 }}>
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

// Panelet i 4 Print for den valgte beskaering.
export function CanvasKantPanel({ row, onError }) {
  const data = useKanter();
  const [vis, setVis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stoerrelse, setStoerrelse] = useState('');
  const [besked, setBesked] = useState(null);
  const st = data?.liste.find((x) => x.imageId === row.image_id && x.format === row.crop) || null;
  const visNoegle = st ? `${st.status}|${st.afvigelse}|${st.kant}` : null;
  useEffect(() => {
    setVis(null);
    if (!st || (st.status !== 'review' && st.status !== 'approved')) return undefined;
    let live = true;
    invoke('kanter:preview', { imageId: st.imageId, format: st.format })
      .then((v) => { if (live) setVis(v); })
      .catch(() => {});
    return () => { live = false; };
  }, [row.image_id, row.crop, visNoegle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBesked(null); setStoerrelse(''); }, [row.image_id, row.crop]);
  if (!data) return null;
  if (!st) {
    return (
      <>
        <h4>Canvas edges</h4>
        <p className="tom">No canvas edges for this crop: the work is not sold as prints, the format has no canvas, or it is turned off.</p>
      </>
    );
  }
  const goer = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError?.(err);
    } finally {
      setBusy(false);
    }
  };
  const valgt = stoerrelse ? st.stoerrelser.find((x) => `${x.bredde}x${x.hoejde}` === stoerrelse) : null;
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
          <Laerred vis={vis} />
        </div>
      )}
      <div className="knapraekke">
        {st.status === 'review' && (
          <button
            className="primaer"
            disabled={busy}
            onClick={() => goer(() => invoke('kanter:godkend', { imageId: st.imageId, format: st.format }))}
            title="Make the canvas master: the edges scaled up, with the print master on top as the front"
          >
            {busy ? 'Making the canvas master …' : 'Approve'}
          </button>
        )}
        {(st.status === 'review' || st.status === 'approved') && (
          <button
            className="fare"
            disabled={busy}
            onClick={() => goer(() => invoke('kanter:afvis', { imageId: st.imageId, format: st.format }))}
            title="Move the expanded file to rejected/ and make it Ready for AI again"
          >
            Reject
          </button>
        )}
        <button className="lille" onClick={() => invoke('kanter:aabn', { imageId: st.imageId, format: st.format }).catch(onError)}>
          Open folder
        </button>
      </div>
      {st.status === 'approved' && (
        <>
          <p className="tom">{st.canvasMaster ? `${st.canvasMaster.split(/[\\/]/).pop()} in Print files. Only for print, never sent to the shop.` : 'The canvas master is missing.'}</p>
          <div className="knapraekke kant-eksport">
            <select value={stoerrelse} onChange={(e) => setStoerrelse(e.target.value)}>
              <option value="">Size …</option>
              {st.stoerrelser.map((x) => (
                <option key={`${x.bredde}x${x.hoejde}`} value={`${x.bredde}x${x.hoejde}`}>{x.bredde} × {x.hoejde} cm</option>
              ))}
            </select>
            <button
              disabled={busy || !valgt || !st.canvasMaster}
              onClick={() => goer(async () => {
                setBesked(null);
                const res = await invoke('kanter:eksporter', { imageId: st.imageId, format: st.format, stoerrelse: valgt });
                setBesked({
                  ok: !res.forStor,
                  tekst: `${res.fil.split(/[\\/]/).pop()} · ${res.bredde} × ${res.hoejde} px · ${Math.round(res.bytes / 1e6)} MB`
                    + (res.forStor ? ' · over Prodigi\'s 300 MB' : ''),
                });
              })}
              title="The front plus the edge on every side at this size, in the work's print folder under the canvas edges folder"
            >
              Export canvas file
            </button>
          </div>
          {besked && <p className={`shop-fremdrift ${besked.ok ? 'ok' : 'fejl'}`} role="status">{besked.ok ? '✓' : '⚠︎'} {besked.tekst}</p>}
        </>
      )}
    </div>
  );
}
