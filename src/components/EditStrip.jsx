import { useEffect, useRef } from 'react';
import { thumbUrl } from '../api';

// Edit: billederne i samme raekkefoelge som grid'et, under baade grid'et
// og den store visning, som filmstriben i Sort. Den viser det, der staar i
// Edit lige nu (mappe, serie og filtre gaelder ogsaa her).
export default function EditStrip({ rows, active, thumbRev, onSelect }) {
  const stripRef = useRef(null);

  // Det aktive billede holdes inde i synsfeltet.
  useEffect(() => {
    const el = stripRef.current?.querySelector('.film-billede.aktiv');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [active, rows]);

  if (!rows.length) return null;
  return (
    <div className="filmstrip edit-strip" ref={stripRef}>
      {rows.map((r, i) => {
        const navn = r.rel_path.slice(r.rel_path.lastIndexOf('/') + 1);
        return (
          <button
            key={r.version_id}
            className={`film-billede ${r.version_id === active ? 'aktiv' : ''} ${r.rating === 'kandidat' ? 'kandidat' : ''}`}
            title={`${i + 1}. ${r.rel_path}${r.rating === 'kandidat' ? ' (Candidate)' : ''}`}
            onClick={() => onSelect(r.version_id, i)}
          >
            <img
              key={thumbRev}
              src={thumbUrl(r.file_id, r.mtime, 512, r.rotation)}
              alt={navn}
              loading="lazy"
              draggable={false}
            />
            {r.rating === 'kandidat' && <span className="film-maerke" title="Candidate">?</span>}
          </button>
        );
      })}
    </div>
  );
}
