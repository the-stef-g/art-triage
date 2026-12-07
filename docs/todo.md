# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas-kanter (spec "Canvas-kanter i Art Triage", version 1.0, 7. december 2026)

Hele specifikationen er Stefs. Her står, hvordan den passer på appen, hvad der skal bygges, og de steder, hvor den støder mod det, appen gør nu.

**Det appen har i dag, som specifikationen bygger på:**
- `src/printmaal.js` har `mindsteCanvas(format)`. Den finder den mindste canvas-størrelse ud fra prislisten (`prisliste.json`), også for liggende formater. Den bruges til kantberegningen, så intet hardcodes.
- `CANVAS_KANT_CM = 4.5` i samme fil tegner i dag lærredets kant i Crop. Specifikationen siger 4,0 cm. Se afklaring 1.
- Printfilen laves af `lavPrintfil` (`printfil.mjs`) fra den største af beskæringen i `Masters` (`Wet Red 3-2.tif`) og dens Gigapixel-forstørrelse i `Edits` (`Wet Red 3-2-giga.tif`). Den gemmes som en 8-bit sRGB JPEG i `Print files`. Specifikationens "printmaster" er her den samme kilde: den største af beskæringen og forstørrelsen. Se afklaring 2.
- "Print slået til" er, at værket ikke er Paintings eller Sculptures (`work.prints`), og at formatet ikke er slået fra i Crop (`formater_fra`).

**Hvad der bygges:**

1. **Indstilling og mappe.** Indstillingen *Canvas edges folder* har standarden `~/Claude/Projects/stefg.art/kanter/` (gemt i `Settings`) og vises i Print-sidebjælken med *Choose …*. Desuden indstillingerne *Edge width* (4,0 cm) og *Extra margin* (0 cm). Én mappe pr. værk med titlen som navn. Filerne hedder `<Titel> <format med x> input.jpg` og `… expanded.png`. Der er én `job.json` pr. værk.
2. **Input og job.json.** Til hver beskæring i et printformat på et værk med prints laver appen `input.jpg`: lang side 2560 px, sRGB, JPEG kvalitet 92. Det sker af sig selv efter hver scanning, som `_autoPrint`, og med knappen *Prepare canvas edges*. `job.json` har pr. beskæring: format, inputstørrelse, kantbredde i px pr. side (`kort side × kant-cm / korteste side i cm af mindste canvas`, fx 1707 × 4 / 30 = 228), mindste canvas-størrelse og status. Beskæres der om, så input er ældre end beskæringen, laves input igen, en eventuel expanded- eller canvas-master flyttes til `rejected/`, og status går tilbage til *Ready for AI*.
3. **Status.** Statussen gemmes i en ny tabel `canvas_kanter` (billed-id, format, status, kantbredde, inputstørrelse, afvigelse, tidspunkt). *Missing* og *Ready for AI* ses af filerne. *Needs review* sættes, når `expanded.png` findes. Appen tjekker mappen ved hver scanning, ved *Check folder* og med en watcher på kanter-mappen, da den ligger uden for biblioteket. *Approved* og *Rejected* sætter Stef. *Rejected* flytter expanded-filen til `<Titel>/rejected/` med tidspunkt i navnet, så intet overskrives, og status går tilbage til *Ready for AI*.
4. **Listen "Canvas edges".** Den står i sidebjælken i 4 Print og viser antallet i hver status og værkerne under hver. Et klik vælger værket. *Copy ready list* kopierer navnene på dem, der står som *Ready for AI*, fx `Wet Red 3x2`, én pr. linje, så listen kan gives til Claude i Cowork.
5. **Kontrol af en expanded-fil.** Den forventede størrelse er inputstørrelsen plus 2 × kantbredden i hver retning. Har filen samme forhold (±0,5 %), skaleres den til den forventede størrelse. Ellers vises en fejl i panelet, og statussen bliver ikke *Needs review*. Forsiden skæres ud og sammenlignes med input: gennemsnitlig absolut afvigelse pr. kanal (0–255). Er den over 10, vises en advarsel: *The front has moved (difference 14); there may be a step at the edge*.
6. **Forhåndsvisning og godkendelse.** Den ligger i Print-panelet i Inspector pr. beskæring med *Needs review*:
   - hele filen med en stiplet linje om forsiden;
   - en enkel 3D-visning af lærredet med CSS 3D (forsiden, højre side og toppen, set skråt), hvor siderne er filens kanter;
   - *Approve* og *Reject*.
