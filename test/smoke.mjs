// Smoke test: starter den byggede app i Electron (kraever `npm run build`
// foerst), aabner et testbibliotek og gennemgaar kerneflowet i UI'et.
// Koeres i CI under Xvfb: `xvfb-run npm run smoke`.
import { _electron as electron } from 'playwright-core';
import { fejlKode } from './smoke-glib.mjs';
import { writeSync } from 'node:fs';
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Haard deadline: uanset hvad der haenger, doer processen her.
setTimeout(() => {
  console.error('SMOKE FEJL: haard timeout efter 5 minutter');
  process.exit(1);
}, 300000);

async function lavTestbilleder(dir) {
  const sharp = (await import('sharp')).default;
  const farver = [
    { navn: 'gul.png', rgb: { r: 240, g: 200, b: 40 } },
    { navn: 'blaa.png', rgb: { r: 40, g: 90, b: 220 } },
    { navn: 'roed.png', rgb: { r: 210, g: 50, b: 40 } },
  ];
  mkdirSync(join(dir, 'undermappe'), { recursive: true });
  for (const { navn, rgb } of farver) {
    await sharp({ create: { width: 96, height: 64, channels: 3, background: rgb } })
      .png()
      .toFile(join(dir, navn));
  }
  await sharp({ create: { width: 64, height: 96, channels: 3, background: { r: 80, g: 160, b: 80 } } })
    .png()
    .toFile(join(dir, 'undermappe', 'zgroen.png'));
}

const lib = mkdtempSync(join(tmpdir(), 'art-triage-smoke-'));
await lavTestbilleder(lib);

const app = await electron.launch({
  // ELECTRON_PATH: en anden Electron-binaer, fx en udpakket fra electron-builder.
  executablePath: process.env.ELECTRON_PATH || undefined,
  args: ['.'],
  cwd: projectRoot,
  timeout: 60000,
  env: {
    ...process.env,
    ART_TRIAGE_OPEN: lib,
    ART_TRIAGE_DISABLE_AI: '1',
    ELECTRON_DISABLE_SANDBOX: '1',
  },
});

// Vis appens egen output i CI-loggen, saa fejl kan diagnosticeres.
const proc = app.process();
proc.stdout?.on('data', (d) => process.stdout.write(`[app] ${d}`));
proc.stderr?.on('data', (d) => process.stderr.write(`[app] ${d}`));
// Synkront, saa linjen kommer med, selv om testen slutter lige efter.
proc.on('exit', (code, signal) => writeSync(2, `[app] exited: code=${code} signal=${signal}\n`));

