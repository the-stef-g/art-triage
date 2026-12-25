import { invoke } from '../api';
import { formatBytes, formatDate, fileName, erEditFil } from '../util';
import { VaerkNavn } from './WorkPanel';

// Sort: bedoemmelsen staar i bjaelken under fanerne i stedet for i en
// hoejre kolonne, saa billedet i midten faar hele bredden. Til venstre
// knapperne med deres taster, i midten filen og til hoejre titlen.
//
// Knappen siger hvad den goer (Approve), og naar billedet har den
// bedoemmelse, hvad det er (Approved) og staar i bedoemmelsens farve.
const KNAPPER = [
  { tast: 'A', rating: 'godkendt', goer: 'Approve', er: 'Approved' },
  { tast: 'C', rating: 'kandidat', goer: 'Candidate', er: 'Candidate', title: 'Good subject, but needs editing before it can be decided' },
  { tast: 'X', rating: 'kasseret', goer: 'Discard', er: 'Discarded' },
];

export default function SortBjaelke({ row, selectedCount, act, onError, filter, setFilter }) {
  // Chipsene er visninger, ikke afkrydsninger: der vises én ad gangen.
  // Foer kunne de staa taendt samtidig og skaere hinanden bort, saa man
  // kunne ende med et tomt grid uden at kunne se hvorfor.
  //
  // "Show discarded" er med i raekken. Den er teknisk set en anden slags
  // spoergsmaal, men den staar mellem de andre og skal opfoere sig som
  // dem. Den viser nu kun de kasserede, i stedet for at laegge dem oven i
  // den visning man var i.
  //
  // Fasen bestemmer resten: Approved, Edits og Finished er nu faser.
  const VISNINGER = ['kunKandidater', 'kunKasserede'];

  const visKun = (key) => setFilter((f) => {
    const aktiv = f[key];
    const ryddet = Object.fromEntries(VISNINGER.map((k) => [k, false]));
    // Klik paa den aktive knap slukker den igen, saa man kommer tilbage
    // til at se det hele.
    const nyt = { ...f, ...ryddet, [key]: !aktiv };
    // Kasserede er skjult som standard, saa den visning skal ogsaa slaa
    // synligheden til, ellers ville den vise ingenting.
    nyt.visKasserede = nyt.kunKasserede;
    return nyt;
  });

  const harValg = Boolean(row);
  const iArbejde = row?.rel_path?.startsWith('Approved/');
  const finder = () => {
    if (iArbejde) invoke('img:openWorkFolder', { versionId: row.version_id }).catch(onError);
    else act.reveal();
  };
  return (
    <div className="sort-bjaelke">
      <div className="sort-knapper">
        {KNAPPER.map((k) => {
          const aktiv = row?.rating === k.rating;
          return (
            <button
              key={k.tast}
              className={`handling${aktiv ? ` aktiv-${k.rating}` : ''}`}
              disabled={!harValg}
              onClick={() => act.setRating(k.rating)}
              title={k.title || `${k.goer} the active image (${k.tast})`}
            >
              <span className="tast">{k.tast}</span>
              <span className="handlingsnavn">{aktiv ? k.er : k.goer}</span>
            </button>
          );
        })}
        <button
          className="handling"
          disabled={!harValg}
          onClick={() => act.setRating('ubedomt')}
          title="Clear the rating of the active image (U)"
        >
          <span className="tast">U</span>
          <span className="handlingsnavn">Clear</span>
        </button>
        <button className="handling uden-tast" disabled={!harValg} onClick={finder}>Show in Finder</button>
        {row && erEditFil(row.rel_path) && selectedCount <= 1 && (
          <button className="handling uden-tast" onClick={act.sletEdit} title="Move only this edit to the Trash. The candidate and its other edits stay (shortcut X).">Delete this edit</button>
        )}
        {row?.rotation ? (
          <button className="handling uden-tast" onClick={() => act.rotate(0)} title="Remove the rotation saved on this image and go back to the automatic one">Reset rotation</button>
        ) : null}
        <span className="filtre">
          <button className={filter.kunKandidater ? 'chip aktiv' : 'chip'} onClick={() => visKun('kunKandidater')} title="Show candidates only">Candidates</button>
          <button className={filter.kunKasserede ? 'chip aktiv' : 'chip'} onClick={() => visKun('kunKasserede')} title="Show discarded only">Discarded</button>
        </span>
      </div>
      <div className="sort-info">
        {!row ? null : selectedCount > 1 ? (
          <span>{selectedCount} selected · the rating applies to the active image only</span>
        ) : (
          <>
            <span className="sort-filnavn" title={row.rel_path}>{fileName(row.rel_path)}</span>
            <span className="sort-meta">
              {' · '}{formatBytes(row.size)} · Last edit {formatDate(row.mtime)}
              {row.series_name ? ` · Series: ${row.series_name}` : ''}
            </span>
          </>
        )}
      </div>
      <div className="sort-titel">
        {/* Titlen bliver vaerkets mappe naar billedet godkendes. Et
            kasseret billede har ingen. */}
        {row && row.rating !== 'kasseret' && selectedCount <= 1 && (
          <VaerkNavn key={row.image_id} imageId={row.image_id} onError={onError} />
        )}
      </div>
    </div>
  );
}
