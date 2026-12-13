# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### En ny prisliste skal ikke markere værkerne som ændret (Stef, 13. december 2026)

**Diagnose.** Efter 0.86.0 står der *Update all changed (71)* i Shop, selvom ingen af værkerne er ændret. Årsagen er, at appen husker et aftryk af det, den sendte for hvert værk (`vaerkAftryk` i `electron/lib/shop.mjs`), og prislistens version (`priser: PRISLISTE.version`) indgår i det aftryk. Når prislisten går fra 3.1 til 3.2, ændres alle aftryk, og hvert værk i shoppen ser ændret ud.

Det var nyttigt, før appen havde knapper til priserne. Nu klarer *Turn off retired sizes*, *Update print prices in shop*, *Check print variants* og *Make all prints identical* priser og varianter uden at sende værkerne igen. Markeringen giver derfor kun støj og skjuler de værker, der faktisk er ændret.

**Løsning.**
1. Prislistens version fjernes fra aftrykket. Kun værkets egne data tæller: felter, tekster, serie, søgeord og billeder.
2. De gemte aftryk opgraderes én gang ved åbning, på samme måde som `opgraderAftryk`, og det huskes i meta `aftrykV3`. Appen regner hvert værks aftryk på den gamle måde med versionerne 3.0, 3.1 og 3.2. Passer et af dem med det gemte, regnes aftrykket om uden version. Passer ingen, er værket faktisk ændret og bliver stående som ændret.
3. README: afsnittet om aftrykket opdateres. Der skal stå, at en ny prisliste ikke markerer værker, og at priser og varianter klares med knapperne i Prices.

**Test.**
- Vitest: et værk sendt med 3.1 og ikke ændret siden er ikke ændret efter opgraderingen. Et værk med en ny beskrivelse efter afsendelse er stadig ændret. En ny prisliste markerer ingen værker.
- Stef: efter opdateringen viser *Update all changed* kun de værker, der faktisk er rettet siden sidste afsendelse, eventuelt ingen.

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