let succes = false;
let kode = 1;
try {
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('crash', () => console.error('[side] the renderer crashed'));
  page.on('close', () => console.error('[side] the window closed'));
  page.on('pageerror', (e) => console.error(`[side] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.error(`[side] console: ${m.text()}`); });
  await page.waitForLoadState('domcontentloaded');

  // Hovedvinduet oprettes med show: false og vises foerst paa ready-to-show.
  // Playwright faar fat i vinduet inden da, og et skjult Chromium-vindue
  // lader vaere med at lave layout: elementerne staar i DOM'en, men uden
  // stoerrelse. Uden den her ventetid bliver alt nedenfor et lotteri, hvor
  // testen falder paa "fandt elementet, men det blev aldrig synligt".
  await page.waitForFunction(
    () => document.visibilityState === 'visible',
    null,
    { timeout: 60000 }
  );

  // Fasen huskes fra sidste koersel, saa testen starter selv i fase 1.
  await page.locator('.fase', { hasText: 'Sort' }).click({ timeout: 60000 });

  // Grid med 4 billeder (3 i roden + 1 i undermappe, traeet viser alle).
  // Der maales paa selve kassen i stedet for Playwrights synlighedstjek,
  // saa ventetiden slutter praecis naar fliserne er lagt ud.
  await page.waitForFunction(
    () => {
      const foerste = document.querySelector('.tile');
      if (!foerste) return false;
      const kasse = foerste.getBoundingClientRect();
      return kasse.width > 0 && kasse.height > 0;
    },
    null,
    { timeout: 45000 }
  );
  const tiles = await page.locator('.tile').count();
  if (tiles !== 4) throw new Error(`ventede 4 billeder i grid, fik ${tiles}`);

  // Filmstrimlen nederst viser mappens billeder i skudraekkefoelge: de tre
  // i roden, ikke den i undermappen. Det foerste billede er markeret af sig
  // selv.
  await page.waitForFunction(
    () => document.querySelectorAll('.filmstrip .film-billede').length === 3
      && document.querySelectorAll('.filmstrip .film-billede.aktiv').length === 1,
    null,
    { timeout: 10000 }
  );
  // I Sort er den store visning standard, og filmstrimlen bliver staaende
  // under den.
  await page.waitForSelector('.forstoerret', { timeout: 10000 });
  const stripSynlig = await page.evaluate(() => {
    const stor = document.querySelector('.forstoerret').getBoundingClientRect();
    const strip = document.querySelector('.filmstrip')?.getBoundingClientRect();
    return Boolean(strip) && strip.height > 0 && strip.top >= stor.bottom - 1;
  });
  if (!stripSynlig) throw new Error('Filmstrimlen forsvandt bag den store visning');
  await page.keyboard.press(' ');
  await page.waitForSelector('.forstoerret', { state: 'detached', timeout: 10000 });

  // Vaelg foerste billede og godkend med A. Genvejene foelger de engelske
  // ord paa knapperne: A approve, C candidate, X discard, U unrated.
  // Et godkendt billede gaar videre til fase 2 og forlader fase 1, og det
  // naeste billede bliver markeret.
  await page.locator('.tile').first().click();
  await page.keyboard.press('a');
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 3
      && document.querySelectorAll('.tile.valgt').length === 1,
    null,
    { timeout: 10000 }
  );
  const editTal = await page.locator('.fase', { hasText: 'Edit' }).locator('.antal').innerText();
  if (editTal.trim() !== '1') throw new Error(`Fase 2 taeller ${editTal} og ikke 1`);

  // Kandidat med C: eget badge og egen markering paa flisen.
  await page.locator('.tile').first().click();
  await page.keyboard.press('c');
  await page.waitForSelector('.badge.kandidat', { timeout: 10000 });
  // Bedoemmelserne er et trafiklys, saa kandidat er et spoergsmaalstegn
  // og ikke et K fra det danske "kandidat".
  const kandidatTegn = await page.locator('.badge.kandidat').first().innerText();
  if (kandidatTegn.trim() !== '?') {
    throw new Error(`Kandidat-badgen viser "${kandidatTegn}" og ikke "?"`);
  }
  await page.waitForFunction(
    () => document.querySelectorAll('.tile.kandidat').length === 1,
    null,
    { timeout: 10000 }
  );
  // Mappetallene staar i trafiklysets farver. Paa dette tidspunkt er ét
  // billede godkendt og ét kandidat, saa begge tal skal staa der, og
  // resten skal vaere ubedoemt.
  const mappetal = await page.evaluate(() => {
    const rod = document.querySelector('.mappe');
    const tag = (k) => rod.querySelector(k)?.textContent?.trim() ?? null;
    return {
      godkendt: tag('.tal-godkendt'),
      kandidat: tag('.tal-kandidat'),
      ubedomt: tag('.tal-ubedomt'),
      kasseret: tag('.tal-kasseret'),
    };
  });
  if (mappetal.godkendt !== '1' || mappetal.kandidat !== '1' || mappetal.ubedomt !== '2') {
    throw new Error(`Mappetallene passer ikke: ${JSON.stringify(mappetal)}`);
  }
  if (mappetal.kasseret !== null) {
    throw new Error('Et nul blev vist i mappetallene i stedet for at blive udeladt');
  }

  // Kandidatlisten er Candidates-chippen i vaerktoejslinjen. Den stod
  // ogsaa som sin egen sektion i sidepanelet, men to veje til den samme
  // visning er én for meget.
  await page.locator('.chip', { hasText: 'Candidates' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 1,
    null,
    { timeout: 10000 }
  );
  await page.locator('.chip', { hasText: 'Candidates' }).click();

  // Sidepanelet er navigation: et klik et nyt sted skal foere derhen, uden
  // at man foerst skal klikke sig ud af den forrige visning.
  await page.locator('.mappe', { hasText: 'All images' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 3,
    null,
    { timeout: 10000 }
  );

  // Tilbage til foerste billede, saa resten af flowet staar som foer.
  await page.locator('.tile').first().click();

  // Tabulator maa ikke flytte fokus rundt mellem knapperne: arbejdet
  // foregaar med mus og bogstavgenveje, og et vandrende fokus gjorde det
  // uklart hvad en tast rammer.
  // Der sammenlignes paa selve elementet, ikke paa dets klasse: de fleste
  // knapper i appen har ingen klasse, saa to forskellige knapper ligner
  // hinanden fuldstaendig paa tekst, og tjekket ville bestaa af sig selv.
  await page.evaluate(() => { window.__foerFokus = document.activeElement; });
  await page.keyboard.press('Tab');
  const flyttet = await page.evaluate(() => {
    const nu = document.activeElement;
    return nu === window.__foerFokus ? null : `${nu?.tagName}:${nu?.textContent?.slice(0, 30)}`;
  });
  if (flyttet) throw new Error(`Tabulator flyttede fokus til ${flyttet}`);

  await page.locator('.tile').nth(2).click();

  // Forstoerrelsen skal blive inden for midterfeltet, saa sidepanel og
  // inspektoer bliver staaende. Var den bundet til vinduet igen, ville
  // den daekke begge kolonner.
  await page.keyboard.press(' ');
  await page.waitForSelector('.forstoerret', { timeout: 10000 });
  const daekker = await page.evaluate(() => {
    const stor = document.querySelector('.forstoerret').getBoundingClientRect();
    const side = document.querySelector('.sidebar').getBoundingClientRect();
    return stor.left < side.right - 1 || stor.right > window.innerWidth + 1;
  });
  if (daekker) throw new Error('Forstoerrelsen daekker sidepanelet');
  await page.keyboard.press(' ');
  await page.waitForSelector('.forstoerret', { state: 'detached', timeout: 10000 });

  // Bundlinjens venstre side er ryddet: ingen skyder, intet biblioteksnavn
  // og ingen tal. Versionsnummeret staar efter navnet i topbjaelken, og
  // knapperne Scan again, Clean up og Switch library er flyttet til
  // Edit-menuen; New folder er vaek.
  if (await page.locator('.kolonnevalg, .statusbar .bibliotek').count()) {
    throw new Error('Bundlinjen viser stadig skyderen eller biblioteksnavnet');
  }
  const version = await page.locator('.toolbar .titel .app-version').innerText();
  if (!/^\d+\.\d+\.\d+$/.test(version.trim())) throw new Error(`Versionsnummeret i topbjaelken er «${version}»`);
  for (const navn of ['New folder', 'Scan again', 'Clean up', 'Switch library']) {
    if (await page.locator('.toolbar button', { hasText: navn }).count()) throw new Error(`${navn} staar stadig i vaerktoejslinjen`);
  }
  // Sorteringen staar ved soegefeltet.
  if (!(await page.locator('.soegefelt select').count())) throw new Error('Sorteringen staar ikke ved soegefeltet');


  // Piletast-navigation gaar i ring. Der er tre billeder, saa tre tryk
  // paa hoejre pil fra det foerste skal lande paa det foerste igen.
  await page.locator('.tile').first().click();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
  const iRing = await page.evaluate(() => {
    const fliser = [...document.querySelectorAll('.tile')];
    return fliser.findIndex((t) => t.classList.contains('valgt')) === 0;
  });
  if (!iRing) throw new Error('Piletasterne gik ikke i ring til det foerste billede');

  // Skift+pil udvider markeringen, og det aktive billede foelger med ud
  // til den ende man udvider mod.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForFunction(
    () => document.querySelectorAll('.tile.valgt').length === 3
      && document.querySelectorAll('.tile.aktiv').length === 1,
    null,
    { timeout: 10000 }
  );
  const aktivEfterUdvidelse = await page.evaluate(() => {
    const fliser = [...document.querySelectorAll('.tile')];
    return fliser.findIndex((t) => t.classList.contains('aktiv'));
  });
  if (aktivEfterUdvidelse !== 2) {
    throw new Error(`Det aktive billede fulgte ikke med udvidelsen (stod paa ${aktivEfterUdvidelse})`);
  }

  // Pil uden Skift maa ikke forlade multi-select. Den flytter det aktive
  // billede rundt inde i markeringen og gaar i ring dér.
  await page.keyboard.press('ArrowRight');
  const efterPil = await page.evaluate(() => {
    const fliser = [...document.querySelectorAll('.tile')];
    return {
      valgte: fliser.filter((t) => t.classList.contains('valgt')).length,
      aktiv: fliser.findIndex((t) => t.classList.contains('aktiv')),
    };
  });
  if (efterPil.valgte !== 3) {
    throw new Error(`Hoejre pil forlod multi-select (${efterPil.valgte} markerede tilbage)`);
  }
  if (efterPil.aktiv !== 0) {
    throw new Error(`Det aktive billede gik ikke i ring inde i markeringen (stod paa ${efterPil.aktiv})`);
  }

  // Videre til det andet billede, som ikke er bedoemt endnu.
  await page.keyboard.press('ArrowRight');

  // Bedoemmelse rammer kun det aktive billede, ikke hele markeringen.
  // Ellers kunne et enkelt tastetryk aendre tyve billeder man ikke havde
  // set paa, og en markering kunne ikke gennemgaas billede for billede.
  const kandidaterFoer = await page.locator('.tile.kandidat').count();
  await page.keyboard.press('c');
  await page.waitForFunction(
    (foer) => document.querySelectorAll('.tile.kandidat').length === foer + 1,
    kandidaterFoer,
    { timeout: 10000 }
  );
  const stadigValgt = await page.locator('.tile.valgt').count();
  if (stadigValgt !== 3) {
    throw new Error(`Bedoemmelsen aendrede markeringen (${stadigValgt} tilbage)`);
  }
  // Ryd igen, saa resten af flowet staar som foer.
  await page.keyboard.press('u');
  await page.waitForFunction(
    (foer) => document.querySelectorAll('.tile.kandidat').length === foer,
    kandidaterFoer,
    { timeout: 10000 }
  );

  // Escape forlader multi-select og beholder det aktive billede.
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => document.querySelectorAll('.tile.valgt').length === 1,
    null,
    { timeout: 10000 }
  );
  const beholdtAktiv = await page.evaluate(() => {
    const fliser = [...document.querySelectorAll('.tile')];
    return fliser.findIndex((t) => t.classList.contains('aktiv'));
  });
  if (beholdtAktiv !== 1) {
    throw new Error(`Escape beholdt ikke det aktive billede (stod paa ${beholdtAktiv})`);
  }

  // Escape maa ikke rydde markeringen mens forstoerrelsen er aaben: saa
  // ville man miste den hver gang man lukkede et stort billede.
  await page.keyboard.press(' ');
  await page.waitForSelector('.forstoerret', { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.forstoerret', { state: 'detached', timeout: 10000 });
  const beholdt = await page.locator('.tile.valgt').count();
  if (beholdt !== 1) throw new Error(`Escape ryddede markeringen sammen med forstoerrelsen (${beholdt})`);

  // Sort: smal mappekolonne, ingen hoejre kolonne, og bedoemmelsen,
  // filen og titlen i bjaelken under fanerne.
  {
    const maal = await page.evaluate(() => ({
      side: document.querySelector('.hoved.sort > .sidebar')?.getBoundingClientRect().width ?? 0,
      midte: document.querySelector('.hoved.sort > .midte')?.getBoundingClientRect().width ?? 0,
      insp: document.querySelectorAll('.inspector').length,
    }));
    if (maal.side < 180 || maal.side > 230) throw new Error(`Mappekolonnen i Sort er ${maal.side}px bred`);
    if (maal.insp) throw new Error('Sort viser stadig inspektoeren');
    if (maal.midte < 900) throw new Error(`Billedfeltet i Sort er kun ${maal.midte}px bredt`);
    const knapper = (await page.locator('.sort-bjaelke .sort-knapper .handlingsnavn').allInnerTexts()).map((t) => t.trim());
    for (const n of ['Candidate', 'Clear']) if (!knapper.includes(n)) throw new Error(`Sort-bjaelken mangler ${n}: ${knapper.join(', ')}`);
    if (!knapper.includes('Approve') && !knapper.includes('Approved')) throw new Error(`Sort-bjaelken mangler Approve: ${knapper.join(', ')}`);
    if (!(await page.locator('.sort-bjaelke button', { hasText: 'Show in Finder' }).count())) throw new Error('Sort-bjaelken mangler Show in Finder');
    const navn = await page.locator('.tile.valgt .tile-navn').first().getAttribute('title');
    const filnavn = await page.locator('.sort-bjaelke .sort-filnavn').getAttribute('title');
    if (filnavn !== navn) throw new Error(`Sort-bjaelken viser ${filnavn}, ikke det aktive ${navn}`);
    if (!/Last edit/.test(await page.locator('.sort-bjaelke .sort-info').innerText())) throw new Error('Sort-bjaelken viser ikke Last edit');
    await page.waitForSelector('.sort-bjaelke .vaerk-navn input', { timeout: 10000 });
    // Candidates og Discarded staar sidst blandt knapperne, ikke i topbjaelken.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(projectRoot, 'smoke-sort-1280.png') });
    const chips = await page.evaluate(() => {
      const bj = document.querySelector('.sort-bjaelke');
      const alle = [...bj.querySelectorAll('.sort-knapper button')].map((b) => b.textContent.trim());
      return { sidst: alle.slice(-2).join(), top: document.querySelectorAll('.toolbar .chip').length, over: bj.scrollWidth - bj.clientWidth, h: bj.clientHeight, b: window.innerWidth, toolbar: document.querySelector('.toolbar').clientHeight };
    });
    if (chips.sidst !== 'Candidates,Discarded' || chips.top || chips.over > 1 || chips.h > 50) throw new Error(`Chips i Sort: ${JSON.stringify(chips)}`);
    await page.setViewportSize({ width: 1440, height: 893 });
  }

  // Knapperne i Sort-bjaelken goer det samme som tasterne. Knappen
  // siger hvad den goer, og naar billedet har bedoemmelsen, hvad det er.
  await page.locator('.sort-bjaelke .handling', { hasText: 'Candidate' }).click();
  await page.waitForSelector('.sort-bjaelke .handling.aktiv-kandidat', { timeout: 10000 });
  await page.waitForFunction(
    () => document.querySelectorAll('.tile.kandidat').length === 2,
    null,
    { timeout: 10000 }
  );
  await page.locator('.sort-bjaelke .handling', { hasText: 'Clear' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.tile.kandidat').length === 1,
    null,
    { timeout: 10000 }
  );

  // Kassér med X: skjules som standard, og det naeste foto skal
  // automatisk vaere markeret.
  await page.locator('.tile').first().click();
  await page.keyboard.press('x');
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 2
      && document.querySelectorAll('.tile.valgt').length === 1,
    null,
    { timeout: 10000 }
  );

  // Filter-chips i vaerktoejslinjen er visninger, ikke afkrydsninger:
  // der er én aktiv ad gangen.
  await page.locator('.chip', { hasText: 'Candidates' }).click();
  await page.locator('.chip', { hasText: 'Discarded' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.filtre .chip.aktiv').length === 1,
    null,
    { timeout: 10000 }
  );
  // Discarded skal vise de kasserede, ikke ingenting: visningen slaar
  // ogsaa synligheden til, som ellers er slukket som standard.
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 1,
    null,
    { timeout: 10000 }
  );
  await page.locator('.chip', { hasText: 'Discarded' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.filtre .chip.aktiv').length === 0,
    null,
    { timeout: 10000 }
  );

  // Mappefilter: klik paa undermappen i traeet.
  await page.locator('.mappe', { hasText: 'undermappe' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 1,
    null,
    { timeout: 10000 }
  );

  // Fase 2: det godkendte billede. Make master laver en kopi i Master, og
  // vaerket gaar videre til fase 3 og 5.
  await page.keyboard.press('Control+2');
  await page.waitForFunction(
    () => document.querySelector('.fase.aktiv')?.textContent.includes('Edit')
      && document.querySelectorAll('.tile').length === 1,
    null,
    { timeout: 10000 }
  );
  // Edit har ingen mappekolonne; vaerkerne findes i grid'et.
  if (await page.locator('.hoved.edit > .sidebar').isVisible()) throw new Error('Edit viser stadig mappekolonnen');
  await page.locator('.tile').first().click();
  // Forhaandsvisningen i Edit er lige saa hoej som den var i Sort.
  {
    await page.waitForFunction(() => document.querySelector('.inspector .stor-preview img')?.complete, null, { timeout: 10000 });
    const h = await page.evaluate(() => document.querySelector('.inspector .stor-preview').getBoundingClientRect().height);
    if (h < 158) throw new Error(`Forhaandsvisningen i Edit er ${h}px hoej`);
    if (await page.locator('.inspector .lille-preview').count()) throw new Error('Edit bruger stadig den lille forhaandsvisning');
  }
  // Filmstriben i Edit: samme billeder som grid'et, det aktive markeret.
  await page.waitForSelector('.edit-strip .film-billede.aktiv', { timeout: 10000 });
  if (await page.locator('.edit-strip .film-billede').count() !== await page.locator('.tile').count()) {
    throw new Error('Filmstriben i Edit har ikke de samme billeder som grid\'et');
  }
  // Originalen staar taendt.
  await page.waitForSelector('.rolle-valg button.aktiv-rolle:has-text("Original")', { timeout: 10000 });
  // Uden en anden fil i vaerket er Edit graa: et vaerk har altid én original.
  if (!(await page.locator('.rolle-valg button', { hasText: /^Edit$/ }).isDisabled())) {
    throw new Error('Edit kan vaelges paa originalen, selvom vaerket ingen anden fil har');
  }
  // En knap der er slaaet fra, ser slaaet fra ud (svag, uden haand).
  const editStil = await page.locator('.rolle-valg button', { hasText: /^Edit$/ })
    .evaluate((el) => ({ opacity: getComputedStyle(el).opacity, cursor: getComputedStyle(el).cursor }));
  if (editStil.opacity !== '0.5' || editStil.cursor !== 'default') {
    throw new Error(`En slaaet-fra knap ser ud som en aktiv: ${JSON.stringify(editStil)}`);
  }
  // Vaerkets navn kan rettes i Edit.
  await page.waitForSelector('.vaerk-navn input', { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-edit.png') });
  await page.locator('.rolle-valg button', { hasText: /^Master$/ }).click();
  // Master spoerger foerst, om titlen er i orden. Enter laver masteren.
  await page.waitForFunction(() => document.querySelector('.master-dialog input')?.value, null, { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-master.png') });
  const masterTitel = await page.locator('.master-dialog input:not([type="checkbox"])').inputValue();
  if (masterTitel !== 'blaa') throw new Error(`Master-dialogen viser titlen «${masterTitel}»`);
  await page.locator('.master-dialog input:not([type="checkbox"])').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 0, null, { timeout: 15000 });
  // Cmd+Z fortryder Master: masteren gaar i papirkurven, og vaerket er
  // tilbage i Edit. Saa laves masteren igen.
  // Menuen hedder nu Undo Master; den klikkes som i macOS' menulinje.
  await page.evaluate(() => document.activeElement?.blur());
  const undoNavn = await app.evaluate(async ({ Menu }) => {
    for (let i = 0; i < 50; i++) {
      const item = Menu.getApplicationMenu()?.items.find((m) => m.label === 'Edit')?.submenu.items
        .find((m) => m.label.startsWith('Undo'));
      if (item?.label === 'Undo Master') { item.click(); return item.label; }
      await new Promise((r) => setTimeout(r, 100));
    }
    return Menu.getApplicationMenu()?.items.find((m) => m.label === 'Edit')?.submenu.items.find((m) => m.label.startsWith('Undo'))?.label;
  });
  if (undoNavn !== 'Undo Master') throw new Error(`Edit-menuen viste ${undoNavn}, ikke Undo Master`);
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 1, null, { timeout: 15000 })
    .catch(() => { throw new Error('Cmd+Z fortrod ikke Master: vaerket kom ikke tilbage i Edit'); });
  await page.locator('.tile').first().click();
  await page.locator('.rolle-valg button', { hasText: /^Master$/ }).click();
  await page.waitForFunction(() => document.querySelector('.master-dialog input')?.value, null, { timeout: 10000 });
  await page.locator('.master-dialog button.primaer').click();
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 0, null, { timeout: 15000 });
  // Product kommer foerst, naar Crop og Print er faerdige: uden beskaeringer
  // er vaerket der ikke. Slaas alle fem formater fra, er det faerdigt.
  await page.locator('.fase', { hasText: 'Product' }).click();
  // Prisknappen staar i venstre kolonne i Product, med prislistens dato.
  await page.getByRole('button', { name: 'Update print prices in shop' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Check print variants' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Turn off retired sizes' }).waitFor({ timeout: 10000 });
  // Prislisten hentes efter knappen er tegnet, saa der ventes paa teksten.
  await page.getByText('Price list 3.2 (2026-12-13)').waitFor({ timeout: 10000 })
    .catch(() => { throw new Error('Prislisten 3.2 (2026-12-13) vises ikke'); });
  await page.waitForTimeout(500);
  if (await page.locator('.tile').count() !== 0) throw new Error('Vaerket stod i Product foer Crop og Print var faerdige');
  await page.evaluate(async () => {
    const { rows } = await window.artTriage.invoke('img:list', { fase: 3 });
    const imageId = rows[0].image_id;
    for (const format of ['1:1', '3:2', '2:1', '2:3', '1:2']) {
      await window.artTriage.invoke('work:saetFormatFra', { imageId, format, fra: true });
    }
  });
  await page.locator('.fase', { hasText: 'Crop' }).click();
  await page.locator('.fase', { hasText: 'Product' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.tile').length === 1
      && document.querySelector('.tile-navn')?.title.includes('/Masters/'),
    null,
    { timeout: 10000 }
  ).catch(async (err) => {
    const t = await page.locator('.tile-navn').evaluateAll((e) => e.map((x) => x.title));
    throw new Error(`Product viser ${JSON.stringify(t)}: ${err.message}`);
  });
  // Listen siger, hvor mange vaerker i shoppen der er aendret (her ingen).
  const aendrede = await page.evaluate(async () => (await window.artTriage.invoke('img:list', { fase: 6 })).aendrede);
  if (aendrede !== 0) throw new Error(`img:list gav aendrede=${aendrede}, ventede 0`);
  // Et keyword faar forslag fra de ord der allerede er brugt i biblioteket.
  await page.evaluate(async () => {
    const { rows } = await window.artTriage.invoke('img:list', { fase: 1 });
    await window.artTriage.invoke('kw:add', { fileId: rows[0].file_id, word: 'havblaa' });
  });
  await page.locator('.tile').first().click();
  await page.locator('.kw-felt input').fill('havb');
  await page.waitForSelector('.kw-forslag li:has-text("havblaa")', { timeout: 10000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-kw-forslag.png') });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.kw-chips .chip, .chip')].some((c) => c.textContent.includes('havblaa')),
    null,
    { timeout: 10000 }
  ).catch(() => { throw new Error('Forslaget blev ikke tilfoejet som keyword'); });
  // Fase 5 har serier og noegleord i sidepanelet. Uden API-noegle skal
  // noegleordspanelet sige hvor noeglen saettes, ikke bare vaere tomt.
  await page.waitForSelector('.kw-koe', { timeout: 10000 });
  const koeTekst = await page.locator('.kw-koe').innerText();
  if (!/API key/i.test(koeTekst)) {
    throw new Error(`Noegleordspanelet siger ikke hvor noeglen saettes: ${koeTekst}`);
  }
  // Product: formularen i midten, og shoppen med tjeklisten til hoejre.
  await page.locator('.tile').first().click();
  await page.waitForSelector('.produkt-hoejre .tjekliste', { timeout: 10000 });
  await page.waitForSelector('.produkt-hoejre button:has-text("Send to shop")', { timeout: 10000 });
  if (await page.locator('.hoved.produkt > .inspector:not(.produkt-hoejre) button:has-text("Send to shop")').count()) {
    throw new Error('Send to shop staar stadig i formularen');
  }
  await page.screenshot({ path: join(projectRoot, 'smoke-product.png') });
  // At sende publicerer produktet; det skal panelet sige.
  if (!(await page.locator('.produkt-hoejre .vaerk-note', { hasText: 'Sending publishes it in the shop' }).count())) {
    throw new Error('Shop-panelet siger ikke, at afsendelsen publicerer');
  }
  // En ny titel spoerger, om filerne skal omdoebes, og goer det.
  const titel = page.locator('label', { hasText: /^Title/ }).locator('input');
  await titel.fill('Roed 1');
  await page.locator('label', { hasText: /^Year/ }).locator('input').click();
  await page.waitForSelector('.omdoeb-dialog', { timeout: 5000 });
  await page.screenshot({ path: join(projectRoot, 'smoke-omdoeb.png') });
  // Enter trykker den blaa knap (Rename files).
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => document.querySelector('.tile-navn')?.title.startsWith('Approved/Roed 1/Masters/Roed 1'),
    null,
    { timeout: 15000 }
  );
  // Koeen til shoppen staar lige under Send to shop, i shop-kolonnen. Et
  // vaerk der ikke kan sendes (ingen noegler), staar med fejlen og hvorfor,
  // til det fjernes.
  await page.evaluate(() => window.artTriage.invoke('shop:koeTilfoej', { imageIds: Array.from({ length: 30 }, (_, i) => i + 1) }));
  await page.waitForSelector('.produkt-hoejre .koe-panel .koe-vaerk.fejl', { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.koe-vaerk.venter, .koe-vaerk.sender'), null, { timeout: 15000 });
  const koeBesked = await page.locator('.koe-panel .koe-besked').first().innerText();
  if (!koeBesked.trim()) throw new Error('Koeen siger ikke, hvorfor et vaerk ikke blev sendt');
  await page.screenshot({ path: join(projectRoot, 'smoke-koe.png') });
  // Fejlene bliver staaende, til de fjernes; saa er koeen vaek.
  while (await page.locator('.koe-panel .koe-vaerk').count()) {
    await page.locator('.koe-panel .koe-vaerk button', { hasText: 'Remove' }).first().click();
  }
  await page.waitForSelector('.koe-panel', { state: 'detached', timeout: 5000 });
  // Et vaerk i shoppen, der aendres et andet sted end i vaerkpanelet (her et
  // soegeord): panelet og Update all changed foelger med uden et nyt klik.
  // Produktet er falsk og skrives direkte i kataloget; aftrykket passer ikke,
  // saa vaerket staar som aendret.
  const { DatabaseSync } = await import('node:sqlite');
  const katalog = new DatabaseSync(join(lib, '.art-triage', 'katalog.sqlite'));
  const shopVaerk = await page.evaluate(async () => {
    const { rows } = await window.artTriage.invoke('img:list', { fase: 5 });
    return { imageId: rows[0].image_id, fileId: rows[0].file_id };
  });
  await page.locator('.tile').first().click();
  await page.waitForSelector('.produkt-hoejre button:has-text("Send to shop")', { timeout: 10000 });
  katalog.prepare("UPDATE works SET woo_product_id=999, woo_status='draft', woo_aftryk='gammelt' WHERE image_id=?").run(shopVaerk.imageId);
  // Det man er i gang med at skrive i beskrivelsen, bliver staaende.
  const beskrivelse = page.locator('textarea.vaerk-beskrivelse');
  await beskrivelse.fill('skriver stadig');
  await page.evaluate((id) => window.artTriage.invoke('kw:add', { fileId: id, word: 'shopord' }), shopVaerk.fileId);
  await page.waitForSelector('.produkt-hoejre .shop-status.aendret', { timeout: 10000 })
    .catch(() => { throw new Error('Vaerkpanelet viste ikke, at vaerket er aendret, efter et nyt soegeord'); });
  if (await beskrivelse.inputValue() !== 'skriver stadig') throw new Error('Beskrivelsen blev nulstillet, da vaerket blev hentet igen');
  await beskrivelse.fill('');
  const alle = page.locator('.sidebar button.update-alle');
  await alle.waitFor({ timeout: 10000 });
  const alleTekst = await alle.innerText();
  if (alleTekst !== 'Update all changed (1)') throw new Error(`Knappen hedder «${alleTekst}»`);
  // Uden noegler til shoppen er den graa og siger hvorfor.
  if (!(await alle.isDisabled())) throw new Error('Update all changed var aktiv uden noegler til shoppen');
  if (!/WooCommerce key/.test(await alle.getAttribute('title'))) throw new Error('Update all changed siger ikke, hvorfor den er graa');
  const ids = await page.evaluate(() => window.artTriage.invoke('shop:aendrede'));
  if (JSON.stringify(ids) !== JSON.stringify([shopVaerk.imageId])) throw new Error(`shop:aendrede gav ${JSON.stringify(ids)}`);
  await page.screenshot({ path: join(projectRoot, 'smoke-update-alle.png') });
  katalog.prepare('UPDATE works SET woo_product_id=NULL, woo_status=NULL, woo_aftryk=NULL WHERE image_id=?').run(shopVaerk.imageId);
  katalog.close();
  await page.evaluate((id) => window.artTriage.invoke('kw:remove', { fileId: id, word: 'shopord' }), shopVaerk.fileId);
  await page.waitForSelector('.produkt-hoejre button:has-text("Send to shop")', { timeout: 10000 });
  await page.waitForSelector('.sidebar button.update-alle', { state: 'detached', timeout: 10000 });
  await page.locator('.fase', { hasText: 'Sort' }).click();

  // Cmd+7 gaar til Shop, ogsaa fra et tekstfelt, Cmd+4 til Canvas, Cmd+5
  // til Print og Cmd+1 tilbage.
  await page.locator('input[type="search"], .soeg input, input').first().focus();
  await page.keyboard.press('Control+7');
  await page.waitForSelector('.fase.aktiv:has-text("Shop")', { timeout: 5000 });
  await page.keyboard.press('Control+4');
  await page.waitForSelector('.fase.canvas-fane.aktiv', { timeout: 5000 });
  await page.keyboard.press('Control+5');
  await page.waitForSelector('.fase.aktiv:has-text("Print")', { timeout: 5000 });
  await page.keyboard.press('Control+1');
  await page.waitForSelector('.fase.aktiv:has-text("Sort")', { timeout: 5000 });

  // En kandidat staar ogsaa i Edit, med Approve og Discard i stedet for
  // Original, Edit og Master.
  const kandidatId = await page.evaluate(async () => {
    const { rows } = await window.artTriage.invoke('img:list', { fase: 1 });
    const r = rows.find((x) => x.rating === 'ubedomt') || rows[0];
    await window.artTriage.invoke('img:setRating', { versionIds: [r.version_id], rating: 'kandidat' });
    return r.version_id;
  });
  if (!kandidatId) throw new Error('Ingen kandidat at teste med');
  await page.keyboard.press('Control+2');
  await page.waitForSelector('.fase.aktiv:has-text("Edit")', { timeout: 5000 });
  await page.waitForSelector('.tile.kandidat', { timeout: 10000 });
  await page.locator('.tile.kandidat').first().click();
  await page.waitForSelector('.inspector button:has-text("Approve")', { timeout: 10000 });
  if (await page.locator('.inspector .rolle-valg').count()) throw new Error('En kandidat i Edit viser Original, Edit og Master');
  await page.screenshot({ path: join(projectRoot, 'smoke-kandidat-edit.png') });
  // Show in Finder staar ved programmerne under Edits, også for en
  // kandidat, og viser selve filen. Finder selv kan ikke ses i CI, saa
  // shell.showItemInFolder fanges.
  await app.evaluate(({ shell }) => {
    globalThis.__vist = [];
    shell.showItemInFolder = (p) => { globalThis.__vist.push(p); };
  });
  const finderTjek = async (hvad) => {
    const knapper = page.locator('.inspector button:has-text("Show in Finder")');
    if (await knapper.count() !== 1) throw new Error(`${hvad}: ${await knapper.count()} Show in Finder-knapper i Edit, ventede 1`);
    if (!(await page.locator('.inspector button.vis-i-finder').count())) throw new Error(`${hvad}: Show in Finder staar ikke ved programmerne`);
    await knapper.click();
    const vist = await app.evaluate(async () => {
      for (let i = 0; i < 50 && !globalThis.__vist.length; i++) await new Promise((r) => setTimeout(r, 100));
      return globalThis.__vist.splice(0);
    });
    if (vist.length !== 1) throw new Error(`${hvad}: Show in Finder viste ${JSON.stringify(vist)}`);
    return vist[0];
  };
  const kandidatVist = await finderTjek('Kandidaten');
  if (!kandidatVist.includes(`${'/'}Candidate${'/'}`) && !kandidatVist.includes('\\Candidate\\')) throw new Error(`Kandidaten viste ${kandidatVist}`);
  // Fra Edit direkte til Crop: Edits liste maa ikke naa frem bagefter og
  // vise Edits billeder i Crop. Crop viser kun filer fra Masters.
  // Som hos Stef (Golden Hour): et vaerk hvis filer ikke staar i traek i
  // Edit, fordi en kandidat med samme navn staar imellem.
  {
    const sharp = (await import('sharp')).default;
    for (const n of ['Golden Hour', 'Golden Hour-denoise', 'Golden Hour-denoise-lumi', 'Golden Hour-paint']) {
      await sharp({ create: { width: 90, height: 60, channels: 3, background: { r: 230, g: 140, b: 60 } } })
        .png().toFile(join(lib, `${n}.png`));
    }
    await page.evaluate(() => window.artTriage.invoke('lib:rescan'));
    await page.evaluate(async () => {
      const { rows } = await window.artTriage.invoke('img:list', { fase: 1 });
      const id = (n) => rows.find((r) => r.rel_path.endsWith(`/${n}.png`) || r.rel_path === `${n}.png`)?.version_id;
      const godk = ['Golden Hour', 'Golden Hour-denoise', 'Golden Hour-denoise-lumi'].map(id);
      if (godk.some((x) => !x) || !id('Golden Hour-paint')) throw new Error(`Golden Hour-filerne mangler i Sort: ${rows.map((r) => r.rel_path).join(', ')}`);
      await window.artTriage.invoke('img:setRating', { versionIds: godk, rating: 'godkendt' });
      await window.artTriage.invoke('img:setRating', { versionIds: [id('Golden Hour-paint')], rating: 'kandidat' });
    });
    await page.evaluate(() => window.artTriage.invoke('lib:rescan'));
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Control+2');
    await page.waitForSelector('.fase.aktiv:has-text("Edit")', { timeout: 5000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.tile-navn')].some((e) => (e.title || '').includes('Golden Hour-denoise')), null, { timeout: 10000 })
      .catch(() => { throw new Error('Golden Hour-redigeringerne kom ikke i Edit'); });
  }
  const editNavne = await page.locator('.tile-navn').evaluateAll((els) => els
    .map((e) => e.title || '').filter((t) => t && !t.includes('/Masters/')).map((t) => t.split('/').pop()));
  if (!editNavne.length) throw new Error('Edit viste ingen filer at sammenligne med');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Control+2');
    await page.keyboard.press('Control+3');
    await page.waitForTimeout(1200);
    const crop = await page.locator('.film-billede, .tile-navn').evaluateAll((els) => els.map((e) => e.title || ''));
    const forkerte = crop.filter((t) => editNavne.some((n) => t.startsWith(n) || t.endsWith(`/${n}`)));
    if (forkerte.length) throw new Error(`Crop viser Edits filer: ${forkerte.join(', ')}`);
  }
  await page.keyboard.press('Control+2');
  await page.waitForSelector('.fase.aktiv:has-text("Edit")', { timeout: 5000 });
  // X paa én edit-fil laegger kun den i papirkurven: originalen og de andre
  // edits bliver, og vaerket staar stadig i Edit.
  {
    const gh = join(lib, 'Approved', 'Golden Hour');
    const lumi = page.locator('.tile', { has: page.locator('.tile-navn[title$="Golden Hour-denoise-lumi.png"]') });
    await lumi.first().click();
    await page.waitForSelector('.inspector button:has-text("Delete this edit")', { timeout: 10000 });
    const lumiVist = await finderTjek('Edit-filen');
    if (!lumiVist.endsWith(join('Approved', 'Golden Hour', 'Edits', 'Golden Hour-denoise-lumi.png'))) throw new Error(`Edit-filen viste ${lumiVist}`);
    await page.keyboard.press('x');
    await page.waitForSelector('.slet-edit-dialog', { timeout: 10000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => ![...document.querySelectorAll('.tile-navn')].some((e) => (e.title || '').endsWith('Golden Hour-denoise-lumi.png')), null, { timeout: 15000 })
      .catch(() => { throw new Error('Den slettede edit staar stadig i Edit'); });
    if (existsSync(join(gh, 'Edits', 'Golden Hour-denoise-lumi.png'))) throw new Error('X slettede ikke edit-filen');
    if (!existsSync(join(gh, 'Original', 'Golden Hour.png'))) throw new Error('X paa en edit fjernede originalen');
    if (!existsSync(join(gh, 'Edits', 'Golden Hour-denoise.png'))) throw new Error('X paa en edit fjernede en anden edit');
  }
  await page.keyboard.press('Control+1');
  await page.waitForSelector('.fase.aktiv:has-text("Sort")', { timeout: 5000 });

  await page.screenshot({ path: join(projectRoot, 'smoke-grid.png') });
  console.log('SMOKE OK: faser, godkend, kandidat, filmstrimmel, kassér, mappefilter og master virker');
  succes = true;
} catch (err) {
  console.error(`SMOKE FEJL: ${err?.message || err}`);
  if (err?.stack) console.error(String(err.stack).split('\n').filter((l) => l.includes('smoke.mjs')).join('\n'));
  kode = await fejlKode(proc);
  const win = app.windows()[0];
  if (win) {
    await win.screenshot({ path: join(projectRoot, 'smoke-fejl.png') }).catch(() => {});
  }
} finally {
  await Promise.race([
    app.close().catch(() => {}),
    new Promise((r) => setTimeout(r, 10000)),
  ]);
  rmSync(lib, { recursive: true, force: true });
  process.exit(succes ? 0 : kode);
}
