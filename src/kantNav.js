// Navigation i listen over canvas-kanter, der skal godkendes (Needs review).
// liste er oversigtens liste i dens raekkefoelge; noegle er den aktuelle
// beskaering ({ imageId, format }).

const samme = (a, b) => a && b && a.imageId === b.imageId && a.format === b.format;

// Den naeste (retning 1) eller forrige (-1) i Needs review efter den
// aktuelle, rundt ved enderne. Med udenAktuel springes den aktuelle over
// (efter Approve og Reject er den ikke laengere til godkendelse). Er den
// aktuelle ikke i listen, regnes der fra dens plads i hele listen.
// Returnerer null, naar der ikke er andre.
export function naesteTilGodkendelse(liste, noegle, retning = 1, udenAktuel = false) {
  const alle = liste || [];
  const plads = alle.findIndex((x) => samme(x, noegle));
  const kandidater = alle
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x.status === 'review' && !(udenAktuel && samme(x, noegle)));
  if (!kandidater.length) return null;
  if (plads < 0) return retning > 0 ? kandidater[0].x : kandidater[kandidater.length - 1].x;
  if (retning > 0) {
    const efter = kandidater.find(({ i }) => i > plads);
    return (efter || kandidater[0]).x;
  }
  const foer = [...kandidater].reverse().find(({ i }) => i < plads);
  return (foer || kandidater[kandidater.length - 1]).x;
}

const noegleAf = (x) => `${x.imageId}|${x.format}`;

// Hvilken liste fanen Canvas viser. tilstand er { filter, auto, review }:
// auto er sand, naar appen har valgt listen, og review er dem der var til
// godkendelse sidst. Returnerer den samme tilstand, naar intet skifter;
// valg er den beskaering, der skal vises efter et skift.
export function naesteKantFilter(tilstand, liste) {
  const review = (liste || []).filter((x) => x.status === 'review');
  const klar = (liste || []).some((x) => x.status === 'ready');
  const nu = review.map(noegleAf);
  const { filter = null, auto = true, review: foer = null } = tilstand || {};
  const ud = (f, a, valg = null) => {
    const ens = f === filter && a === auto && foer && foer.length === nu.length && nu.every((n) => foer.includes(n));
    return ens ? tilstand : { filter: f, auto: a, review: nu, valg };
  };
  if (!filter) return ud(review.length ? 'review' : klar ? 'ready' : 'all', true);
  const nye = foer ? review.filter((x) => !foer.includes(noegleAf(x))) : [];
  // Nye til godkendelse vises altid. Er man der allerede, vokser listen bare.
  if (nye.length && filter !== 'review') return ud('review', true, nye[0]);
  // Den sidste er godkendt eller afvist: tilbage til dem der venter.
  if (filter === 'review' && foer?.length && !review.length) return ud(klar ? 'ready' : 'review', true);
  if (auto && !review.length) {
    if (klar && filter !== 'ready') return ud('ready', true);
    if (!klar && filter === 'ready') return ud('all', true);
  }
  return ud(filter, auto);
}
