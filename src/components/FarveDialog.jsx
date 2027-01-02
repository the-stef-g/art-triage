import { useEffect } from 'react';
import { createPortal } from 'react-dom';

// Sitets to tekstfarver; sitet tager den med mest kontrast (som her).
const lys = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const k = (a, b) => (Math.max(lys(a), lys(b)) + 0.05) / (Math.min(lys(a), lys(b)) + 0.05);
const tekstfarve = (hex) => (k(hex, '#221F1B') >= k(hex, '#F6EEE2') ? '#221F1B' : '#F6EEE2');

function Prove({ farve, billede, navn }) {
  return (
    <figure className="farve-prove">
      <div style={{ background: farve, color: tekstfarve(farve) }}>
        {billede && <img src={billede} alt="" draggable={false} />}
        <span>Text on it</span>
      </div>
      <figcaption>{navn} <code>{farve}</code></figcaption>
    </figure>
  );
}

// Fix all colours: den gamle og den nye farve for hver skulptur, foer noget
// bliver gemt.
export default function FarveDialog({ farver, onCancel, onOk }) {
  useEffect(() => {
    const taste = (e) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') { e.preventDefault(); onOk(); }
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [onCancel, onOk]);
  const n = farver.length;
  return createPortal(
    <div className="dialog-bag" onClick={onCancel}>
      <div className="dialog farve-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Fix {n} section colour{n === 1 ? '' : 's'}?</h3>
        <p className="tom">Same hue, as little lighter or darker as it takes. Nothing goes to the shop until you press Update.</p>
        <ul className="farve-liste">
          {farver.map((f) => (
            <li key={f.imageId}>
              <div>
                <strong>{f.titel}</strong>
                <span className="farve-hvad">{[!f.skulpturOk && 'sculpture', !f.tekstOk && 'text'].filter(Boolean).join(' and ')} hard to see</span>
              </div>
              <Prove farve={f.foer} billede={f.billede} navn="Now" />
              <span aria-hidden="true">→</span>
              <Prove farve={f.efter} billede={f.billede} navn="New" />
            </li>
          ))}
        </ul>
        <div className="knapraekke dialog-knapper">
          <button onClick={onCancel}>Cancel</button>
          <button className="primaer" onClick={onOk}>Fix {n} colour{n === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