7. **Canvas-master ved Approve.** Den udvidede fil skaleres op, så forsiden får printmasterens fulde opløsning (Lanczos). Printmasteren lægges ovenpå som forside, pixel for pixel, og gemmes som TIFF: 16 bit, hvis printmasteren er 16 bit, ellers 8 bit, med printmasterens ICC-profil. Den gemmes i værkets `Print files` som `<Titel> <format> canvas.tif` (se afklaring 2). Den sendes aldrig til shoppen. Kataloget skal se den som en canvas-master og ikke som en printfil eller en version.
8. **Export canvas file.** Knappen står i Print-panelet. Man vælger beskæring og canvas-størrelse ud fra prislisten (fx 3:2, 60 × 90 cm). Appen udskærer forsiden plus kant og margin på hver side: kant i px = `forsidens korte side × kant-cm / størrelsens korte side i cm`. Filen gemmes i `kanter/<Titel>/print/<Titel> <format med x> <b>x<h> canvas.tif`. Kantbredde og margin er indstillinger. Prodigis krav er ikke bekræftet. Se afklaring 3 om filstørrelsen.
9. **Send to shop** blokeres ikke. Har en printbeskæring ikke *Approved*, viser shoppanelet advarslen *Canvas edges missing for 2:3, 1:1*.
10. **README:** et afsnit om Canvas edges og om, hvilken mappe der skal forbindes i Cowork.

**Test:**
- vitest:
  - kantbredden (3:2, 2560 × 1707 → 228; 1:1, 2:3, 1:2, 2:1 fra prislisten; ingen hardcodede størrelser);
  - størrelseskontrollen: rigtig størrelse godkendes, samme forhold skaleres, forkert forhold afvises;
  - afvigelsen: 0 for en uændret forside, over 10 når forsiden er flyttet;
  - forsiden i canvas-masteren er identisk med printmasteren pixel for pixel, i 8 og 16 bit, med samme ICC-profil;
  - eksporten har de rigtige mål;
  - statusserne følger filerne, og *Rejected* flytter filen;
  - en ny beskæring nulstiller statussen;
  - `job.json` har felterne.
- Smoke: Print-sidebjælken viser *Canvas edges* med antal. En falsk expanded-fil (input med spejlede kanter) i mappen giver *Needs review* efter *Check folder*, forhåndsvisningen med 3D-lærredet vises, og *Approve* giver en canvas-master. Shoppanelet advarer om manglende kanter.

## Venter på en afklaring

Canvas-kanter:
1. **4,0 eller 4,5 cm?** Crop tegner i dag kanten med 4,5 cm (`CANVAS_KANT_CM`, "Prodigi printer lidt større"). Specifikationen siger 4,0 cm (3,8 + 0,2). Forslag: én indstilling på 4,0 cm, som også Crop bruger.
2. **Hvor ligger canvas-masteren?** "Ved siden af printmasteren" er enten `Masters` (beskæringen) eller `Edits` (`-giga`), og filer dér bliver læst som versioner af værket. Forslag: i værkets `Print files` som `<Titel> <format> canvas.tif`, sammen med printfilen.
3. **Filstørrelsen ved eksport.** En 16-bit TIFF af et 120 × 120 cm lærred med kanter er over 1 GB. Prodigi tager højst 300 MB, og printfilerne er derfor 8-bit JPEG i dag. Forslag: eksporten er 8-bit sRGB TIFF (LZW) og advarer, hvis den er over 300 MB. Canvas-masteren beholder 16 bit.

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
