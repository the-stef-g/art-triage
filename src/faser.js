// Arbejdet gaar i seks faser, og man staar i én ad gangen. Fasen er ikke en
// status man saetter; den foelger af hvor filerne ligger.
export const FASER = [
  [1, 'Sort'], [2, 'Edit'], [3, 'Crop'], [4, 'Print'], [5, 'Product'], [6, 'Shop'],
];

// Hver fase sin farve, fra varm i Sort til koelig i Shop. Den aktive fases
// farve er appens accent, saa fanen, markeringen og knapperne foelger med.
export const FASEFARVE = {
  1: '#e0673f', 2: '#d39a2a', 3: '#4fae4f', 4: '#239f9b', 5: '#4a7fe0', 6: '#9361d6',
};

// Fanen Canvas er ikke en fase, men har sin egen farve, mellem Crop og
// Print.
export const CANVAS_FARVE = '#3a8fb8';

// Fanerne i den raekkefoelge de staar i, med den genvej der vises (⌘1–⌘7).
// Canvas staar mellem Crop og Print, fordi kanterne skal laves foer de
// forstoerres i Gigapixel, men den er ikke en fase: fasernes numre i koden
// og kataloget (Print er 4, Product 5, Shop 6) er de samme.
export const FANER = [
  [1, 'Sort'], [2, 'Edit'], [3, 'Crop'], ['canvas', 'Canvas'], [4, 'Print'], [5, 'Product'], [6, 'Shop'],
];
// Genvejens tal for en fane (1–7).
export const genvejFor = (fane) => FANER.findIndex(([f]) => f === fane) + 1;
// Fanen for et tal fra tastaturet, eller null.
export const faneForGenvej = (tal) => FANER[tal - 1]?.[0] ?? null;
