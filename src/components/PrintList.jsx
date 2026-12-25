import { useEffect, useRef, useState } from 'react';
import { invoke, thumbUrl } from '../api';
import { fileName, foraeldetTekster, formatBytes } from '../util';
import { IGANG_TEKST, usePrintIgang } from '../printIgang';
import { kantNoegle, taelForstoerrede } from '../printGrupper';
import { KantGigaLinje } from './CanvasKanter';

const px = (m) => (m ? `${m.bredde} × ${m.hoejde}` : '…');
// Prodigis graense for en printfil (1 MB = 1.000.000 bytes, som i Finder).
const MAKS_PRINT = 300 * 1000 * 1000;
const str = (bytes) => (bytes ? <span className="stoerrelse">{formatBytes(bytes)}</span> : null);

// Fase 4 som en liste: én linje pr. beskaering, med det Gigapixel skal
// forstoerre til, hvor stor forstoerrelsen er, og om printfilen er lavet.
// Saa kan det ses med det samme, hvad der mangler. Markeringen virker som i
// grid'et: klik, Cmd+klik og Skift+klik.
//
// Linjerne staar samlet pr. vaerk (grupper fra printGrupper.js): foerst
// beskaeringerne, saa vaerkets canvas-kanter. rows er de samme beskaeringer
// i samme raekkefoelge. En kant er enten den aktive linje eller ej; der er
// kun én markering i hele listen.
//
// Et vaerk kan klappes sammen til sin overskrift (lukkede, se printFold.js).
// synlige er beskaeringerne i de aabne vaerker; markeringen regner i dem.
export default function PrintList({
  rows, grupper, selected, active, setSelected, setActive, ankerRef, thumbRev, dataRev,
  aktivKant = null, onAktivKant = null,
  synlige, lukkede, tilstand, onFold, onLukFaerdige, onAabnAlle, kanLukke = false,
}) {
  const listeRef = useRef(null);
  const igang = usePrintIgang();
  // For store forstoerrelser (maalt bagud, ogsaa vaerker i shoppen).
  const [forStore, setForStore] = useState(null);

  useEffect(() => {
    let aktuel = true;
    invoke('print:forStore').then((res) => { if (aktuel) setForStore(res); }).catch(() => {});
    return () => { aktuel = false; };
  }, [rows, dataRev]);
  const forStoreRows = rows.filter((r) => r.for_stor);
  // Naeste beskaering med en for stor forstoerrelse, efter den aktive.
  const naeste = () => {
    if (!forStoreRows.length) return;
    const i = rows.findIndex((r) => r.version_id === active);
    const r = rows.slice(i + 1).find((x) => x.for_stor) || forStoreRows[0];
    ankerRef.current = Math.max(0, synlige.indexOf(r));
    setSelected([r.version_id]);
    setActive(r.version_id);
  };

  useEffect(() => {
    listeRef.current?.querySelector('.print-linje.aktiv')?.scrollIntoView({ block: 'nearest' });
  }, [active, kantNoegle(aktivKant), lukkede]); // eslint-disable-line react-hooks/exhaustive-deps

  const klik = (r, i, e) => {
    if (e.shiftKey) {
      const anker = Math.max(0, Math.min(synlige.length - 1, ankerRef.current));
      setSelected(synlige.slice(Math.min(anker, i), Math.max(anker, i) + 1).map((x) => x.version_id));
    } else if (e.metaKey || e.ctrlKey) {
      ankerRef.current = i;
      setSelected((sel) => (sel.includes(r.version_id)
        ? sel.filter((id) => id !== r.version_id)
        : [...sel, r.version_id]));
    } else {
      ankerRef.current = i;
      setSelected([r.version_id]);
    }
    setActive(r.version_id);
  };

  const valgt = new Set(selected);
  const plads = new Map(synlige.map((r, i) => [r.version_id, i]));

  return (
    <div className="print-liste" ref={listeRef}>
      {forStoreRows.length > 0 && (
        <div className="for-store-linje" role="status">
          <span>
            <strong>{forStoreRows.length} {forStoreRows.length === 1 ? 'enlargement is' : 'enlargements are'} larger than needed</strong>
            {forStore?.bytes ? ` · ${formatBytes(forStore.bytes)}` : ''}
            <span className="hint"> Send each to Gigapixel again; the too-large file goes to the Trash.</span>
          </span>
          <button type="button" onClick={naeste}>Next</button>
        </div>
      )}
      {grupper.length > 0 && (
        <div className="print-fold">
          <button type="button" className="lille" disabled={!kanLukke} onClick={onLukFaerdige} title="Collapse every work where all files are enlarged">Collapse finished</button>
          <button type="button" className="lille" disabled={!grupper.some((g) => lukkede.has(g.imageId))} onClick={onAabnAlle}>Expand all</button>
        </div>
      )}
      <div className="print-linje hoved" role="row">
        <span />
        <span>Crop</span>
        <span>Crop size</span>
        <span>Gigapixel target</span>
        <span>Enlarged</span>
        <span>Print file</span>
      </div>
      {grupper.length === 0 && <p className="tom">No crops yet. Make them under Crop.</p>}
      {grupper.map((g) => {
        const antal = taelForstoerrede(g, (r) => tilstand(r).status);
        const lukket = lukkede.has(g.imageId);
        // Lukket ses kun overskriften, med ringen for en fil der laves.
        const trinLukket = lukket
          ? g.rows.map((r) => igang.get(r.rel_path)).concat(g.kanter.map((x) => igang.get(kantNoegle(x)))).find(Boolean)
          : null;
        const billede = g.rows[0]
          ? thumbUrl(g.rows[0].file_id, g.rows[0].mtime, 128, g.rows[0].rotation)
          : g.kanter[0]?.thumb?.fileId ? thumbUrl(g.kanter[0].thumb.fileId, g.kanter[0].thumb.mtime, 128, g.kanter[0].thumb.rotation) : null;
        return (
          <section className={`print-vaerk ${lukket ? 'lukket' : ''}`} key={g.imageId} aria-label={g.navn}>
            <button
              type="button"
              className="print-vaerk-top"
              aria-expanded={!lukket}
              onClick={() => onFold(g.imageId)}
              title={lukket ? 'Show the files of this work' : 'Collapse this work'}
            >
              <span className="fold-pil" aria-hidden="true">{lukket ? '▸' : '▾'}</span>
              {lukket && billede && <img key={thumbRev} src={billede} alt="" draggable={false} />}
              <strong>{g.navn}</strong>
              {antal.alle > 0 && (
                <span className={antal.ok === antal.alle ? 'ok' : ''}>
                  {antal.ok === antal.alle ? '✓ ' : ''}{antal.ok} of {antal.alle} enlarged
                </span>
              )}
              {g.ikkeKlar > 0 && (
                <span className="ikke-klar" title="Waiting in Canvas: not made or not approved yet">
                  {g.ikkeKlar} canvas {g.ikkeKlar === 1 ? 'edge' : 'edges'} not ready
                </span>
              )}
              {g.spoerg && <span className="ikke-klar" title="Only photographs get canvas edges. Answer under Canvas.">Is it a photograph? Answer in Canvas</span>}
              {trinLukket && <span className="arbejder" role="status" title={IGANG_TEKST[trinLukket]} aria-label={IGANG_TEKST[trinLukket]} />}
            </button>
            {!lukket && g.rows.map((r) => {
              const { maalet, krop, giga, stor, status } = tilstand(r);
              const nok = status === 'ok';
              const forStor = status === 'stor';
              const trin = igang.get(r.rel_path);
              return (
                <div
                  key={r.version_id}
                  role="row"
                  className={`print-linje ${valgt.has(r.version_id) ? 'valgt' : ''} ${r.version_id === active ? 'aktiv' : ''} ${r.foraeldet ? 'foraeldet' : ''}`}
                  onClick={(e) => klik(r, plads.get(r.version_id) ?? 0, e)}
                >
                  <img key={thumbRev} src={thumbUrl(r.file_id, r.mtime, 512, r.rotation)} alt="" draggable={false} />
                  <span className="navn" title={r.rel_path}>
                    <span className="navn-linje">
                      {fileName(r.rel_path)}
                      <span className="badge beskaering">{r.crop}</span>
                      {r.klar_product && <span className="badge klar-product" title="All crops have print files: the work is in Product">✓ Product</span>}
                    </span>
                    {r.foraeldet && <span className="foraeldet-tekst">{foraeldetTekster(r.foraeldet)[0]}</span>}
                  </span>
                  <span className="tal">{px(krop)}{str(r.size)}</span>
                  <span className="tal">{maalet ? px(maalet) : '–'}</span>
                  <span
                    className={`tal ${!r.giga_fil ? 'mangler' : nok ? 'ok' : forStor ? 'for-stor' : stor ? 'halv' : 'mangler'}`}
                    title={forStor ? `Too large: should be ${px(maalet)}` : undefined}
                  >
                    {!r.giga_fil ? 'Not sent' : !stor ? 'Not yet' : `${nok ? '✓' : forStor ? '✕' : '○'} ${px(giga)}`}
                    {forStor && <span className="stoerrelse">Too large: should be {px(maalet)}</span>}
                    {r.giga_fil && str(r.giga_fil.size)}
                  </span>
                  <span className={!r.printfil ? 'mangler' : r.printfil.bytes > MAKS_PRINT ? 'for-stor' : 'ok'}>
                    {r.printfil ? `${r.printfil.bytes > MAKS_PRINT ? '✕' : '✓'} ${fileName(r.printfil.rel)}` : (trin ? null : '○')}
                    {trin && <span className="arbejder" role="status" title={IGANG_TEKST[trin]} aria-label={IGANG_TEKST[trin]} />}
                    {r.printfil && str(r.printfil.bytes)}
                    {r.printfil && r.printfil.bytes > MAKS_PRINT && <span className="stoerrelse">Over Prodigi&apos;s 300 MB</span>}
                  </span>
                </div>
              );
            })}
            {!lukket && g.kanter.map((x) => (
              <KantGigaLinje
                key={kantNoegle(x)}
                x={x}
                aktiv={kantNoegle(x) === kantNoegle(aktivKant)}
                trin={igang.get(kantNoegle(x))}
                onAktiv={onAktivKant}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}
