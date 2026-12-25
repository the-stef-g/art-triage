import { useEffect, useMemo, useState } from 'react';
import { invoke } from './api';
import { forstoerrelseStatus, gigapixelMaal } from './printmaal';

// Maalene paa beskaeringerne i Print og deres -giga-filer, i pixels, og den
// lange side af det stoerste print i hvert format, fra prislisten. Giver en
// funktion, der fortaeller hvor langt én beskaering er.
//
// Kun maalet (±1 %) er rigtigt: for lille er gul, for stor er roed. status
// er undefined, til forstoerrelsen er maalt.
export function usePrintMaal(rows, dataRev, taendt) {
  const [svar, setSvar] = useState({ maal: {}, langsider: {} });
  useEffect(() => {
    if (!taendt) return undefined;
    const filer = [];
    for (const r of rows) {
      filer.push({ id: r.file_id, mtime: r.mtime });
      if (r.giga_fil) filer.push({ id: r.giga_fil.id, mtime: r.giga_fil.mtime });
    }
    let aktuel = true;
    invoke('print:maal', { filer })
      .then((res) => { if (aktuel) setSvar({ maal: res.maal || {}, langsider: res.langsider || {} }); })
      .catch(() => {});
    return () => { aktuel = false; };
  }, [rows, dataRev, taendt]);
  return useMemo(() => (r) => {
    const { maal, langsider } = svar;
    const token = r.crop ? r.crop.replace(':', '-') : null;
    const maalet = gigapixelMaal(token, token ? langsider[token] : null);
    const krop = maal[r.file_id];
    const giga = r.giga_fil ? maal[r.giga_fil.id] : null;
    const stor = giga && krop && giga.bredde * giga.hoejde > krop.bredde * krop.hoejde;
    const ukendt = !krop || (r.giga_fil && !giga);
    return { maalet, krop, giga, stor, status: ukendt ? undefined : stor ? forstoerrelseStatus(giga, maalet) : null };
  }, [svar]);
}
