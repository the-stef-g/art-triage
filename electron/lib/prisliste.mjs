// Prislisten for print (electron/lib/prisliste.json) og de varianter, et
// vaerk faar ud fra den. Priserne er i kroner med moms og fri fragt. Aendres
// priserne, rettes filen, og en ny version af appen bygges; knappen Update
// all prints laegger dem ud paa alle printprodukter.
import { readFileSync } from 'node:fs';

export const PRISLISTE = JSON.parse(readFileSync(new URL('./prisliste.json', import.meta.url), 'utf8'));

// Navnene paa formaterne, som Format-attributten paa produkt 20.
export const FORMAT_NAVN = {
  '1:1': 'Square 1:1', '2:3': 'Portrait 2:3', '3:2': 'Landscape 3:2', '1:2': 'Tall 1:2', '2:1': 'Wide 2:1',
};
const MATERIALE_KODE = { paper: 'PAPER', canvas: 'CANVAS', canvas_framed: 'CANVAS' };
const RAMME_KODE = { None: 'NO', Black: 'BLACK', White: 'WHITE' };

// Et vendt format (3:2, 2:1) bruger listen for det staaende (2:3, 1:2), med
// bredde og hoejde byttet om.
function grundformat(format, liste = PRISLISTE) {
  const grund = liste.rotated_formats?.[format] || format;
  return { grund, vendt: grund !== format };
}

// Den lange side af det stoerste print i formatet, i cm. Til Gigapixel.
export function stoersteLangside(format, liste = PRISLISTE) {
  const { grund } = grundformat(format, liste);
  const rk = liste.formats?.[grund] || [];
  return rk.reduce((m, r) => Math.max(m, ...r.size_cm.split('x').map(Number)), 0) || null;
}

// Alle varianter for de formater et vaerk har beskaeringer i. sku er
// produktets egen SKU, som varianternes SKU begynder med.
export function printVarianter(formater, sku, liste = PRISLISTE) {
  const ud = [];
  for (const format of formater) {
    const { grund, vendt } = grundformat(format, liste);
    for (const r of liste.formats?.[grund] || []) {
      let [b, h] = r.size_cm.split('x').map(Number);
      if (vendt) [b, h] = [h, b];
      for (const [noegle, mat] of Object.entries(liste.materials)) {
        const pris = r[noegle];
        if (pris == null) continue;
        // De store canvas er for store til en almindelig pakke og saelges kun
        // til landene i europe_only.
        const kunEuropa = (liste.europe_only?.sizes || []).some((x) => x.format === grund
          && x.size_cm === r.size_cm && x.materials.includes(noegle));
        for (const ramme of mat.frames) {
          ud.push({
            format: FORMAT_NAVN[format],
            materiale: mat.label,
            ramme,
            stoerrelse: `${b} × ${h} cm`,
            pris,
            sku: `${sku}-${format.replace(':', 'X')}-${MATERIALE_KODE[noegle]}-${RAMME_KODE[ramme]}-${b}X${h}`,
            prodigi: `${mat.prodigi_sku_prefix}-${r.prodigi_size}`,
            prodigiValg: { ...(mat.prodigi_options || {}), ...(noegle === 'canvas_framed' ? { color: ramme.toLowerCase() } : {}) },
            kunTilLande: kunEuropa ? liste.europe_only.countries : [],
          });
        }
      }
    }
  }
  return ud;
}

// Variationsattributterne paa produktet: de vaerdier varianterne bruger, i
// listens raekkefoelge.
export function variantAttributter(varianter) {
  const unik = (felt) => [...new Set(varianter.map((v) => v[felt]))];
  return [
    { name: 'Format', options: unik('format') },
    { name: 'Material', options: unik('materiale') },
    { name: 'Frame', options: unik('ramme') },
    { name: 'Size', options: unik('stoerrelse') },
  ];
}

// Prisen for en variant ud fra dens fire attributter, som de staar i
// shoppen (Format, Material, Frame, Size). null hvis listen ikke kender
// kombinationen; saa roeres varianten ikke. Stoerrelsen sammenlignes uden
// mellemrum og med x for ×, saa "40 × 60 cm" og "40x60cm" er det samme.
const normStr = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/×/g, 'x');
export const variantNoegle = ({ format, materiale, ramme, stoerrelse }) => [format, materiale, ramme, stoerrelse].map(normStr).join('|');
export function prisOpslag(liste = PRISLISTE) {
  const alle = printVarianter(Object.keys(FORMAT_NAVN), 'X', liste);
  const kort = new Map(alle.map((v) => [variantNoegle(v), v]));
  return (x) => kort.get(variantNoegle(x)) || null;
}

// Formatet (1:1, 3:2 ...) ud fra navnet i shoppen (Square 1:1 ...).
export function formatFraNavn(navn) {
  const n = normStr(navn);
  return Object.keys(FORMAT_NAVN).find((f) => normStr(FORMAT_NAVN[f]) === n) || null;
}

// En variant i shoppen, som de fire felter appen bruger.
export function shopVariantFelter(v) {
  const attr = (navn) => (v.attributes || []).find((a) => String(a.name || '').replace(/^pa_/i, '').toLowerCase() === navn)?.option;
  return { format: attr('format'), materiale: attr('material'), ramme: attr('frame'), stoerrelse: attr('size') };
}
