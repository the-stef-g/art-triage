import { useEffect, useState } from 'react';
import { invoke, onEvent } from './api';

// Printfiler og canvas-mastre appen arbejder paa lige nu: noegle -> trin
// ('venter' eller 'laver'). Noeglen er beskaeringens rel_path eller
// "imageId|format" for en canvas-linje.
export function usePrintIgang() {
  const [igang, setIgang] = useState(() => new Map());
  useEffect(() => {
    let live = true;
    const saet = (liste = []) => { if (live) setIgang(new Map(liste.map((x) => [x.noegle, x.trin]))); };
    invoke('print:igang').then((res) => saet(res?.liste)).catch(() => {});
    const af = onEvent((evt) => { if (evt.type === 'printIgang') saet(evt.liste); });
    return () => { live = false; af?.(); };
  }, []);
  return igang;
}

export const IGANG_TEKST = {
  venter: 'Waiting for Gigapixel to finish saving …',
  laver: 'Making the print file …',
  laverCanvas: 'Making the canvas master …',
};
