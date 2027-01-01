# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Product: mål med komma.** Skulpturens målfelter skal bruge dansk komma (`4,5`), både når man skriver, og når tallet er gemt. I dag kan man godt skrive komma, men feltet skifter til punktum bagefter (`4.5`), og hjælpeteksten nævner `17.5`. Teksten til shoppen skal stadig have punktum (`H 30 × W 8 × D 4.5 cm`), for den læser sitet. Punktum skal stadig kunne skrives.
- **Product: Write texts skal virke ved første klik.** Når man har skrevet noter og trykker på knappen, gemmes noterne, og så forsvinder linjen "Write your notes first …" over knappen (kun ved skulpturer). Knappen hopper op, mens musen er nede, og klikket rammer ved siden af. Knappen skal blive stående (linjen flyttes ned under knappen eller beholder sin plads), og de nyskrevne noter skal være gemt, før Claude spørges. Test i den rigtige app: skriv noter, klik én gang, og teksterne bliver skrevet ud fra de nye noter.
- **Shop: FluentAuth må ikke spærre appen.** Appen sender WooCommerce-nøglen som Basic auth. WordPress prøver den først som application password, og FluentAuth tæller hvert forsøg som et fejlet login, selv om nøglen virker i WooCommerce. Efter for mange spærres adressen, og så afvises uploadet til mediebiblioteket ("not allowed to create posts as this user"). Rettelse: brug WordPress-loginet (application password) også til `/wc/v3`, når det er sat, og WooCommerce-nøglen kun uden det. Prøves mod den rigtige shop med ét værk, før resten sendes. Fejlteksten skal også nævne, at et sikkerhedsplugin kan have spærret adressen.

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
