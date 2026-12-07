# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Update shop bliver ikke aktiv, når et søgeord ændres

**Hvad Stef ser:** På Allura 03 i Shop står flisen med ● (ændret), og fanen siger "3 works changed", men værkpanelet siger "✓ The shop has what is here.", og *Update shop* er grå.

**Hvorfor:** Om værket er ændret, regnes ud fra et fingeraftryk, der også dækker søgeordene. Gitteret regner aftrykket igen, hver gang listen hentes, og derfor får flisen ●. Værkpanelet (`WorkPanel.jsx`) henter kun værket igen, når billedet skifter, når det bliver godkendt eller færdigt, når Claude har skrevet tekster, og når der gemmes i selve panelet. Søgeord tilføjes og fjernes i Inspector (`kw:add`, `kw:remove`, `kw:removeFromFiles`), og *Analyse again* skriver dem i baggrunden. Ingen af delene får panelet til at hente værket igen. Panelet har derfor stadig den gamle `shopAendret: false`, og knappen bliver ved at være grå. Det samme sker, når en synkronisering i baggrunden ændrer noget, fx en serie eller dens tekster.

**Løsning:** Hver gang gitterets række for værket bliver hentet igen (efter alle ændringer i kataloget), henter panelet værket igen med `work:get`. Det opdaterer kun `work`, ikke felterne man er i gang med at skrive i, så intet, man taster, bliver nulstillet. Desuden: når flisens ● og panelets status er uenige, vinder den nyeste.

**Test:**
- vitest: uændret logik i backend; eksisterende tests skal stadig bestå.
- Smoke: på et værk i shoppen, der er up to date, tilføj et søgeord i Inspector. *Update shop* bliver aktiv og statusteksten skifter til "● Changed in the app…". Fjern søgeordet igen: knappen bliver grå igen.
- Smoke: skriv i beskrivelsen uden at forlade feltet, og tilføj et søgeord. Det, der står i beskrivelsen, bliver stående.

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
