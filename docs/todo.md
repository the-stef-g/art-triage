# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Keywords må ikke modsige værkets titel og tekst.** *Daylight Moon* fik *night*, fordi Claude kun ser billedet (en måne) og ikke ved, at titlen og beskrivelsen siger daylight og daytime. Nyt: når en master sendes til Claude for keywords, sendes værkets titel og beskrivelse med, og reglerne siger, at et ord aldrig må modsige dem (fx *night* på et billede taget om dagen). Har værket endnu ingen tekst, sendes kun titlen. Gælder nye keywords og *Analyse again*; *Daylight Moon* rettes med *Analyse again* eller ved at fjerne *night*.

- **Keywords: en farve der fylder billedet, kommer altid med.** *Det Gamle Rådhus 15* mangler *green*, selvom det store grønne tag fylder meget. Farvetjekket lægger i dag kun en farve på, hvis Claude selv har foreslået en farve, og Claude udelader tit farven. Nyt: appen lægger selv de farver på, der fylder mindst en femtedel af billedet (højst to, den største først), også når Claude ikke har nævnt nogen farve. Det gælder kun egentlige farver (red, orange, yellow, green, blue, turquoise, purple, pink, brown); grey, white, black og beige kommer kun med, når Claude selv har foreslået dem, så en grå himmel ikke giver *grey* på alt. Masters der allerede har keywords, tjekkes én gang igen. Stefs egne ord røres ikke, og fjerner han en farve, kommer den ikke igen på den fil.

- **Fejl: *nature* på bygninger.** *Det Gamle Rådhus 15* fik *nature*, fordi det også har et naturord (fx *sky* eller *tree*). Rettelse: har en master et ord for noget bygget (architecture, building, house, church, city, street, town, village, bridge, harbour, lighthouse, tower, castle, roof, people, portrait og lignende), lægger appen ikke *nature* på, selv om der også er himmel eller træer. Den *nature*, appen allerede har lagt på sådanne værker, fjernes én gang. Et *nature* Stef selv har skrevet, røres ikke.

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
