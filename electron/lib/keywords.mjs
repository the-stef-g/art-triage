// Cloud-noegleord. Appen gaetter ikke laengere selv paa hvad et billede
// forestiller; den spoerger Claude og skriver svaret ind som automatiske
// noegleord (manual=0), saa Stefs egne ord aldrig roeres.
//
// Reglen der baerer det hele: kun godkendte billeder sendes afsted.
// Kandidater, kasserede og ubedoemte forlader aldrig maskinen. En kandidat
// er ikke afgjort endnu, og der skal ikke betales for et billede der maaske
// ender som kasseret. Udvaelgelsen sker i katalogets forespoergsel, ikke her,
// saa der ikke findes en vej udenom.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { extOf } from './util.mjs';
import { SKULPTUR, erGennemsigtigt, medGraaKopi } from './skulptur.mjs';

// Modellerne der kan vaelges i appen. Prisen er dollar pr. million tokens
// og bruges til det loebende estimat i statuslinjen, saa forbruget er til
// at se mens det sker og ikke foerst paa regningen.
export const KEYWORD_MODELS = [
  { id: 'claude-haiku-4-5', navn: 'Haiku 4.5', ind: 1, ud: 5, cache: 0.1 },
  { id: 'claude-sonnet-5', navn: 'Sonnet 5', ind: 3, ud: 15, cache: 0.3 },
  { id: 'claude-opus-5', navn: 'Opus 5', ind: 5, ud: 25, cache: 0.5 },
];

export const DEFAULT_KEYWORD_MODEL = 'claude-haiku-4-5';

export function modelInfo(id) {
  return KEYWORD_MODELS.find((m) => m.id === id) || KEYWORD_MODELS[0];
}

// Thumbnail-stoerrelsen der sendes med. 512 er samme stoerrelse som
// indekseringen allerede laver, saa filen som regel ligger i cachen i
// forvejen og et RAW-billede paa et eksternt drev ikke skal renderes igen.
export const THUMB_SIZE = 512;

// Ordene er til kunderne i shoppen, ikke til et katalog: det folk skriver
// i soegefeltet naar de leder efter et billede til vaeggen. Ingen soeger
// paa "roof" eller "chimney"; de soeger paa beach, winter, blue. Derfor:
// det brede motiv, aarstiden, farverne fra en fast liste. Retningen
// (horizontal, vertical, square) laegger appen selv paa, for den kan
// maales og skal ikke gaettes.
// Farverne Claude maa bruge. grey er taget ud: meget i fotos er graat, og
// kunderne soeger ikke paa det.
export const FARVER = [
  'red', 'orange', 'yellow', 'green', 'blue', 'turquoise', 'purple', 'pink',
  'brown', 'beige', 'black', 'white', 'gold', 'silver',
];

// Shoppens kategorier for originaler. En kunde, der soeger paa dem, leder
// efter en rigtig skulptur eller et maleri, ikke en print af et billede.
export const KATEGORI_ORD = new Set(['sculpture', 'sculptures', 'painting', 'paintings']);

