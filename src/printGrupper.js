// Print: hvert vaerk samlet, med sine beskaeringer og sine canvas-kanter,
// saa alle vaerkets filer kan faa den samme model i Gigapixel.
//
// Raekkefoelgen laves kun her. Baade listen og piletasterne bruger den, saa
// pilene altid foelger det man ser.

// Bred- og hoejformat staar sammen: 3:2 og 2:1, saa 2:3 og 1:2.
export const FORMAT_ORDEN = ['1:1', '3:2', '2:1', '2:3', '1:2'];

const collator = new Intl.Collator('da', { numeric: true, sensitivity: 'base' });
const forholdAf = (format) => {
  const [b, h] = String(format).split(':').map(Number);
  return b > 0 && h > 0 ? b / h : null;
};

// Formaterne til et vaerk: dets originale beskaering foerst, altsaa det
// format der ligger taettest paa masterens egne proportioner (bredde /
// hoejde), og saa resten i den faste raekkefoelge. Afstanden er forholdet
// mellem de to, saa bredt og hoejt maales ens.
export function formatOrden(formater, masterForhold = null) {
  const plads = (f) => { const i = FORMAT_ORDEN.indexOf(f); return i < 0 ? FORMAT_ORDEN.length : i; };
  const ud = [...new Set(formater)].sort((a, b) => plads(a) - plads(b));
  if (!(masterForhold > 0)) return ud;
  let foerst = null;
  let mindst = Infinity;
  for (const f of ud) {
    const forhold = forholdAf(f);
    if (!forhold) continue;
    const afstand = Math.abs(Math.log(masterForhold / forhold));
    if (afstand < mindst - 1e-9) { mindst = afstand; foerst = f; }
  }
  return foerst ? [foerst, ...ud.filter((f) => f !== foerst)] : ud;
}

const vaerkAf = (r) => /^Approved\/([^/]+)\//.exec(r.rel_path || '')?.[1] || r.rel_path || '';
export const kantNoegle = (x) => (x ? `${x.imageId}|${x.format}` : null);

// rows er beskaeringerne i Print, kanter er listen fra kanter:oversigt.
// sort: 'navn' eller 'dato' (vaerket med den nyeste beskaering foerst).
// soeger: raekkefoelgen er soegningens, og kun fundne vaerker er med.
// aktivKant bliver staaende, ogsaa naar den lige er blevet faerdig.
export function lavPrintGrupper(rows, kanter = [], { sort = 'navn', soeger = false, aktivKant = null } = {}) {
  const grupper = new Map();
  for (const r of rows) {
    let g = grupper.get(r.image_id);
    if (!g) {
      g = { imageId: r.image_id, navn: vaerkAf(r), forhold: r.master_forhold ?? null, nyest: 0, rows: [], kanter: [], ikkeKlar: 0, spoerg: false };
      grupper.set(r.image_id, g);
    }
    g.rows.push(r);
    g.nyest = Math.max(g.nyest, r.mtime || 0);
  }
  const alle = kanter || [];
  const mangler = new Set(alle
    .filter((x) => x.status === 'approved' && x.gigapixel
      && (!x.gigapixel.forstoerret || x.gigapixel.status !== 'ok' || kantNoegle(x) === kantNoegle(aktivKant)))
    .map((x) => x.imageId));
  for (const x of alle.filter((k) => k.status === 'approved' && k.gigapixel)) {
    let g = grupper.get(x.imageId);
    if (!g) {
      // Vaerket har ingen beskaeringer i Print (fx fordi det er i shoppen):
      // det er med, saa laenge én af dets kanter mangler noget, og saa med
      // dem alle.
      if (soeger || !mangler.has(x.imageId)) continue;
      g = { imageId: x.imageId, navn: x.vaerk || x.titel || '', forhold: x.masterForhold ?? null, nyest: 0, rows: [], kanter: [], ikkeKlar: 0, spoerg: false };
      grupper.set(x.imageId, g);
    }
    if (!g.rows.length) g.nyest = Math.max(g.nyest, x.thumb?.mtime || 0);
    g.kanter.push(x);
  }
  // Kanter der venter i Canvas, naevnes i overskriften paa vaerker i listen.
  for (const x of alle) {
    const g = grupper.get(x.imageId);
    if (!g) continue;
    if (['missing', 'ready', 'review'].includes(x.status)) g.ikkeKlar += 1;
    if (x.status === 'ask') g.spoerg = true;
  }
  const ud = [...grupper.values()];
  for (const g of ud) {
    const orden = formatOrden([...g.rows.map((r) => r.crop), ...g.kanter.map((x) => x.format)], g.forhold);
    g.rows.sort((a, b) => orden.indexOf(a.crop) - orden.indexOf(b.crop));
    g.kanter.sort((a, b) => orden.indexOf(a.format) - orden.indexOf(b.format));
  }
  if (!soeger) {
    const navn = (a, b) => collator.compare(a.navn, b.navn) || a.imageId - b.imageId;
    ud.sort(sort === 'dato' ? (a, b) => b.nyest - a.nyest || navn(a, b) : navn);
  }
  return ud;
}

// Alle linjer i den viste raekkefoelge, som piletasterne gaar igennem.
export const printLinjer = (grupper) => grupper.flatMap((g) => [
  ...g.rows.map((row) => ({ row })),
  ...g.kanter.map((kant) => ({ kant })),
]);

// Hvor mange af vaerkets filer har den rigtige forstoerrelse. status(row) er
// 'ok', 'lille', 'stor' eller null. En fri beskaering har intet maal og
// taeller ikke med.
export function taelForstoerrede(g, status) {
  const rows = g.rows.filter((r) => forholdAf(r.crop));
  return {
    ok: rows.filter((r) => status(r) === 'ok').length
      + g.kanter.filter((x) => x.gigapixel.forstoerret && x.gigapixel.status === 'ok').length,
    alle: rows.length + g.kanter.length,
  };
}
