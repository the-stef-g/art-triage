// Tekster til vaerket fra Claude: beskrivelse, kort tekst og alt-tekst paa
// britisk engelsk (docs/plan-shop.md). Samme noegle og model-vaelger som
// noegleordene. Stef retter teksterne i appen; Claude skriver kun udkast.
import { readFileSync } from 'node:fs';
import { costOf, mediaTypeFor, DEFAULT_KEYWORD_MODEL } from './keywords.mjs';

// Billedet sendes paa ca. 1024 px, ikke 512 som noegleordene: en
// beskrivelse af farver og komposition skal kunne se mere end en etiket.
export const TEXT_IMAGE_SIZE = 1024;

// Den faste instruktion. Reglerne staar her ordret fra planen. Ingen
// titel, serie eller noter i den: de skifter fra vaerk til vaerk og
// ville aflyse cachen, saa de sendes i brugerbeskeden.
export const TEXT_SYSTEM_PROMPT = [
  'You write the texts for one artwork in an artist\'s own webshop, as the artist would say them',
  'to someone standing in front of the picture. Use British English.',
  '',
  'How to write:',
  '- Short. Usually one short sentence, at most two. Only the words that are needed, and never',
  '  a list of details (the paint, the colours, the bricks, the beam). This is the right length',
  '  and tone, for a picture of an old, worn brick wall:',
  '  "A brick wall where time has left its mark."',
  '- Let people see and interpret for themselves. Say briefly what is there, and what could',
  '  easily be missed, and stop. Never tell the reader what to see, feel or think, and never',
  '  explain what the work means. No "seems to", "suggests", "as if", "reminds", "captures" or',
  '  "you can almost". Do not describe a mood.',
  '- Eye level with the reader. Everyday words and short sentences, down to earth, no corporate',
  '  speak.',
  '- No art talk. Never words like "anchoring", "echoing", "invites", "evokes", "the eye",',
  '  "interplay", "juxtaposition", "a sense of", "a celebration of", "speaks to", "draws you in".',
  '- Do not list colours for the sake of it. Name a colour only when it matters.',
  '- No fixed opening and no fixed ending. Never open with "This artwork" or similar, and never',
  '  end with a sentence about the mood, the room or where the work belongs.',
  '- The artist knows what the picture shows. The title and the artist\'s own notes are facts.',
  '  When the notes say something other than what you think you see, the notes are right: write',
  '  from them, without contradicting them, hedging or mentioning your own guess. Build the',
  '  text on the notes and keep their meaning; do not add what they do not say.',
  '- The notes can also be messages to you, such as "do not use the word X" or "it is not X".',
  '  Follow them, and never write about the message itself (no "it is not X", no "look closely',
  '  and you will see"). A word the notes forbid must not appear in either text, not even as',
  '  part of another word (compass-rose) or in another form (compasses). Find another way to',
  '  say it, or leave that detail out.',
  '- When the title names the subject (a plant, an animal, a place, a building, also in Latin),',
  '  that is what the picture shows: call it by that name in the description and the alt text.',
  '  Write a Latin name exactly as in the title. Add an English name only when you are sure of',
  '  it (Allium ampeloprasum is wild leek). A title that does not name the subject (Golden Hour,',
  '  Wild Nature) is not a name for it.',
  '',
  'Return two texts:',
  '',
  'DESCRIPTION: the text on the product page, written as above.',
  '',
  'SERIES: when a series is given, always name it, exactly as given, in the DESCRIPTION, for',
  'instance "part of the series" followed by its name. That may be the second sentence. Never in',
  'the ALT TEXT. Never name a series unless one is given. Never work out a series from the',
  'title: a genus, a family or a place in the title is not a series.',
  '',
  'ALT TEXT: one sentence, at most about 150 characters. What the picture shows, not what it',
  'means.',
  '',
  'Also return FORBIDDEN WORDS: every word the artist\'s notes say must not be used, in',
  'lowercase, one word each (["compass"]). An empty list when the notes forbid nothing.',
  '',
  'Also return SECTION COLOUR: one colour as a hex code (#rrggbb) for the background of the',
  'section the work is shown in on the website. It must make the subject stand out. Do not',
  'simply repeat the strongest colour in the picture; choose a colour that sets the subject off.',
  'The text of the page stands directly on this colour, in either light #F6EEE2 or dark #221F1B,',
  'so one of the two must have a contrast of at least 4.5:1 with it. Colours halfway between',
  'light and dark fail with both: go clearly lighter or clearly darker.',
  '',
  'Rules for both:',
  '- No superlatives and no clichés: never "stunning", "unique", "one-of-a-kind" or "perfect',
  '  gift". No sales tricks.',
  '- No triads such as "Not X. Not Y. But Z." or three adjectives in a row.',
  '- Never mention AI, Photoshop or any other tool. The tools are only tools.',
  '- Describe only what can be seen, where the notes say nothing. Do not write "drawn", "painted" or the like about a',
  '  technique the work does not have. Choose colour words that cannot be read as materials,',
  '  so not "rust" for a desert.',
  '- Titles and series names are never translated. Use them exactly as given.',
].join('\n');

