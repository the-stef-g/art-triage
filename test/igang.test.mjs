// Ringen i Print: det der er i gang med printfiler og canvas-mastre.
import { describe, it, expect } from 'vitest';
import { Igang } from '../electron/lib/igang.mjs';

describe('Igang', () => {
  it('saetter og fjerner, og melder kun naar noget skifter', async () => {
    const meldt = [];
    const ig = new Igang((l) => meldt.push(l));
    ig.saet('Approved/a/Masters/a 2-3.tif', 'venter');
    ig.saet('Approved/a/Masters/a 2-3.tif', 'venter');
    expect(meldt).toHaveLength(1);
    const res = await ig.koer('Approved/a/Masters/a 2-3.tif', async () => {
      expect(ig.liste()).toEqual([{ noegle: 'Approved/a/Masters/a 2-3.tif', trin: 'laver' }]);
      return 7;
    });
    expect(res).toBe(7);
    expect(ig.liste()).toEqual([]);
    expect(meldt.map((l) => l.map((x) => x.trin))).toEqual([['venter'], ['laver'], []]);
  });

  it('fjerner noeglen, ogsaa naar opgaven fejler', async () => {
    const ig = new Igang();
    await expect(ig.koer('1|3:2', async () => { throw new Error('nej'); })).rejects.toThrow('nej');
    expect(ig.liste()).toEqual([]);
  });

  it('rydVenter fjerner de ventende der ikke er med i runden, kun dem filteret tager', () => {
    const ig = new Igang();
    ig.saet('a.tif', 'venter');
    ig.saet('b.tif', 'venter');
    ig.saet('c.tif', 'laver');
    ig.saet('1|3:2', 'venter');
    ig.rydVenter(new Set(['b.tif']), (n) => !n.includes('|'));
    expect(ig.liste()).toEqual([
      { noegle: 'b.tif', trin: 'venter' }, { noegle: 'c.tif', trin: 'laver' }, { noegle: '1|3:2', trin: 'venter' },
    ]);
  });
});
