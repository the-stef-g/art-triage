// Tekster fra Claude (docs/plan-shop.md). Reglerne skal staa i
// instruktionen, det der skifter fra vaerk til vaerk maa ikke staa i den
// (det ville aflyse cachen), og et svar der bryder en regel skal ikke
// gaa uset hen.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  TEXT_SYSTEM_PROMPT, buildTextRequest, workBrief, parseTexts, cleanText, lintTexts,
  ClaudeWorkTexts, TEXT_IMAGE_SIZE, SERIE_SYSTEM_PROMPT, serieBrief, parseSerie, TEXT_SCHEMA,
} from '../electron/lib/workTexts.mjs';

const work = {
  effective: { title: 'Desert Canyon 04' },
  category: 'Photography',
  technique: 'Digital art',
  seriesName: 'Desert Canyon',
  notes: 'Shot at dawn, the canyon still cold',
};

function svar(obj, usage = {}) {
  return {
    content: [{ type: 'text', text: JSON.stringify(obj) }],
    usage: { input_tokens: 1000, output_tokens: 200, ...usage },
  };
}

const gode = {
  description: Array.from({ length: 100 }, (_, i) => `word${i}`).join(' '),
  alt_text: 'A red canyon wall under a pale sky.',
};

describe('instruktionen', () => {
  it('har reglerne fra planen', () => {
    for (const regel of [
      'Usually one short sentence', 'A brick wall where time has left its mark.', 'Eye level with the reader', 'No art talk', 'never',
      'Never open with "This artwork"', 'one sentence', '150 characters',
      'stunning', 'one-of-a-kind', 'perfect', 'Not X. Not Y. But Z.', 'AI', 'Photoshop',
      'Let people see and interpret for themselves', 'Never tell the reader what to see',
      'Describe only what can be seen', 'rust', 'never translated', 'British English',
    ]) {
      expect(TEXT_SYSTEM_PROMPT).toContain(regel);
    }
  });

  it('indeholder intet der skifter fra vaerk til vaerk', () => {
    const req = buildTextRequest({ model: 'm', base64: 'x', mediaType: 'image/jpeg', work });
    const system = req.system.map((b) => b.text).join('');
    expect(system).not.toContain('Desert Canyon');
    expect(system).not.toContain('dawn');
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' });
  });
});

describe('beskeden om vaerket', () => {
  it('sender titel, kategori, teknik, serie og noter', () => {
    const brief = workBrief(work);
    expect(brief).toContain('Title: Desert Canyon 04');
    expect(brief).toContain('Category: Photography');
    expect(brief).toContain('Technique: Digital art');
    expect(brief).toContain('Series: Desert Canyon');
    expect(brief).toContain('Shot at dawn');
  });

  it('udelader tomme felter helt, men siger udtrykkeligt, at der ingen serie er', () => {
    // Uden linjen fandt Claude selv paa en serie ("the series Genus").
    const brief = workBrief({ effective: { title: 'X' }, category: null, technique: null, seriesName: null, notes: null });
    expect(brief).toBe('Title: X\nSeries: none. Do not mention a series.\n\nWrite the two texts for this work.');
    expect(TEXT_SYSTEM_PROMPT).toContain('Never name a series unless one is given');
    expect(TEXT_SYSTEM_PROMPT).toContain('When the title names the subject');
  });

  it('lægger billedet foer teksten og beder om et skema', () => {
    const req = buildTextRequest({ model: 'm', base64: 'abc', mediaType: 'image/jpeg', work });
    expect(req.messages[0].content.map((b) => b.type)).toEqual(['image', 'text']);
    expect(req.output_config.format.type).toBe('json_schema');
    expect(TEXT_IMAGE_SIZE).toBe(1024);
  });
});

describe('svaret', () => {
  it('tager begge tekster, og ingen kort tekst', () => {
    expect(TEXT_SCHEMA.required).not.toContain('short_text');
    expect(parseTexts(svar(gode))).toEqual(gode);
  });

  it('afviser et svar der mangler en tekst eller er tomt', () => {
    expect(parseTexts(svar({ description: 'a' }))).toBeNull();
    expect(parseTexts(svar({ ...gode, alt_text: '  ' }))).toBeNull();
    expect(parseTexts({ content: [{ type: 'text', text: 'ikke json' }] })).toBeNull();
  });

  it('tager sektionsfarven med, naar den er en hex-farve', () => {
    expect(parseTexts(svar({ ...gode, section_colour: '#1F4E79' })).section_colour).toBe('#1f4e79');
    // En ubrugelig farve vaelter ikke teksterne.
    const uden = parseTexts(svar({ ...gode, section_colour: 'deep blue' }));
    expect(uden.description).toBe(gode.description);
    expect(uden.section_colour).toBeUndefined();
  });

  it('lader tankestreger staa og rydder mellemrum op', () => {
    expect(cleanText('Light — and  stone')).toBe('Light — and stone');
    expect(parseTexts(svar({ ...gode, description: 'Dawn — cold.' })).description).toBe('Dawn — cold.');
    expect(TEXT_SYSTEM_PROMPT).not.toMatch(/em-dash/);
  });
});

