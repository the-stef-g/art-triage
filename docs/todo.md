# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edge i Crop skal kunne slås til og fra (Stef, 19. december 2026)

**Ønske.** Stef har ikke brug for den stiplede canvas-kant i Crop til daglig. Den skal ikke slettes, men kunne tændes og slukkes.

**Diagnose.** `CanvasKant` i `src/components/CropModal.jsx` tegnes altid inde i rammen (`<CanvasKant format={format} />`), med teksten *Canvas edge: 30 × 30 cm*. Der er ingen indstilling for den.

**Løsning.**
- Et afkrydsningsfelt **Show canvas edge** i bundlinjen i Crop, lige efter *Keep inside the picture*, i samme stil.
- Fra som standard, da Stef ikke bruger den.
- Valget huskes på maskinen (localStorage, `crop.visCanvasKant`, med try/catch), så det står, som det blev sat, næste gang Crop åbnes og efter genstart.
- Når feltet er fra, tegnes `CanvasKant` slet ikke. Intet andet ændres: kantbredden under *Canvas edges* og selve canvas-kanterne i 4 Print er uberørte.
- README: sætningen om den stiplede linje i 3 Crop får tilføjet, at den vises med *Show canvas edge* (fra som standard).

**Testplan.**
- smoke:crop: linjen `.crop-canvas-kant` findes ikke fra start; sæt hak i *Show canvas edge*, og den vises med *Canvas edge:*; fjern hakket, og den forsvinder; genindlæs, og valget er husket.
- Tilpas den eksisterende smoke-tjek af canvas-kanten, så den slår feltet til først.
- Kør vitest, `npm run build`, `smoke:crop` og `smoke`.

### Teksten om "the Firefly session" skal sige, hvor den er (Stef, 19. december 2026)

**Problem.** Stef kan ikke finde den Firefly-session, som appen henviser til.

**Diagnose.** Canvas edges skriver *Write **lav kanterne** in the Firefly session.* Det står i `src/components/CanvasKanter.jsx` to steder: linje 118 i boksen med næste skridt og linje 425 i værkets panel. Det lyder som én bestemt samtale, men det er bare en Cowork-opgave i Claude-appen på Macen. Den skal have skill'en `stefg-canvas-kanter`, forbindelsen Adobe for creativity og adgang til mappen `Canvas edges`. En ny opgave kan altid startes.

**Løsning.**
- Boksen med næste skridt:
  - siger *Start a Cowork task in the Claude app and write **lav kanterne**.*;
  - fortsætter med en kort, altid synlig linje: *It needs the Adobe for creativity connector and access to the Canvas edges folder. Any new task will do; if Adobe stops after about an hour, connect it again and write lav kanterne again.*
- Værkets panel: *Waiting for Firefly: write **lav kanterne** in a Cowork task in the Claude app.*
- Ordet "Firefly session" bruges ikke længere nogen steder i appen.
- README: i afsnittet *No buttons* skrives det samme, og at skill'en `stefg-canvas-kanter` er det, der kører Firefly.

**Testplan.**
- smoke:crop venter på linjen med "waiting for Firefly" og "lav kanterne". Den skal også tjekke "Cowork task", og at "Firefly session" ikke står i `.canvas-kanter`.
- Kør vitest, `npm run build`, `smoke:crop` og `smoke`.

### Canvas edges får sin egen fane med et stort preview (Stef, 19. december 2026)

**Ønske.** Canvas edges skal være en fane for sig. Stef skal have et større preview end det i højre kolonne.

**Diagnose.**
- I dag ligger boksen `CanvasKanterSektion` øverst i 4 Print (`src/App.jsx` ca. linje 1020).
- Resultatet vises i `CanvasKantPanel` i højre kolonne (Inspector, eller et panel under listerne for værker i 5 og 6). Det flade billede og 3D-lærredet bliver derfor kun så brede som kolonnen.
- `forhaandsvisning()` i `electron/lib/canvasKanter.mjs` laver previewet på højst 1400 px.
- Faserne 1–6 (`src/faser.js`) følger af, hvor filerne ligger, og et værk står i én af dem. Canvas-kanter er ikke et trin, værkerne venter på: de fleste værker med kanter står i 5 Product eller 6 Shop.

**Løsning.**
- **Fanen.** En ny fane **Canvas** i fanerækken, lige efter Print. Den er ikke en fase:
  - Den har intet tal og flytter ingen værker, så 5 Product og 6 Shop beholder deres numre og genveje.
  - Den viser alle fotografier med canvas-kanter, uanset hvilken fase de står i.
  - Den bruger Print-fasens farve eller en egen dæmpet farve, hvad der passer bedst ved siden af de andre faner.
  - En lille boble viser, hvor mange der venter på review, som på faserne.
- **Venstre side, smal.**
  - Øverst boksen med næste skridt, flyttet fra 4 Print: *Is this a photograph?*, *N canvas edges to review* og Firefly-linjen.
  - Under den en liste med én linje pr. værk og format, med et lille billede, titel, format og status.
  - Filtrene All, Needs review, Ready for AI, Missing og Approved står øverst i listen. Needs review er valgt fra start, når der er nogen.
  - *Details* (mappe, kant og margin) står nederst.
- **Midten, stort preview.** Det valgte format fylder hele resten af vinduet:
  - Det flade billede med forsidens kant markeret (stiplet linje) og 3D-lærredet ved siden af hinanden. På et smalt vindue står de over hinanden.
  - En knap *Flat / 3D / Both* vælger, hvad der vises, og appen husker valget.
  - Previewet laves i højst 2400 px i stedet for 1400, så kanten kan ses tydeligt.
  - Under billedet *Approve & next*, *Reject & next* og *Export canvas file*, plus størrelser og afvigelse, som i dag.
  - Tasterne A, R og ↑ ↓ virker som i dag.
- **4 Print** mister boksen og panelet. I stedet står der en enkelt linje: *Canvas edges: 3 to review* med et link til fanen Canvas.
- **5 Product og 6 Shop:** advarslen *Canvas edges missing* og *Canvas file* bliver, men får et link *Open in Canvas*.
- **Show canvas edge i Crop** (punktet ovenfor) bygges samtidig.
- **README:** et nyt afsnit om fanen. Canvas edges-afsnittet rettes, så det passer.

**Testplan.**
- vitest: `forhaandsvisning` med langside 2400 giver højst 2400 px.
- smoke:crop flyttes til fanen Canvas:
  - fanen findes efter Print;
  - boblen viser antallet til review;
  - Needs review er valgt;
  - previewet er bredere end 800 px i et vindue på 1400 px;
  - Flat/3D/Both skifter;
  - A godkender og går videre;
  - R afviser;
  - linket fra 4 Print åbner fanen.
- smoke: fanerne 1–6 og deres genveje er uændrede.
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
