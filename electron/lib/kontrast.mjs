// Kontrasten mellem en fritlagt skulptur og farven bag den paa sitet.
// Claude vaelger farven ud fra billedet, og en moerk skulptur kunne faa en
// naesten lige saa moerk baggrund, saa formen forsvandt. Her maales
// lysheden langs skulpturens kant, og farven rettes i samme tone.

// WCAG's graense for grafik. Hoejere tal giver tydeligere form.
export const MIN_KONTRAST = 3;
// Graensen for tekst. Sitets tekst staar direkte paa farven.
export const MIN_TEKST = 4.5;
// Sitets to tekstfarver (LYS_HEX og BLAEK_HEX i src/lib/site.ts i sitets repo).
export const TEKST_FARVER = ['#F6EEE2', '#221F1B'];

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lysRgb = (r, g, b) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
const tilRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const ER_HEX = /^#[0-9a-f]{6}$/i;

// Relativ lysstyrke (0 er sort, 1 er hvid).
export const lysstyrke = (hex) => lysRgb(...tilRgb(hex));

const TEKST_LYS = TEKST_FARVER.map(lysstyrke);
// Saa fint soeges der i lyshed.
const TRIN = 500;

// Kontrasten mellem to lysstyrker, 1 til 21.
export const kontrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function tilHsl([R, G, B]) {
  const [r, g, b] = [R / 255, G / 255, B / 255];
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min;
  const l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h, s, l];
}

function fraHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v + l - c / 2)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// Kravene til en sektionsfarve. kant er skulpturens lysstyrke langs kanten,
// eller null, naar der ingen er at maale; saa gaelder kun teksten.
// Sitet saetter den af de to tekstfarver, der giver mest kontrast.
export function farveTjek(hex, kant = null) {
  const lys = lysstyrke(hex);
  const skulptur = kant === null ? null : kontrast(lys, kant);
  const tekst = Math.max(...TEKST_LYS.map((t) => kontrast(lys, t)));
  const skulpturOk = skulptur === null || skulptur >= MIN_KONTRAST;
  const tekstOk = tekst >= MIN_TEKST;
  return { skulptur, tekst, skulpturOk, tekstOk, ok: skulpturOk && tekstOk };
}

// Den naermeste farve i samme tone, der opfylder begge krav paa én gang;
// uaendret, hvis den allerede goer det. Findes den ikke, faas den farve, der
// kommer taettest paa: hvor det krav, der halter mest, er bedst opfyldt.
export function retKontrast(hex, kant = null) {
  if (!ER_HEX.test(hex) || farveTjek(hex, kant).ok) return hex;
  const [h, s, l] = tilHsl(tilRgb(hex));
  const opfyldt = (t) => Math.min(t.skulptur === null ? 1 : t.skulptur / MIN_KONTRAST, t.tekst / MIN_TEKST);
  let bedst = { farve: hex, grad: opfyldt(farveTjek(hex, kant)) };
  for (let trin = 1; trin <= TRIN; trin += 1) {
    for (const ny of [l + trin / TRIN, l - trin / TRIN]) {
      if (ny < 0 || ny > 1) continue;
      const farve = fraHsl(h, s, ny);
      const t = farveTjek(farve, kant);
      if (t.ok) return farve;
      const grad = opfyldt(t);
      if (grad > bedst.grad) bedst = { farve, grad };
    }
  }
  return bedst.farve;
}

// Lysstyrken langs kanten: medianen af de synlige pixels taet paa det
// gennemsigtige. null for et billede uden gennemsigtig baggrund.
export async function kantLysstyrke(billedsti) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(billedsti).resize(400, 400, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const alfa = (x, y) => data[(y * w + x) * 4 + 3];
  const tom = (x, y) => x >= 0 && y >= 0 && x < w && y < h && alfa(x, y) < 50;
  const kant = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (alfa(x, y) <= 200) continue;
      if (!tom(x - 3, y) && !tom(x + 3, y) && !tom(x, y - 3) && !tom(x, y + 3)) continue;
      const i = (y * w + x) * 4;
      kant.push(lysRgb(data[i], data[i + 1], data[i + 2]));
    }
  }
  if (!kant.length) return null;
  kant.sort((a, b) => a - b);
  return kant[Math.floor(kant.length / 2)];
}

// Et lille billede med gennemsigtig baggrund, som en data-adresse.
export async function lilleFritlagt(billedsti) {
  const sharp = (await import('sharp')).default;
  const png = await sharp(billedsti).resize(200, 160, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}
