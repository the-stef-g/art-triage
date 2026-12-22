# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Print: hvert værk samlet, med beskæringer og canvas-kanter

Stef skal bruge den samme model i Gigapixel til alle værkets filer, og kan ikke huske hvilken, når de står hver for sig.

**Diagnose.** Print er to lister. Først alle værkers beskæringer (`PrintList`), og nederst alle værkers canvas-kanter for sig (`KantGigaLinjer`, "Canvas edges for Gigapixel"). Et værk med tre beskæringer og to kanter står derfor to steder med alle de andre værker imellem. Med *Modified* som sortering kan også værkets beskæringer ligge spredt, for de sorteres hver for sig efter filens dato.

**Løsning.**
- Én liste, delt op efter værk. Hvert værk får en overskrift med navnet og hvor langt det er (*Withered Fern · 3 of 5 enlarged*). Under den står beskæringerne, og så værkets canvas-kanter i samme rækkefølge.
- Værkets **originale beskæring** står først: den, hvis format ligger tættest på masterens egne proportioner (en master i 2:3 giver 2:3 først). Resten følger i formaternes rækkefølge (`FORMAT_ORDEN`). Ligger to formater lige tæt på, afgør `FORMAT_ORDEN` det. Appen gemmer ikke i dag, hvilket format der er det originale, så det regnes ud fra masterens mål i pixels (`print:maal` udvides med masteren). Kendes målene ikke endnu, bruges `FORMAT_ORDEN`.
- Afsnittet "Canvas edges for Gigapixel" nederst forsvinder. En kant, hvis værk ikke har beskæringer i listen, får sit eget værk i listen, så intet falder ud.
- Værkerne sorteres efter navn. Med *Modified* står værket med den nyeste beskæring først, men værket holdes altid samlet.
- Mangler en kant stadig at blive lavet eller godkendt i Canvas, skriver overskriften det (*1 canvas edge not ready*), så Stef kan vente og tage hele værket på én gang.
- *Enlarge in Gigapixel* for en valgt kant flytter fra afsnittets top til højre kolonne, samme sted som for en beskæring.
- Piletasterne følger listen, som den ses: beskæringer, kanter, næste værk. De stopper ved enderne. Overskrifter kan ikke vælges. Der er stadig kun én markering, og Skift+klik og Skift+pil markerer kun beskæringer.
- Rækkefølgen laves ét sted, en ren funktion (`src/printGrupper.js`), som både listen og piletasterne bruger. Ellers kan de komme ud af trit, som da pilen hoppede til toppen.

Appen gemmer ikke, hvilken model der blev brugt. Det er ikke en del af opgaven.

**Test.**
- Unit (`printGrupper`): to værker med beskæringer og kanter bliver to samlede grupper; en master i 2:3, 3:2, 1:1 og en skæv (4:5) får det nærmeste format først, både for beskæringer og kanter, og resten i formaternes rækkefølge; ukendte mål giver formaternes rækkefølge; en kant uden beskæringer i listen er med; *Modified* splitter ikke et værk; tællingen i overskriften, hvor for små og for store forstørrelser ikke tæller som færdige.
- smoke:crop: med to værker står hvert værks kanter før det næste værks overskrift; ↓ gennem hele listen rammer hver linje én gang i den viste rækkefølge og stopper på den sidste, ↑ går samme vej tilbage; *Enlarge in Gigapixel* i højre kolonne virker for en kant; de eksisterende tjek af én markering, ringen og *Too large* består.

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
