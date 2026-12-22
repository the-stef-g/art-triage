import { describe, expect, it } from 'vitest';
import { formatOrden, lavPrintGrupper, printLinjer, taelForstoerrede } from '../src/printGrupper.js';

const row = (id, vaerk, crop, extra = {}) => ({
  version_id: `${vaerk}-${crop}`, image_id: id, crop, mtime: 1,
  rel_path: `Approved/${vaerk}/Masters/${vaerk} ${crop.replace(':', '-')}.tif`, ...extra,
});
const kant = (id, vaerk, format, extra = {}) => ({
  imageId: id, vaerk, format, status: 'approved', thumb: { mtime: 1 }, gigapixel: { forstoerret: false, status: null }, ...extra,
});
const vis = (grupper) => printLinjer(grupper).map((l) => (l.row ? `${l.row.image_id} ${l.row.crop}` : `${l.kant.imageId} ${l.kant.format} kant`));
const ALLE = ['1:2', '2:3', '1:1', '2:1', '3:2'];

describe('formatOrden: den originale beskaering foerst', () => {
  it('tager formatet taettest paa masteren, og resten i den faste raekkefoelge', () => {
    expect(formatOrden(ALLE, 2 / 3)).toEqual(['2:3', '1:1', '3:2', '2:1', '1:2']);
    expect(formatOrden(ALLE, 1.501)).toEqual(['3:2', '1:1', '2:1', '2:3', '1:2']);
    expect(formatOrden(ALLE, 1)).toEqual(['1:1', '3:2', '2:1', '2:3', '1:2']);
    expect(formatOrden(ALLE, 4 / 5)[0]).toBe('2:3');
    expect(formatOrden(ALLE, 5 / 4)[0]).toBe('3:2');
  });
  it('bruger den faste raekkefoelge uden maal, og en fri beskaering er sidst', () => {
    expect(formatOrden(['free', ...ALLE])).toEqual(['1:1', '3:2', '2:1', '2:3', '1:2', 'free']);
    expect(formatOrden(['free', '1:1'], 3)).toEqual(['1:1', 'free']);
  });
  it('vaelger mellem de formater vaerket har', () => {
    expect(formatOrden(['1:1', '1:2'], 2 / 3)[0]).toBe('1:2');
  });
});

describe('lavPrintGrupper', () => {
  const rows = [
    row(1, 'Zebra', '1:1', { mtime: 9 }), row(2, 'Anemone', '1:1', { mtime: 5, master_forhold: 2 / 3 }),
    row(1, 'Zebra', '2:3', { mtime: 2 }), row(2, 'Anemone', '2:3', { mtime: 6, master_forhold: 2 / 3 }),
  ];
  const kanter = [kant(1, 'Zebra', '2:3'), kant(2, 'Anemone', '1:1'), kant(1, 'Zebra', '1:1'), kant(2, 'Anemone', '2:3')];
  const anemone = ['2 2:3', '2 1:1', '2 2:3 kant', '2 1:1 kant'];
  const zebra = ['1 1:1', '1 2:3', '1 1:1 kant', '1 2:3 kant'];

  it('samler hvert vaerk: beskaeringer, saa kanter, efter navn', () => {
    expect(vis(lavPrintGrupper(rows, kanter))).toEqual([...anemone, ...zebra]);
  });
  it('splitter ikke et vaerk med Modified', () => {
    expect(vis(lavPrintGrupper(rows, kanter, { sort: 'dato' }))).toEqual([...zebra, ...anemone]);
  });
  it('har de samme beskaeringer i samme raekkefoelge med og uden kanter', () => {
    const ekstra = [...kanter, kant(3, 'Moss', '1:1')];
    for (const sort of ['navn', 'dato']) {
      const med = lavPrintGrupper(rows, ekstra, { sort }).flatMap((g) => g.rows);
      expect(lavPrintGrupper(rows, [], { sort }).flatMap((g) => g.rows)).toEqual(med);
    }
  });
  it('viser en kant uden beskaeringer i listen, til alle vaerkets kanter er forstoerret', () => {
    const uf = kant(3, 'Moss', '1:1');
    const faerdig = kant(3, 'Moss', '2:3', { gigapixel: { forstoerret: true, status: 'ok' } });
    expect(vis(lavPrintGrupper(rows, [faerdig, uf]))).toEqual(['2 2:3', '2 1:1', '3 1:1 kant', '3 2:3 kant', '1 1:1', '1 2:3']);
    expect(vis(lavPrintGrupper([], [faerdig]))).toEqual([]);
    expect(vis(lavPrintGrupper([], [faerdig], { aktivKant: { imageId: 3, format: '2:3' } }))).toEqual(['3 2:3 kant']);
  });
  it('foelger soegningen og viser kun de fundne vaerker', () => {
    expect(vis(lavPrintGrupper(rows, [...kanter, kant(3, 'Moss', '1:1')], { soeger: true }))).toEqual([...zebra, ...anemone]);
  });
  it('taeller kanter der ikke er klar, ogsaa naar de staar foerst', () => {
    const l = [kant(3, 'Moss', '2:3', { status: 'review' }), kant(3, 'Moss', '1:1'), kant(1, 'Zebra', '1:1', { status: 'ask' }), kant(4, 'Fern', '1:1', { status: 'ready' })];
    const g = lavPrintGrupper(rows, l);
    expect(g.map((x) => [x.navn, x.ikkeKlar, x.spoerg])).toEqual([['Anemone', 0, false], ['Moss', 1, false], ['Zebra', 0, true]]);
  });
  it('taeller kun den rigtige forstoerrelse, og ikke en fri beskaering', () => {
    const r = [row(1, 'Z', '1:1', { s: 'ok' }), row(1, 'Z', '2:3', { s: 'stor' }), row(1, 'Z', '1:2', { s: 'lille' }), row(1, 'Z', 'free', { s: null })];
    const k = [kant(1, 'Z', '1:1', { gigapixel: { forstoerret: true, status: 'ok' } }), kant(1, 'Z', '2:3', { gigapixel: { forstoerret: true, status: 'stor' } })];
    expect(taelForstoerrede(lavPrintGrupper(r, k)[0], (x) => x.s)).toEqual({ ok: 2, alle: 5 });
  });
});
