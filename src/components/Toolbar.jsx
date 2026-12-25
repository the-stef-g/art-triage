import { useEffect, useState } from 'react';
import { FANER, FASEFARVE, CANVAS_FARVE, genvejFor } from '../faser';
import { useKanter } from './CanvasKanter';

// Handlingerne paa det markerede, med den tast der goer det samme. Foer
// stod de kun som en liste i inspektoerens tomme tilstand, altsaa netop
// naar der ikke var noget at bruge dem paa. Her er de fremme hele tiden,
// og tasten staar paa knappen, saa genvejene laeres af sig selv.
//
// Hver fase har sine egne. Bedoemmelsen i fase 1 har sin egen bjaelke
// (SortBjaelke); i Edit, Crop og Product kan et vaerk kun kasseres.
const HANDLINGER = {
  2: [{ tast: 'X', navn: 'discard work' }],
  3: [{ tast: 'X', navn: 'discard work' }],
  5: [{ tast: 'X', navn: 'discard work' }],
};
// Space og Cmd+Z er ikke med. De sidder i fingrene i forvejen, og en
// knap til dem ville bare fylde i raekken.

export default function Toolbar({
  filter, setFilter, searchInfo, faseTal, act, harValg, version, aendrede = 0,
  canvasAktiv = false, onCanvas = null,
}) {
  const kanter = useKanter();
  const tilReview = kanter?.antal?.review || 0;
  const [text, setText] = useState(filter.search);

  useEffect(() => setText(filter.search), [filter.search]);

  // Søgningen kører når man trykker Enter eller efter en kort pause.
  useEffect(() => {
    const t = setTimeout(() => {
      if (text !== filter.search) setFilter((f) => ({ ...f, search: text }));
    }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // Knapperne kalder de samme handlinger som tasterne, saa der kun er ét
  // sted hvor det staar hvad fx "approve" goer.
  const koerHandling = (tast) => {
    switch (tast) {
      case 'A': act.setRating('godkendt'); break;
      case 'C': act.setRating('kandidat'); break;
      case 'X':
        if (filter.fase >= 2) act.discardWork();
        else act.setRating('kasseret');
        break;
      case 'U': act.setRating('ubedomt'); break;
      default: break;
    }
  };

  const handlinger = canvasAktiv ? [] : HANDLINGER[filter.fase] || [];
  return (
    <header className="toolbar">
      <div className="titel">Stef G Art{version && <span className="app-version">{version}</span>}</div>
      <nav className="faser">
        {FANER.map(([nr, navn]) => (nr === 'canvas' ? (
          // Canvas er ikke en fase: vaerkerne flytter ikke.
          <button
            key="canvas"
            className={canvasAktiv ? 'fase canvas-fane aktiv' : 'fase canvas-fane'}
            onClick={() => onCanvas?.()}
            title={`Canvas edges: review the AI edges of the photographs, large (Cmd+${genvejFor('canvas')})`}
            style={{ '--fasefarve': CANVAS_FARVE }}
          >
            <span className="fase-nr">⌘{genvejFor('canvas')}</span>
            Canvas
            {tilReview > 0 && <span className="antal" title={`${tilReview} canvas edge${tilReview === 1 ? '' : 's'} to review`}>{tilReview}</span>}
          </button>
        ) : (
          <button
            key={nr}
            className={filter.fase === nr && !canvasAktiv ? 'fase aktiv' : 'fase'}
            onClick={() => act.setFase(nr)}
            title={`${navn} (Cmd+${genvejFor(nr)})`}
            style={{ '--fasefarve': FASEFARVE[nr] }}
          >
            <span className="fase-nr">⌘{genvejFor(nr)}</span>
            {navn}
            {faseTal && faseTal[nr] > 0 && <span className="antal">{faseTal[nr]}</span>}
            {nr === 6 && aendrede > 0 && (
              <span className="antal aendret" title={`${aendrede} work${aendrede === 1 ? '' : 's'} changed since last sent to the shop`}>● {aendrede}</span>
            )}
          </button>
        )))}
      </nav>
      <div className="soegefelt">
        <input
          type="search"
          placeholder="Search your images, e.g. yellow flowers"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setFilter((f) => ({ ...f, search: text }));
          }}
        />
        {(filter.search || filter.keyword) && (
          <button
            className="lille"
            onClick={() => { setText(''); setFilter((f) => ({ ...f, search: '', keyword: null })); }}
          >
            Clear
          </button>
        )}
        {/* Sorteringen staar lige ved soegefeltet. */}
        <select
          value={filter.sort}
          onChange={(e) => setFilter((f) => ({ ...f, sort: e.target.value }))}
          title="Sort order"
        >
          <option value="navn">Name</option>
          <option value="dato">Modified</option>
        </select>
      </div>
      {searchInfo?.error && <span className="soegebesked">{searchInfo.error}</span>}
      {handlinger.length > 0 && (
      <div className="handlinger">
        {handlinger.map((h) => (
          <button
            key={h.tast}
            className="handling"
            disabled={!harValg}
            onClick={() => koerHandling(h.tast)}
            title={`${h.navn} — applies to the active image`}
          >
            <span className="tast">{h.tast}</span>
            <span className="handlingsnavn">{h.navn}</span>
          </button>
        ))}
      </div>
      )}
    </header>
  );
}
