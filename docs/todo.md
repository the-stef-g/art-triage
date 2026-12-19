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
