import { useEffect, useRef, useState } from 'react';
import { laesMaal, skrivMaal } from '../../electron/lib/skulpturmaal.mjs';

// Skulpturens maal som smaa felter, der skriver teksten i den faste form,
// sitet regner paa. Der gemmes foerst, naar alle tal er der.
export default function SkulpturMaal({ value, onSave }) {
  const fra = () => laesMaal(value) ?? { rund: false, h: '', w: '', d: '' };
  const [m, setM] = useState(fra);
  const feltRef = useRef(null);
  useEffect(() => { setM(fra()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const tekst = skrivMaal(m);
  const tom = !m.h && !m.d && (m.rund || !m.w);
  const gem = (ny = m) => {
    const t = skrivMaal(ny);
    if (t) { if (t !== value) onSave(t); } else if (!ny.h && !ny.d && (ny.rund || !ny.w) && value) onSave('');
  };
  const felt = (key, navn) => (
    <label>{navn}
      <input
        value={m[key] ?? ''}
        inputMode="decimal"
        aria-label={`${navn} in cm`}
        onChange={(e) => setM((x) => ({ ...x, [key]: e.target.value }))}
      />
    </label>
  );
  return (
    <div
      className="skulptur-maal"
      ref={feltRef}
      onBlur={(e) => { if (!feltRef.current.contains(e.relatedTarget)) gem(); }}
    >
      <span className="skulptur-maal-navn">Dimensions in cm</span>
      <div className="vaerk-raekke">
        {felt('h', m.rund ? 'Diameter (Ø)' : 'Height')}
        {!m.rund && felt('w', 'Width')}
        {felt('d', 'Depth')}
        <label className="vaerk-check">
          <input
            type="checkbox"
            checked={m.rund}
            onChange={(e) => { const ny = { ...m, rund: e.target.checked }; setM(ny); if (skrivMaal(ny)) gem(ny); }}
          />
          Round
        </label>
      </div>
      <span className="vaerk-tael">
        {tekst ?? (tom
          ? (value ? `Now «${value}». Fill in the numbers so the site can use it.` : 'Not set')
          : 'Not saved yet: fill in every number, such as 17.5')}
      </span>
    </div>
  );
}
