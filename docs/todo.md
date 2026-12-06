# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Product: alt-teksten kan læses helt.** Feltet *Alt text* er i dag to linjer højt, så en længere tekst skal rulles eller trækkes større. Nyt: feltet vokser med teksten, så hele alt-teksten altid står fremme, også mens Stef skriver, og bliver mindre igen, når teksten bliver kortere (mindst to linjer).

- **Keywords: ingen *fish* på muslinger og andre dyr, der ikke er fisk.** Claude gav en musling (clam) ordet *fish*. Claudes regler får en linje: et dyr nævnes ved det, det er, og kun et dyr der er en fisk, får *fish*. Muslinger, østers, snegle og konkylier får *shell* (og *clam* eller *mussel*, når det er tydeligt), krabber *crab*, hummere *lobster*, blæksprutter *octopus* eller *squid*, og vandmænd *jellyfish*. Gælder nye masters; et værk der allerede har *fish* forkert, rettes med *Analyse again* eller ved at fjerne ordet.

- **Keywords: farver tjekkes mod billedet.** Claude gav værket *Clam* farven *blue*, selvom der er meget lidt blå i det. Reglen siger allerede, at farven skal fylde billedet, men Claude følger den ikke altid. Nyt: appen måler selv farverne i masteren (et lille udsnit af pixlerne, delt i farvelistens farver: red, orange, yellow, green, blue, turquoise, purple, pink, brown, beige, grey, black, white, gold, silver), og en farve fra Claude, der fylder under ca. en femtedel af billedet, fjernes. Fylder ingen af Claudes farver nok, men en anden farve gør, kommer den på i stedet. Stefs egne farveord røres ikke. Tjekket gælder nye keywords og *Analyse again*; masters der allerede har en forkert farve, rettes én gang, når biblioteket åbnes.

- **Keywords: kun relevante ord, så mange som giver mening.** Antallet er ikke målet: et billede med meget i kan få mange ord, et med ét tydeligt motiv måske kun ét. Reglerne siger tydeligt, at hvert ord skal være et, en kunde ville søge på for netop det billede, og at Claude ikke skal fylde op for at nå et antal; et ord Claude er i tvivl om, udelades. Sæson og farve kommer kun med, når de springer i øjnene. Appens egne tilføjelser følger samme tanke: *nature* kun ved et naturord, farven kun når den fylder billedet (se farvetjekket).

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
