// Skulpturers maal og vaegt. Ren regning uden filer, saa baade appen og
// brugerfladen kan bruge den.
//
// Maalene har en fast form, for sitet regner paa dem:
//   H 30 × W 8 × D 4.5 cm     (hoejden foerst, punktum som decimaltegn)
//   Ø 11 × D 2.5 cm           (en rund skulptur)
//
// I appen vises de med dansk komma; kun den gemte tekst har punktum.
export const MAAL_HJAELP = 'H 30 × W 8 × D 4,5 cm or Ø 11 × D 2,5 cm';

// Et tal eller en maaltekst, som Stef ser det: "4.5" -> "4,5".
export function medKomma(v) {
  return String(v ?? '').replace(/(\d)\.(\d)/g, '$1,$2');
}

// Et tal i cm som tekst med punktum, eller null: "17,5" -> "17.5".
export function cmTal(v) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? String(n) : null;
}

// { rund, h, w, d } -> teksten, eller null naar et tal mangler. En rund
// skulptur har kun diameteren (h) og dybden.
export function skrivMaal({ rund = false, h, w, d }) {
  const H = cmTal(h); const W = cmTal(w); const D = cmTal(d);
  if (rund) return H && D ? `Ø ${H} × D ${D} cm` : null;
  return H && W && D ? `H ${H} × W ${W} × D ${D} cm` : null;
}

// Teksten -> { rund, h, w, d }, eller null hvis den ikke har den faste form.
export function laesMaal(tekst) {
  const t = String(tekst ?? '').replace(/\s+/g, ' ').trim();
  const tal = '(\\d+(?:[.,]\\d+)?)';
  const boks = new RegExp(`^H ?${tal} ?[×x] ?W ?${tal} ?[×x] ?D ?${tal} ?cm$`, 'i').exec(t);
  if (boks) return { rund: false, h: cmTal(boks[1]), w: cmTal(boks[2]), d: cmTal(boks[3]) };
  const rund = new RegExp(`^Ø ?${tal} ?[×x] ?D ?${tal} ?cm$`, 'i').exec(t);
  if (rund) return { rund: true, h: cmTal(rund[1]), w: null, d: cmTal(rund[2]) };
  return null;
}

// Retter en tekst til den faste form, eller null hvis den ikke kan laeses.
export function rensMaal(tekst) {
  const m = laesMaal(tekst);
  return m ? skrivMaal(m) : null;
}

const GRAM_PR = { g: 1, kg: 1000, oz: 28.349523125, lbs: 453.59237 };

// Gram i shoppens vaegtenhed, som WooCommerce vil have det (tekst), eller
// null for en enhed appen ikke kender.
export function vaegtIEnhed(gram, enhed) {
  const pr = Object.hasOwn(GRAM_PR, enhed) ? GRAM_PR[enhed] : null;
  if (!pr || !(Number(gram) > 0)) return null;
  return String(Number((Number(gram) / pr).toFixed(4)));
}
