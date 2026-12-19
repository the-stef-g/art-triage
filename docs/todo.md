# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Kanterne gennem Gigapixel, og fanen Canvas før Print (Stef, 19. december 2026)

**Problem.**
- Firefly maler kanterne på inputtet, som er beskæringen i 2560 px på den lange led.
- Ved *Approve* skaleres den udvidede fil almindeligt op til printmasterens størrelse, og kun forsiden er skarp (printmasteren lagt ovenpå).
- Kanterne bliver derfor cirka 43 DPI på et lærred på 100 × 150 cm, og cirka 144 DPI på 30 × 45 cm.
- Canvas-masteren laves desuden aldrig om. `master_kilde_mtime` gemmes, men bruges ikke, så kanter godkendt før Gigapixel giver en canvas-master af den lille beskæring.

**Stefs valg: løsning 1.** Den udvidede fil fra Firefly går også gennem Gigapixel. Printfilerne til papir laves som i dag og venter ikke på Firefly. Arbejdsgangen bliver Crop → Canvas (Firefly og godkendelse) → Print (Gigapixel på både beskæringen og kanterne).

**Løsning.**
- **Faneorden.** Canvas flyttes ind mellem Crop og Print: ⌘1 Sort, ⌘2 Edit, ⌘3 Crop, **⌘4 Canvas**, ⌘5 Print, ⌘6 Product, ⌘7 Shop.
  - Kun det viste tal og genvejen ændres. Faserne i koden og kataloget beholder deres numre (Print er stadig fase 4, Product 5, Shop 6), via en tabel i `src/faser.js` med `[fase eller 'canvas', navn]` i fanernes rækkefølge.
  - Canvas er stadig ikke en fase, der blokerer: et fotografi kan nå Print og Product uden godkendte kanter, ellers ville printfilerne til papir vente på Firefly. Værker, der allerede står i Product og Shop, vises fortsat i Canvas.
  - ⌘4–⌘7 virker også i et tekstfelt, som i dag. Tekster i appen og README med "4 Print", "5 Product" og "6 Shop" rettes.
- **Forstørrelsen af kanterne.** Den udvidede fil sendes til Gigapixel fra 4 Print.
  - Ved *Approve* laver appen stadig straks en canvas-master af den udvidede fil, så der kan eksporteres. Panelet siger så *Edges not enlarged yet: enlarge them in Print*.
  - Print-listen får en linje pr. godkendt canvas: *Burnt 3-2 canvas* med dens størrelse, målbredden til Gigapixel og om den er forstørret.
  - Målet er det største lærred i formatet ved 300 DPI inklusive kant og margen, fx 100 × 150 cm + 2 × 4 cm = 108 × 158 cm = 12756 × 18661 px.
  - Linjen kan vælges sammen med beskæringerne, og formatknapperne vælger begge.
  - *Enlarge in Gigapixel* lægger en kopi af den udvidede fil i værkets mappe i `Canvas edges` som `Burnt 3x2 canvas-giga.png` og åbner den i Gigapixel. Mappen scannes aldrig, så kopien kan ikke blive forvekslet med en redigering eller med beskæringens `-giga`-filer i `Edits`.
  - Gemmer Gigapixel ovenpå, eller ved siden af med et navn, der starter ens, laver appen selv canvas-masteren om, når filen har ligget stille et øjeblik:
    - den forstørrede fil skaleres til printmasterens målestok;
    - printmasteren lægges ovenpå som forside, pixel for pixel, som i dag;
    - bitdybde og ICC-profil følger printmasteren.
  - Loggen: *canvas edges: Burnt 3-2 canvas.tif made from Burnt 3x2 canvas-giga-gigapixel-4x.png*.
- **Værker der allerede er i Product og Shop.**
  - 4 Print viser i dag kun et publiceret værks beskæringer, så længe et format mangler sin printfil (`_filtrerFase`, fase 4). Uden en ændring ville canvas-linjerne for værker i Shop aldrig stå i Print.
  - Canvas-linjerne vises derfor i Print for alle godkendte kanter, der ikke er forstørret, uanset hvilken fase værket står i, også Product og Shop. Når kanterne er forstørret, forsvinder linjen igen for et værk i Product eller Shop. Værkerne selv flytter ikke; de står stadig i deres fase.
  - Panelet i Canvas får også knappen *Enlarge in Gigapixel* for den valgte beskæring, så det kan gøres derfra uden at skifte fane.
  - Kanter, der allerede er godkendt (før denne version), regnes som *not enlarged* og står i Print, til de er sendt gennem Gigapixel. Deres canvas-master laves om af sig selv, når forstørrelsen kommer.
  - Shoppen røres ikke. Canvas-filerne sendes aldrig dertil, varianterne og fingeraftrykket er de samme, og intet værk bliver vist som ændret.
