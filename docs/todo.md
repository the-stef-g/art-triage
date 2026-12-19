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

### Fjern formatknapperne i Print og i canvas-linjerne

**Stef:** "Jeg sender kun én fil til Gigapixel ad gangen. Gigapixel er træls med flere filer ad gangen, så jeg bruger ikke knapperne alligevel." — "Fjern knapperne."

**Diagnose.** Knapperne til at sende flere på én gang:
- I højre kolonne i Print står fem knapper, 1:1, 3:2, 2:1, 2:3 og 1:2 med et tal i en boble, over *Enlarge in Gigapixel* (`formatAntal` og `onVaelgFormat` fra `App.jsx` til `Inspector.jsx`). De markerer alle beskæringer i et format.
- Over canvas-linjerne (*Canvas edges for Gigapixel*, `KantGigaLinjer` i `CanvasKanter.jsx`) står de samme formatknapper, og *Enlarge in Gigapixel (N)* sender alle der mangler, når intet er markeret.

**Løsning.**
- Formatknapperne fjernes begge steder, med `formatAntal`/`onVaelgFormat` og deres CSS.
- *Enlarge in Gigapixel* i Print sender den beskæring der er valgt (som nu med én markeret). I canvas-linjerne sender knappen den valgte linje og hedder bare *Enlarge in Gigapixel*; uden en valgt linje er den grå. Den sender aldrig alle.
- Cmd- og Skift-klik i listen bliver som nu (det bruges også til andet end Gigapixel), men Gigapixel-knapperne tager kun den aktive linje.
- README: afsnittet om formatknapperne og om at sende flere til Gigapixel med samme indstilling fjernes.

**Følgefejl, Stef: "Jeg kan ikke vælge en enkelt i listen."** Klik og Cmd-klik på beskæringerne virker (prøvet i smoke: ét klik giver én markeret linje). Men canvas-linjerne under dem har deres egen markering (`valgt` i `KantGigaLinjer`), som ikke ryddes, når man klikker på en beskæring: effekten der følger den aktive linje, stopper ved `if (!aktivNoegle) return;`. Så står en canvas-linje stadig markeret sammen med beskæringen, og der ser ud til at være to valgt. Når samlet afsendelse forsvinder, har canvas-linjerne ingen egen markering mere: kun den aktive linje (`printKant` i `App.jsx`) er valgt, og den slippes, når en beskæring vælges. Så er der altid præcis én valgt i hele listen ved et almindeligt klik.

**Testplan.** smoke:crop: klik på en canvas-linje og så på en beskæring giver én `.valgt` i hele `.print-liste` (beskæringen), og omvendt; ingen `.gigapixel-formater`/formatknapper i højre kolonne i Print og ingen i `.kant-giga-top`; *Enlarge in Gigapixel* i canvas-delen er grå uden valgt linje og aktiv, når linjen er valgt.

### For store forstørrelser: tjek alle bagud, også værker i shoppen

**Stef:** "Det med opløsningen må gerne tjekke baglæns. For efter at 120 x 120 røg ud, så er alle 1:1 forstørret mere end der er brug. Det kommer selvfølgelig til at tage noget tid at køre dem igen, men det sparer plads på harddisken, så det okay."

**Diagnose.** 0.90.0 gør en for stor forstørrelse rød, men kun dér hvor Print-listen ser den, og den måler kun den nyeste -giga på linjer, der står i listen:
- Et værk i shoppen står kun i Print, så længe et format mangler sin printfil (`_filtrerFase`, fase 4). Alle 1:1 i shoppen er forstørret til 120 cm (14173 px) og har printfiler, så de vises slet ikke.
- Kataloget kender ikke filernes pixelmål; dem måler `print:maal` kun for de linjer, listen viser. Der er intet samlet overblik.
- Printfilen og canvas-masterens forside tages af den *største* -giga (`_printDele` sorterer efter størrelse, `vaelgPrintmaster` tager den største). Laves en ny, rigtig forstørrelse ved siden af en for stor, vælges den for store stadig, og printfilen afvises.
- *Enlarge in Gigapixel* laver `… -giga 2.tif`, når der allerede er en `-giga`, så de for store filer bliver liggende og fylder.

**Løsning.**
- **Måling bagud.** Efter hver skanning måler appen i baggrunden pixelmålene på alle -giga-filer (kun filhovedet, gemt pr. fil og mtime i kataloget, så det kun sker én gang pr. fil) og sammenligner med målet fra den nuværende prisliste. Det dækker alle faser, også Product og Shop.
- **Print viser dem.** Et værk med en for stor forstørrelse står i Print, også når det er i shoppen, med linjen rød som i 0.90.0. Øverst i Print står *12 enlargements are larger than needed (1:1 after 120 × 120 cm was dropped) · 38 GB* med *Next*, som vælger den næste for store linje. Stef sender én fil ad gangen til Gigapixel (Gigapixel er træls med flere), så arbejdsgangen er: *Next* → *Enlarge in Gigapixel* (bredden ligger i udklipsholderen) → gem i Gigapixel → *Next*. Der laves ingen samlet afsendelse.
- **Sendes igen.** *Enlarge in Gigapixel* på en beskæring, hvis -giga er for stor, lægger den for store -giga i papirkurven og laver en ny kopi med det samme navn (`Desert 1-1-giga.tif`), i stedet for `-giga 2`. Printfilen fra før bliver liggende, til den nye er lavet, så værket kan stadig printes imens. (I papirkurven kan den hentes tilbage fra Finder.)
- **Den rigtige bruges.** Printfilen og canvas-masterens forside laves af den nyeste -giga, der ikke er for stor; en for stor bruges aldrig. Når den nye printfil er lavet, laves canvas-masteren også om af sig selv (som når printmasteren skifter i 0.89.0).
- **Værket bliver hvor det er.** Et værk i Product eller Shop bliver der: den gamle printfil kan stadig printes, den er bare større end nødvendigt. *Not in Product yet* ændres ikke af det.
- Loggen skriver, hvor mange der er for store, og hvor meget plads de fylder, efter målingen.

**Testplan.**
- vitest i `printfil.test.mjs`: en -giga på 2× målet i et værk i shoppen (woo_status publish, med printfil) står i fase 4 og meldes som for stor; en ny -giga på målet ved siden af vælges af `printMaal` frem for den større; den for store ryger i papirkurven ved afsendelse til Gigapixel, og kopien får navnet uden `2`; målingen gemmes og læses ikke igen ved næste skanning.
- vitest i `canvaskanter.test.mjs`: canvas-masterens forside tages af -giga på målet, ikke af en for stor; skiftet laver masteren om.
- smoke:crop: en -giga, der er for stor (målet sat lavt i testen via prislisten, så filen er lille), giver linjen øverst i Print med antal og størrelse, *Next* vælger den, og et værk i Shop med en for stor 1:1 står i Print.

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
