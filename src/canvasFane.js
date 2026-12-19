// Fanen Canvas kan aabnes fra hvor som helst i appen (4 Print, et vaerks
// panel i Product og Shop) uden at faa en funktion sendt ned gennem alle
// komponenterne: App lytter efter beskeden. x er { imageId, format } for
// den beskaering, der skal vises, eller null.
export const AABN_CANVAS = 'aabn-canvas';

export function aabnCanvas(x = null) {
  window.dispatchEvent(new CustomEvent(AABN_CANVAS, { detail: x ? { imageId: x.imageId, format: x.format } : null }));
}
