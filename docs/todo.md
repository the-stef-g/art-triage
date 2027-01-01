# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Shop: farve på knapperne, når der er noget at sende.** *Update shop texts* (venstre kolonne) får fasens farve, når appens faste tekster er andre end dem, der sidst blev sendt, og er ellers almindelig. Appen husker et aftryk af teksterne, når de er sendt uden advarsler. Første gang findes intet aftryk, og så regnes teksterne fra 30. oktober 2026 som sendt. *Update all changed (n)* får samme farve, når den kan trykkes på; den vises kun, når der er ændrede værker. Begge knapper kan stadig trykkes på som nu.
- **Product/Shop, højre kolonne: plads til upload-status.** Tjeklisten under *Ready for the shop* skal stå i 2 kolonner, så 8 punkter fylder 4 linjer. *Show in Finder* flyttes op på samme linje som shopknapperne (*Update shop* og *Remove from shop*, eller *Send to shop*), efter dem. De tre er lige for brede til kolonnen, så afstanden inde i knapperne gøres lidt mindre, så de ikke knækker til to linjer. Shopkøen rykker op under dem. Test i appen: køens fremdrift kan ses uden at scrolle i et vindue på størrelse med Stefs.
- **Skulpturer: kontrast mellem baggrund og skulptur.** Claude vælger i dag *Section colour* ud fra billedet, uden nogen regel om kontrast, så en mørk skulptur kan få en næsten lige så mørk baggrund. Ny regel for skulpturer med gennemsigtig baggrund: appen måler lysheden langs skulpturens kant (medianen af de synlige pixels tættest på det gennemsigtige) og kræver mindst 3:1 mod farven (WCAG's formel). Er der mindre, beholder appen farvens tone og gør den lysere eller mørkere, til den passer; den vælger den retning, der kræver mindst. Claude får også reglen at vide. En farve, Stef selv har valgt, ændres aldrig; der vises en linje med kontrasten og en knap, der retter farven. Det samme gælder skulpturer, der allerede har en farve. En rettet farve kommer først på sitet med *Update shop*. Tests med opdigtede klodser: mørk, lys og mellemtone.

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
