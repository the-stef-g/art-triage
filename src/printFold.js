// Print: hvilke vaerker der er klappet sammen.
//
// lukkede: Map(imageId -> de linjer der manglede, da det blev lukket). Et
// lukket vaerk aabner selv igen, naar der kommer en linje, som ikke var der.
// Et faerdigt vaerk er lukket med en tom liste.
import { taelForstoerrede } from './printGrupper.js';

// Et vaerks tilstand. status(row) er 'ok', 'lille', 'stor' eller null, og
// undefined naar forstoerrelsen ikke er maalt endnu: saa ved man intet, og
// vaerket bliver staaende, som det er. En fri beskaering har intet maal.
export function vaerkTilstand(g, status) {
  const rows = g.rows.filter((r) => /^\d+:\d+$/.test(r.crop || ''));
  if (rows.some((r) => status(r) === undefined)) return { id: g.imageId, kendt: false, faerdig: false, mangler: [] };
  const antal = taelForstoerrede(g, status);
  return {
    id: g.imageId,
    kendt: true,
    faerdig: antal.alle > 0 && antal.ok === antal.alle,
    mangler: [
      ...rows.filter((r) => status(r) !== 'ok').map((r) => r.crop),
      ...g.kanter.filter((x) => !x.gigapixel.forstoerret || x.gigapixel.status !== 'ok').map((x) => `kant ${x.format}`),
    ],
  };
}

export const START = { lukkede: new Map(), faerdige: new Map(), aktive: new Set() };

// Det naeste trin. vaerker er vaerkTilstand for hvert vaerk i listen, og
// aktive de vaerker markeringen er i; de lukkes aldrig af sig selv.
// faerdige husker, om vaerket var faerdigt sidst (kun i denne visning).
export function naesteFold(foer, vaerker, aktive) {
  const lukkede = new Map(foer.lukkede);
  const faerdige = new Map(foer.faerdige);
  let aendret = false;
  for (const v of vaerker) {
    const nyAktiv = aktive.has(v.id) && !foer.aktive.has(v.id);
    if (nyAktiv && lukkede.has(v.id)) { lukkede.delete(v.id); aendret = true; }
    if (!v.kendt) continue;
    if (lukkede.has(v.id)) {
      const kendte = lukkede.get(v.id);
      if (v.mangler.some((m) => !kendte.includes(m))) {
        lukkede.delete(v.id);
        aendret = true;
      } else if (kendte.length !== v.mangler.length) {
        lukkede.set(v.id, v.mangler);
        aendret = true;
      }
    } else if (v.faerdig && !aktive.has(v.id) && (foer.aktive.has(v.id) || !faerdige.get(v.id))) {
      // Forladt, lige blevet faerdigt, eller faerdigt da Print blev aabnet.
      lukkede.set(v.id, []);
      aendret = true;
    }
    faerdige.set(v.id, v.faerdig);
  }
  return { lukkede: aendret ? lukkede : foer.lukkede, faerdige, aktive: new Set(aktive) };
}

// Linjen markeringen gaar til, naar vaerkerne i ids lukkes: den naeste
// synlige efter den, ellers den forrige, ellers ingen.
export function linjeEfterLuk(grupper, lukkede, ids, aktivId) {
  const skjult = (g) => lukkede.has(g.imageId) || ids.has(g.imageId);
  const i = grupper.findIndex((g) => g.imageId === aktivId);
  const linje = (g, sidst) => {
    const l = [...g.rows.map((row) => ({ row })), ...g.kanter.map((kant) => ({ kant }))];
    return l[sidst ? l.length - 1 : 0];
  };
  const efter = grupper.slice(i + 1).find((g) => !skjult(g));
  if (efter) return linje(efter, false);
  const foer = grupper.slice(0, Math.max(0, i)).reverse().find((g) => !skjult(g));
  return foer ? linje(foer, true) : null;
}
