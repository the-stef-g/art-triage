# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### App-ikon: Stef G Art-logoet på sort

Appen har stadig det gamle ikon med fire farvede felter (`build/icon.png`, 1024 × 1024).

**Diagnose.** electron-builder laver Mac-ikonet (`.icns`) af `build/icon.png`. Logoet findes i sitets repo (`the-stef-g/stefs.cloud`, `public/logo/stefg-art-logo-blaek.svg`, "Stef" lodret og "G Art" ved siden af, i blæk `#221F1B`).

**Løsning.**
- Logoet kommer ind i appens repo som `build/stefg-art-logo.svg`, i papirfarven `#F2ECE2` i stedet for blæk.
- Et lille script (`scripts/lav-ikon.mjs`, med sharp) laver `build/icon.png`: 1024 × 1024 med gennemsigtig baggrund, en sort, afrundet firkant på 824 × 824 (hjørneradius 185, Apples skabelon for Mac-ikoner) og logoet på 600 × 600 i midten. Udkastet ligger i `docs/udkast/app-ikon.png`.
- Ikonet bruges også til Dock, mens appen kører i udvikling (`app.dock.setIcon`), og i Om-vinduet.

**Testplan.**
- vitest i `packaging.test.mjs`: `build/icon.png` er 1024 × 1024 med alfa, hjørnet (10, 10) er gennemsigtigt, midten af firkanten (150, 512) er sort, og der er papirfarvede pixels i logoets område; scriptet giver den samme fil igen.
- CI: bygget lykkes, og `Stef G Art.app/Contents/Resources/icon.icns` findes.

### Sort: smallere mappekolonne, og bedømmelsen i bjælken under fanerne

Billedet skal have mere plads.

**Diagnose.** I Sort står mappekolonnen (`.sidebar`) i 375 px, lige så bred som højre kolonne. Under fanerne står en bjælke med tasterne (`A approve`, `C candidate`, `X discard`, `U unrated`; `HANDLINGER[1]` i `Toolbar.jsx`), og højre kolonne (`Inspector.jsx`, `fase === 1`) har en forhåndsvisning (den samme som den store i midten), filnavn, størrelse, *Last edit*, *Title*, knapperne *Approved*, *Candidate*, *Discarded*, *Clear* og *Show in Finder*. Det er de samme handlinger to steder.

**Løsning.**
- Mappekolonnen i Sort bliver ca. 55 % så bred: 205 px (mindst 180 px).
- Bjælken under fanerne bliver én række:
  - **Til venstre** knapperne med tasten på: `A Approved`, `C Candidate`, `X Discarded`, `U Clear`, i forlængelse af dem *Show in Finder*. Den status billedet har, er farvet som i dag i højre kolonne (grøn, gul, rød). En kandidats redigering har også *Delete this edit*, og et drejet billede *Reset rotation*.
  - **I midten** filnavnet, størrelsen og *Last edit* (`blaa.png · 271 bytes · Last edit 20. dec. 2026, 20.52`). Med flere markeret står der *4 selected · the rating applies to the active image only*.
  - **Til højre** feltet *Title* (som `VaerkNavn` i dag; ikke for et kasseret billede).
- Højre kolonne forsvinder i Sort, og den store visning og filmstrimlen får bredden.
- De andre faser er som nu (deres bjælke har kun `X discard work`).

**Testplan.**
- smoke: i Sort er `.sidebar` mellem 180 og 230 px bred, og der er ingen `.inspector`; bjælken har knapperne *Approved*, *Candidate*, *Discarded*, *Clear* og *Show in Finder*, filnavnet og feltet *Title*. Et klik på *Approved* farver den (`aktiv-godkendt`) og flytter billedet, som A gør i dag. Den store visning er bredere end før (over 900 px i et vindue på 1440 px).
- smoke: en titel skrevet i bjælken bliver gemt (som i dag i højre kolonne).
- Eksisterende smoke for A, C, X og U og filmstrimlen kører uændret.

### Edit: mappekolonnen væk og en større forhåndsvisning

**Diagnose.** I Edit står mappekolonnen med værkerne til venstre (*All works*, et værk pr. mappe), men grid'et viser alligevel værkerne, og filmstrimlen ligger under. Forhåndsvisningen øverst i højre kolonne er den lille (`lille-preview`, 64 px høj), mens Sort har den store (160 px).

**Løsning.**
- `.sidebar` vises ikke i Edit (som i Crop og Print). Grid'et og filmstrimlen får bredden.
- Forhåndsvisningen i højre kolonne i Edit får samme højde som den har haft i Sort (`stor-preview`, 160 px, billedet i 1024 px).

**Testplan.**
- smoke: i Edit er der ingen synlig `.sidebar`, og `.inspector .stor-preview` er 160 px høj (±2); i Sort, Crop og de andre faser er alt som før.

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
