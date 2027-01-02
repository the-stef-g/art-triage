// Smoke-test af skulpturer i den rigtige app: en gennemsigtig png og en
// video med samme navn godkendes, bliver master og gaar direkte til
// Product, hvor skulpturen drejer, og maal og vaegt kan gemmes.
// Koeres i CI under Xvfb: `xvfb-run npm run smoke:skulptur`.
// Billedet og videoen er opdigtede (en klods).
import { _electron as electron } from 'playwright-core';
import { fejlKode } from './smoke-glib.mjs';
import { mkdtempSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const her = dirname(fileURLToPath(import.meta.url));
setTimeout(() => {
  console.error('SMOKE FEJL: haard timeout efter 3 minutter');
  process.exit(1);
}, 180000);

const sharp = (await import('sharp')).default;
const lib = mkdtempSync(join(tmpdir(), 'art-triage-smoke-skulptur-'));
mkdirSync(join(lib, 'Import'));
const klods = await sharp({ create: { width: 480, height: 400, channels: 3, background: '#c86e32' } }).png().toBuffer();
await sharp({ create: { width: 960, height: 640, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: klods, left: 240, top: 120 }]).png().toFile(join(lib, 'Import', 'Klods.png'));
copyFileSync(join(her, 'filer', 'skulptur-proeve.mp4'), join(lib, 'Import', 'Klods.mp4'));

const app = await electron.launch({
  executablePath: process.env.ELECTRON_PATH || undefined,
  args: ['.', ...(process.env.SKAERM ? ['--force-device-scale-factor=2'] : [])],
  cwd: join(her, '..'),
  timeout: 60000,
  env: { ...process.env, ART_TRIAGE_OPEN: lib, ART_TRIAGE_DISABLE_AI: '1', ELECTRON_DISABLE_SANDBOX: '1' },
});
const proc = app.process();
proc.stdout?.on('data', (d) => process.stdout.write(`[app] ${d}`));
proc.stderr?.on('data', (d) => process.stderr.write(`[app] ${d}`));

// Farven midt paa og i hjoernet af skulpturens canvas: [r, g, b, a].
const punkter = (page) => page.evaluate(() => new Promise((ok) => {
  const c = document.querySelector('.skulptur-drej canvas');
  const v = document.querySelector('.skulptur-drej video');
  const k = document.createElement('canvas');
  k.width = c.width; k.height = c.height;
  // Canvasset kan kun laeses i samme billede, som det er tegnet i.
  const laes = () => {
    const x = k.getContext('2d');
    x.drawImage(c, 0, 0);
    ok({
      midt: [...x.getImageData(k.width / 2, k.height / 2, 1, 1).data],
      hjoerne: [...x.getImageData(3, 3, 1, 1).data],
      maal: [c.width, c.height],
    });
  };
  v.addEventListener('seeked', laes, { once: true });
  v.pause();
  v.currentTime = 0.1;
}));

let succes = false;
let kode = 1;
try {
  const page = await app.firstWindow({ timeout: 60000 });
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => console.error(`[side] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.error(`[side] console: ${m.text()}`); });
  await page.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 60000 });
  // Claude-noeglen findes paa skrift, men ingen kald forlader testen.
  await app.evaluate(({ ipcMain }) => {
    const status = ipcMain._invokeHandlers.get('kw:status');
    const hent = ipcMain._invokeHandlers.get('work:get');
    ipcMain.removeHandler('kw:status');
    ipcMain.handle('kw:status', async (...a) => ({
      ...await status(...a), harKey: true, mangler: globalThis.smokeLavet ? 0 : 3, manglerPris: 0.01,
    }));
    ipcMain.removeHandler('kw:lavManglende');
    ipcMain.handle('kw:lavManglende', async (...a) => {
      globalThis.smokeLavet = true;
      return { ...await status(...a), harKey: true, mangler: 0 };
    });
    // Shoppens faste tekster er aendret, siden de sidst blev sendt.
    const shop = ipcMain._invokeHandlers.get('shop:status');
    ipcMain.removeHandler('shop:status');
    ipcMain.handle('shop:status', async (...x) => ({ ...await shop(...x), teksterAendret: true }));
    ipcMain.removeHandler('work:writeTexts');
    ipcMain.handle('work:writeTexts', async (e, p) => {
      const work = await hent(e, { imageId: p.imageId });
      (globalThis.smokeNoter ||= []).push(work.notes);
      return { work, warnings: [] };
    });
  });
  await page.reload();
  await page.locator('.fase', { hasText: 'Sort' }).click({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 1, null, { timeout: 45000 });
  // Den er markeret af sig selv, og den store visning ligger over flisen.
  await page.waitForSelector('.tile.valgt, .forstoerret', { timeout: 10000 });
  await page.keyboard.press('a');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 0, null, { timeout: 10000 });
  if (!existsSync(join(lib, 'Approved/Klods/Original/Klods.mp4'))) throw new Error('Videoen fulgte ikke med ved Approve');

  await page.locator('.fase', { hasText: 'Edit' }).click();
  await page.locator('.inspector button', { hasText: 'Master' }).first().click();
  const valg = page.locator('.master-dialog .dialog-valg input');
  await page.waitForFunction(() => document.querySelector('.master-dialog .dialog-valg input')?.checked
    && /Klods\.mp4/.test(document.querySelector('.master-dialog').textContent), null, { timeout: 10000 });
  if (!(await valg.isChecked())) throw new Error('Appen foreslog ikke, at det er en skulptur');
  if (process.env.SKAERM) await page.screenshot({ path: join(process.env.SKAERM, 'master.png') });
  await page.locator('.master-dialog button.primaer').click();

  await page.waitForFunction(() => [...document.querySelectorAll('.fase')]
    .find((f) => /Product/.test(f.textContent))?.querySelector('.antal')?.textContent.trim() === '1', null, { timeout: 20000 });
  await page.locator('.fase', { hasText: 'Product' }).click();
  await page.waitForSelector('.skulptur-drej.vises', { timeout: 20000 });
  const p = await punkter(page);
  if (p.maal.join('x') !== '240x160') throw new Error(`Skulpturen er ${p.maal.join('x')} og ikke 240x160`);
  if (!(p.midt[3] > 250 && p.midt[0] > 160 && p.midt[2] < 90)) throw new Error(`Skulpturen er ikke tegnet rigtigt: ${p.midt}`);
  if (p.hjoerne[3] !== 0) throw new Error(`Baggrunden er ikke gennemsigtig: ${p.hjoerne}`);

  // Traek med musen drejer den.
  const tid = () => page.evaluate(() => document.querySelector('.skulptur-drej video').currentTime);
  const k = await page.locator('.skulptur-drej').boundingBox();
  const foer = await tid();
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(k.x + k.width / 2 - 60, k.y + k.height / 2, { steps: 6 });
  await page.waitForFunction((t) => Math.abs(document.querySelector('.skulptur-drej video').currentTime - t) > 0.1, foer, { timeout: 5000 });
  await page.mouse.up();

  // Maal og vaegt. Gemningen af maalene goeres langsom: vaegten, der skrives
  // imens, maa ikke forsvinde, naar den er faerdig.
  await app.evaluate(({ ipcMain }) => {
    const gem = ipcMain._invokeHandlers.get('work:save');
    ipcMain.removeHandler('work:save');
    ipcMain.handle('work:save', async (e, p) => {
      const w = await gem(e, p);
      if (p.patch.dimensions && !globalThis.smokeLangsom) {
        globalThis.smokeLangsom = true;
        await new Promise((r) => { setTimeout(r, 400); });
      }
      return w;
    });
  });
  for (const [navn, v] of [['Height in cm', '30'], ['Width in cm', '8'], ['Depth in cm', '4,5']]) await page.getByLabel(navn).fill(v);
  await page.getByLabel('Weight (g)').fill('250');
  await page.waitForTimeout(700);
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => /H 30 × W 8 × D 4,5 cm/.test(document.querySelector('.skulptur-maal')?.textContent || ''), null, { timeout: 10000 });
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.tjekliste li')];
    const ok = (t) => li.some((x) => x.textContent === t && !x.classList.contains('mangler'));
    return ok('Video') && ok('Dimensions') && ok('Weight') && !li.some((x) => /Crops/.test(x.textContent));
  }, null, { timeout: 10000 });
  if (process.env.SKAERM) {
    await page.evaluate(() => document.querySelector('.skulptur-drej video').play());
    await page.screenshot({ path: join(process.env.SKAERM, 'product.png') });
  }
  // Efter gemning staar der stadig komma, ogsaa naar der blev skrevet punktum.
  await page.getByLabel('Width in cm').fill('8.5');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => document.querySelector('[aria-label="Width in cm"]')?.value === '8,5'
    && document.querySelector('[aria-label="Depth in cm"]')?.value === '4,5', null, { timeout: 10000 });

  // Write texts virker ved foerste klik, og Claude faar de nye noter. Musen
  // trykkes ned og slippes det samme sted, som et rigtigt klik: gemningen
  // sker imellem, og knappen maa ikke flytte sig. Claude er en attrap.
  const knap = page.locator('.vaerk-kolonne button', { hasText: 'Write texts' });
  if (await page.getByText('Write your notes first.').count() !== 1) throw new Error('Linjen om noter mangler');
  await page.getByLabel('Your notes (sent to Claude)').fill('En opdigtet note');
  await knap.scrollIntoViewIfNeeded();
  const b = await knap.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => !/Write your notes first\./.test(document.body.textContent), null, { timeout: 10000 });
  await page.mouse.up();
  const noter = await app.evaluate(async () => {
    for (let i = 0; i < 50 && !globalThis.smokeNoter; i += 1) await new Promise((r) => { setTimeout(r, 100); });
    return globalThis.smokeNoter;
  });
  if (noter?.join('|') !== 'En opdigtet note') throw new Error(`Write texts ved foerste klik gav ${JSON.stringify(noter)}`);

  // Vinduet som paa en almindelig baerbar.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 830));
  await page.waitForFunction(() => window.innerWidth <= 1440, null, { timeout: 5000 });

  // For lidt kontrast mellem klodsen og farven bag den: appen siger det, og
  // knappen retter farven.
  const farvefelt = page.getByPlaceholder('Series colour');
  await farvefelt.fill('#b06030');
  await page.keyboard.press('Tab');
  const ret = page.locator('.farve-kontrast button');
  await ret.waitFor({ timeout: 10000 });
  if (process.env.SKAERM) {
    await page.screenshot({ path: join(process.env.SKAERM, 'kontrast.png') });
  }
  await ret.click();
  await page.waitForFunction(() => !document.querySelector('.farve-kontrast')
    && document.querySelector('[placeholder="Series colour"]').value !== '#b06030', null, { timeout: 10000 });
  // Fix all colours: den gamle og den nye farve vises foerst, og intet
  // aendres, foer der er trykket ja.
  await farvefelt.fill('#8b7355');
  await page.keyboard.press('Tab');
  await ret.waitFor({ timeout: 10000 });
  const advarsel = await page.locator('.farve-kontrast').innerText();
  if (!/the sculpture: \d,\d:1 .* and the text: 3,9:1/.test(advarsel)) throw new Error(`Advarslen siger: ${advarsel}`);
  const alle = page.locator('.sidebar button', { hasText: 'Fix all colours (1)' });
  await alle.click({ timeout: 10000 });
  await page.locator('.farve-liste li', { hasText: '#8b7355' }).waitFor({ timeout: 5000 });
  if (process.env.SKAERM) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(process.env.SKAERM, 'fix-alle.png') });
  }
  await page.locator('.farve-dialog button', { hasText: 'Cancel' }).click();
  if (await farvefelt.inputValue() !== '#8b7355') throw new Error('Cancel aendrede farven');
  await alle.click();
  await page.locator('.farve-dialog button.primaer').click();
  await alle.waitFor({ state: 'detached', timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.farve-kontrast')
    && document.querySelector('[placeholder="Series colour"]').value !== '#8b7355', null, { timeout: 10000 });
  // Tabte soegeord: antal, pris og én knap.
  const mangler = page.locator('.mangler-ord');
  if (!/3 pictures .*\$0\.01/s.test(await mangler.innerText())) throw new Error('Missing keywords mangler antal eller pris');
  await mangler.locator('button').click();
  await mangler.waitFor({ state: 'detached', timeout: 5000 });
  // Tjeklisten staar i to kolonner, og Show in Finder paa shopknappernes linje.
  const opstilling = await page.evaluate(() => {
    const top = (e) => Math.round(e.getBoundingClientRect().top);
    return {
      linjer: new Set([...document.querySelectorAll('.tjekliste li')].map(top)).size,
      punkter: document.querySelectorAll('.tjekliste li').length,
      knapper: [...document.querySelectorAll('.shop-knapper button')].map((k) => [k.textContent, top(k)]),
      // De tre knapper i Shop skal ogsaa kunne vaere der: de samme knapper
      // med de laengste tekster, maalt og fjernet igen.
      iShop: (() => {
        const raekke = document.querySelector('.shop-knapper');
        const proeve = raekke.cloneNode(false);
        for (const t of ['Update shop', 'Remove from shop', 'Show in Finder']) proeve.append(Object.assign(document.createElement('button'), { textContent: t }));
        raekke.after(proeve);
        const toppe = new Set([...proeve.children].map(top)).size;
        const sidste = proeve.lastChild.getBoundingClientRect();
        const luft = Math.round(proeve.getBoundingClientRect().right - sidste.right);
        proeve.remove();
        return { toppe, luft };
      })(),
    };
  });
  console.log(`opstilling: ${JSON.stringify(opstilling.iShop)}`);
  if (opstilling.iShop.toppe !== 1) throw new Error('De tre knapper i Shop kan ikke vaere paa én linje');
  if (opstilling.linjer !== Math.ceil(opstilling.punkter / 2) || opstilling.knapper.length < 2
    || opstilling.knapper.some((k) => k[1] !== opstilling.knapper[0][1])) throw new Error(`Opstillingen passer ikke: ${JSON.stringify(opstilling)}`);

  // Update shop texts har fasens farve, naar der er noget at sende.
  await page.locator('button.primaer', { hasText: 'Update shop texts' }).waitFor({ timeout: 5000 });

  // Uden pris siger appen det tydeligt, ved feltet og ved Send to shop.
  const pris = await page.locator('.pris-mangler').allInnerTexts();
  if (pris.length !== 2 || !pris.every((t) => /No price/.test(t))) throw new Error(`Den manglende pris vises ikke: ${JSON.stringify(pris)}`);
  // Crop og Print er tomme for den.
  for (const navn of ['Crop', 'Print']) {
    const n = await page.locator('.fase', { hasText: navn }).locator('.antal').innerText().catch(() => '0');
    if (n.trim() && n.trim() !== '0') throw new Error(`${navn} taeller ${n} for en skulptur`);
  }
  succes = true;
  console.log('SMOKE OK: skulptur');
} catch (err) {
  console.error(`SMOKE FEJL: ${err.stack || err}`);
  try { await (await app.firstWindow()).screenshot({ path: 'smoke-skulptur-fejl.png', timeout: 5000 }); } catch { /* appen er vaek */ }
  kode = await fejlKode(proc);
} finally {
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
}
process.exit(succes ? 0 : kode);
