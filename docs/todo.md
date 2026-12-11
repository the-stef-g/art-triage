# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Rapporten fra Update print prices in shop skal vise de uændrede pr. materiale (Stef, 11. december 2026)

**Diagnose.** Stef har tjekket shoppen udefra via Store API. Der er 4292 varianter og ingen dubletter: Canvas Black 1088, Canvas White 1088, Canvas None 1088 og papir 1028. Rapporten fra 0.84.0 sagde "Changed 2116 … 2176 already had the right price" og "White frame 1058, Black frame 1058 changed". De tal passer:
- 1088 − 1058 = 30 varianter med sort ramme og 30 med hvid ramme havde allerede den nye pris, da der blev trykket. Det er formentlig værker, der var sendt til shoppen med 0.84.0, for afsendelsen sætter listens priser.
- Uændrede: 1088 (canvas uden ramme) + 1028 (papir) + 60 (med ramme) = 2176.

Tallene er altså ikke byttet om. Men rapporten viste kun de ændrede pr. materiale og ikke de uændrede, og min egen forklaring om "60 for mange" var forkert. Det gjorde den nem at misforstå.

**Løsning.** Kun tekst og optælling i rapporten. Ingen ændring i, hvad knappen gør, og shoppen røres ikke.
- En linje pr. materiale med både ændrede og uændrede, fx "Canvas, Black frame: 1058 changed, 30 already right (1088)".
- Totalen sidst, fx "4292 variants on 69 products: 2116 changed, 2176 already right".
- Samme opdeling i loggen.

**Test.** Vitest: en attrap-shop med blandede varianter, hvor optællingen pr. materiale for changed og already right skal give totalerne. Stef: ingen ny kørsel mod shoppen er nødvendig.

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
