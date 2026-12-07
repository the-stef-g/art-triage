import { useEffect } from 'react';
import { fileName } from '../util';

// Én edit-fil i papirkurven. Originalen og de andre edits bliver, saa Stef
// kan starte forfra fra originalen eller smide en fejlet edit ud.
export default function SletEditDialog({ rel, onCancel, onOk }) {
  useEffect(() => {
    const taste = (e) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') { e.preventDefault(); onOk(); }
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [onCancel, onOk]);
  return (
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog slet-edit-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Move «{fileName(rel)}» to the Trash?</h3>
        <p>Only this edit goes. The original and the other edits stay.</p>
        <p className="tom">Files in the Trash can be put back from Finder.</p>
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="fare" onClick={onOk}>Move to Trash</button>
        </div>
      </div>
    </div>
  );
}
