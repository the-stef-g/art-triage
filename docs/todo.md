# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edges: filerne samles i biblioteket, på engelsk

Stef: "Allium Sti... jeg kan ikke finde filen ...!?", og efter forklaringen: "ja, læg dem i Print files. Burde Kanter mappen ikke også ligge i Stef G Art mappen, i stedet at sprede det ud over det hele. Og husk, at det skal være på engelsk."

- *Diagnose:*
  - Eksporten gemmes i `~/Claude/Projects/stefg.art/kanter/<Titel>/print/` (specifikationens punkt 8), ikke i værkets `Print files`, hvor printfilen og canvas-masteren ligger. Beskeden viser kun filnavnet, og *Show in Finder* åbner værkets mappe.
  - Arbejdsmappen til Firefly ligger uden for biblioteket (`STANDARD_MAPPE` i `canvasKanter.mjs`) og hedder `kanter`, på dansk.
- *Løsning:*
  1. *Export canvas file* gemmer i værkets `Print files`: `Approved/<værk>/Print files/<Titel> 1x1 30x30cm canvas.tif`. `print/`-undermappen bruges ikke mere. Beskeden får en *Show file*-knap (`shell.showItemInFolder`, ny IPC `kanter:visFil`).
  2. Arbejdsmappen ligger i biblioteket og hedder **`Canvas edges`**: `<bibliotek>/Canvas edges/<Titel>/` med input, expanded, `job.json` og `rejected/`. `Canvas edges` kommer i `IGNORED_DIRS` (`util.mjs`), så den aldrig bliver skannet, heller ikke uden mappestruktur. Indstillingen *Folder* bliver, men standarden er bibliotekets mappe.
  3. Flytning én gang (meta `kanterFlyttet`), når biblioteket åbnes: står indstillingen på den gamle standard eller er tom, flyttes indholdet af `~/Claude/Projects/stefg.art/kanter/` til `<bibliotek>/Canvas edges/` (mappe for mappe; en mappe der findes begge steder, flettes fil for fil, og en fil der findes begge steder, bliver i den gamle). Filer i `<Titel>/print/` flyttes til værkets `Print files`, når værket kan findes, ellers bliver de. Indstillingen ryddes, så standarden gælder. En mappe Stef selv har valgt, røres ikke. Bagefter står der i loggen, hvad der er flyttet.
  4. Tekster: README og panelets tekster siger `Canvas edges`-mappen i biblioteket, og at Claude skal have adgang til den (den nye sti).
- *Test:*
  - Vitest: eksporten ligger i `Print files` med navnet med cm; standardmappen er `<bibliotek>/Canvas edges`; flytningen flytter input, expanded, job.json og rejected, lægger `print/`-filer i `Print files`, rører ikke en selvvalgt mappe, og kører kun én gang; `Canvas edges` skannes ikke (en jpg dér bliver ikke et billede).
  - Smoke: eksport gemmer i `Print files`, *Show file*-knappen er der, og der er ingen `kanter`-mappe.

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
