# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Fanen Canvas flyttes ind efter Print med sin egen genvej (Stef, 19. december 2026)

**Ønske.** Fanen Canvas skal stå mellem 4 Print og Product, ikke yderst til højre.

**Diagnose.**
- I 0.88.0 tegnes Canvas-knappen i `src/components/Toolbar.jsx` efter løkken over `FASER`, så den står efter ⌘6 Shop og har ingen genvej.
- Genvejene ⌘1–⌘6 står i `src/App.jsx` (`/^[1-6]$/` og `act.setFase`).
- Faserne har numre i koden og kataloget (`fase` 5 og 6, `_filtrerFase`, `FASEFARVE`), og de skal ikke ændres: en fase følger af, hvor filerne ligger.

**Løsning.**
- **Kun visningen ændres.** Fanerækken bliver ⌘1 Sort, ⌘2 Edit, ⌘3 Crop, ⌘4 Print, **⌘5 Canvas**, ⌘6 Product, ⌘7 Shop.
- **Faserne i koden** beholder deres numre (Product er stadig fase 5, Shop fase 6). Kun det viste tal og genvejen følger rækkefølgen. Det gør en lille tabel i `src/faser.js` med `[fase eller 'canvas', navn, genvej]`, som Toolbar og App læser.
- **Canvas er stadig ikke en fase.** Den flytter ingen værker og viser alle fotografier med kanter, som i dag.
- **Genveje:** ⌘5 åbner Canvas, ⌘6 Product og ⌘7 Shop, også i et tekstfelt, som i dag. Menuen (hvis den viser faserne med genveje) følger med.
- **Teksterne i appen**, der nævner fasernes numre, rettes: "as in 5 Product" i `CanvasKanter.jsx` bliver "as in Product".
- **README:**
  - faserne beskrives med de nye genveje;
  - *5 Product* og *6 Shop* (5 steder) skrives uden tal eller med de nye;
  - afsnittet om fanen Canvas siger, at den står efter 4 Print med ⌘5.

**Testplan.**
- smoke:
  - fanerne står i rækkefølgen Sort, Edit, Crop, Print, Canvas, Product, Shop med ⌘1–⌘7;
  - ⌘5 åbner Canvas, ⌘6 Product og ⌘7 Shop;
  - et værk i Product er stadig i fase 5 i kataloget (`work:get` eller listen).
- smoke:crop: rækkefølgen af fanenavnene rettes i tjekket.
- Kør vitest, `npm run build`, `smoke:crop`, `smoke` og `smoke:previews`.

## Venter på en afklaring

Intet lige nu. Fortrydelsesret og betaling er afgjort 30. oktober 2026: prints har 14 dages fortrydelsesret, og beløbet reserveres ved bestilling og trækkes ved afsendelse. Hele beslutningen står i sitets repo, `docs/fortrydelsesret-og-betaling.md` i `the-stef-g/stefs.cloud`.

## Til shoppen (WordPress på shop.stefg.art)

Det her ligger i WooCommerce, ikke i appen eller i sitets kode.

- **Testordre i Stripes testtilstand** med kort og MobilePay: betalingen står som Uncaptured og trækkes ved Completed.
- **Bruges der statistik- eller reklame-cookies** (fx Google Analytics), skal privatlivspolitikken rettes, og der skal et samtykkebanner til. Privatlivspolitikken nævner nyhedsbrevet (MailerPress Pro), så tilmeldingen skal bede om samtykke og hvert nyhedsbrev have et afmeldingslink.
- **Skjul de store canvas uden for Europa i shoppen.** Varianterne har metafeltet `ship_only_to` med de lande, de må sælges til, men WooCommerce læser det ikke selv. Kunden vælger varianten på shop.stefg.art, så det skal gøres der, fx med et lille plugin eller et snippet, der fjerner varianten for andre lande.
- **Købsknappens tekst:** *Place order* skal hedde *Buy now* eller "Order with obligation to pay" (forbrugeraftaleloven § 12). Den kan ikke sættes fra appen; i kasseblokken rettes den direkte på knappen, i den klassiske kasse med et snippet.
- **Tjek kassen efter Update shop texts:** teksten over købsknappen er WooCommerce' "checkout privacy policy text", som den klassiske kasse viser. Bruger shoppen kasseblokken, skal teksten måske sættes ind i blokken i stedet.
- **Filter på format i shoppen:** kunden skal kunne vælge Format (Square 1:1, Portrait 2:3, Landscape 3:2, Tall 1:2, Wide 2:1) i shoppens filter, i stedet for at søge på horizontal, vertical og square.

## Til sitet (Astro)

Sitet stefg.art ligger i repoet `the-stef-g/stefs.cloud` (navnet kunne ikke ændres).

- **Siden med priser (`/prices/`)** findes ikke endnu. Når den laves, skal den kun vise varianter efter `kunTilLande` (fra `ship_only_to`) for de lande, de sælges til, og bruge materialerne som i prislisten: *Fine art paper* og *Canvas*, og canvas med ramme er *Canvas* med Frame *Black* eller *White*.