// Det der gaelder oveni for en skulptur. Staar i sin egen blok efter den
// faste instruktion, saa den er uaendret for alle andre vaerker.
export const SKULPTUR_TEXT_PROMPT = [
  'THIS WORK IS A SCULPTURE. Where the rules above speak of a picture, these rules come first:',
  '- The image shows one real, physical object, cut out on a plain grey background. It is not a',
  '  photograph or a print, and what the customer buys is the object itself. Never mention the',
  '  image, the photograph or the background, and never write "in this picture".',
  '- The artist\'s notes are the main source. They are often in Danish and may be keywords: say',
  '  what they say in plain British English. When the notes are short, the text is short. When',
  '  they have a rhythm of short phrases, keep it; the rule about triads does not apply to the',
  '  artist\'s own words.',
  '- Do not invent anything about the object. Never name a kind of wood, an age, where it comes',
  '  from, how it was made, or a meaning, unless the notes or the technique say so for certain.',
  '  What the notes are unsure of ("maybe", "I think") must not be written as a fact; leave it out.',
  '- A title that is a person\'s name is only a name. Do not call the object a portrait or a figure.',
  '- ALT TEXT: what the object looks like to someone who cannot see it: that it is a sculpture, its',
  '  shape, its material as far as the notes or the technique say, and its colour.',
  '- SECTION COLOUR: the object stands cut out directly on this colour, so its outline must be clear',
  '  all the way round: a contrast of at least 3:1 between the colour and the edge of the object.',
  '  The text needs its 4.5:1 on the same colour, so a dark object usually needs a clearly light',
  '  colour and a light object a dark one.',
].join('\n');

export const TEXT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    description: { type: 'string' },
    alt_text: { type: 'string' },
    section_colour: { type: 'string' },
    forbidden_words: { type: 'array', items: { type: 'string' } },
  },
  required: ['description', 'alt_text', 'section_colour', 'forbidden_words'],
};

// Det der skifter fra vaerk til vaerk. Tomme felter udelades helt i stedet
// for at stå som "Technique: -", saa Claude ikke tror der staar noget.
// Undtagen serien: uden den fandt Claude selv paa en ("the series Genus"
// ud fra en latinsk titel), saa der staar udtrykkeligt, at der ingen er.
export function workBrief(work) {
  const linjer = [
    `Title: ${work.effective.title}`,
    work.category && `Category: ${work.category}`,
    work.technique && `Technique: ${work.technique}`,
    work.seriesName ? `Series: ${work.seriesName}` : 'Series: none. Do not mention a series.',
    work.notes && `The artist's own notes:\n${work.notes}`,
  ].filter(Boolean);
  return `${linjer.join('\n')}\n\nWrite the two texts for this work.`;
}

export function buildTextRequest({ model, base64, mediaType, work }) {
  return {
    model,
    max_tokens: 1024,
    system: [
      { type: 'text', text: TEXT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      ...(work.category === 'Sculptures' ? [{ type: 'text', text: SKULPTUR_TEXT_PROMPT }] : []),
    ],
    output_config: { format: { type: 'json_schema', schema: TEXT_SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
          { type: 'text', text: workBrief(work) },
        ],
      },
    ],
  };
}

