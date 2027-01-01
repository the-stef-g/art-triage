// Farverne i et billede, maalt af appen selv. Claude skriver ofte en farve,
// der kun fylder lidt (blå og saa turkis paa Clam), saa farveordene tjekkes
// mod billedets egne pixels: en farve skal fylde en god del af billedet.
import { FARVER } from './keywords.mjs';

// Hvor stor en del af billedet en farve mindst skal fylde.
export const MIN_ANDEL = 0.2;

// En pixel (0-255) som et af farvelistens ord. Guld og soelv kan ikke
// maales; de taeller som gul og graa.
export function farveFor(r, g, b) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const v = max;
  const s = max === 0 ? 0 : (max - min) / max;
  if (v < 0.18) return 'black';
  if (s < 0.12) return v > 0.88 ? 'white' : 'grey';
  let h;
  const d = max - min;
  const R = r / 255; const G = g / 255; const B = b / 255;
  if (max === R) h = 60 * (((G - B) / d) % 6);
  else if (max === G) h = 60 * ((B - R) / d + 2);
  else h = 60 * ((R - G) / d + 4);
  if (h < 0) h += 360;
  // Brune og beige toner: varme farver med lav lysstyrke eller maetning.
  if (h >= 10 && h < 50 && v < 0.6 && s > 0.25) return 'brown';
  if (h >= 20 && h < 60 && s < 0.35 && v > 0.6) return 'beige';
  if (s < 0.22) return v > 0.85 ? 'white' : 'grey';
  if (h < 12 || h >= 345) return 'red';
  if (h < 40) return 'orange';
  if (h < 68) return 'yellow';
  if (h < 160) return 'green';
  if (h < 195) return 'turquoise';
  if (h < 255) return 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

// Andelen af hver farve i billedet: { blue: 0.42, grey: 0.3, ... }. Et
// lille udsnit af billedet er nok (64 x 64 pixels).
export async function maalFarver(billedsti) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(billedsti).resize(64, 64, { fit: 'inside' }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const taelling = {};
  // Det gennemsigtige om en skulptur er ikke en farve.
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3] < 128) continue;
    n += 1;
    const f = farveFor(data[i], data[i + 1], data[i + 2]);
    taelling[f] = (taelling[f] || 0) + 1;
  }
  const andele = {};
  for (const [f, t] of Object.entries(taelling)) andele[f] = t / n;
  return andele;
}

const andelFor = (andele, f) => (f === 'gold' ? (andele.yellow || 0) + (andele.orange || 0)
  : f === 'silver' ? (andele.grey || 0) + (andele.white || 0)
    : andele[f] || 0);

// De egentlige farver, som appen selv laegger paa, naar de fylder
// billedet. Graa, hvid, sort og beige kun naar Claude har foreslaaet dem,
// ellers gav en graa himmel grey paa naesten alt.
export const EGENTLIGE_FARVER = ['red', 'orange', 'yellow', 'green', 'blue', 'turquoise', 'purple', 'pink', 'brown'];

// Claudes ord med farverne rettet: en farve der fylder under MIN_ANDEL,
// fjernes. De egentlige farver der fylder mindst MIN_ANDEL, kommer paa,
// ogsaa naar Claude ikke naevnte dem (hoejst to farver i alt, den stoerste
// foerst), undtagen dem Stef har fjernet fra filen (fravalgt). Med
// laegPaa: false fjernes der kun.
export function retFarver(entries, andele, { minAndel = MIN_ANDEL, fravalgt = new Set(), laegPaa = true } = {}) {
  const erFarve = (w) => FARVER.includes(w);
  const ud = entries.filter((e) => !erFarve(e.word) || andelFor(andele, e.word) >= minAndel);
  if (!laegPaa) return ud;
  const lavest = entries.length ? Math.min(...entries.map((e) => e.score ?? 0)) : 0;
  const store = Object.entries(andele)
    .filter(([f, a]) => EGENTLIGE_FARVER.includes(f) && a >= minAndel && !fravalgt.has(f))
    .sort((a, b) => b[1] - a[1]);
  for (const [f] of store) {
    if (ud.filter((e) => erFarve(e.word)).length >= 2) break;
    if (!ud.some((e) => e.word === f)) ud.push({ word: f, score: lavest });
  }
  return ud;
}
