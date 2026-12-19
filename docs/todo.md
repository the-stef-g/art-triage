# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas: en fjernet beskæring bliver stadig sendt til Firefly

Stef lavede alle fem formater på Withered Fern og fjernede så to af dem (2:3 og 1:2). Cowork-sessionen sendte alligevel alle fem til Firefly. Først undervejs stod der kun tre i `job.json`, så 2:3 og 1:2 blev lavet i Firefly og smidt væk.

**Diagnose.** Når en beskæring fjernes (minus i Crop, med eller uden "slå formatet fra") eller et format slås fra, skanner appen og kører `forbered()` i `canvasKanter.mjs`. Den laver kun input til nye eller forældede beskæringer og skriver kun `job.json` for de værker, den har lavet noget til (`roerte`). En beskæring, der er væk, er ikke med i `beskaeringer()`, så ingen rydder op efter den:
- `<titel> 2x3 input.jpg` og `1x2 input.jpg` bliver liggende i værkets mappe i `Canvas edges`;
- `job.json` står stadig med fem formater, til noget andet rører værket. Her var det 1:1's udvidede fil, der kom tilbage og blev tjekket (`tjek()` skriver `job.json` med de nuværende beskæringer); derfor skiftede den midt i kørslen.

Har værket ingen beskæringer med kanter tilbage (alle fjernet, eller det er ikke længere et fotografi), springer `_skrivJob` over (`if (!mine.length) return`), og den gamle `job.json` bliver liggende med alle formaterne. Canvas-fanen viser dem ikke, fordi den læser fra `beskaeringer()`, så det kan ikke ses i appen.

**Løsning.**
- Ny `ryd()` i `canvasKanter.mjs`, som `_kanterAuto` kører efter `forbered()` (også ved `kunTjek`). For hver værkmappe i `Canvas edges` sammenligner den filerne med de nuværende beskæringer. Et format, der ikke er med længere, får sin `input.jpg`, `expanded.png` og sine `canvas-giga`-filer flyttet til `rejected/` (som ved Reject, så intet går tabt), og dets række i `canvas_kanter` slettes, så en ny beskæring starter forfra.
- `job.json` skrives om for hvert værk, hvor noget blev ryddet. Er der ingen formater tilbage, flyttes `job.json` til `rejected/`, så Cowork ikke finder et job.
- `crop:delete` og `work:formaterFra`/slå fra kalder `_kanterAuto()` med det samme efter skanningen. Så er `job.json` rigtig, før Stef starter Cowork.
- Loggen skriver `canvas edges: Withered Fern 2:3 removed; input to rejected/`.
- Skillen `stefg-canvas-kanter` tager kun formater med i `job.json` med status *Ready for AI*, og den tjekker `job.json` igen lige før hvert format sendes til Firefly. Er formatet væk, springes det over. (Skillen ligger på Stefs Mac; teksten til den skrives her, og Stef lægger den ind.)

**Testplan.**
- vitest i `canvaskanter.test.mjs`: et fotografi med to beskæringer får input og `job.json` med to formater; den ene beskæring slettes, og efter `ryd()` ligger dens input i `rejected/`, `job.json` har kun ét format, og `oversigt()` har det heller ikke; slettes den sidste, er `job.json` væk; en beskæring, der kommer tilbage, får et nyt input og status *Ready for AI*.
- vitest: et værk der skifter kategori fra Photography til Graphic Design, får sit job ryddet på samme måde.
- smoke:crop: efter minus på 2:3 med "slå formatet fra" står 2:3 ikke i `job.json`, og `blaa 2x3 input.jpg` ligger i `rejected/`.

### Print: en roterende ring, mens appen laver printfilen

Når Gigapixel har gemt en forstørrelse, går der et stykke tid, før printfilen er der, og i den tid kan man ikke se, at appen arbejder.

**Diagnose.** `_autoPrint` i `ipc.mjs` finder den nye -giga-fil efter en skanning, venter til den har ligget stille i 5 sekunder (`AUTO_PRINT_RO_MS`) og laver så printfilen med `lavPrintfil`. Det kan tage lang tid for en stor fil. Først bagefter sender den `changed` og en besked i bunden. Listen ved ikke, hvilke filer der er i gang. Det samme gælder *Make print file* (`print:make`) og canvas-masteren: `opdaterMastre` laver den om efter en Gigapixel-fil, og *Approve* laver den.

**Løsning.**
- `ipc.mjs` holder styr på det, der er i gang: `{ noegle, trin }` pr. beskæring (crop-filens `rel_path`) og pr. canvas-linje (`imageId|format`). Trin er `venter` (filen er fundet, appen venter på, at Gigapixel er færdig med at gemme) eller `laver` (printfilen eller canvas-masteren laves). Det sættes i `_autoPrint`, `print:make`, `opdaterMastre` og `kanter:godkend`, og fjernes i `finally`, også når det fejler.
- Hver ændring sender `broadcast('printIgang', { liste })`. Ny IPC `print:igang` giver listen, når Print åbnes (kommer i allowlisten i `preload.cjs`).
- `PrintList` og `KantGigaLinjer` sætter en lille roterende ring (12 px, i fasens farve, CSS-animation) i kolonnen *Print file* efter filnavnet (`✓ Desert 2-3.jpg ◌`). Er der ingen printfil endnu, står ringen i stedet for ○. Holder man musen over den, står der *Making the print file …* eller *Waiting for Gigapixel to finish saving …* (for canvas: *Making the canvas master …*).
- Ringen forsvinder, når filen er lavet, og linjen opdateres som nu. Ved en fejl står fejlen i beskeden i bunden som nu.

**Testplan.**
- vitest: en hjælper `igangListe()` (eller tilsvarende) tilføjer og fjerner nøgler i rigtig rækkefølge, også når opgaven kaster en fejl.
- smoke:crop: når en -giga-fil gemmes større, står `.print-linje .arbejder` på beskæringens linje, før printfilen findes, og er væk, når den er lavet. Når en canvas-giga-fil gemmes, står ringen på canvas-linjen, til canvas-masteren er lavet om. Et screenshot af ringen gemmes (`smoke-print-ring.png`).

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