// Mellemrum ryddes op. Tankestreger staar, som Claude skrev dem: Stef
// bruger dem selv.
export function cleanText(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseTexts(message) {
  const raa = (message?.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let json;
  try {
    json = JSON.parse(raa);
  } catch {
    return null;
  }
  const ud = {};
  for (const field of ['description', 'alt_text']) {
    if (typeof json?.[field] !== 'string' || !json[field].trim()) return null;
    ud[field] = cleanText(json[field]);
  }
  // Farven er en hjaelp, ikke et krav: et svar uden en brugbar farve er
  // stadig gode tekster.
  const farve = String(json?.section_colour ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(farve)) ud.section_colour = farve.toLowerCase();
  return ud;
}

// De ord Stefs noter forbyder, som Claude selv har listet dem. Kun enkelte
// ord, smaa bogstaver; et svar uden listen giver ingen.
export function parseForbudte(message) {
  const raa = (message?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let json;
  try { json = JSON.parse(raa); } catch { return []; }
  if (!Array.isArray(json?.forbidden_words)) return [];
  return [...new Set(json.forbidden_words
    .map((w) => String(w ?? '').trim().toLowerCase())
    .filter((w) => w && w.length >= 2))];
}

// Hvilke af de forbudte ord staar i teksterne? Ordet fanges i starten af
// et ord, ogsaa med en endelse eller bindestreg (compasses, compass-rose),
// men ikke inde i et andet ord (encompass).
export function fundneForbudte(texts, ord) {
  const fundne = [];
  for (const w of ord) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');
    for (const field of ['description', 'alt_text']) {
      if (re.test(texts[field] || '')) fundne.push({ field, word: w });
    }
  }
  return fundne;
}

const FORBUDTE = [
  /\bstunning\b/i, /\bunique\b/i, /\bone[- ]of[- ]a[- ]kind\b/i, /\bperfect gift\b/i,
  /\bAI\b/, /\bartificial intelligence\b/i, /\bphotoshop\b/i, /\bgenerated\b/i,
  // Kunstsnak, der siger meget og intet.
  /\banchor(?:s|ing|ed)?\b/i, /\becho(?:es|ing|ed)?\b/i, /\binvites?\b/i, /\bevok(?:es|ing|ed?)\b/i,
  /\bthe eye\b/i, /\binterplay\b/i, /\bjuxtaposition\b/i, /\ba sense of\b/i,
  /\ba celebration of\b/i, /\bspeaks to\b/i, /\bdraws you in\b/i,
  // At fortaelle laeseren, hvad der skal ses.
  /\bseems? to\b/i, /\bsuggests?\b/i, /\bas if\b/i, /\byou can almost\b/i,
];

// Advarsler til Stef, ikke afvisninger: teksten gemmes alligevel, for den
// skal kunne rettes i hånden, men en regel der er brudt skal ikke vaere
// til at overse.
export function lintTexts(texts) {
  const advarsler = [];
  if ((texts.alt_text || '').length > 160) {
    advarsler.push(`The alt text is ${texts.alt_text.length} characters; it should be about 150 at most`);
  }
  for (const [field, text] of Object.entries(texts)) {
    if (field === 'section_colour') continue;
    for (const re of FORBUDTE) {
      const m = re.exec(text || '');
      if (m) advarsler.push(`The ${field.replace('_', ' ')} says "${m[0]}"`);
    }
  }
  return advarsler;
}

// En skulpturs tekst der naevner en traesort: Stef skal vide, at den er
// rigtig, for Claude maa ikke finde paa den.
const TRAESORTER = /\b(oak|pine|spruce|larch|beech|birch|ash wood|elm|maple|walnut|cherry wood|mahogany|teak|cedar|fir)\b/i;
export function lintSkulptur(texts) {
  const ud = [];
  for (const field of ['description', 'alt_text']) {
    const m = TRAESORTER.exec(texts[field] || '');
    if (m) ud.push(`The ${field.replace('_', ' ')} says "${m[0]}". Keep it only if you are sure of the wood`);
  }
  return ud;
}

// Tynd indpakning om SDK'et, saa et kald kan testes med en attrap.
export class ClaudeWorkTexts {
  constructor({ apiKey, model = DEFAULT_KEYWORD_MODEL, client = null }) {
    this.apiKey = apiKey;
    this.model = model;
    this.client = client;
  }

  async _ensureClient() {
    if (this.client) return this.client;
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    this.client = new Anthropic({ apiKey: this.apiKey });
    return this.client;
  }

  // Returnerer { texts, warnings, usage, cost }.
  async write(imagePath, work) {
    const client = await this._ensureClient();
    const svar = await client.messages.create(
      buildTextRequest({
        model: this.model,
        base64: readFileSync(imagePath).toString('base64'),
        mediaType: mediaTypeFor(imagePath),
        work,
      })
    );
    let texts = parseTexts(svar);
    if (!texts) throw new Error('Claude did not return both texts. Try again.');
    let cost = costOf(svar.usage, this.model);
    const usage = svar.usage || {};
    // Bruger teksterne et ord, Stefs noter forbyder, faar Claude ét forsoeg
    // mere i samme samtale, med besked om ordet.
    const forbudte = parseForbudte(svar);
    if (fundneForbudte(texts, forbudte).length) {
      const ord = [...new Set(fundneForbudte(texts, forbudte).map((f) => f.word))];
      const req = buildTextRequest({
        model: this.model,
        base64: readFileSync(imagePath).toString('base64'),
        mediaType: mediaTypeFor(imagePath),
        work,
      });
      req.messages.push(
        { role: 'assistant', content: (svar.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('') },
        {
          role: 'user',
          content: `Your texts use ${ord.map((w) => `"${w}"`).join(', ')}, which the artist's notes forbid. `
            + 'Write both texts again without these words in any form or as part of another word. '
            + 'Do not write around them either (no "it is not ..."): describe the picture another way, '
            + 'or leave that detail out. All the other rules still apply.',
        }
      );
      const igen = await client.messages.create(req);
      cost += costOf(igen.usage, this.model);
      const nye = parseTexts(igen);
      if (nye) texts = nye;
    }
    const warnings = lintTexts(texts);
    if (work.category === 'Sculptures') warnings.push(...lintSkulptur(texts));
    for (const { field, word } of fundneForbudte(texts, forbudte)) {
      warnings.push(`The ${field.replace('_', ' ')} says "${word}", which your notes forbid`);
    }
    return { texts, warnings, usage, cost };
  }

  // Seriens intro og farve. Returnerer { serie: { intro, colour }, cost }.
  async writeSeries(navn, vaerker) {
    const client = await this._ensureClient();
    const svar = await client.messages.create({
      model: this.model,
      max_tokens: 512,
      system: [{ type: 'text', text: SERIE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      output_config: { format: { type: 'json_schema', schema: SERIE_SCHEMA } },
      messages: [{ role: 'user', content: [{ type: 'text', text: serieBrief(navn, vaerker) }] }],
    });
    const serie = parseSerie(svar);
    if (!serie) throw new Error('Claude did not return an intro for the series. Try again.');
    return { serie, cost: costOf(svar.usage, this.model) };
  }
}

// ---------- Serien ----------

// Seriens intro og farve. Kun tekst, intet billede: introen bygger paa
// vaerkernes titler og beskrivelser, og farven paa deres sektionsfarver.
export const SERIE_SYSTEM_PROMPT = [
  'You write the introduction for a series of artworks in an artist\'s own webshop. The artist',
  'will read and correct your draft, so write plainly and do not decorate. Use British English.',
  '',
  'INTRO: what the works in the series share: the place, the light or the subject. Name the',
  'series exactly as given. Do not list the works one by one. Usually one short sentence, at',
  'most two, only the words that are needed. Let people see and interpret for themselves: never tell them what to',
  'see, feel or think, and do not explain what the series means or describe a mood. Everyday',
  'words, short sentences, down to earth. No art talk ("echoing", "invites", "a sense of").',
  '',
  'COLOUR: one colour as a hex code (#rrggbb) for the series on the website. It must sit well',
  'with the section colours of the works and set the series off; do not simply repeat one of them.',
  'The text stands directly on it, in either light #F6EEE2 or dark #221F1B, and one of the two must',
  'have a contrast of at least 4.5:1 with it, so avoid colours halfway between light and dark.',
  '',
  'Rules:',
  '- No superlatives and no clichés: never "stunning", "unique", "one-of-a-kind" or "perfect',
  '  gift". No sales tricks.',
  '- No triads such as "Not X. Not Y. But Z.".',
  '- Never mention AI, Photoshop or any other tool.',
  '- Series names and titles are never translated.',
].join('\n');

export const SERIE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    intro: { type: 'string' },
    colour: { type: 'string' },
  },
  required: ['intro', 'colour'],
};

// vaerker: [{ titel, beskrivelse, farve }]
export function serieBrief(navn, vaerker) {
  const linjer = vaerker.map((v, i) => [
    `${i + 1}. ${v.titel}`,
    v.farve && `   Section colour: ${v.farve}`,
    v.beskrivelse && `   ${v.beskrivelse}`,
  ].filter(Boolean).join('\n'));
  return `Series: ${navn}\n\nThe works:\n${linjer.join('\n')}\n\nWrite the intro and choose the colour for this series.`;
}

export function parseSerie(message) {
  const raa = (message?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let json;
  try {
    json = JSON.parse(raa);
  } catch {
    return null;
  }
  if (typeof json?.intro !== 'string' || !json.intro.trim()) return null;
  const ud = { intro: cleanText(json.intro) };
  const farve = String(json?.colour ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(farve)) ud.colour = farve.toLowerCase();
  return ud;
}