export const SYSTEM_PROMPT = [
  'You write search keywords for artworks in an online art shop. Customers type these words',
  'in the shop\'s search box when they look for a picture for their wall, so every word must be',
  'one a customer would actually search for.',
  '',
  'Give only the keywords that are relevant, at most 8, in this order. The number is not the',
  'goal: a picture with a lot in it can have many words, a picture with one clear subject may',
  'need only one. Every word must be one a customer would search for to find exactly this',
  'picture. Never add words to reach a number, and leave out any word you are unsure of.',
  '1. The SUBJECT in the broad, everyday words customers search for: landscape, seascape, beach,',
  '   sea, coast, lake, river, forest, tree, flower, garden, field, mountain, desert, sky,',
  '   cloud, sunset, sunrise, night, snow, city, street, town, village, house, architecture,',
  '   church, bridge, harbour, boat, lighthouse, animal, bird, horse, people, portrait,',
  '   and the like. One to three words.',
  '   Use pattern only for a repeated pattern: the same element again and again across the',
  '   picture. Many details in a subject are not a pattern. Use texture only when the picture',
  '   is a texture, and abstract only when there is no recognisable subject.',
  '   Never a detail or a part of the subject: not roof, chimney, window, brick, wall, door,',
  '   tile or branch, unless it really is the whole subject of the picture.',
  '   Use sky or cloud only when the sky or the clouds are part of the subject (a sunset,',
  '   dramatic clouds, the sky filling much of the picture), never for a bit of sky behind',
  '   something else. The same for anything in the background: name it only when it matters.',
  '   Name an animal by what it is. Only a fish is fish: a clam, mussel, oyster, snail or',
  '   seashell is shell (and clam or mussel when that is clear), a crab is crab, a lobster',
  '   is lobster, an octopus or squid is octopus or squid, a jellyfish is jellyfish.',
  '2. The SEASON, only when it is obvious at first glance: spring, summer, autumn or winter.',
  '3. The DOMINANT COLOUR, only when it strikes you at first glance: the colour that fills',
  '   most of the picture, the background and the whole,',
  '   not the colours of details in the subject. Usually one, at most two, chosen only from',
  '   this list: ' + FARVER.join(', ') + '.',
  '',
  'Hard rules:',
  '- Single words only, lowercase, British spelling (colour, grey, harbour).',
  '- No two words that mean the same thing.',
  '- Never horizontal, vertical, square, landscape format or portrait format: the shop lets',
  '  customers filter on the format.',
  '- Never guess a place name, a person, a date or a technique.',
  '- Never sculpture, sculptures, painting or paintings: they are the shop\'s categories for',
  '  original works. A picture of a bust or a statue is bust or statue.',
  '- Say nothing you are not sure of. A wrong word is worse than a missing one.',
].join('\n');

// Skulpturer: to faste ord, som appen selv laegger paa, og hoejst tre egne.
export const SKULPTUR_ORD = ['wood', 'handmade'];
export const MAX_SKULPTUR_ORD = 3;
export const SKULPTUR_SYSTEM_PROMPT = [
  'You write search keywords for sculptures in an artist\'s online art shop. The picture shows',
  'one real, physical object, cut out on a plain grey background. It is not a photograph for',
  'sale, and the grey is not part of the work. Customers type the words in the shop\'s search box.',
  '',
  `The app itself adds ${SKULPTUR_ORD.join(' and ')} to every sculpture, so never give those.`,
  'Give at most three other keywords, and only words that truly fit this object. One is fine,',
  'and so is none. Choose only from these kinds:',
  '1. MATERIAL other than wood that can be seen or is in the artist\'s notes: string, fabric,',
  '   yarn, metal, stone and the like.',
  '2. FORM: what the object, or a clear shape in it, looks like: star, wheel, circle, spiral,',
  '   tower, block and the like. Only when anyone would see it at once.',
  '3. The COLOUR OF THE OBJECT, only when it strikes you at first glance. At most one, chosen',
  '   only from this list: ' + FARVER.filter((f) => !['gold', 'silver'].includes(f)).join(', ') + '.',
  '',
  'Hard rules:',
  '- The artist\'s notes are facts and come before what you think you see.',
  '- Never a kind of wood (oak, pine, mahogany), an age or a meaning.',
  '- Never a room, a use or an occasion: not living room, decoration, shelf or gift.',
  '- Never sculpture, sculptures, statue, figure, art or artwork: sculptures is the shop\'s category.',
  '- Never the title, a person, a place or a mood.',
  '- Single words only, lowercase, British spelling. No two words that mean the same thing.',
  '- Say nothing you are not sure of. A wrong word is worse than a missing one.',
].join('\n');

// Claudes svar om en skulptur plus de faste ord, som staar foerst.
export function skulpturOrd(entries) {
  const faste = new Set(SKULPTUR_ORD);
  const egne = entries.filter((e) => !faste.has(e.word)).slice(0, MAX_SKULPTUR_ORD);
  return [...SKULPTUR_ORD, ...egne.map((e) => e.word)].map((word, i) => ({ word, score: 900 - i }));
}

// Katalogets egne ord sendes med, saa den samme ting faar det samme ord
// hver gang. Uden det bliver det wall paa ét billede og walls paa det
// naeste, og saa samler et klik dem ikke laengere.
export function vocabularyBlock(words) {
  if (!words || !words.length) return null;
  return [
    'These keywords are already in this catalogue:',
    words.join(', '),
    '',
    'Use one of these whenever it fits the image, exactly as spelled here, instead of a',
    'new word for the same thing. Only invent a new word when nothing above fits.',
  ].join('\n');
}

// Ingen talbegraensninger i skemaet: strukturerede svar understoetter ikke
// minItems/maxItems, saa antallet staar i instruktionen og skaeres til her.
export const KEYWORD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    keywords: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['keywords'],
};

