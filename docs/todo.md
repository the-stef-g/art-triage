# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Én edit-fil kan slettes for sig** (Stef: at kassere en -paint-fil kasserer originalen og de andre edits). I dag er X i Edit altid hele værket: et godkendt værk går gennem *Discard work*, og en kandidat kasseres med alle sine redigeringer. Løsning:
  - X på en edit-fil (en fil i værkets `Edits`, eller en kandidats redigering ved siden af den i `Candidate`, også i Sort) sletter kun den fil. En dialog viser filen ("Move «Ahl Beach-paint.psd» to the Trash? The original and the other edits stay."), og *Move to Trash* (Enter) lægger den i papirkurven. En edit er lavet ud fra originalen, så den går i papirkurven og ikke i `Discarded`.
  - Under *This file is* i Edit får en edit-fil knappen **Delete this edit**, der gør det samme.
  - X på originalen (eller kandidaten selv) og knappen *Discard work* er som i dag: hele værket.
  - Er edit-filen kilde til masteren, siger dialogen det; masteren bliver liggende.
  Test: X på en -paint-fil i Edits lægger kun den i papirkurven; originalen og de andre edits er der stadig, og værket står stadig i Edit. Det samme for en kandidats redigering.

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
