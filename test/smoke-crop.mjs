// Smoke test af beskaering i den byggede app: godkend et billede, laeg en
// masterfil i Master, beskaer den, og se at der kommer en ny fil i Master.
import { _electron as electron } from 'playwright-core';
import { fejlKode } from './smoke-glib.mjs';
import { writeSync } from 'node:fs';
import { mkdtempSync, rmSync, existsSync, readdirSync, renameSync, copyFileSync, utimesSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
setTimeout(() => {
  console.error('SMOKE FEJL: haard timeout efter 4 minutter');
  process.exit(1);
}, 240000);

const sharp = (await import('sharp')).default;
const lib = mkdtempSync(join(tmpdir(), 'art-triage-smoke-crop-'));
// Canvas-kanterne i en mappe for sig, ikke i ~/Claude.
const kanterMappe = mkdtempSync(join(tmpdir(), 'art-triage-smoke-kanter-'));
mkdirSync(join(lib, 'Import'), { recursive: true });
const billede = (navn) => sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 200, g: 120, b: 40 } } })
  .png().toFile(navn);
await billede(join(lib, 'Import', 'blaa.png'));

const app = await electron.launch({
  executablePath: process.env.ELECTRON_PATH || undefined,
  args: ['.'],
  cwd: projectRoot,
  timeout: 60000,
  env: {
    ...process.env,
    ART_TRIAGE_OPEN: lib,
    ART_TRIAGE_KANTER: kanterMappe,
    ART_TRIAGE_DISABLE_AI: '1',
    ELECTRON_DISABLE_SANDBOX: '1',
  },
});

// Appens egen output og hvordan den sluttede, saa et nedbrud kan ses.
const proc = app.process();
proc.stdout?.on('data', (d) => process.stdout.write(`[app] ${d}`));
proc.stderr?.on('data', (d) => process.stderr.write(`[app] ${d}`));
// Synkront, saa linjen kommer med, selv om testen slutter lige efter.
proc.on('exit', (code, signal) => writeSync(2, `[app] exited: code=${code} signal=${signal}\n`));

