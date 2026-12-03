# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Keywords altid med små bogstaver.** Et keyword gemmes med små bogstaver, også når Stef skriver det med stort (*Sunset* bliver *sunset*), og forslagene viser dem med små. Det gælder også Claudes keywords og seriens fælles ord. Keywords der allerede findes med store bogstaver, laves om til små, næste gang biblioteket åbnes; findes ordet i forvejen med små på samme fil, bliver de til ét.

- **Product: Photography giver selv Technique *Photography*.** Når Category sættes til Photography, og Technique er tom, skriver appen *Photography* i Technique. En teknik Stef selv har skrevet, røres ikke. Værker der allerede er Photography med tom Technique, får den også, og det kommer med i shoppen ved næste Update shop.

- **Keywordet *nature* på naturbilleder.** Claudes regler for keywords får en linje mere: viser billedet naturen (landskab, hav, kyst, skov, himmel, solnedgang, blomster og lignende), er *nature* et af ordene. Ikke på billeder af dyr (de får *animal*, som i dag), byer, bygninger, mennesker eller abstrakte motiver. Det gælder nye masters. Masters der allerede har keywords, får det først, når Stef trykker *Analyse everything again* under Keywords (det koster lidt hos Claude for hvert billede).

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
