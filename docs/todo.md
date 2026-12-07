# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Minus ved hver beskæring i Crops filmstribe** (Stef). Hver beskæring i filmstriben (ikke masteren) får et lille minus i hjørnet, som minusset på formatknapperne. Det åbner den samme dialog som i dag: beskæringen, dens -giga-forstørrelser i `Edits` og dens printfil listes, og *Move to Trash* lægger dem i papirkurven. Klik på minusset vælger ikke billedet. Som i dag kan det ikke fortrydes med ⌘Z; filerne kan lægges tilbage fra papirkurven.
  Test (smoke:crop): minusset på en beskæring i striben åbner dialogen, og efter *Move to Trash* er beskæringen væk fra striben og fra `Masters`.
- **Update shop ser stadig aktiv ud, når shoppen er up to date** (Stef, 0.73.0, Wild Nature). Der står "✓ The shop has what is here.", og så er knappen faktisk slået fra; et klik gør ingenting. Men appen har ingen grå stil for almindelige knapper, der er slået fra: kun de blå (primære) bliver grå. Derfor ser *Update shop* ud præcis som *Publish*, med hånd-cursor og hover-farve. Løsning: alle knapper, der er slået fra, bliver tydeligt grå (svag tekst, ingen hover, almindelig pil i stedet for hånd) i hele appen. De steder, der med vilje viser en slået-fra knap som markeret (fx et beskåret format i Crop, rollen Original), beholder deres udseende.
  Test (smoke): *Update shop* på et værk, der er up to date, er slået fra og har en anden farve end *Publish*.
- **Claude finder på en serie** (Stef, 0.73.0, Allium Ampeloprasum: "Part of the series Genus"; der har aldrig været en serie Genus, og værket har aldrig været i en). Når værket ikke er i en serie, nævner beskeden til Claude slet ingen serie, men prompten siger "when a series is given, always name it … for instance 'part of the series'". Claude har så selv fundet på en serie ud fra titlen (Allium er en planteslægt, en *genus*). Løsning:
  1. Beskeden siger udtrykkeligt "Series: none. Do not mention a series." når værket ikke er i en serie, og prompten får reglen "Never name a series unless one is given. Never work out a series from the title: a genus, a family or a place in the title is not a series." Stefs regel står fast: et værk er kun i en serie, når titlen slutter på 01, 02, 03 eller 04 (eller når han selv har sat det i en), og det er kun appen, der fortæller Claude serien.
  2. Appen tjekker svaret: står ordet *series* i beskrivelsen af et værk uden serie, gemmes teksten med en advarsel under beskrivelsen ("The description mentions a series, but the work is in none"), så Stef ser det.
  3. Et værk, der faktisk forlader en serie, får også advarslen, hvis teksten stadig nævner den gamle serie (og teksterne skrives igen af Claude, når Stef ikke selv har rettet i dem).
  Test: beskeden til Claude for et værk uden serie siger "Series: none"; en beskrivelse med "series" på et værk uden serie giver advarslen.
- **Teksterne bruger ikke det, titlen siger** (Stef, Allium Ampeloprasum: titlen er plantens latinske navn, men beskrivelsen siger bare "a dense sphere of small buds"). Titlen sendes til Claude, og reglerne siger, at titlen er en kendsgerning, men intet om at *bruge* den. Løsning: en ny regel i prompten: når titlen navngiver motivet (en plante, et dyr, et sted, en bygning, også på latin), er det det, billedet viser, og beskrivelsen og alt-teksten kalder det ved navn ("an allium ampeloprasum", "the flower head of an Allium ampeloprasum"). Et latinsk navn skrives præcist som i titlen; et dansk eller engelsk navn må kun tilføjes, når Claude er sikker ("wild leek"). En titel, der ikke navngiver motivet (*Golden Hour*, *Wild Nature*), bruges ikke som navn på det.
  Test: prompten har reglen; et svar uden navnet giver ikke en advarsel (Claude kan ikke tvinges), men Stef kan se resultatet med Write texts.
- **Serier kommer kun fra titlen** (Stef: "Jeg har ikke brug for at lave serier manuelt"). Et værk er i en serie, når og kun når titlen slutter på 01, 02, 03 eller 04, og mindst to værker deler navnet foran (*Desert Canyon 01*, *Desert Canyon 02* er serien *Desert Canyon*). Løsning:
  1. *New series …*, valget af serie i højre kolonne (Sort og Product) og *Rename* og *Delete* ved serierne i sidepanelet fjernes. Højre kolonne viser serien som tekst ("Series: Desert Canyon, from the title"). En serie skifter navn ved, at værkerne får en ny titel.
  2. Én gang ved opstart bliver alle serier automatiske: et værk, hvis titel ikke passer til dets serie, tages ud, og en serie med under to værker fjernes. Seriernes intro, skabelon og farve bliver på de serier, der er tilbage. Appen skriver i loggen, hvilke værker der blev taget ud af hvilke serier.
  3. Et værk, der forlader en serie, får teksterne skrevet igen uden serien (punktet ovenfor), og *Update shop* fjerner serien fra produktet i shoppen. I dag rører appen ikke serien i shoppen, når værket ikke har nogen.
  Test: et værk, der var sat i en serie med en titel uden nummer, er ude af den efter opstart; en serie med ét værk tilbage er væk; at sende et værk uden serie sender en tom serie til produktet.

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
