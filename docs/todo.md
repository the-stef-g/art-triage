# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edges: kan ikke nås for værker i Product og Shop, og eksporten har fuld opløsning

Stef: "Desert Canyon er ikke på listen." og "Jeg er nød til at kunne se hvilken størrelse canvas filen er med mål. Nu har appen lavet en print fil til 30x30 cm som er i fuld opløsning til et print 120x120 cm."

**1. Canvas-panelet findes kun for beskæringer i 4 Print**
- *Diagnose:* `CanvasKantPanel` vises kun i inspektøren i 4 Print, og 4 Print viser kun værker, hvis beskæringer eller printfiler ikke er færdige (`_filtrerFase`). Et færdigt værk i 5 Product eller 6 Shop (Desert Canyon 04) kan derfor hverken ses som *Not needed* eller eksporteres. Det samme gælder listerne i Canvas edges: et klik på et værk i Product eller Shop gør ingenting (`vaelgVersion` finder ingen række), så de fleste af de 214 kan ikke godkendes derfra. Allium Stipitatum virkede, fordi den stod i 4 Print.
- *Løsning:*
  - Canvas edges øverst i 4 Print får sit eget panel: et klik i listen viser beskæringen dér (status, forhåndsvisning, 3D, *Approve & next*, *Reject & next*, eksport), uanset hvilken fase værket står i. A, R og pilene virker i det panel. Inspektørens panel i 4 Print bliver.
  - I 5 Product og 6 Shop får værkpanelet en blok *Canvas file* under Shop-advarslen: én linje pr. format med status, og for godkendte fotografier og *Not needed* et valg af størrelse og *Export canvas file*.
- *Test:* Smoke: et værk i 6 Shop med en kant i *Needs review* kan vælges i Canvas edges og godkendes med A; et grafisk værk i 6 Shop viser *Not needed* i *Canvas file* og kan eksporteres.

**2. Eksporten har masterens fulde opløsning (`eksporterCanvas`, `eksporterUdenKant`)**
- *Diagnose:* Eksporten skærer ud af canvas-masteren (eller printmasteren) uden at skalere. Masteren er forstørret til den største størrelse (120 × 120 cm ved 300 DPI), så filen til 30 × 30 cm har ~4 gange for mange pixels på hver led. Navnet siger `30x30`, men ikke at det er cm.
- *Løsning:*
  - Eksporten skaleres ned (Lanczos), så forsiden er størrelsen ved 300 DPI (`PRINT_DPI`, som printfilerne), og kanten følger med i samme målestok: 30 × 30 cm med 4 cm kant er (30 + 8) cm × 300 / 2,54 = 4488 × 4488 px. Er masteren mindre end det, skaleres den ikke op.
  - Filnavnet får cm med: `Allium Stipitatum 1x1 30x30cm canvas.tif`.
  - Panelet skriver målene efter eksporten: "30 × 30 cm + 4 cm edge · 4488 × 4488 px · 300 DPI · 12 MB", og advarer, hvis opløsningen er under 300 DPI.
  - Canvas-masteren i `Print files` bliver i fuld opløsning.
- *Test (vitest):* En master i 120 × 120 cm-opløsning eksporteret til 30 × 30 giver 4488 × 4488 px og 300 DPI i filen, navnet har `30x30cm`; en lille master skaleres ikke op og giver en advarsel; et grafisk værk til 30 × 30 giver 3543 × 3543 px.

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
