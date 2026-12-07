# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Søgeord med store bogstaver i shoppen** (Stef). Appens søgeord er små bogstaver (siden 0.68), men i shoppen står de stadig med store. To grunde:
  1. Når et værk sendes, leder appen efter et tag med samme navn uden at skelne mellem store og små bogstaver. Den finder det gamle tag *Sunset* og bruger det, så produktet får *Sunset* igen. Tags i WooCommerce har ét navn hver (*Sunset* og *sunset* er det samme tag), så det er tagget selv, der skal omdøbes.
  2. Værker sendt før søgeordene blev små, fik i 0.73.0 deres fingeraftryk fra appen, som den så ud da. Derfor står de som up to date, selvom shoppen har de gamle tags.
  Løsning:
  - Når appen sender et værk og finder et tag, der kun adskiller sig ved store og små bogstaver, omdøber den tagget i shoppen til appens ord (*Sunset* bliver *sunset*). Det gælder så alle produkter med det tag på én gang.
  - En ny knap **Lowercase all tags** i venstre kolonne i Product og Shop (under Update all prints) går alle shoppens produkt-tags igennem og omdøber dem med store bogstaver til små. Det retter alle produkter uden at sende dem igen. Tekster, billeder og priser røres ikke. Knappen siger bagefter, hvor mange tags der blev rettet.
  Test: et tag *Sunset* i shoppen bliver omdøbt til *sunset*, når et værk med *sunset* sendes; knappen omdøber alle tags med store bogstaver og lader dem med små være.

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
