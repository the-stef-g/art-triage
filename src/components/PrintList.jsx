import { useEffect, useRef, useState } from 'react';
import { invoke, thumbUrl } from '../api';
import { fileName, foraeldetTekster, formatBytes } from '../util';
import { forstoerrelseStatus, gigapixelMaal } from '../printmaal';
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
export default function PrintList({
  rows, grupper, selected, active, setSelected, setActive, ankerRef, thumbRev, dataRev,
  foer = null, aktivKant = null, onAktivKant = null,
}) {
  const [maal, setMaal] = useState({});
  // Den lange side af det stoerste print i hvert format, fra prislisten.
  const [langsider, setLangsider] = useState({});
  const listeRef = useRef(null);
  const igang = usePrintIgang();
  // For store forstoerrelser (maalt bagud, ogsaa vaerker i shoppen).
  const [forStore, setForStore] = useState(null);

  // Maalene paa beskaeringerne og deres -giga-filer, i pixels.
  useEffect(() => {
    const filer = [];
    for (const r of rows) {
      filer.push({ id: r.file_id, mtime: r.mtime });
      if (r.giga_fil) filer.push({ id: r.giga_fil.id, mtime: r.giga_fil.mtime });
    }
    let aktuel = true;
    invoke('print:maal', { filer })
      .then((res) => {
        if (!aktuel) return;
        setMaal(res.maal || {});
        setLangsider(res.langsider || {});
      })
      .catch(() => {});
    return () => { aktuel = false; };
  }, [rows, dataRev]);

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
    ankerRef.current = rows.indexOf(r);
    setSelected([r.version_id]);
    setActive(r.version_id);
  };

  useEffect(() => {
    listeRef.current?.querySelector('.print-linje.aktiv')?.scrollIntoView({ block: 'nearest' });
  }, [active, kantNoegle(aktivKant)]); // eslint-disable-line react-hooks/exhaustive-deps

  const klik = (r, i, e) => {
    if (e.shiftKey) {
      const anker = Math.max(0, Math.min(rows.length - 1, ankerRef.current));
      setSelected(rows.slice(Math.min(anker, i), Math.max(anker, i) + 1).map((x) => x.version_id));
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
  const plads = new Map(rows.map((r, i) => [r.version_id, i]));

  // Maalet og forstoerrelsen for én beskaering. Kun maalet (±1 %) er
  // rigtigt: for lille er gul, for stor er roed.
  const tilstand = (r) => {
    const token = r.crop ? r.crop.replace(':', '-') : null;
    const maalet = gigapixelMaal(token, token ? langsider[token] : null);
    const krop = maal[r.file_id];
    const giga = r.giga_fil ? maal[r.giga_fil.id] : null;
    const stor = giga && krop && giga.bredde * giga.hoejde > krop.bredde * krop.hoejde;
    return { maalet, krop, giga, stor, status: stor ? forstoerrelseStatus(giga, maalet) : null };
  };

  return (
    <div className="print-liste" ref={listeRef}>
      {foer}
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
        return (
          <section className="print-vaerk" key={g.imageId} aria-label={g.navn}>
            <div className="print-vaerk-top">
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
            </div>
            {g.rows.map((r) => {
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
            {g.kanter.map((x) => (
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
