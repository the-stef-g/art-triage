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

### Burnt kommer ikke videre til Product, og appen siger ikke hvorfor (Stef, 19. december 2026)

**Problem.** Burnt har printfiler og canvas-kanter, men står ikke i Product.

**Diagnose.**
- Canvas-kanter tæller ikke med. Om et værk står i Product, afgøres af `_faerdigeTilProduct()` i `electron/lib/catalog.mjs`, og alle disse krav skal være opfyldt:
  1. Alle fem formater (1:1, 3:2, 2:1, 2:3, 1:2) er enten beskåret eller slået fra i Crop (overstreget).
  2. Ingen beskæring er ældre end masteren (rød i Crop).
  3. Hver beskæring har en printfil i `Print files` (`<titel> <format>.jpg`).
  4. Ingen printfil er ældre end sin beskæring eller nogen af dens `-giga`-filer i `Edits`. En `-giga`-fil, der er gemt eller kopieret igen efter printfilen, fx `Burnt 3-2-giga 2.tif`, holder værket tilbage.
- Herfra kan jeg ikke se Stefs katalog, så jeg ved ikke, hvilket krav Burnt mangler. Det mest sandsynlige er krav 1 (et format, der hverken er beskåret eller slået fra) eller krav 4 (en nyere `-giga`-fil).
- Den egentlige fejl er, at appen ikke siger det. 4 Print viser printfilerne som grønne, mens værket står stille uden en forklaring.

**Løsning.**
- **Én funktion.** `hvorforIkkeProduct(imageId)` i `catalog.mjs` returnerer en liste med grunde på engelsk. `_faerdigeTilProduct` bruger den samme funktion (færdig = ingen grunde), så forklaringen og fasen aldrig kan være uenige. Grundene:
  - *2:1 is neither cropped nor turned off (3 Crop)*;
  - *The 3:2 crop is older than the master: crop it again (3 Crop)*;
  - *3:2 has no print file yet*;
  - *The 3:2 print file is older than Burnt 3-2-giga 2.tif: make the print file again*, eller *… older than the crop*.
- **4 Print, panelet til højre:**
  - En boks *Not in Product yet* med grundene, når der er nogen, og *Ready for Product* (grøn), når der ikke er.
  - En grund, der kan rettes med ét tryk, får en knap: *Make print file again* på den nyeste `-giga`-fil, eller *Go to Crop*.
- **Print-listen:** et værk, der er klar til Product, får et lille flueben ved titlen.
- **IPC:** `catalog:hvorforIkkeProduct`, tilføjet i preload. Når et værk går fra 4 til 5 ved en scanning, logges det (*Burnt: ready for Product*).
- **README:** afsnittet om 4 Print beskriver kravene og boksen. Det står tydeligt, at canvas-kanter ikke er et krav.

**Testplan.**
- vitest i et testbibliotek, hvor hvert krav brydes for sig og giver præcis sin grund:
  - et format uden beskæring og ikke slået fra;
  - en beskæring ældre end masteren;
  - en beskæring uden printfil;
  - en `-giga`-fil nyere end printfilen.
- Samme bibliotek: med alt i orden er listen tom, og værket står i fase 5 (`listVersions({ fase: 5 })`).
- `_faerdigeTilProduct` giver det samme som før på de eksisterende tests.
- smoke:crop: i 4 Print viser panelet *Not in Product yet* med "neither cropped nor turned off", mens blaa kun har 1:1. Når de andre formater er slået fra, og printfilen er lavet, står der *Ready for Product*.
- Kør vitest, `npm run build`, `smoke:crop` og `smoke`.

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
