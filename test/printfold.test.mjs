import { describe, expect, it } from 'vitest';
import { START, linjeEfterLuk, naesteFold, vaerkTilstand } from '../src/printFold.js';

const g = (id, rows, kanter = []) => ({
  imageId: id,
  rows: rows.map(([crop, s]) => ({ version_id: `${id}-${crop}`, crop, s })),
  kanter: kanter.map(([format, ok]) => ({ imageId: id, format, gigapixel: { forstoerret: ok != null, status: ok } })),
});
const til = (x) => vaerkTilstand(x, (r) => r.s);
const trin = (foer, grupper, ...aktive) => naesteFold(foer, grupper.map(til), new Set(aktive));
const lukkede = (t) => [...t.lukkede.keys()];

describe('vaerkTilstand', () => {
  it('er kun faerdig, naar alle linjer har den rigtige forstoerrelse', () => {
    expect(til(g(1, [['1:1', 'ok'], ['2:3', 'ok']], [['1:1', 'ok']]))).toMatchObject({ kendt: true, faerdig: true, mangler: [] });
    expect(til(g(1, [['1:1', 'ok'], ['2:3', 'lille']])).mangler).toEqual(['2:3']);
    expect(til(g(1, [['1:1', 'stor']])).faerdig).toBe(false);
    expect(til(g(1, [['1:1', 'ok']], [['1:1', null]]))).toMatchObject({ faerdig: false, mangler: ['kant 1:1'] });
  });
  it('lader en fri beskaering ude, og ved intet foer der er maalt', () => {
    expect(til(g(1, [['1:1', 'ok'], ['free', null]])).faerdig).toBe(true);
    expect(til(g(1, [['free', null]])).faerdig).toBe(false);
    expect(til(g(1, [['1:1', undefined]])).kendt).toBe(false);
  });
});

describe('naesteFold', () => {
  const ok = g(1, [['1:1', 'ok']]);
  const mangler = g(2, [['1:1', null]]);
  it('lukker de faerdige, naar Print aabnes, men ikke det med markeringen', () => {
    expect(lukkede(trin(START, [ok, mangler]))).toEqual([1]);
    expect(lukkede(trin(START, [ok, mangler], 1))).toEqual([]);
  });
  it('lukker et faerdigt vaerk, naar markeringen gaar fra det, og ikke et der mangler', () => {
    const t = trin(START, [ok, mangler], 1);
    expect(lukkede(trin(t, [ok, mangler], 2))).toEqual([1]);
    expect(lukkede(trin(trin(START, [ok, mangler], 2), [ok, mangler], 1))).toEqual([]);
  });
  it('lukker, naar det foerst bliver faerdigt efter at man er gaaet videre', () => {
    const t = trin(START, [g(1, [['1:1', null]]), mangler], 2);
    expect(lukkede(t)).toEqual([]);
    expect(lukkede(trin(t, [ok, mangler], 2))).toEqual([1]);
  });
  it('bliver aabent, naar man selv aabner det, til man har vaeret i det', () => {
    const t = { ...trin(START, [ok, mangler], 2), lukkede: new Map() };
    const t2 = trin(t, [ok, mangler], 2);
    expect(lukkede(t2)).toEqual([]);
    expect(lukkede(trin(trin(t2, [ok, mangler], 1), [ok, mangler], 2))).toEqual([1]);
  });
  it('aabner igen ved en linje, der skal laves, og naar markeringen gaar ind i det', () => {
    const t = trin(START, [ok]);
    expect(lukkede(trin(t, [g(1, [['1:1', 'ok'], ['2:3', null]])]))).toEqual([]);
    expect(lukkede(trin(t, [g(1, [['1:1', 'stor']])]))).toEqual([]);
    expect(lukkede(trin(t, [g(1, [['1:1', undefined]])]))).toEqual([1]);
    expect(lukkede(trin(t, [ok], 1))).toEqual([]);
  });
  it('husker et ufaerdigt vaerk, man selv har lukket, ogsaa efter genstart', () => {
    const gemt = { ...START, lukkede: new Map([[2, ['1:1', '2:3']]]) };
    const t = trin(gemt, [g(2, [['1:1', null], ['2:3', 'ok']])]);
    expect(t.lukkede.get(2)).toEqual(['1:1']);
    expect(lukkede(trin(t, [g(2, [['1:1', null], ['2:3', 'stor']])]))).toEqual([]);
    const u = trin(gemt, [g(2, [['1:1', null], ['2:3', null]])]);
    expect(u.lukkede).toBe(gemt.lukkede);
  });
});

describe('linjeEfterLuk', () => {
  const alle = [g(1, [['1:1', 'ok']]), g(2, [['1:1', 'ok']], [['1:1', 'ok']]), g(3, [['1:1', 'ok']])];
  it('gaar til den naeste synlige linje, ellers den forrige, ellers ingen', () => {
    expect(linjeEfterLuk(alle, new Map(), new Set([1]), 1).row.version_id).toBe('2-1:1');
    expect(linjeEfterLuk(alle, new Map([[2, []]]), new Set([1]), 1).row.version_id).toBe('3-1:1');
    expect(linjeEfterLuk(alle, new Map(), new Set([3]), 3).kant.imageId).toBe(2);
    expect(linjeEfterLuk(alle, new Map(), new Set([1, 2, 3]), 2)).toBeNull();
  });
});
