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

  // Maal og vaegt.
  for (const [navn, v] of [['Height in cm', '30'], ['Width in cm', '8'], ['Depth in cm', '4,5']]) await page.getByLabel(navn).fill(v);
  await page.getByLabel('Weight (g)').fill('250');
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => /H 30 × W 8 × D 4\.5 cm/.test(document.querySelector('.skulptur-maal')?.textContent || ''), null, { timeout: 10000 });
  await page.waitForFunction(() => {
    const li = [...document.querySelectorAll('.tjekliste li')];
    const ok = (t) => li.some((x) => x.textContent === t && !x.classList.contains('mangler'));
    return ok('Video') && ok('Dimensions') && ok('Weight') && !li.some((x) => /Crops/.test(x.textContent));
  }, null, { timeout: 10000 });
  if (process.env.SKAERM) {
    await page.evaluate(() => document.querySelector('.skulptur-drej video').play());
    await page.screenshot({ path: join(process.env.SKAERM, 'product.png') });
  }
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