- **Canvas-masteren følger med.** Ved hver scanning og hvert tjek findes printmasteren og den største `canvas-giga`-fil igen. Er en af dem ny eller nyere end det, masteren blev lavet af (`master_kilde_mtime` og et nyt felt `master_kant_kilde`), laver appen den om af de samme godkendte kanter, uden en ny godkendelse.
- **Panelet i Canvas** siger, hvad canvas-masteren er lavet af, og hvor skarpe kanterne er ved den største størrelse:
  - *Front: Burnt 3-2-giga.tif · Edges: enlarged in Gigapixel (300 DPI at 100 × 150 cm)*;
  - eller *Edges not enlarged (43 DPI at 100 × 150 cm): enlarge them in Print*, som en advarsel.
- **Afvisning** efter godkendelse lægger også `canvas-giga`-filerne i `rejected/`.
- **README:** arbejdsgangen Crop → Canvas → Print, de nye genveje, Print-linjen for kanterne og at canvas-masteren laves om af sig selv.

**Testplan.**
- vitest:
  - godkend uden `canvas-giga`: canvas-masteren findes og er markeret *not enlarged*;
  - læg en `canvas-giga`-fil i fire gange størrelsen: `tjek()` laver canvas-masteren om, forsiden er stadig printmasteren (afvigelse ~0), kanterne kommer fra den nye fil, og status er stadig *Approved*;
  - læg en ny, større `-giga`-forstørrelse af beskæringen: canvas-masteren laves om i den nye størrelse;
  - et nyt `tjek()` uden ændringer laver intet;
  - målbredden for 2:3 er 12756 px (100 + 8 cm ved 300 DPI);
  - `canvas-giga`-filen bliver ikke en version i kataloget.
- smoke:
  - fanerne står i rækkefølgen Sort, Edit, Crop, Canvas, Print, Product, Shop med ⌘1–⌘7;
  - ⌘4 åbner Canvas, ⌘5 Print, ⌘6 Product og ⌘7 Shop;
  - et værk i Product er stadig fase 5 i kataloget.
- smoke:crop:
  - efter godkendelsen står *Edges not enlarged yet*;
  - i Print er der en linje *blaa 1-1 canvas* med målbredden;
  - *Enlarge in Gigapixel* lægger kopien i `Canvas edges/blaa/`;
  - en forstørret fil dér laver canvas-masteren om, og panelet siger *enlarged in Gigapixel*.
  - et publiceret værk (woo_status publish) med alle printfiler: dets canvas-linje står i Print, til kanterne er forstørret; værket står stadig i 6 Shop (⌘7), og `shop:aendrede` er uændret.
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

### At fjerne en beskæring slår også formatet fra (Stef, 19. december 2026)

**Problem.** Når Stef fjerner en beskæring med minus i filmstrimlen i Crop, skal han bagefter også slå formatet fra i Crop-vinduet. Ellers står formatet klar igen og bliver foreslået.

**Diagnose.**
- Begge minus-knapper (filmstrimlen i `src/App.jsx` og formatknappen i `CropModal.jsx`) åbner `SletCropDialog` i `src/components/Inspector.jsx`.
- Dialogen kalder kun `crop:delete`. Den lægger kæden i papirkurven (beskæringen, dens `-giga`-filer og printfilen) og rører ikke `formater_fra`. Teksten siger også *The 2:1 format can then be cropped again*.
- At slå et format fra er `work:saetFormatFra` (`works.saetFormatFra(imageId, format, true)`), som formatknappen i Crop bruger.

**Løsning.**
- **Dialogen** får et afkrydsningsfelt *Turn off 2:1 for this work (it is not suggested again)*, som er slået til fra start.
  - Med hak: efter `crop:delete` kalder appen `work:saetFormatFra` med `fra: true`.
  - Uden hak: som i dag, så formatet kan beskæres igen.
- Teksten under listen følger feltet: *2:1 is turned off; click it in Crop to turn it on again* eller *The 2:1 format can then be cropped again*.
- Det gælder begge minus-knapper, da de bruger samme dialog.
- Crop-vinduet henter de slåede-fra formater igen bagefter (`formaterFra` i Inspector følger allerede `dataRev`; der skal også sendes en `changed`-besked fra `work:saetFormatFra`, hvis den ikke gør det).
- Loggen: *crop: blaa 2-1.png … to the Trash; 2:1 turned off*.
- README: afsnittet om minus i 3 Crop.

**Testplan.**
- vitest: `saetFormatFra` efter at kæden er fjernet giver formatet i `formaterFra`, og det tæller som færdigt i `_faerdigeTilProduct`.
- smoke:crop:
  - minus i filmstrimlen med hak: formatknappen er overstreget bagefter, og filerne er i papirkurven;
  - minus uden hak: formatet står klar igen, som før.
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
