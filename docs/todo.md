# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Fejl: et nyt navn på værket mister dets canvas-kanter

Stef gav et værk et nyt navn i Product. Bagefter stod dets kanter til at skulle laves forfra.

**Diagnose.** Mappen i *Canvas edges* og filerne i den hedder det samme som værkets titel (`beskaeringer()`: `join(this.mappe, titel)`). `work:omdoeb` omdøber værkets mappe i *Approved* og filerne i den, men ikke mappen i *Canvas edges*. Appen leder derfor efter kanterne under det nye navn og finder intet. Næste gang `_kanterAuto` kører, laver `forbered()` nye input under det nye navn og nulstiller rækken i `canvas_kanter`, så godkendelsen også er væk. De færdige filer (udvidet fil og Gigapixel-fil) er ikke slettet: `ryd()` rører ikke en mappe, den ikke kender navnet på, så de ligger stadig under det gamle navn. Canvas-masteren ligger i værkets *Print files* og er fulgt med.

**Løsning.**
- Kanterne følger titlen: mappen i *Canvas edges* og filerne i den (`input`, `expanded`, `canvas-giga…`) får det nye navn, `rejected/` flytter med, og `job.json` skrives om. Status, godkendelse og mål bliver stående. Stierne `kant_kilde` og `master_kilde` i kataloget rettes, så canvas-masteren ikke laves om uden grund.
- Det gælder, uanset hvordan navnet ændres: Product, Sort, Edit, Crop, Master-dialogen, kun titlen uden filerne, og Fortryd. Kataloget husker derfor, hvilken titel kanterne ligger under, og appen sammenligner den med den nuværende, både lige efter en omdøbning og før `forbered()`.
- Kan en fil ikke flyttes, eller ligger der allerede færdige kanter under det nye navn, overskrives intet. Der laves heller ikke nye input oven i, og loggen siger hvorfor.
- **Værker der allerede er ramt, repareres af sig selv.** Appen ser efter mapper i *Canvas edges*, som intet værk hedder. Er input-billedet i en af dem det samme som input til en beskæring uden kanter, hører de sammen, og filerne flyttes over. Findes canvas-masteren i *Print files*, var kanterne godkendt, og de bliver godkendt igen. Ellers står de i *Needs review*. Passer billedet ikke præcist, eller passer det til flere værker, røres mappen ikke.

**Test.**
- Unit: nyt navn med godkendte og forstørrede kanter giver samme status, ingen nye input, og canvas-masteren laves ikke om; kun titlen ændret; Fortryd og Gentag; kun store og små bogstaver ændret; det nye navn har allerede en mappe; en fil der ikke kan flyttes.
- Unit, reparation: et ramt værk får sine kanter tilbage som godkendt; uden canvas-master som *Needs review*; et andet billede og to ens billeder røres ikke.
- smoke:crop: et værk med godkendte kanter får nyt navn i appen, og Canvas viser det stadig som *Approved* uden noget i *Ready for AI*.

### Kasserede beskæringer: filerne slettes i stedet for at blive gemt

Stef så ved sidste kørsel med Firefly, at nogle kasserede beskæringer stadig lå der, selvom der ikke blev lavet kanter på dem. De skal slettes, for de fylder bare på harddisken.

**Diagnose.** Når en beskæring fjernes i Crop, går beskæringen, dens forstørrelse, printfil og canvas-master allerede i papirkurven (`crop:delete`). Dens filer i *Canvas edges* gør ikke: `ryd()` flytter input, udvidet fil og canvas-giga til `rejected/` i værkets mappe, hvor de bliver liggende for altid. Afviste og forældede kanter havner samme sted (`afvis()`, `forbered()`). Desuden:
- `ryd()` genkender kun canvas-giga som `.png`, så Gigapixels `.tif` og `.jpg` bliver liggende.
- Kasseres et helt værk (`work:discard`), bliver dets mappe i *Canvas edges* liggende.

**Løsning.**
- Filerne går i papirkurven, som alt andet appen sletter, i stedet for i `rejected/`. Pladsen er fri, når papirkurven tømmes. Det gælder en fjernet beskæring, et format der er slået fra, *Reject*, og kanter der er forældede efter en ny beskæring. Alle filtyper fra Gigapixel er med.
- Kasseres et værk, går dets mappe i *Canvas edges* også i papirkurven.
- De `rejected/`-mapper der allerede ligger i *Canvas edges*, går i papirkurven én gang, og loggen siger hvor mange filer og hvor meget de fyldte. Det sker først, når reparationen af omdøbte værker er kørt.
- **Kun det der er kasseret.** Er værket ikke længere et fotografi, eller mangler beskæringens fil bare lige nu, slettes intet; opgaven tages kun ud af `job.json`. En mappe appen ikke kender, røres ikke. Slår man kun et format fra, bliver selve beskæringen i *Masters*, så den kan slås til igen.
- Kan en fil ikke komme i papirkurven, bliver den liggende, og loggen siger det. Teksterne om `rejected/` i appen og README rettes.

**Test.**
- Unit: fjernet beskæring, format slået fra, Reject og ny beskæring sender de rigtige filer (også `.tif`) i papirkurven, og de andre formater er urørte; ændret kategori og en manglende fil sletter intet; kasseret værk tager mappen med; oprydningen af gamle `rejected/` sker kun én gang og efter reparationen; en fejl i papirkurven lader filen ligge.
- smoke:crop: fjern en beskæring med kanter; dens filer er væk fra *Canvas edges*, og der er ingen `rejected/`.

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