describe('advarsler', () => {
  it('er stille naar alt overholdes', () => {
    expect(lintTexts(gode)).toEqual([]);
  });

  it('siger fra om laengde, klichéer og vaerktoejer', () => {
    const w = lintTexts({
      description: 'A stunning, unique piece made with AI.',
      short_text: 'Perfect gift.',
      alt_text: 'x'.repeat(200),
    }).join(' | ');
    expect(w).not.toMatch(/words; it should be/);
    expect(w).toMatch(/200 characters/);
    expect(w).toMatch(/"stunning"/);
    expect(w).toMatch(/"unique"/);
    expect(w).toMatch(/"AI"/);
    expect(w).toMatch(/"Perfect gift"/i);
  });
});

describe('kaldet', () => {
  it('sender en foresporgsel og regner prisen ud', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wt-'));
    const png = join(dir, 'a.png');
    writeFileSync(png, 'billede');
    const kald = [];
    const client = { messages: { create: async (req) => { kald.push(req); return svar(gode); } } };
    const tjeneste = new ClaudeWorkTexts({ apiKey: 'k', model: 'claude-haiku-4-5', client });
    const res = await tjeneste.write(png, work);
    rmSync(dir, { recursive: true, force: true });
    expect(kald).toHaveLength(1);
    expect(kald[0].model).toBe('claude-haiku-4-5');
    expect(res.texts).toEqual(gode);
    expect(res.cost).toBeCloseTo((1000 * 1 + 200 * 5) / 1e6, 8);
  });

  it('fejler tydeligt naar svaret er ufuldstaendigt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wt-'));
    const png = join(dir, 'a.png');
    writeFileSync(png, 'billede');
    const client = { messages: { create: async () => svar({ description: 'kun denne' }) } };
    const tjeneste = new ClaudeWorkTexts({ apiKey: 'k', client });
    await expect(tjeneste.write(png, work)).rejects.toThrow(/both texts/);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('kunstsnak', () => {
  it('siger fra om ord der siger meget og intet', () => {
    const w = lintTexts({
      description: 'The fins echo the background, anchoring the fish and keeping the eye on its colours.',
      short_text: 'A fish.',
      alt_text: 'A fish on blue.',
    }).join(' | ');
    expect(w).toMatch(/"echo"/);
    expect(w).toMatch(/"anchoring"/);
    expect(w).toMatch(/"the eye"/);
    expect(lintTexts({ description: 'The fish seems to swim, as if in water.', short_text: 'x', alt_text: 'x' }).join(' ')).toMatch(/"seems to"/);
    // En kort tekst er fin: der er ingen ordgraense.
    expect(lintTexts({ description: 'A fish made of petals.', short_text: 'A fish.', alt_text: 'A fish.' })).toEqual([]);
  });
});

describe('serien', () => {
  const vaerker = [
    { titel: 'Desert Canyon 01', beskrivelse: 'Light over the canyon.', farve: '#3b2a20' },
    { titel: 'Desert Canyon 02', beskrivelse: 'Clouds over the plain.', farve: null },
  ];

  it('beder om en kort intro og en farve, uden noget der skifter fra serie til serie', () => {
    expect(SERIE_SYSTEM_PROMPT).toMatch(/Usually one short sentence/);
    expect(SERIE_SYSTEM_PROMPT).toMatch(/interpret for themselves/);
    expect(SERIE_SYSTEM_PROMPT).not.toMatch(/\d+ to \d+ words/);
    expect(SERIE_SYSTEM_PROMPT).not.toContain('Desert Canyon');
    const brief = serieBrief('Desert Canyon', vaerker);
    expect(brief).toContain('Series: Desert Canyon');
    expect(brief).toContain('Section colour: #3b2a20');
    expect(brief).toContain('Clouds over the plain.');
  });

  it('henter intro og farve ud af svaret', async () => {
    const kald = [];
    const client = { messages: { create: async (req) => { kald.push(req); return svar({ intro: 'A canyon — at dawn.', colour: '#AA5533' }); } } };
    const res = await new ClaudeWorkTexts({ apiKey: 'k', model: 'claude-haiku-4-5', client }).writeSeries('Desert Canyon', vaerker);
    expect(res.serie).toEqual({ intro: 'A canyon — at dawn.', colour: '#aa5533' });
    expect(kald[0].messages[0].content).toHaveLength(1);
    expect(parseSerie(svar({ intro: '', colour: '#000000' }))).toBe(null);
  });
});