const MEDIA_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function mediaTypeFor(path) {
  return MEDIA_TYPES[extOf(path)] || 'image/jpeg';
}

// Selve foresporgslen, holdt adskilt fra netvaerket saa den kan efterses i
// en test. Billedet ligger efter den faste instruktion, saa cache-praefixet
// er ens hver gang.
// Ordlisten ligger i sin egen cache-blok efter instruktionen. Den holdes
// fast gennem en hel koersel, saa praefikset er ens fra billede til
// billede og cachen holder; foerst naeste koersel henter en frisk liste.
export function buildRequest({ model, base64, mediaType, vocabulary = null, titel = null, beskrivelse = null, noter = null, kategori = null }) {
  const skulptur = kategori === 'Sculptures';
  const system = [{ type: 'text', text: skulptur ? SKULPTUR_SYSTEM_PROMPT : SYSTEM_PROMPT }];
  // Katalogets ord er om billeder og ville traekke skulpturens ord skaevt.
  const ordblok = skulptur ? null : vocabularyBlock(vocabulary);
  if (ordblok) system.push({ type: 'text', text: ordblok });
  system[system.length - 1].cache_control = { type: 'ephemeral' };
  return {
    model,
    max_tokens: 512,
    system,
    output_config: { format: { type: 'json_schema', schema: KEYWORD_SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
          { type: 'text', text: kontekstTekst(titel, beskrivelse, noter) },
        ],
      },
    ],
  };
}

// Vaerkets titel og beskrivelse sendes med, saa ordene ikke modsiger dem
// (Daylight Moon fik night, fordi Claude kun saa en maane).
export function kontekstTekst(titel, beskrivelse, noter = null) {
  const dele = [];
  if (titel) dele.push(`The work is called "${String(titel).trim()}".`);
  if (noter) dele.push(`The artist's own notes, which are facts and right where they differ from what you see: ${String(noter).trim()}`);
  if (beskrivelse) dele.push(`The artist describes it: ${String(beskrivelse).trim()}`);
  if (!dele.length) return 'Keywords for this image.';
  return `${dele.join('\n')}\nKeywords for this image. No keyword may contradict the title, the notes or the description (for example night on a picture taken in daylight, or fish when the notes say clam).`;
}

export const MAX_KEYWORDS = 8;

// Ord der ikke er vaerd at soege paa, og som kun dukker op fordi et
// flerordssvar blev delt op.
// Retningsordene bruges ikke (kunden filtrerer paa Format), saa de tages ud af svaret.
const STOPORD = new Set([
  'a', 'an', 'and', 'of', 'the', 'with', 'in', 'on', 'at', 'to', 'or', 'is',
  'very', 'some', 'this', 'that', 'it', 'its',
  'horizontal', 'vertical', 'square',
]);

