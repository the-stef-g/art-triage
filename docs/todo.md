# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edges: den eksporterede fil er svær at finde

Stef: "Allium Sti... jeg kan ikke finde filen ...!?" (efter *Export canvas file* med ✓ og målene).

- *Diagnose:* Filen gemmes i kanter-mappen, ikke i værkets mappe: `~/Claude/Projects/stefg.art/kanter/Allium Stipitatum/print/Allium Stipitatum 1x1 30x30cm canvas.tif`. Beskeden viser kun filnavnet. *Show in Finder* lige under (i værkpanelet) åbner værkets mappe med Original, Edits, Masters og Print files, og *Open folder* i panelet åbner værkets kanter-mappe, ikke `print/`. Ingen af dem viser filen.
- *Løsning:* Efter eksporten står knappen *Show file* ved beskeden (`shell.showItemInFolder` på filen, ny IPC `kanter:visFil`), og beskeden siger hvor: "in canvas edges › Allium Stipitatum › print". Knappen er der også, når filen fandtes i forvejen.
- *Test:* Smoke: efter eksporten er der en *Show file*-knap ved beskeden, og `kanter:visFil` kaldes med filens sti (stien tjekkes; Finder åbnes ikke i testen).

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
