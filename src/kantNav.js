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
