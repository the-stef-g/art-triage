// Det samme regnestykke som gigapixelMaal i electron/lib/printfil.mjs: hvor
// stor en forstoerrelse skal vaere i pixels, for at formatet kan printes i
// det stoerste maal ved 300 DPI. token er formatet ("2-3"), langsideCm den
// lange side af det stoerste print.
const FORHOLD = { '1-1': 1, '2-3': 2 / 3, '3-2': 3 / 2, '1-2': 1 / 2, '2-1': 2 };

export function gigapixelMaal(token, langsideCm, dpi = 300) {
  const forhold = FORHOLD[token];
  const cm = Number(langsideCm);
  if (!forhold || !(cm > 0)) return null;
  const lang = Math.round((cm / 2.54) * dpi);
  return forhold >= 1
    ? { bredde: lang, hoejde: Math.round(lang / forhold) }
    : { bredde: Math.round(lang * forhold), hoejde: lang };
}

// Rammer forstoerrelsen maalet? Inden for 1 % (Gigapixel runder hoejden en
// pixel eller to, og printfilen skaerer saa meget til) er den rigtig: 'ok'.
// Mindre er 'lille', stoerre er 'stor': saa bliver printfilen stoerre end
// noedvendigt (over 300 DPI ved det stoerste print). Uden maal: null.
export function forstoerrelseStatus(fil, maal, tolerance = 0.01) {
  if (!fil || !maal) return null;
  if (fil.bredde > maal.bredde * (1 + tolerance) || fil.hoejde > maal.hoejde * (1 + tolerance)) return 'stor';
  if (fil.bredde < maal.bredde * (1 - tolerance) || fil.hoejde < maal.hoejde * (1 - tolerance)) return 'lille';
  return 'ok';
}