let succes = false;
let kode = 1;
let siden = null;
// Ved en fejl: hvad vinduet viser, og hvad appen har skrevet i sin log.
async function diagnose() {
  if (siden && !siden.isClosed()) {
    const tilstand = await siden.evaluate(() => ({
      fase: document.querySelector('.fase.aktiv')?.textContent,
      faser: [...document.querySelectorAll('.fase')].map((f) => f.textContent).join(' | '),
      fliser: [...document.querySelectorAll('.tile-navn')].map((t) => t.title),
      strimmel: document.querySelector('.crop-strip, .crop-strip-tom')?.outerHTML?.slice(0, 400) ?? null,
      bundlinje: document.querySelector('.statusbar')?.textContent,
      beskeder: window.__beskeder,
    }));
    console.error(`[diagnose] ${JSON.stringify(tilstand)}`);
  }
  const { readFileSync: laes } = await import('node:fs');
  const { homedir } = await import('node:os');
  for (const navn of ['Stef G Art', 'art-triage']) {
    try {
      const log = laes(join(homedir(), '.config', navn, 'art-triage-ai.log'), 'utf8').trim().split('\n');
      console.error(`[diagnose] log (${navn}):\n${log.slice(-40).join('\n')}`);
      break;
    } catch { /* ikke her */ }
  }
}
try {
  const page = await app.firstWindow({ timeout: 60000 });
  siden = page;
  page.on('crash', () => console.error('[side] the renderer crashed'));
  page.on('close', () => console.error('[side] the window closed'));
  page.on('pageerror', (e) => console.error(`[side] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.error(`[side] console: ${m.text()}`); });
  // Alle beskeder bundlinjen viser, i raekkefoelge. En besked kan afloeses
  // af den naeste efter et oejeblik; testen ser efter den i historikken.
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    window.__beskeder = [];
    const kig = () => {
      for (const el of document.querySelectorAll('.statusbar > .fejl')) {
        const t = el.textContent;
        if (t && !window.__beskeder.includes(t)) window.__beskeder.push(t);
      }
    };
    new MutationObserver(kig).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  });
  // Scan Again sidder i Edit-menuen; testen beder appen om det samme direkte.
  const skanIgen = () => page.evaluate(() => window.artTriage.invoke('lib:rescan'));
  const glemBeskeder = () => page.evaluate(() => { window.__beskeder = []; });
  const ventBesked = (re, timeout) => page.waitForFunction(
    (kilde) => window.__beskeder.some((t) => new RegExp(kilde).test(t)), re.source, { timeout },
  ).catch(async (err) => {
    const set = await page.evaluate(() => window.__beskeder).catch(() => []);
    throw new Error(`${err.message.split('\n')[0]}: ingen besked som ${re} (set: ${JSON.stringify(set.slice(-6))})`);
  });
  await page.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 60000 });
  // Fasen huskes fra sidste koersel, saa testen starter selv i fase 1.
  await page.locator('.fase', { hasText: 'Sort' }).click({ timeout: 60000 });
  await page.waitForSelector('.tile', { timeout: 60000 });

  // Fase 1, godkend: filen flytter ind i en arbejdsmappe og videre til fase 2.
  // Det foerste billede er markeret af sig selv og vises stort.
  await page.waitForSelector('.forstoerret', { timeout: 15000 });
  // Manuel drejning er fjernet: ingen knapper, og R drejer ikke.
  if (await page.locator('.knapraekke.drej').count()) throw new Error('Drejeknapperne staar der stadig');
  await page.keyboard.press('r');
  await page.waitForTimeout(300);
  if (await page.locator('.knapraekke.drej').count()) throw new Error('R drejede billedet');
  await page.keyboard.press('a');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 0, null, { timeout: 15000 });
  await page.locator('.fase', { hasText: 'Edit' }).click();
  await page.waitForSelector('.tile-navn[title^="Approved/blaa/Original/"]', { timeout: 15000 });
  if (!existsSync(join(lib, 'Approved', 'blaa', 'Masters'))) throw new Error('Master-mappen blev ikke oprettet');
  await page.locator('.tile').first().click();
  await page.waitForSelector('.rolle-valg button:has-text("Master")', { timeout: 10000 });

  // En masterfil lægges i Master, og appen finder den. Vaerket forlader
  // fase 2 og staar i fase 3 (Crops).
  await billede(join(lib, 'Approved', 'blaa', 'Masters', 'blaa.png'));
  await skanIgen();
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 0, null, { timeout: 20000 });
  await page.locator('.fase', { hasText: 'Crop' }).click();
  // Crop: vaerkerne i en filmstribe under beskaeringen, én pr. vaerk.
  await page.waitForSelector('.crop-strip .film-billede', { timeout: 20000 });
  if (await page.locator('.crop-strip .film-billede').count() !== 1) {
    throw new Error('Filmstriben i Crop har ikke praecis ét vaerk');
  }
  if (await page.locator('.hoved.beskaer > .inspector').isVisible()) throw new Error('Hoejre kolonne vises i Crop');

  // Beskaer masteren til 1:1. Beskaeringen staar midt i vinduet.
  await page.locator('.crop-strip .film-billede').first().click();
  await page.waitForSelector('.crop-midte .crop-inline .crop-vindue', { timeout: 10000 });
  // Titlen, filen og Last edit staar i bunden, til venstre for formaterne.
  await page.waitForSelector('.crop-bund .crop-meta >> text=/Last edit/', { timeout: 10000 });
  await page.waitForSelector('.crop-bund .vaerk-navn input', { timeout: 10000 });
  if (await page.locator('.crop-midte button', { hasText: 'Show in Finder' }).count()) throw new Error('Show in Finder staar der stadig i Crop');
  for (const t of ['Straighten', 'Keep inside the picture', 'Show canvas edge']) {
    if (await page.locator('.crop-midte', { hasText: t }).count()) throw new Error(`${t} staar der stadig i Crop`);
  }
  if (await page.locator('.crop-top').count()) throw new Error('Toplinjen i Crop er der stadig');
  if (!await page.locator('.toolbar button', { hasText: 'discard work' }).count()) throw new Error('discard work mangler i Crop');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(200);
  {
    const bund = await page.evaluate(() => {
      const midt = (el) => { const b = el.getBoundingClientRect(); return b.top + b.height / 2; };
      const el = document.querySelector('.crop-bund');
      return { b: window.innerWidth, over: el.scrollWidth - el.clientWidth, spring: Math.abs(midt(el.querySelector('.vaerk-navn input')) - midt(el.querySelector('.crop-formater button'))), h: el.clientHeight };
    });
    if (bund.over > 1 || bund.spring > 8 || bund.h > 60) throw new Error(`Bunden i Crop er ikke paa én linje: ${JSON.stringify(bund)}`);
  }
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-1280.png') });
  await page.setViewportSize({ width: 1440, height: 893 });
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-navn.png') });
  await page.waitForFunction(() => document.querySelector('.crop-flade img')?.naturalWidth > 0, null, { timeout: 10000 });
  // Formaterne tages i knappernes raekkefoelge: Crop starter i 1:1.
  await page.waitForSelector('.crop-formater button.primaer:has-text("1:1")', { timeout: 10000 });
  // Et traek uden for rammen goer ingenting: billedet drejes ikke.
  {
    const b = await page.locator('.crop-flade').boundingBox();
    const foer = await page.locator('.crop-ramme').boundingBox();
    await page.mouse.move(b.x + 5, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 5, b.y + b.height / 2 - 30, { steps: 5 });
    await page.mouse.up();
    const efter = await page.locator('.crop-ramme').boundingBox();
    if (await page.evaluate(() => getComputedStyle(document.querySelector('.crop-flade img')).transform) !== 'none') throw new Error('Billedet blev drejet');
    if (Math.abs(foer.x - efter.x) > 0.5 || Math.abs(foer.y - efter.y) > 0.5) throw new Error('Rammen flyttede sig');
  }
  // Mens rammen traekkes, vises nettet; naar musen slippes, forsvinder det.
  const greb = await page.locator('.crop-greb.se').boundingBox();
  await page.mouse.move(greb.x + 6, greb.y + 6);
  await page.mouse.down();
  await page.mouse.move(greb.x - 20, greb.y - 20, { steps: 4 });
  await page.waitForSelector('.crop-net', { timeout: 5000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-net.png') });
  await page.mouse.up();
  await page.waitForSelector('.crop-net', { state: 'detached', timeout: 5000 });
  // Et klik paa et format giver den stoerste ramme. (Et klik paa det valgte
  // format slaar det fra, saa der skiftes til et andet og tilbage.)
  await page.locator('.crop-formater button', { hasText: '2:3' }).click();
  await page.locator('.crop-formater button', { hasText: '1:1' }).click();
  await page.screenshot({ path: join(projectRoot, 'smoke-crop.png') });
  // X spoerger foerst i Crop, og Escape fortryder.
  await page.keyboard.press('x');
  await page.waitForSelector('.dialog', { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 });
  await page.locator('button', { hasText: 'Save crop' }).click();
  // Formatet er nu beskaaret: knappen kan ikke vaelges igen, og vaerket i
  // filmstriben har en beskaering.
  await page.waitForSelector('.crop-format.findes button:disabled:has-text("1:1")', { timeout: 20000 });
  await page.waitForSelector('.crop-strip .crop-antal:has-text("1")', { timeout: 10000 });
  // Beskaeringen staar i filmstriben lige efter masteren, med sit format.
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('.crop-strip .film-billede')];
    return b.length === 2 && b[0].classList.contains('master-film') && b[1].querySelector('.crop-antal')?.textContent === '1:1';
  }, null, { timeout: 10000 });
  // Et klik paa den viser den stort, uden formater og Save crop.
  await page.locator('.crop-strip .crop-film').first().click();
  await page.waitForSelector('.crop-visning .crop-bund >> text=blaa 1-1.png', { timeout: 10000 });
  if (await page.locator('button', { hasText: 'Save crop' }).count()) throw new Error('Save crop vises paa en beskaering');
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-visning.png') });
  // Tilbage paa masteren kan der beskaeres igen.
  await page.locator('.crop-strip .master-film').first().click();
  await page.waitForSelector('button:has-text("Save crop")', { timeout: 10000 });
  // Masteren viser sine formater, og S lukker og aabner stakken.
  await page.waitForSelector('.crop-strip .master-film .stak-formater >> text=1:1', { timeout: 10000 });
  const antalFilm = () => page.locator('.crop-strip .film-billede').count();
  await page.locator('.crop-strip').click({ position: { x: 2, y: 2 } }).catch(() => {});
  await page.keyboard.press('s');
  await page.waitForFunction(() => document.querySelectorAll('.crop-strip .film-billede').length === 1, null, { timeout: 5000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-stak.png') });
  await page.keyboard.press('s');
  await page.waitForFunction(() => document.querySelectorAll('.crop-strip .film-billede').length === 2, null, { timeout: 5000 });
  if (await antalFilm() !== 2) throw new Error('Stakken aabnede ikke igen');
  await page.waitForSelector('.crop-strip .stak.aaben', { timeout: 5000 });
  // End gaar til det sidste i filmstriben (beskaeringen), Home til det foerste.
  // Klik paa det valgte format slaar det fra (overstreget), og et klik til
  // slaar det til igen.
  const valgtFormat = (await page.locator('.crop-formater button.primaer').innerText()).trim();
  await page.locator('.crop-formater button.primaer').click();
  await page.waitForSelector(`.crop-format.fra button:has-text("${valgtFormat}")`, { timeout: 5000 });
  await page.locator('.crop-format.fra button', { hasText: valgtFormat }).click();
  await page.waitForSelector(`.crop-formater button.primaer:has-text("${valgtFormat}")`, { timeout: 5000 });
  await page.keyboard.press('End');
  await page.waitForSelector('.crop-visning', { timeout: 5000 });
  await page.keyboard.press('Home');
  await page.waitForSelector('button:has-text("Save crop")', { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('.crop-flade img')?.naturalWidth > 0, null, { timeout: 10000 });

  const filer = readdirSync(join(lib, 'Approved', 'blaa', 'Masters'));
  if (!filer.includes('blaa 1-1.png') || !filer.includes('blaa.png')) {
    throw new Error(`Master indeholder ${filer.join(', ')}`);
  }
  const m = await sharp(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 1-1.png')).metadata();
  if (m.width !== m.height) throw new Error(`Beskaeringen er ikke kvadratisk: ${m.width} x ${m.height}`);
  const hjoerne = await sharp(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 1-1.png'))
    .ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  if (hjoerne[3] !== 255) throw new Error(`Den drejede beskaering har et tomt hjoerne (alpha ${hjoerne[3]})`);
  if (await page.locator('.badge.kasseret').count() !== 0) throw new Error('X ramte et billede bag beskaeringsvinduet');

  // Valget er gaaet videre til et ledigt format (3:2, det naeste til hoejre
  // for 1:1). Den beskaering fjernes igen med minus paa knappen.
  await page.waitForSelector('.crop-formater button.primaer:has-text("3:2")', { timeout: 10000 });
  await page.locator('button', { hasText: 'Save crop' }).click();
  await page.waitForSelector('.crop-format.findes:has-text("3:2") .crop-minus', { timeout: 20000 });
  // Minus fjerner hele kaeden: ogsaa forstoerrelsen i Edits. Foerst en
  // dialog, der viser filerne.
  mkdirSync(join(lib, 'Approved', 'blaa', 'Edits'), { recursive: true });
  const giga32 = join(lib, 'Approved', 'blaa', 'Edits', 'blaa 3-2-giga.png');
  copyFileSync(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 3-2.png'), giga32);
  await skanIgen();
  await page.waitForTimeout(1500);
  // Minusset paa beskaeringen i filmstriben aabner den samme dialog uden at
  // vaelge billedet. Cancel lader alt vaere.
  const valgtFoer = await page.locator('.crop-strip .film-billede.aktiv').getAttribute('title');
  await page.locator('.crop-strip .crop-film[title*="3:2"] .film-minus').click();
  await page.waitForSelector('.dialog >> text=blaa 3-2-giga.png', { timeout: 10000 });
  await page.locator('.dialog button', { hasText: 'Cancel' }).click();
  if (await page.locator('.crop-strip .film-billede.aktiv').getAttribute('title') !== valgtFoer) {
    throw new Error('Minusset i filmstriben valgte billedet');
  }
  if (!existsSync(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 3-2.png'))) throw new Error('Cancel fjernede beskaeringen');
  await page.locator('.crop-format.findes:has-text("3:2") .crop-minus').click();
  await page.waitForSelector('.dialog >> text=blaa 3-2-giga.png', { timeout: 10000 });
  // Formatet slaas ogsaa fra, saa det ikke skal goeres i Crop bagefter.
  if (!await page.locator('.dialog .dialog-valg input[type="checkbox"]').isChecked()) throw new Error('Turn off er ikke sat i dialogen');
  await page.waitForSelector('.dialog >> text=Turn off 3:2 for this work', { timeout: 5000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-slet.png') });
  await page.locator('.dialog button', { hasText: 'Move to Trash' }).click();
  await page.waitForSelector('.crop-format:not(.findes) button:has-text("3:2")', { timeout: 20000 });
  const blaaWork = await page.evaluate(() => window.artTriage.invoke('img:list', { fase: 3 })
    .then(({ rows }) => rows.find((r) => /blaa/.test(r.rel_path))?.image_id));
  {
    const { DatabaseSync } = await import('node:sqlite');
    const db0 = new DatabaseSync(join(lib, '.art-triage', 'katalog.sqlite'));
    const fra = db0.prepare('SELECT formater_fra FROM works WHERE image_id=?').get(blaaWork)?.formater_fra;
    db0.close();
    if (!String(fra || '').includes('3:2')) throw new Error(`3:2 blev ikke slaaet fra: ${fra}`);
  }
  await page.evaluate((id) => window.artTriage.invoke('work:saetFormatFra', { imageId: id, format: '3:2', fra: false }), blaaWork);
  if (existsSync(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 3-2.png'))) throw new Error('Minus fjernede ikke beskaeringen');
  if (existsSync(giga32)) throw new Error('Minus fjernede ikke forstoerrelsen');
  if (!existsSync(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 1-1.png'))) throw new Error('Minus fjernede den forkerte beskaering');

  // Omdoeber man den selv i Finder, foelger appen med efter en genscanning.
  renameSync(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 1-1.png'), join(lib, 'Approved', 'blaa', 'Masters', 'blaa 3-2.png'));
  await skanIgen();
  await page.waitForSelector('.crop-format.findes button:has-text("3:2")', { timeout: 20000 });
  await page.waitForSelector('.crop-format:not(.findes) button:has-text("1:1")', { timeout: 20000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-crop-knapper.png') });

  // Fase 4 (Print) er en liste: én linje pr. beskaering.
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForFunction(
    () => {
      const l = [...document.querySelectorAll('.print-linje:not(.hoved):not(.kant-giga-linje)')];
      return l.length === 1 && l[0].querySelector('.navn')?.title.endsWith('blaa 3-2.png');
    },
    null,
    { timeout: 10000 }
  );
  // Pixeltallet til Gigapixel kommer fra prislisten: det stoerste 3:2-print
  // er 150 × 100 cm, ved 300 DPI 17717 × 11811 px.
  await page.waitForSelector('.print-linje:not(.hoved):not(.kant-giga-linje) >> text=17717 × 11811', { timeout: 10000 });

  // Paa beskaeringen er der ingen printknap foer den er forstoerret.
  await page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)').first().click();
  await page.waitForSelector('button:has-text("Enlarge in Gigapixel")', { timeout: 10000 });
  await page.waitForSelector('.gigapixel-maal >> text=17717 px', { timeout: 10000 });
  // Filstoerrelsen staar i listen. Formatknapperne er vaek (én fil ad
  // gangen til Gigapixel).
  await page.waitForSelector('.print-linje:not(.hoved):not(.kant-giga-linje) .stoerrelse', { timeout: 10000 });
  if (await page.locator('.format-valg, .gigapixel-formater').count()) throw new Error('Formatknapperne staar der stadig i Print');
  if (await page.locator('button', { hasText: 'Make print file' }).count()) {
    throw new Error('Beskaeringen har en printknap foer den er forstoerret');
  }

  // "Forstoerrelsen" er en -giga-fil i Edits, dobbelt saa stor. Filen er
  // kvadratisk (den blev beskaaret 1:1 og saa omdoebt), og en printfil skal
  // vaere praecis i sit format: appen proever selv og siger nej.
  const edits = join(lib, 'Approved', 'blaa', 'Edits');
  mkdirSync(edits, { recursive: true });
  const kilde = join(lib, 'Approved', 'blaa', 'Masters', 'blaa 3-2.png');
  const km = await sharp(kilde).metadata();
  await sharp(kilde).resize(km.width * 2, km.height * 2).png().toFile(join(edits, 'blaa 3-2-giga.png'));
  const foer = new Date(Date.now() - 10_000);
  utimesSync(join(edits, 'blaa 3-2-giga.png'), foer, foer);
  await glemBeskeder();
  await skanIgen();
  await ventBesked(/is not 3:2/, 30000);
  if (await page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)').count() !== 1) throw new Error('-giga-filen staar paa sin egen linje');
  if (existsSync(join(lib, 'Approved', 'blaa', 'Print files', 'blaa 3-2.jpg'))) {
    throw new Error('Der blev lavet en printfil i et forkert format');
  }

  // Med det rigtige format i navnet laver appen selv printfilen.
  renameSync(kilde, join(lib, 'Approved', 'blaa', 'Masters', 'blaa 1-1.png'));
  renameSync(join(edits, 'blaa 3-2-giga.png'), join(edits, 'blaa 1-1-giga.png'));
  await skanIgen();
  const printfil = join(lib, 'Approved', 'blaa', 'Print files', 'blaa 1-1.jpg');
  const t0 = Date.now() + 30_000;
  while (!existsSync(printfil) && Date.now() < t0) await page.waitForTimeout(250);
  if (!existsSync(printfil)) throw new Error('Printfilen blev ikke lavet');
  const pm = await sharp(printfil).metadata();
  if (pm.format !== 'jpeg' || pm.density !== 300) throw new Error(`Printfilen er ${pm.format} paa ${pm.density} DPI`);
  await page.waitForSelector('.print-linje:not(.hoved):not(.kant-giga-linje) >> text=✓ blaa 1-1.jpg', { timeout: 20000 });
  // Og den kan laves igen i haanden fra beskaeringens linje.
  await page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)').first().click();
  await glemBeskeder();
  await page.locator('button', { hasText: 'Make print file again' }).click();
  await ventBesked(/Print file saved as/, 20000);
  await page.screenshot({ path: join(projectRoot, 'smoke-print.png') });

  // Print er ryddet op: ingen bjaelke om canvas-kanter, ingen titel og ingen
  // discard work, og Print file er det sidste i kolonnen.
  if (await page.locator('.kant-linje').count()) throw new Error('Bjaelken Canvas edges staar der stadig i Print');
  {
    const kol = await page.evaluate(() => {
      const i = document.querySelector('.inspector');
      const afsnit = [...i.querySelectorAll('h4')].map((h) => h.textContent.trim());
      const primaer = i.querySelector('button.primaer')?.textContent.trim();
      const finder = [...i.querySelectorAll('button')].find((b) => /Show in Finder/.test(b.textContent));
      const pf = [...i.querySelectorAll('h4')].find((h) => h.textContent.trim() === 'Print file');
      return { afsnit, primaer, titel: Boolean(i.querySelector('.vaerk-navn')), finderFoer: Boolean(finder && pf && finder.compareDocumentPosition(pf) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    if (kol.titel || kol.afsnit[0] !== 'Enlargement' || kol.afsnit.at(-1) !== 'Print file' || kol.primaer !== 'Enlarge in Gigapixel' || !kol.finderFoer) {
      throw new Error(`Hoejre kolonne i Print: ${JSON.stringify(kol)}`);
    }
    if (await page.locator('.toolbar', { hasText: 'discard work' }).count()) throw new Error('discard work staar der stadig i Print');
    await page.keyboard.press('x');
    await page.waitForTimeout(400);
    if (await page.locator('.dialog').count()) throw new Error('X aabner stadig en dialog i Print');
  }
  if (await page.locator('.print-liste .canvas-kanter').count()) throw new Error('Canvas edges-boksen staar stadig i 4 Print');
  const blaaId = await page.evaluate(() => window.artTriage.invoke('kanter:oversigt').then((o) => o.liste[0]?.imageId));
  await page.locator('.fase.canvas-fane').click();
  await page.waitForSelector('.fase.canvas-fane.aktiv', { timeout: 10000 });
  if (await page.locator('.fase.aktiv:not(.canvas-fane)').count()) throw new Error('En fase er stadig aktiv i fanen Canvas');
  // Canvas ligger mellem Crop og Print, med sin egen genvej.
  const faneNavne = await page.evaluate(() => [...document.querySelectorAll('.faser .fase')].map((f) => f.textContent.replace(/\d+$/, '').trim()));
  if (faneNavne.join('|') !== '⌘1Sort|⌘2Edit|⌘3Crop|⌘4Canvas|⌘5Print|⌘6Product|⌘7Shop') throw new Error(`Fanerne er ${faneNavne.join('|')}`);
  // Boksen viser kun naeste skridt: ingen Prepare, Check folder eller Copy ready list.
  for (const navn of ['Prepare canvas edges', 'Check folder', 'Copy ready list']) {
    if (await page.locator('.canvas-kanter button', { hasText: navn }).count()) throw new Error(`Knappen ${navn} er der stadig`);
  }
  // blaa er en PNG uden kameradata og uden kategori: appen spoerger.
  await page.waitForSelector('.canvas-venstre .kant-spoerg >> text=Is this a photograph?', { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-spoerg.png') });
  await page.locator('.canvas-venstre .kant-spoerg button', { hasText: 'Yes' }).click();
  await page.waitForFunction((id) => window.artTriage.invoke('work:get', { imageId: id }).then((w) => w.category === 'Photography'), blaaId, { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.canvas-venstre .kant-spoerg'), null, { timeout: 10000 });
  const master = join(lib, 'Approved', 'blaa', 'Masters', 'blaa.png');
  const mm = await sharp(master).metadata();
  const h23 = Math.min(mm.height, Math.floor((mm.width * 3) / 2));
  await sharp(master).extract({ left: 0, top: 0, width: Math.floor((h23 * 2) / 3), height: h23 })
    .png().toFile(join(lib, 'Approved', 'blaa', 'Masters', 'blaa 2-3.png'));
  await skanIgen();
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.print-linje:not(.hoved):not(.kant-giga-linje)').length === 2, null, { timeout: 20000 });
  // Listen i Print gaar ikke rundt: ↓ paa den sidste bliver staaende, ↑ paa
  // den foerste ogsaa.
  {
    const linjer = page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)');
    await linjer.first().click();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(200);
    if (!(await linjer.nth(1).getAttribute('class')).includes('aktiv')) throw new Error('↓ gik rundt til toppen i Print');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(200);
    if (!(await linjer.nth(0).getAttribute('class')).includes('aktiv')) throw new Error('↑ stoppede ikke paa den foerste i Print');
  }
  await page.locator('.fase.canvas-fane').click();
  // Appen goer selv opgaverne klar til Firefly, uden et tryk.
  const kantDir = join(kanterMappe, 'blaa');
  const inputFil = join(kantDir, 'blaa 1x1 input.jpg');
  const inputTil = Date.now() + 30_000;
  while (!(existsSync(inputFil) && existsSync(join(kantDir, 'blaa 2x3 input.jpg'))) && Date.now() < inputTil) await page.waitForTimeout(250);
  if (!existsSync(inputFil)) throw new Error(`Ingen input i ${kantDir}: ${existsSync(kantDir) ? readdirSync(kantDir) : 'ingen mappe'}`);
  const job = JSON.parse((await import('node:fs')).readFileSync(join(kantDir, 'job.json'), 'utf8'));
  const j11 = job.crops.find((c) => c.format === '1:1');
  const j23 = job.crops.find((c) => c.format === '2:3');
  // 1:1 ved 30 x 30 cm: 2560 x 4 / 30 = 341,33, rundet op.
  if (!j11 || !j23 || j11.edge_px !== 342 || j11.input_px.width !== 2560) {
    throw new Error(`job.json ser forkert ud: ${JSON.stringify(job)}`);
  }
  // Teksten siger, hvor Firefly koerer: en Cowork-opgave i Claude-appen.
  await page.waitForSelector('.canvas-venstre .kant-skridt >> text=waiting for Firefly', { timeout: 20000 });
  await page.waitForSelector('.canvas-venstre .kant-skridt >> text=lav kanterne', { timeout: 5000 });
  await page.waitForSelector('.canvas-venstre .kant-skridt >> text=Cowork task', { timeout: 5000 });
  await page.waitForSelector('.canvas-venstre .kant-firefly >> text=Adobe for creativity', { timeout: 5000 });
  if (await page.evaluate(() => /Firefly session/.test(document.body.textContent))) throw new Error('Der staar stadig "Firefly session"');
  // Listen viser selv dem, der venter paa Firefly.
  await page.waitForSelector('.kant-filtre button.aktiv:has-text("Ready for AI")', { timeout: 10000 });
  await page.waitForSelector('.kant-filtre button:has-text("Ready for AI 2")', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('.kant-raekker .kant-raekke').length === 2, null, { timeout: 10000 });
  // Listen har et lille billede af hver beskaering.
  await page.waitForFunction(() => [...document.querySelectorAll('.kant-raekker .kant-raekke img')].every((i) => i.naturalWidth > 0), null, { timeout: 10000 });
  // 1:1 med sorte kanter (som et vaerk med sort baggrund), 2:3 spejlet.
  await sharp(inputFil).extend({ top: 342, bottom: 342, left: 342, right: 342, background: { r: 0, g: 0, b: 0 } })
    .png().toFile(join(kantDir, 'blaa 1x1 expanded.png'));
  await sharp(join(kantDir, 'blaa 2x3 input.jpg'))
    .extend({ top: j23.edge_px, bottom: j23.edge_px, left: j23.edge_px, right: j23.edge_px, extendWith: 'mirror' })
    .png().toFile(join(kantDir, 'blaa 2x3 expanded.png'));
  // Appen ser selv filerne i mappen, og fanen viser antallet i en boble.
  await page.waitForSelector('.kant-filtre button:has-text("Needs review 2")', { timeout: 30000 });
  await page.waitForSelector('.canvas-venstre .kant-skridt >> text=2 canvas edges to review', { timeout: 10000 });
  await page.waitForSelector('.fase.canvas-fane .antal:has-text("2")', { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-boks.png') });
  // Og listen er selv skiftet til Needs review.
  await page.waitForSelector('.kant-filtre button.aktiv:has-text("Needs review")', { timeout: 5000 });
  // Review aabner den foerste stort i midten.
  await page.locator('.canvas-venstre .kant-skridt button', { hasText: 'Review' }).click();
  await page.waitForSelector('.kant-filtre button.aktiv:has-text("Needs review")', { timeout: 5000 });
  await page.waitForSelector('.canvas-midte .kant-status-review', { timeout: 10000 });
  await page.waitForSelector('.canvas-midte .laerred-front', { timeout: 10000 });
  await page.waitForSelector('.canvas-midte .kant-front', { timeout: 10000 });
  // Det store preview er 2400 px, og 3D-visningen har en lys flade og
  // siden 3,8/30 af forsiden.
  const maal = await page.evaluate(() => {
    const scene = document.querySelector('.canvas-midte .laerred-scene');
    const front = document.querySelector('.canvas-midte .laerred-front');
    const side = document.querySelector('.canvas-midte .laerred-side');
    const img = document.querySelector('.canvas-midte .kant-hel img');
    return {
      bg: getComputedStyle(scene).backgroundColor,
      streg: getComputedStyle(side, '::after').backgroundColor,
      front: parseFloat(front.style.width), side: parseFloat(side.style.width),
      naturlig: img.naturalWidth,
    };
  });
  if (maal.bg !== 'rgb(232, 228, 220)') throw new Error(`3D-visningens flade er ${maal.bg}`);
  if (!/0\.35\)$/.test(maal.streg)) throw new Error(`Stregen langs hjoernekanten er ${maal.streg}`);
  if (Math.abs(maal.side - (maal.front * 3.8) / 30) > 0.5) throw new Error(`Siden er ${maal.side} px til en forside paa ${maal.front} px`);
  if (maal.naturlig !== 2400) throw new Error(`Previewet er ${maal.naturlig} px, ikke 2400`);
  const rammeOp = await page.evaluate(() => getComputedStyle(document.querySelector('.canvas-midte .kant-front')).opacity);
  if (rammeOp !== '0.5') throw new Error(`Den stiplede ramme har opacity ${rammeOp}`);
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-moerk.png') });
  // Flat / 3D / Both: kun det flade fylder bredden, kun 3D, eller begge.
  await page.locator('.kant-visning button', { hasText: 'Flat' }).click();
  await page.waitForFunction(() => !document.querySelector('.canvas-midte .laerred-scene'), null, { timeout: 5000 });
  const flad = await page.evaluate(() => ({
    hel: document.querySelector('.canvas-midte .kant-hel').clientWidth,
    gemt: localStorage.getItem('canvas.visning'),
  }));
  if (flad.hel < 400 || flad.gemt !== 'flad') throw new Error(`Det flade preview er ${flad.hel} px (${flad.gemt})`);
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-flad.png') });
  await page.locator('.kant-visning button', { hasText: '3D' }).click();
  await page.waitForFunction(() => !document.querySelector('.canvas-midte .kant-hel') && document.querySelector('.canvas-midte .laerred-scene'), null, { timeout: 5000 });
  await page.locator('.kant-visning button', { hasText: 'Both' }).click();
  await page.waitForFunction(() => document.querySelector('.canvas-midte .kant-hel') && document.querySelector('.canvas-midte .laerred-scene'), null, { timeout: 5000 });

  // A = Approve & next: 1:1 faar en canvas-master, og 2:3 er den aktive.
  await page.keyboard.press('a');
  await page.waitForFunction(() => /2:3/.test(document.querySelector('.canvas-midte h2')?.textContent || ''), null, { timeout: 30000 });
  await page.waitForSelector('.canvas-midte .kant-status-review', { timeout: 30000 });
  const canvasMaster = join(lib, 'Approved', 'blaa', 'Print files', 'blaa 1-1 canvas.tif');
  if (!existsSync(canvasMaster)) throw new Error('Canvas-masteren blev ikke lavet med A');
  await page.waitForSelector('.canvas-midte .laerred-front', { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-review.png') });
  // Pilene skifter ikke status, og der er kun én tilbage.
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await page.waitForSelector('.canvas-midte .kant-status-review', { timeout: 5000 });
  // R = Reject & next: 2:3 er tilbage i Ready for AI, og da der ikke er
  // flere at godkende, vises den liste.
  await page.keyboard.press('r');
  await page.waitForSelector('.kant-filtre button.aktiv:has-text("Ready for AI")', { timeout: 20000 });
  await page.locator('.kant-filtre button', { hasText: 'Needs review' }).click();
  await page.waitForSelector('.canvas-midte >> text=All canvas edges reviewed', { timeout: 20000 });
  // Needs review 0: intet vaerk i midten, kun beskeden.
  const tomMidte = await page.evaluate(() => ({
    h2: !!document.querySelector('.canvas-midte h2'),
    preview: !!document.querySelector('.canvas-midte .kant-hel, .canvas-midte .laerred-scene'),
  }));
  if (tomMidte.h2 || tomMidte.preview) throw new Error(`Needs review 0 viser stadig et vaerk: ${JSON.stringify(tomMidte)}`);
  await page.waitForSelector('.kant-filtre button:has-text("Ready for AI 1")', { timeout: 10000 });
  if (existsSync(join(kantDir, 'blaa 2x3 expanded.png'))) throw new Error('R flyttede ikke filen til rejected/');
  if (await page.locator('.fase.canvas-fane .antal').count()) throw new Error('Boblen staar der stadig uden noget til review');

  // Vaerket er publiceret i shoppen (som Desert Canyon 04): 1:1 har sin
  // printfil og staar ikke i Print-listen, men staar i fanen Canvas.
  const { DatabaseSync } = await import('node:sqlite');
  const sqlite = new DatabaseSync(join(lib, '.art-triage', 'katalog.sqlite'));
  sqlite.prepare("UPDATE works SET woo_status='publish' WHERE image_id=?").run(blaaId);
  sqlite.close();
  // Listen hentes igen ved et faseskift.
  await page.locator('.fase', { hasText: 'Crop' }).click();
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.print-linje:not(.hoved):not(.kant-giga-linje)').length === 1, null, { timeout: 20000 });
  await page.locator('.fase.canvas-fane').click();
  await page.locator('.kant-filtre button', { hasText: 'Approved' }).click();
  await page.locator('.kant-raekker .kant-raekke', { hasText: '1:1' }).click();
  await page.waitForSelector('.canvas-midte .kant-status-approved', { timeout: 30000 });
  // Kanterne er ikke forstoerret endnu: panelet siger det, og Print har en
  // linje til Gigapixel, ogsaa for et vaerk i shoppen.
  await page.waitForSelector('.canvas-midte .kant-giga-status >> text=Edges not enlarged in Gigapixel', { timeout: 10000 });
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForSelector('.kant-giga-linje >> text=blaa 1x1 canvas', { timeout: 10000 });
  await page.waitForSelector('.kant-giga-linje >> text=Not sent', { timeout: 5000 });
  // Print er samlet pr. vaerk: et vaerk mere, med en master i 2:3, saa 2:3
  // er dets originale beskaering og staar foerst.
  const zebra = join(lib, 'Approved', 'zebra');
  mkdirSync(join(zebra, 'Original'), { recursive: true });
  mkdirSync(join(zebra, 'Masters'), { recursive: true });
  const flade = (w, h, fil) => sharp({ create: { width: w, height: h, channels: 3, background: '#c06020' } }).png().toFile(fil);
  await flade(400, 600, join(zebra, 'Original', 'zebra.png'));
  await flade(400, 600, join(zebra, 'Masters', 'zebra.png'));
  await flade(400, 400, join(zebra, 'Masters', 'zebra 1-1.png'));
  await flade(400, 600, join(zebra, 'Masters', 'zebra 2-3.png'));
  await skanIgen();
  await page.waitForFunction(async () => {
    const { rows } = await window.artTriage.invoke('img:list', { fase: 1, sort: 'navn', search: '' });
    const ids = rows.filter((r) => r.rel_path.startsWith('Approved/zebra/')).map((r) => r.version_id);
    if (!ids.length) return false;
    await window.artTriage.invoke('img:setRating', { versionIds: ids, rating: 'godkendt' });
    return true;
  }, null, { timeout: 20000, polling: 500 });
  await page.waitForFunction(() => document.querySelectorAll('.print-vaerk').length === 2, null, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('.print-vaerk .print-linje').length === 4, null, { timeout: 20000 });
  const vaerker = await page.evaluate(() => [...document.querySelectorAll('.print-vaerk')].map((v) => ({
    navn: v.querySelector('.print-vaerk-top strong').textContent,
    top: v.querySelector('.print-vaerk-top').textContent,
    linjer: [...v.querySelectorAll('.print-linje')].map((l) => `${l.querySelector('.badge.beskaering').textContent}${l.classList.contains('kant-giga-linje') ? ' kant' : ''}`),
  })));
  if (vaerker.map((v) => v.navn).join() !== 'blaa,zebra') throw new Error(`Vaerkerne i Print: ${JSON.stringify(vaerker)}`);
  if (vaerker[0].linjer.join() !== '2:3,1:1 kant') throw new Error(`blaa er ikke samlet: ${vaerker[0].linjer}`);
  if (vaerker[1].linjer.join() !== '2:3,1:1') throw new Error(`zebras originale beskaering staar ikke foerst: ${vaerker[1].linjer}`);
  if (!/0 of 2 enlarged/.test(vaerker[0].top) || !/1 canvas edge not ready/.test(vaerker[0].top)) throw new Error(`Overskriften: ${vaerker[0].top}`);
  if (await page.locator('.kant-giga').count()) throw new Error('Afsnittet Canvas edges for Gigapixel staar der stadig');
  // ↓ gennem hele listen rammer hver linje én gang, og ↑ samme vej tilbage.
  {
    const alle = page.locator('.print-vaerk .print-linje');
    const aktive = () => page.evaluate(() => [...document.querySelectorAll('.print-vaerk .print-linje')]
      .map((l, i) => (l.classList.contains('aktiv') ? i : null)).filter((i) => i != null).join());
    await alle.first().click();
    const vej = [await aktive()];
    for (const t of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp']) {
      await page.keyboard.press(t);
      await page.waitForTimeout(150);
      vej.push(await aktive());
    }
    if (vej.join(' ') !== '0 1 2 3 3 2 1 0 0') throw new Error(`Pilene gik ${vej.join(' ')}`);
  }
  // En opdatering af listen flytter ikke markeringen vaek fra kanten.
  await page.locator('.kant-giga-linje').first().click();
  await page.screenshot({ path: join(projectRoot, 'smoke-print-vaerker.png') });
  await skanIgen();
  await page.waitForTimeout(1500);
  if (!await page.locator('.kant-giga-linje.aktiv').count()) throw new Error('Kanten mistede markeringen, da listen blev hentet igen');
  // Enlarge in Gigapixel staar i hoejre kolonne, som for en beskaering.
  if (await page.locator('.inspector.print-kant button:has-text("Enlarge in Gigapixel")').count() !== 1) throw new Error('Enlarge in Gigapixel mangler for kanten');
  // Uden Gigapixel paa maskinen siger appen det; med den aabnes kanten.
  // Knappen staar over billederne og kan ses uden at scrolle.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForSelector('.inspector.print-kant .kant-vis', { timeout: 20000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-print-kant.png') });
  {
    const o = await page.evaluate(() => {
      const i = document.querySelector('.inspector.print-kant');
      const k = [...i.querySelectorAll('button')].find((b) => /Enlarge in Gigapixel/.test(b.textContent)).getBoundingClientRect();
      const v = i.querySelector('.kant-vis')?.getBoundingClientRect();
      return { knap: k.bottom, vis: v?.top ?? null, scroll: i.scrollTop };
    });
    if (o.knap > 720 || o.scroll !== 0 || (o.vis != null && o.knap > o.vis)) throw new Error(`Enlarge in Gigapixel staar for langt nede: ${JSON.stringify(o)}`);
    await page.keyboard.press('x');
    await page.waitForTimeout(300);
    if (await page.locator('.dialog').count()) throw new Error('X aabner en dialog paa en canvas-kant');
  }
  await page.setViewportSize({ width: 1440, height: 893 });
  await page.locator('.inspector.print-kant button:has-text("Enlarge in Gigapixel")').click();
  await page.waitForFunction(() => !document.querySelector('.inspector.print-kant button.primaer')?.disabled, null, { timeout: 15000 });
  // Klap sammen: zebra faar kun 1:1, og den bliver forstoerret til maalet.
  {
    const z = page.locator('.print-vaerk', { hasText: 'zebra' });
    const bl = page.locator('.print-vaerk', { hasText: 'blaa' });
    const antal = (v) => v.locator('.print-linje').count();
    const lukket = (v, ja) => page.waitForFunction(([n, j]) => [...document.querySelectorAll('.print-vaerk')]
      .find((x) => x.querySelector('strong').textContent === n)?.classList.contains('lukket') === j, [v, ja], { timeout: 60000 });
    rmSync(join(zebra, 'Masters', 'zebra 2-3.png'));
    await skanIgen();
    await page.waitForFunction(() => document.querySelectorAll('.print-vaerk')[1]?.querySelectorAll('.print-linje').length === 1, null, { timeout: 20000 });
    await z.locator('.print-linje').first().click();
    const maalet = Number(/(\d+) × \d+$/.exec((await z.locator('.print-linje .tal').nth(1).textContent()).trim())[1]);
    mkdirSync(join(zebra, 'Edits'), { recursive: true });
    await flade(maalet, maalet, join(zebra, 'Edits', 'zebra 1-1-giga.png'));
    await skanIgen();
    await z.locator('.print-vaerk-top .ok').waitFor({ timeout: 60000 });
    if (await antal(z) !== 1) throw new Error('Det faerdige vaerk med markeringen lukkede sig');
    // Markeringen gaar videre: det faerdige lukker, det andet bliver aabent.
    await page.keyboard.press('ArrowUp');
    await lukket('zebra', true);
    if (await antal(z) !== 0 || await antal(bl) !== 2) throw new Error('Kun zebra skulle klappe sammen');
    await page.screenshot({ path: join(projectRoot, 'smoke-print-lukket.png') });
    // Pilene springer det over, og valget er husket.
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    if (await antal(z) !== 0 || !await bl.locator('.print-linje.aktiv').count()) throw new Error('↓ gik ind i det lukkede vaerk');
    if (!/\[\]/.test(await page.evaluate(() => localStorage.getItem('printLukkede')))) throw new Error('Det lukkede vaerk er ikke husket');
    // Overskriften aabner det, og det bliver aabent, til man har vaeret i det.
    await z.locator('.print-vaerk-top').click();
    await lukket('zebra', false);
    await z.locator('.print-linje').first().click();
    await bl.locator('.print-linje').first().click();
    await lukket('zebra', true);
    // Lukkes vaerket med markeringen, gaar den til den naeste synlige linje.
    await page.locator('.print-fold button', { hasText: 'Expand all' }).click();
    await lukket('zebra', false);
    await bl.locator('.print-vaerk-top').click();
    await lukket('blaa', true);
    await z.locator('.print-linje.aktiv').waitFor({ timeout: 5000 });
    await bl.locator('.print-vaerk-top').click();
    await lukket('blaa', false);
    await page.locator('.print-fold button', { hasText: 'Collapse finished' }).click();
    await lukket('zebra', true);
    await bl.locator('.print-linje.aktiv').waitFor({ timeout: 5000 });
    // En ny beskaering, der skal forstoerres, aabner det igen.
    await flade(400, 600, join(zebra, 'Masters', 'zebra 2-3.png'));
    await skanIgen();
    await lukket('zebra', false);
    await z.locator('.print-linje').first().click();
  }
  rmSync(zebra, { recursive: true, force: true });
  await skanIgen();
  await page.waitForFunction(() => document.querySelectorAll('.print-vaerk').length === 1, null, { timeout: 20000 });
  // Én markering i hele listen: canvas-linjen, saa beskaeringen, og omvendt.
  await page.locator('.kant-giga-linje').first().click();
  await page.waitForSelector('.kant-giga-linje.valgt', { timeout: 5000 });
  await page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)').first().click();
  await page.waitForTimeout(200);
  let valgte = await page.locator('.print-liste .print-linje.valgt').count();
  if (valgte !== 1 || await page.locator('.kant-giga-linje.valgt').count()) throw new Error(`${valgte} markerede efter klik paa beskaeringen`);
  await page.locator('.kant-giga-linje').first().click();
  await page.waitForTimeout(200);
  valgte = await page.locator('.print-liste .print-linje.valgt').count();
  if (valgte !== 1 || !await page.locator('.kant-giga-linje.valgt').count()) throw new Error(`${valgte} markerede efter klik paa canvas-linjen`);
  // ↓ fra den sidste beskaering gaar ned i canvas-linjen, og hoejre kolonne
  // viser kanten; ↑ gaar tilbage.
  await page.locator('.print-linje:not(.hoved):not(.kant-giga-linje)').last().click();
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('.kant-giga-linje.aktiv', { timeout: 5000 });
  await page.waitForSelector('.inspector.print-kant .kant-status-approved', { timeout: 10000 });
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  if (!await page.locator('.kant-giga-linje.aktiv').count()) throw new Error('↓ paa den sidste canvas-linje forlod listen');
  await page.keyboard.press('ArrowUp');
  await page.waitForSelector('.print-linje.aktiv:not(.kant-giga-linje)', { timeout: 5000 });
  if (await page.locator('.kant-giga-linje.aktiv').count()) throw new Error('Canvas-linjen er stadig aktiv efter ↑');
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-giga.png') });
  // Gigapixel gemmer en forstoerret kopi ved siden af: appen laver selv
  // canvas-masteren om, med de forstoerrede kanter.
  const cmFoer = (await sharp(canvasMaster).metadata()).width;
  const udv = join(kantDir, 'blaa 1x1 expanded.png');
  const um0 = await sharp(udv).metadata();
  const gigaKant = join(kantDir, 'blaa 1x1 canvas-giga-gigapixel-2x.png');
  await sharp(udv).resize(um0.width * 2, um0.height * 2).png().toFile(gigaKant);
  // Lige gemt: appen venter, til filen har ligget stille, og canvas-linjen
  // har ringen imens.
  await skanIgen();
  await page.waitForSelector('.kant-giga-linje .arbejder', { timeout: 20000 });
  await page.waitForSelector('.kant-giga-linje >> text=DPI', { timeout: 30000 });
  if ((await sharp(canvasMaster).metadata()).width !== cmFoer) throw new Error('Canvas-masteren skiftede stoerrelse, men forsiden er den samme');
  await page.locator('.fase.canvas-fane').click();
  // Fanen aabner paa Ready for AI, for der venter stadig én paa Firefly.
  await page.waitForSelector('.kant-filtre button.aktiv:has-text("Ready for AI")', { timeout: 10000 });
  await page.locator('.kant-filtre button', { hasText: 'Approved' }).click();
  await page.waitForSelector('.canvas-midte .kant-giga-status >> text=Edges enlarged in Gigapixel', { timeout: 10000 });
  // Eksport af 1:1 ved 30 x 30 cm (den kant der foer var et par px for smal),
  // med maalene i navnet og i panelet.
  await page.locator('.canvas-midte select').selectOption('30x30');
  await page.locator('.canvas-midte button', { hasText: 'Export canvas file' }).click();
  await page.waitForSelector('.canvas-midte .shop-fremdrift', { timeout: 30000 });
  const pf = join(lib, 'Approved', 'blaa', 'Print files');
  if (existsSync(join(pf, 'blaa 1x1 30x30cm canvas.tif'))) throw new Error('Canvas-filen blev gemt som TIFF');
  if (!existsSync(join(pf, 'blaa 1x1 30x30cm canvas.jpg'))) {
    throw new Error(`Canvas-filen blev ikke eksporteret til Print files: ${readdirSync(pf)}`);
  }
  if (existsSync(join(kantDir, 'print'))) throw new Error('Der er stadig en print-mappe i Canvas edges');
  await page.waitForSelector('.canvas-midte button:has-text("Show file")', { timeout: 5000 });
  const maalTekst = await page.locator('.canvas-midte .shop-fremdrift').textContent();
  if (!/30 × 30 cm \+ 4 cm edge · \d+ × \d+ px · \d+ DPI/.test(maalTekst)) throw new Error(`Maalene staar ikke efter eksporten: ${maalTekst}`);
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter.png') });

  // I 6 Shop: Canvas file i vaerkpanelet med hvert format og eksporten.
  await page.locator('.fase', { hasText: 'Shop' }).click();
  await page.waitForSelector('.tile', { timeout: 20000 });
  await page.locator('.tile').first().click();
  await page.waitForSelector('.canvas-fil .kant-status-approved', { timeout: 20000 });
  await page.waitForSelector('.canvas-fil .kant-status-ready', { timeout: 20000 });
  // Den staar sidst i kolonnen, under knapperne og Show in Finder.
  if (!await page.evaluate(() => {
    const d = document.querySelector('.shop-del');
    const f = d.querySelector('.canvas-fil');
    const foer = (el) => Boolean(el && el.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING);
    return foer([...d.querySelectorAll('.shop-knapper button')].find((b) => b.textContent === 'Show in Finder')) && foer([...d.querySelectorAll('button')].find((b) => /to shop|Update shop/.test(b.textContent))) && d.lastElementChild.contains(f);
  })) throw new Error('Canvas file staar ikke sidst i kolonnen');
  // Open in Canvas aabner fanen paa netop den beskaering.
  await page.locator('.canvas-fil-linje', { hasText: '2:3' }).locator('button', { hasText: 'Open in Canvas' }).click();
  await page.waitForSelector('.fase.canvas-fane.aktiv', { timeout: 10000 });
  await page.waitForFunction(() => /blaa\s*2:3/.test(document.querySelector('.canvas-midte h2')?.textContent || ''), null, { timeout: 10000 });
  await page.locator('.fase', { hasText: 'Shop' }).click();
  await page.waitForSelector('.canvas-fil .kant-status-approved', { timeout: 20000 });

  // Et nyt navn paa vaerket: kanterne foelger med og er stadig godkendt.
  {
    const omdoebt = async (fra, til) => {
      await page.evaluate(([id, title]) => window.artTriage.invoke('work:omdoeb', { imageId: id, title }), [blaaId, til]);
      const fil = join(kantDir, '..', til, `${til} 1x1 expanded.png`);
      const slut = Date.now() + 20000;
      while ((!existsSync(fil) || existsSync(join(kantDir, '..', fra))) && Date.now() < slut) await page.waitForTimeout(200);
      if (!existsSync(fil)) throw new Error(`Kanterne fulgte ikke med til ${til}`);
      if (existsSync(join(kantDir, '..', fra))) throw new Error(`Mappen ${fra} ligger der stadig`);
      const liste = (await page.evaluate(() => window.artTriage.invoke('kanter:oversigt'))).liste.filter((x) => x.titel === til);
      const st = Object.fromEntries(liste.map((x) => [x.format, x.status]));
      if (st['1:1'] !== 'approved' || st['2:3'] !== 'ready') throw new Error(`Status efter nyt navn: ${JSON.stringify(st)}`);
    };
    await omdoebt('blaa', 'Himmel');
    await page.locator('.fase.canvas-fane').click();
    await page.locator('.kant-filtre button', { hasText: 'Approved' }).click();
    await page.waitForSelector('.kant-raekker .kant-raekke:has-text("Himmel"):has-text("1:1")', { timeout: 15000 });
    await page.screenshot({ path: join(projectRoot, 'smoke-kanter-nytnavn.png') });
    await omdoebt('Himmel', 'blaa');
    await page.locator('.fase', { hasText: 'Shop' }).click();
    await page.waitForSelector('.canvas-fil .kant-status-approved', { timeout: 20000 });
  }

  // Et grafisk vaerk: Not needed, ikke talt med, og eksporten er uden kant.
  await page.evaluate((id) => window.artTriage.invoke('work:save', { imageId: id, patch: { category: 'Graphic Design' } }), blaaId);
  await page.waitForFunction(() => document.querySelectorAll('.canvas-fil .kant-status-notNeeded').length === 2, null, { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.kant-advarsel'), null, { timeout: 10000 });
  const linje11 = page.locator('.canvas-fil-linje', { hasText: '1:1' });
  await linje11.locator('select').selectOption('50x50');
  await linje11.locator('button', { hasText: 'Export canvas file' }).click();
  await linje11.locator('.shop-fremdrift').waitFor({ timeout: 30000 });
  const udenKant = join(pf, 'blaa 1x1 50x50cm canvas.jpg');
  if (!existsSync(udenKant)) throw new Error('Det grafiske vaerk blev ikke eksporteret');
  const um = await sharp(udenKant).metadata();
  if (um.width !== um.height) throw new Error(`Eksporten uden kant er ${um.width} x ${um.height}`);
  if (!existsSync(canvasMaster)) throw new Error('Canvas-masteren blev roert, da vaerket blev grafisk');
  // Ikke laengere et fotografi: intet til Firefly (job.json er vaek), men
  // intet er slettet, for beskaeringerne er ikke kasseret.
  {
    const slut = Date.now() + 15000;
    while (existsSync(join(kantDir, 'job.json')) && Date.now() < slut) await page.waitForTimeout(250);
    if (existsSync(join(kantDir, 'job.json'))) throw new Error('job.json ligger der stadig for et grafisk vaerk');
    if (!existsSync(join(kantDir, 'blaa 2x3 input.jpg'))) throw new Error('2:3-input blev slettet for et grafisk vaerk');
    if (existsSync(join(kantDir, 'rejected'))) throw new Error('Der er stadig en rejected-mappe');
  }
  await page.locator('.canvas-fil').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(projectRoot, 'smoke-kanter-grafisk.png') });
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForSelector('.print-liste', { timeout: 10000 });

  // Gemmer Gigapixel en stoerre fil oven i -giga-filen, laver appen selv
  // printfilen, naar filen har ligget stille et ojeblik.
  rmSync(printfil);
  const giga = join(edits, 'blaa 1-1-giga.png');
  const gm = await sharp(giga).metadata();
  await sharp(giga).resize(gm.width * 2, gm.height * 2).png().toFile(`${giga}.tmp`);
  renameSync(`${giga}.tmp`, giga);
  // Lige gemt: beskaeringens linje har ringen, til printfilen er lavet.
  await skanIgen();
  const ring = page.locator('.print-linje:not(.kant-giga-linje) .arbejder');
  await ring.first().waitFor({ timeout: 20000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-print-ring.png') });
  if (existsSync(printfil)) throw new Error('Printfilen fandtes allerede, mens ringen stod der');
  const slut = Date.now() + 30_000;
  while (!existsSync(printfil) && Date.now() < slut) await page.waitForTimeout(250);
  if (!existsSync(printfil)) throw new Error('Printfilen blev ikke lavet automatisk');
  const am = await sharp(printfil).metadata();
  if (am.width !== gm.width * 2) throw new Error(`Den automatiske printfil er ${am.width} px bred`);
  await page.waitForFunction(() => !document.querySelector('.print-linje .arbejder'), null, { timeout: 15000 });

  // Maalt bagud: en forstoerrelse der er stoerre end maalet (her sat i
  // kataloget, saa filen kan vaere lille) staar oeverst i Print med Next,
  // ogsaa naar vaerket er i shoppen.
  {
    const { DatabaseSync } = await import('node:sqlite');
    const db2 = new DatabaseSync(join(lib, '.art-triage', 'katalog.sqlite'));
    const f = db2.prepare('SELECT id, mtime FROM files WHERE rel_path=?').get('Approved/blaa/Edits/blaa 1-1-giga.png');
    if (!f) throw new Error('-giga-filen er ikke i kataloget');
    db2.prepare('INSERT INTO pixelmaal(file_id, mtime, bredde, hoejde) VALUES(?,?,?,?) ON CONFLICT(file_id) DO UPDATE SET mtime=excluded.mtime, bredde=excluded.bredde, hoejde=excluded.hoejde')
      .run(f.id, f.mtime, 40000, 40000);
    db2.close();
  }
  await page.locator('.fase', { hasText: 'Crop' }).click();
  await page.locator('.fase', { hasText: 'Print' }).click();
  await page.waitForSelector('.for-store-linje >> text=1 enlargement is larger than needed', { timeout: 20000 });
  await page.locator('.for-store-linje button', { hasText: 'Next' }).click();
  await page.waitForSelector('.print-linje.valgt.aktiv:not(.kant-giga-linje) .badge.beskaering:has-text("1:1")', { timeout: 5000 });
  await page.waitForSelector('.print-linje.aktiv .for-stor, .inspector >> text=Too large', { timeout: 10000 }).catch(() => {});
  await page.screenshot({ path: join(projectRoot, 'smoke-for-store.png') });

  // En kasseret beskaering: kantfilerne gaar i papirkurven med den, og der
  // laves ingen rejected-mappe. De andre formater er uroerte.
  {
    const liste = (await page.evaluate(() => window.artTriage.invoke('kanter:oversigt'))).liste;
    const { versionId } = liste.find((x) => x.imageId === blaaId && x.format === '2:3');
    const filer = await page.evaluate((id) => window.artTriage.invoke('crop:kaede', { versionId: id }), versionId);
    if (!filer.some((f) => f.art === 'kant' && f.rel.endsWith('blaa 2x3 input.jpg'))) throw new Error('Dialogen viser ikke kantfilerne');
    await page.evaluate((id) => window.artTriage.invoke('crop:delete', { versionId: id, slaaFra: false }), versionId);
    const input = join(kantDir, 'blaa 2x3 input.jpg');
    const slut2 = Date.now() + 15000;
    while (existsSync(input) && Date.now() < slut2) await page.waitForTimeout(200);
    if (existsSync(input)) throw new Error('Kantfilen til den kasserede beskaering ligger der stadig');
    if (!existsSync(join(kantDir, 'blaa 1x1 expanded.png'))) throw new Error('1:1 mistede sine kanter');
    if (existsSync(join(kantDir, 'rejected'))) throw new Error('Der er en rejected-mappe');
  }

  console.log('SMOKE OK: beskaering gemmer en ny fil i Master');
  succes = true;
} catch (err) {
  console.error(`SMOKE FEJL: ${err?.message || err}`);
  if (err?.stack) console.error(String(err.stack).split('\n').filter((l) => l.includes('smoke-crop.mjs')).join('\n'));
  kode = await fejlKode(proc);
  await diagnose().catch((e) => console.error(`[diagnose] ${e.message}`));
  const win = app.windows()[0];
  if (win) await win.screenshot({ path: join(projectRoot, 'smoke-crop-fejl.png') }).catch(() => {});
} finally {
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 10000))]);
  rmSync(lib, { recursive: true, force: true });
  rmSync(kanterMappe, { recursive: true, force: true });
  process.exit(succes ? 0 : kode);
}