// Instruktionen beder om enkeltord, men beder er ikke det samme som
// faar. Kommer der alligevel "blue paint", deles det, saa baade blue og
// paint kan genbruges paa andre billeder. Uden det her ender kataloget
// med white paint, black paint, blue paint og saa videre, hvor hvert ord
// kun peger paa nogle faa billeder.
function splitOrd(raat) {
  return String(raat ?? '')
    .toLowerCase()
    .replace(/[^a-zæøå0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((o) => o.trim())
    .filter((o) => o.length > 1 && !STOPORD.has(o));
}

// Ordene kommer i faldende relevans. Scoren foelger raekkefoelgen og
// holdes under 1000, som er manuelle ords score, saa Stefs egne ord altid
// staar foerst i inspektoeren.
export function parseKeywords(message, { max = MAX_KEYWORDS } = {}) {
  const tekst = (message?.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let raa;
  try {
    raa = JSON.parse(tekst)?.keywords;
  } catch {
    return [];
  }
  if (!Array.isArray(raa)) return [];
  const set = new Set();
  const ud = [];
  // Hoejst to farver: den der fylder billedet, ikke detaljernes farver.
  const farver = new Set(FARVER);
  let antalFarver = 0;
  for (const post of raa) {
    for (const ord of splitOrd(post)) {
      if (set.has(ord)) continue;
      if (farver.has(ord) && ++antalFarver > 2) continue;
      set.add(ord);
      ud.push({ word: ord, score: 900 - ud.length });
      if (ud.length >= max) return ud;
    }
  }
  return ud;
}

// Dollarbeloeb for et enkelt svar. Cache-laesninger er ti gange billigere
// end almindeligt input, og det er hele pointen med den faste instruktion.
export function costOf(usage, model) {
  const p = modelInfo(model);
  const ind = (usage?.input_tokens || 0) * p.ind;
  const cacheRead = (usage?.cache_read_input_tokens || 0) * p.cache;
  const cacheWrite = (usage?.cache_creation_input_tokens || 0) * p.ind * 1.25;
  const ud = (usage?.output_tokens || 0) * p.ud;
  return (ind + cacheRead + cacheWrite + ud) / 1_000_000;
}

// Cirka hvad et antal billeder koster, i dollar. Et billede er omkring 2.200
// tokens ind (instruktion, ordliste og thumbnail) og 120 ud. Rundet op til
// hele cent, saa tallet ikke er for lavt.
export function cirkaPris(antal, model) {
  const pris = antal * costOf({ input_tokens: 2200, output_tokens: 120 }, model);
  return antal ? Math.max(0.01, Math.ceil(pris * 100) / 100) : 0;
}

// Tynd indpakning om SDK'et, saa runneren nedenfor kan testes med en
// attrap i stedet for et netvaerkskald.
export class ClaudeKeywords {
  constructor({ apiKey, model = DEFAULT_KEYWORD_MODEL, client = null }) {
    this.apiKey = apiKey;
    this.model = model;
    this.client = client;
    this.vocabulary = null;
  }

  // Saettes én gang pr. koersel. Skiftede listen undervejs, ville
  // cache-praefikset skifte med, og hvert billede ville koste fuld pris.
  setVocabulary(words) {
    this.vocabulary = words && words.length ? words : null;
  }

  async _ensureClient() {
    if (this.client) return this.client;
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    this.client = new Anthropic({ apiKey: this.apiKey });
    return this.client;
  }

  // Returnerer { entries, usage, cost } for én billedfil.
  async analyse(thumbPath, { titel = null, beskrivelse = null, noter = null, kategori = null } = {}) {
    const client = await this._ensureClient();
    const base64 = readFileSync(thumbPath).toString('base64');
    const svar = await client.messages.create(
      buildRequest({
        model: this.model,
        base64,
        mediaType: mediaTypeFor(thumbPath),
        vocabulary: this.vocabulary,
        titel,
        beskrivelse,
        noter,
        kategori,
      })
    );
    return {
      entries: parseKeywords(svar),
      usage: svar.usage || {},
      cost: costOf(svar.usage, this.model),
    };
  }
}

// Fejl der ikke bliver bedre af at proeve igen. Ved dem stopper koeren og
// beskeden gaar til brugeren i stedet for at 1200 billeder fejler i traek.
function fatalFejl(err) {
  const status = err?.status;
  if (status === 401 || status === 403) return 'The API key was rejected. Check it under Help.';
  if (status === 400) return `Claude refused the request: ${err?.message || 'bad request'}`;
  if (status === 402) return 'The Anthropic account is out of credit. Top it up in the console.';
  return null;
}

// Koeren. Tager et billede ad gangen: nettet er flaskehalsen, ikke
// maskinen, og en enkel raekkefoelge er til at afbryde og til at forstaa
// naar noget gaar galt.
export class KeywordRunner extends EventEmitter {
  constructor({ catalog, thumbs, service }) {
    super();
    this.catalog = catalog;
    this.thumbs = thumbs;
    this.service = service;
    this.running = false;
    this.stopped = false;
    this.progress = this._tomFremdrift();
  }

  _tomFremdrift() {
    return { phase: 'venter', done: 0, total: 0, cost: 0, fejl: null };
  }

  setProgress(patch) {
    this.progress = { ...this.progress, ...patch };
    this.emit('progress', this.progress);
  }

  stop() {
    this.stopped = true;
  }

  // kun: et udvalg af filer. Uden det tages hele koeen. Startes der igen,
  // mens den koerer, kommer de nye filer med i samme koersel.
  start({ kun = null } = {}) {
    if (this.running) {
      if (!kun) this.kun = null;
      else if (this.kun) for (const id of kun) this.kun.add(id);
      return this.progress;
    }
    this.kun = kun ? new Set(kun) : null;
    this.stopped = false;
    this.running = true;
    this.setProgress({ ...this._tomFremdrift(), phase: 'koerer' });
    this._loop()
      .catch((err) => this.setProgress({ phase: 'fejl', fejl: err?.message || String(err) }))
      .finally(() => {
        this.running = false;
      });
    return this.progress;
  }

  _koe() {
    return this.catalog.filesNeedingKeywords().filter((f) => !this.kun || this.kun.has(f.id));
  }

  // Er filens ord ved at blive lavet i den her koersel?
  skalLave(fileId) {
    return this.running && !this.stopped && this._koe().some((f) => f.id === fileId);
  }

  async _loop() {
    let koe = this._koe();
    if (!koe.length) {
      this.setProgress({ phase: 'faerdig', done: 0, total: 0 });
      return;
    }
    // Katalogets egne ord hentes én gang og staar fast koerslen igennem,
    // saa den samme ting faar det samme ord og cachen holder.
    this.service.setVocabulary?.(this.catalog.keywordVocabulary());
    const taget = new Set();
    while (koe.length) {
      this.setProgress({ total: taget.size + koe.length });
      for (const file of koe) {
        if (this.stopped) {
          this.setProgress({ phase: 'stoppet' });
          return;
        }
        taget.add(file.id);
        const fortsaet = await this._analyseFile(file);
        if (!fortsaet) return;
        this.setProgress({ done: this.progress.done + 1 });
      }
      // Filer der er kommet til undervejs.
      koe = this._koe().filter((f) => !taget.has(f.id));
    }
    this.setProgress({ phase: 'faerdig' });
  }

  // Returnerer false hvis hele koeren skal stoppe.
  async _analyseFile(file) {
    const absPath = this.catalog.abs(file.rel_path);
    const thumbPath = await this.thumbs.ensure(file.id, file.mtime, absPath, THUMB_SIZE);
    if (!thumbPath) {
      // Ingen preview kan laves (drevet er vaek, eller formatet kan ikke
      // vises her). Filen markeres som koert med nul ord, saa koeren ikke
      // sidder fast paa den samme fil for evigt.
      this.catalog.markKeywordRun(file.id, this.service.model, 0);
      return true;
    }
    const tekst = this.catalog.vaerkTekstForFil?.(file.id) || {};
    const skulptur = tekst.kategori === SKULPTUR;
    const spoerg = (sti) => this.service.analyse(sti, tekst);
    let res;
    try {
      // En skulptur sendes paa neutral graa, saa baggrunden ikke giver et
      // farveord. Kun kopien; filen roeres ikke.
      res = skulptur && await erGennemsigtigt(absPath)
        ? await medGraaKopi(absPath, THUMB_SIZE, this.catalog.getFile?.(file.id)?.rotation, spoerg)
        : await spoerg(thumbPath);
    } catch (err) {
      const besked = fatalFejl(err);
      if (besked) {
        this.setProgress({ phase: 'fejl', fejl: besked });
        return false;
      }
      // Midlertidigt (netvaerk, rate limit efter SDK'ets egne forsoeg).
      // Filen markeres ikke, saa den kommer med naeste gang der koeres.
      this.setProgress({ phase: 'fejl', fejl: err?.message || 'The connection to Claude failed' });
      return false;
    }
    // Retningen (horizontal, vertical, square) saettes ikke: kunden
    // filtrerer paa Format i shoppen, og alle vaerker beskaeres.
    let entries = res.entries.filter((e) => e.word !== 'grey' && !KATEGORI_ORD.has(String(e.word).toLowerCase()));
    // Farverne tjekkes mod billedets egne pixels: en farve der kun fylder
    // lidt, fjernes (Clam fik blue og saa turquoise).
    try {
      const { maalFarver, retFarver } = await import('./farver.mjs');
      // En skulptur maales uden det gennemsigtige, og appen laegger ingen
      // farver paa selv: der er kun plads til faa ord.
      entries = retFarver(entries, await maalFarver(skulptur ? absPath : thumbPath), {
        fravalgt: this.catalog.farveFravalgt?.(file.id), laegPaa: !skulptur,
      });
    } catch {
      // Kan billedet ikke maales, bruges Claudes ord som de er.
    }
    if (skulptur) entries = skulpturOrd(entries);
    if (entries.length) this.catalog.saveKeywords(file.id, entries);
    this.catalog.markKeywordRun(file.id, this.service.model, entries.length);
    // En serie deler de ord de fleste af dens vaerker har.
    this.catalog.synkSerieOrd?.();
    this.setProgress({ cost: this.progress.cost + res.cost });
    return true;
  }
}
