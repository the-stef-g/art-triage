# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas-printfilerne skal være JPEG, ikke TIFF

**Stef:** "Canvas print filerne er blevet gemt som tiff filer. Det skal være jpg."

**Diagnose.** *Export canvas file* (i Canvas og under *Canvas file* i Product og Shop) skriver filen til en ordre med `tiffUd` i `electron/lib/canvasKanter.mjs` (`eksporterCanvas` og `eksporterUdenKant`), en 8-bit sRGB TIFF med LZW, og navnet ender på `.tif` (`eksportNavn`: `Allium Stipitatum 1x1 30x30cm canvas.tif`). Printfilerne til papir laves derimod som JPEG (`lavPrintfil` i `printfil.mjs`: kvalitet 95, 4:4:4, 300 DPI, sRGB, under Prodigis 300 MB). De to slags filer til Prodigi er altså forskellige.

**Løsning.**
- Den eksporterede canvas-fil bliver en JPEG som printfilerne: 8 bit sRGB, kvalitet 95 med fuld farveopløsning (4:4:4), DPI skrevet i filen, og kvaliteten sænkes et trin ad gangen (92, 90, 85, 80), hvis filen er over 300 MB; er den stadig over, siger appen det. Navnet ender på `.jpg` (`Allium Stipitatum 1x1 30x30cm canvas.jpg`), og panelet viser målene som nu.
- Den samme JPEG-kode bruges begge steder, så de ikke kan glide fra hinanden (en fælles funktion i `printfil.mjs`).
- **Canvas-masteren** (`<titel> <format> canvas.tif`) forbliver en TIFF: den er kilden, som eksporten skæres ud af, holder 16 bit og ICC-profilen og sendes aldrig til Prodigi eller shoppen.
- En gammel eksport med samme navn som `.tif` går i papirkurven, når den eksporteres igen som `.jpg` (som de gamle PNG-printfiler fra før 0.41). Andre gamle `.tif`-eksporter røres ikke.

**Testplan.**
- vitest i `canvaskanter.test.mjs`: eksporten ved 30 × 30 cm er en JPEG (`format: 'jpeg'`), `.jpg`, 8 bit sRGB, 300 DPI og med samme pixelmål som før (4488 × 4488); et værk uden kanter (Not needed) giver også en JPEG; en gammel `… 30x30cm canvas.tif` meldes, så den kan fjernes; canvas-masteren er stadig en TIFF.
- smoke:crop: *Export canvas file* giver `blaa 1x1 30x30cm canvas.jpg` (og ingen `.tif`), og *Show file* virker.

### Canvas: Needs review 0 skal ikke vise et værk

**Stef:** "Når Needs review er 0 skal den ikke vise et værk."

**Diagnose.** I fanen Canvas vælger `CanvasFane` (`src/components/CanvasKanter.jsx`) værket i midten som `(valgt && alle.find(...)) || synlige[0] || alle[0]`. Det valgte findes i *alle* beskæringer, ikke kun i filterets, og er filteret tomt, falder den tilbage til den første i det hele (det blev lagt ind i 0.88.0, så midten ikke var tom). Derfor står der stadig et værk stort i midten under *Needs review 0*: det sidst godkendte eller afviste, eller den første i listen.

**Løsning.**
- Midten viser kun en beskæring, der står i det valgte filter: det valgte, hvis det er i filteret, ellers den første i filteret. Er filteret tomt, er midten tom.
- Under *Needs review 0* står der i midten *✓ All canvas edges reviewed* og, hvis nogen venter på Firefly, *N waiting for Firefly*, uden noget værk; under et andet tomt filter (*Missing 0*, *Approved 0* …) *None here*. *All* viser som nu den første, hvis intet er valgt.
- Når den sidste i *Needs review* godkendes eller afvises (*Approve & next*, A, R), bliver midten tom med den tekst, i stedet for at blive stående på det værk, der lige er godkendt.
- Et link (*Open in Canvas*) sætter stadig filteret til *All* og viser den beskæring.

**Testplan.** smoke:crop: efter R på den sidste i *Needs review* er `.canvas-midte` uden `h2` og uden preview (`.kant-hel`, `.laerred-scene`), med *All canvas edges reviewed*; *Approved* viser 1:1 igen; et tomt filter (*Missing 0*) viser *None here*.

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
