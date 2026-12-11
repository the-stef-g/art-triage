# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Alle printprodukter skal have præcis de samme varianter (Stef, 11. december 2026: "Alle værker skal være 100 % ens")

**Diagnose.** Update print prices in shop (0.84.0) ændrede 2116 varianter med canvas med ramme på 69 produkter, og 2176 varianter havde allerede den rigtige pris. Ifølge prislisten har hvert format lige så mange papir- og canvasvarianter uden ramme som varianter med ramme. Den eneste undtagelse er 120 × 120, som ikke findes på papir. Der burde altså være lidt færre end 2116 uændrede varianter, men der var cirka 60 flere. Det tyder på, at nogle produkter mangler canvas med ramme. Det er formentlig produkter, der er sendt før prisliste 3.0, eller som er lavet i hånden. Andre afvigelser kan også være med. Hvilke produkter det drejer sig om, kan kun ses i shoppen. Denne session kan ikke nå shop.stefg.art, og Woo-nøglerne ligger kun på Stefs Mac.

**Løsning.**
1. Ny knap **Check print variants** i venstre kolonne i Product og Shop, ved siden af prisknapperne. Den læser kun og ændrer intet. Den gennemgår alle variable produkter i shoppen, også kladder, og sammenligner hvert produkts varianter med prislisten for de formater, værket har:
   - Formaterne tages fra værkets beskæringer, når appen kender produktet. Ellers tages de fra produktets egne Format-værdier.
   - Rapporten viser pr. produkt, hvilke varianter der mangler (format, materiale, ramme, størrelse), hvilke der er i overskud (fx Framed paper), hvilke der har forkert pris, SKU eller Prodigi-kode, og om appen kender produktet.
   - Øverst står det samlede antal, fx "63 of 69 match the price list. 6 are missing framed canvas." Det hele skrives også i loggen.
2. **Make all prints identical** kommer frem, når rapporten har fundet afvigelser. Den bruger Update all prints' eksisterende synkronisering på de afvigende produkter, som appen kender: manglende varianter oprettes, overskydende slettes, og pris, SKU, Prodigi-felter og ship_only_to sættes. Tekster, billeder og lager røres ikke. Produkter, som appen ikke kender, ændres ikke. De står i rapporten med en besked om, at værket skal sendes fra appen én gang.
3. Bagefter kører tjekket igen af sig selv, og rapporten skal sige "All 69 print products match the price list".

**Test.**
- Vitest med en attrap-shop. Et produkt mangler canvas med ramme, et har Framed paper i overskud, et har forkert SKU, et er ukendt for appen, og et er i orden. Tjekket skal rapportere præcis de fire afvigelser og ikke skrive noget. Make all prints identical skal kun skrive til de tre produkter, appen kender, og et nyt tjek skal derefter kun melde det ukendte produkt.
- Smoke: knappen står i Product.
- Stef: tryk Check print variants, send skærmbillede, tryk Make all prints identical, og tjek at rapporten siger, at alt er ens.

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
