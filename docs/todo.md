# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Update shop kan trykkes, selvom værket er up to date** (Stef, 0.72.0). Knappen låses kun, når værkets fingeraftryk er det samme som ved sidste afsendelse. Lige efter en afsendelse passer de, men to ting kan få appen til at tro, at værket er ændret:
  1. Værker, der blev sendt før 0.72.0, har intet gemt aftryk. De står derfor altid som ændrede, og knappen er blå. Løsning: én gang ved opstart gemmes det nuværende aftryk for de værker, der allerede er sendt. Appen går altså ud fra, at shoppen har det, der står i appen nu. Har Stef rettet noget efter sidste afsendelse og før 0.72.0, skal han selv trykke Update shop for det værk.
  2. Søgeordene indgår i aftrykket i den rækkefølge, databasen giver dem. Ord med samme score (fx alle Stefs egne) har ingen fast rækkefølge, så aftrykket kan skifte, uden at noget er ændret, fx efter at appen har rettet ord til små bogstaver. Løsning: ordene sorteres i aftrykket, og listen fra databasen får en fast rækkefølge (ordet selv som sidste kriterium).
  Test: et sendt værk uden aftryk står som up to date efter opstart, og det samme værk med ordene i en anden rækkefølge står stadig som up to date.

- **Titlen kan ændres i Sort og Edit** (Stef). I dag er der et Title-felt i Edit, men kun for godkendte værker, ikke for kandidater, og Sort har intet. Løsning:
  - Sort: et Title-felt under Rating for et godkendt billede. Det virker som i de andre faser: titlen og filnavnene følges ad, og appen viser omdøbningen, før den sker. Ubedømte og kasserede billeder har ingen titel; de har bare deres filnavn.
  - Edit: Title-feltet vises også for en kandidat. Kandidatens filer i Candidate-mappen omdøbes på samme måde (navnet op til første bindestreg), så titel og filnavn også her er det samme.
- **Påmindelse om titlen, når der trykkes Master** (Stef). Master åbner en lille dialog: "The work is called «X». Is the title right?" med titlen i et felt. Enter eller *Make master* laver masteren med den titel. Er titlen rettet i feltet, omdøbes værket først (som ellers), og så laves masteren, så den får det nye navn. *Cancel* gør ingenting. Flere valgte værker: dialogen viser titlerne i en liste og spørger én gang.
  Test: Master med en rettet titel giver en master med det nye navn i den omdøbte mappe; Cancel laver ingen master.
- **Filmstribe i Edit** (Stef). Som i Sort: en stribe under både gitteret og den store visning med Edits billeder i samme rækkefølge som gitteret, det aktive billede markeret og holdt i midten. Klik vælger billedet; pilene går videre i striben, også i den store visning. Kandidater får deres gule markering, som i gitteret. Striben viser det, der står i Edit lige nu (mappe, serie og filtre gælder også her), så den ikke springer ud af fasen.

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
