import { useEffect, useRef, useState } from 'react';
import { invoke } from '../api';

// Master er det sidste i Edit, og masteren faar vaerkets navn. Derfor
// spoerges der foerst, om titlen er i orden. Rettes den her, omdoebes
// vaerket (mappen og filerne) foerst, og saa laves masteren med det nye navn.
export default function MasterDialog({ imageId, onCancel, onOk }) {
  const [work, setWork] = useState(null);
  const [titel, setTitel] = useState('');
  const [fejl, setFejl] = useState(null);
  const [travl, setTravl] = useState(false);
  const feltRef = useRef(null);

  useEffect(() => {
    let live = true;
    invoke('work:get', { imageId })
      .then((w) => {
        if (!live) return;
        setWork(w);
        setTitel(w.title || w.effective?.title || '');
      })
      .catch((err) => { if (live) setFejl(String(err?.message || err)); });
    return () => { live = false; };
  }, [imageId]);

  useEffect(() => {
    if (work) { feltRef.current?.focus(); feltRef.current?.select(); }
  }, [work]);

  const gamle = work ? (work.title || work.effective?.title || '') : '';
  const ny = titel.replace(/\s+/g, ' ').trim();

  const ok = async () => {
    if (travl || !work || !ny) return;
    setTravl(true);
    setFejl(null);
    try {
      if (ny !== gamle) await invoke('work:omdoeb', { imageId, title: ny });
      setTravl(false);
      onOk(ny);
    } catch (err) {
      setTravl(false);
      setFejl(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };

  return (
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog master-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Is the title right?</h3>
        <p>The master is named after the work. The work is called <strong>«{gamle}»</strong>.</p>
        <label className="vaerk-navn">Title
          <input
            ref={feltRef}
            value={titel}
            disabled={!work || travl}
            onChange={(e) => setTitel(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') { e.preventDefault(); ok(); }
              if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
            }}
          />
        </label>
        {work && ny && ny !== gamle && (
          <p className="tom">The work folder and its files are renamed to «{ny}» first.</p>
        )}
        {fejl && <ul className="vaerk-advarsler"><li>{fejl}</li></ul>}
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="primaer" disabled={!work || !ny || travl} onClick={ok}>Make master</button>
        </div>
      </div>
    </div>
  );
}
