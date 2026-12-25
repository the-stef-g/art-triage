# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Print: Enlarge in Gigapixel øverst for canvas-kanter

Stef skal scrolle ned i højre kolonne for at nå *Enlarge in Gigapixel*, når linjen er en canvas-kant.

**Diagnose.** `CanvasKantPanel` viser status, det flade billede, 3D-lærredet (op til 420 px højt), *Reject* og *Open folder*, før knappen kommer. Ved en almindelig beskæring står den lige under navnet og *Enlargement*.

**Løsning.** Kun i Print (`gigaKnap`): lige under overskriften *Canvas edges* kommer linjen om forstørrelsen (*Edges not enlarged …*, *enlarged …* eller den røde for stor) og så den blå knap *Enlarge in Gigapixel*. Derefter status, billederne, *Reject*, *Open folder* og eksporten som nu. Knappen og linjen flyttes, de står ikke to steder. Panelet i fanen Canvas, Product og Shop er uændret.

**Test.** smoke:crop: vælg en canvas-kant i Print; der er præcis én knap, den står over billederne og er synlig uden at scrolle i et vindue på 1280 × 720, og den sender stadig kanten til Gigapixel.

### Print: klap færdige værker sammen

Stef vil have listen i Print kortere: et værk, hvor alt er forstørret, skal kunne klappes sammen, og det skal ske af sig selv, når markeringen går videre til et andet værk.

**Diagnose.** Listen viser altid alle linjer for hvert værk (`PrintList.jsx`, `lavPrintGrupper`). Overskriften tæller allerede, hvor mange der er forstørret rigtigt (`taelForstoerrede`), så det er kendt, hvornår et værk er komplet. Piletasterne går igennem `printLinjer(grupper)`, og sammenklappede linjer skal derfor også ud derfra.

**Løsning.**
- En pil foran værkets navn, og hele overskriften kan klikkes: åbn og luk, også et værk der ikke er komplet. Sammenklappet ses kun overskriften med lille billede, navn, *✓ 4 of 4 enlarged* og eventuelt *canvas edges not ready*.
- **Komplet** er, når alle værkets linjer (beskæringer og canvas-kanter) har den rigtige forstørrelse. For lille eller for stor tæller ikke. En fri beskæring har intet mål og holder ikke værket åbent.
- **Luk af sig selv:** når markeringen flytter til et andet værk (klik eller piletast), og det værk man forlader er komplet. Bliver det først komplet, efter at man er gået videre, lukker det, når den sidste forstørrelse er på plads. Værket med markeringen lukkes aldrig af sig selv.
- Værker der er komplette, når Print åbnes, er lukkede fra start.
- **Åbn af sig selv:** får et lukket værk en linje, der skal laves (en ny beskæring, en kant godkendt i Canvas, en forstørrelse med forkert størrelse), åbner det igen. *Next* for en for stor forstørrelse åbner også værket.
- Piletaster og Skift+klik springer lukkede værkers linjer over. Lukker man det værk, der har markeringen, går den til den næste synlige linje.
- Ringen for en printfil, der er ved at blive lavet, vises i overskriften, når værket er lukket.
- Det man selv har åbnet eller lukket, huskes, også efter genstart. Et komplet værk man åbner, lukker igen, når man går fra det.
- *Collapse finished* og *Expand all* over listen.

**Test.**
- Unit (`printgrupper`): komplet eller ikke (for lille, for stor, fri beskæring, kanter); linjerne til piletasterne uden lukkede værker; lukker ved skift fra et komplet værk, men ikke fra et der mangler; åbner igen ved en ny linje; valget huskes.
- smoke:crop med to værker: gør det ene komplet, gå videre med pil ned, og det er lukket; pil op springer det over; klik på overskriften åbner det; det andet værk, der mangler noget, bliver åbent.

### Product: Canvas file nederst

Stef vil have *Canvas file* nederst i højre kolonne, så knapperne kommer op.

**Diagnose.** I `shopDel` (`WorkPanel.jsx`) står `CanvasFil` med en linje, størrelsesvalg og eksport pr. format lige under *Shop*, over shopstatus og *Send to shop*. Et værk med fem formater skubber derfor knapperne langt ned.

**Løsning.** `CanvasFil` flyttes til sidst i kolonnen, under seriefelterne. Rækkefølgen bliver tjeklisten, *Shop* med status og knapperne, køen, *Show in Finder*, serien og så *Canvas file*. Advarslen *Canvas edges missing for …* er én linje og bliver oppe ved knapperne, da den skal ses, før der sendes. Panelet er det samme i Shop, så det flyttes også der.

**Test.** smoke:crop: i Product og Shop står *Canvas file* under *Send to shop*/*Update shop* og *Show in Finder* som det sidste i kolonnen, og eksporten virker stadig.

### Sort: Candidates og Discarded ned i bjælken med de andre knapper

Stef vil ikke have en hel bjælke til de to knapper. De skal ned i den anden bjælke efter de andre knapper og beholde deres udseende.

**Diagnose.** *Candidates* og *Discarded* ligger som `.chip` i `Toolbar.jsx`. De kan ikke være ved siden af fanerne og søgefeltet og falder ned på en linje for sig (`flex-wrap`), lige over `SortBjaelke`.

**Løsning.** De flyttes til `SortBjaelke`, sidst blandt knapperne til venstre: efter *Show in Finder* (og *Delete this edit* og *Reset rotation*, når de vises), med lidt ekstra luft foran, så de ikke ligner en bedømmelse. Samme runde form, farver, tekster og funktion (`visKun`). De virker, også når intet billede er valgt, så man kan slå visningen fra igen, når listen er tom. Bliver der trangt, forkortes filnavnet i midten først, så bjælken bliver på én linje. De findes kun i Sort, som i dag.

**Test.** smoke: knapperne står i `.sort-bjaelke` efter *Show in Finder* og ikke i topbjælken; topbjælken er ikke højere i Sort end i de andre faser, og Sort-bjælken er på én linje ved 1280 px; begge visninger kan slås til og fra, også når listen er tom.

### Crop: uden Straighten og Show canvas edge, titlen ned i bunden

Stef bruger hverken *Straighten* (Luminar er bedre til det) eller *Show canvas edge* (som heller ikke virker hos Stef). Pladsen skal bruges til titlen m.m., og *Show in Finder* skal væk.

**Diagnose.** Crop har to linjer om billedet: `.crop-top` med titelfelt, *Crop <filnavn>*, filstørrelse og *Last edit* og *Show in Finder*, og `.crop-bund` med drejningen til venstre og formaterne og *Save crop* til højre. Fejlen i *Show canvas edge* undersøges ikke, da funktionen fjernes.

**Løsning.**
- Fjernes: skyderen, gradfeltet, *Reset*, *Keep inside the picture*, *Show canvas edge*, og også drejningen ved at trække uden for rammen. Uden gradfeltet kunne man ellers komme til at dreje billedet uden at kunne se det eller rette det. Et tryk uden for rammen gør ingenting.
- Rammen holdes altid inde i billedet. Drejningen fjernes også i `crop:save` og `crop.mjs`. Beskæringer der er lavet med drejning, er færdige filer og påvirkes ikke.
- Titelfeltet, filnavnet, størrelsen og *Last edit* flyttes ned til venstre i bunden. Formaterne og *Save crop* bliver til højre. Toplinjen fjernes, og billedet får højden.
- *Show in Finder* fjernes i Crop, både for masteren og for en valgt beskæring. En valgt beskæring har titlen samme sted i bunden, så intet hopper, når man skifter i filmstriben.
- Er der trangt, forkortes filnavnet først; bunden bliver på én linje ved 1280 px.

**Test.**
- Unit (`crop`): beskæring uden drejning giver de samme filer som før; testene af drejningen fjernes.
- smoke:crop: ingen af de fjernede knapper findes; et træk uden for rammen ændrer ikke billedet; titlen står i bunden og kan rettes, både for masteren og en beskæring; bunden er på én linje ved 1280 px; billedet er højere end før.

### Canvas: listen skifter selv mellem Ready for AI og Needs review

Stef vil have *Ready for AI* vist af sig selv, når der er noget i den, og at listen skifter til *Needs review*, når der kommer nye.

**Diagnose.** `CanvasFane` vælger kun filter én gang, når fanen åbnes: *Needs review*, hvis der er nogen, ellers *All*. Derefter skifter det kun ved klik.

**Løsning.** Reglen lægges i en ren funktion i `src/kantNav.js`:
- Når fanen åbnes: *Needs review*, hvis der er noget til godkendelse; ellers *Ready for AI*, hvis der er noget; ellers *All*.
- Kommer der en ny beskæring til godkendelse, mens fanen er åben, skiftes til *Needs review*, uanset hvilken liste der vises. Den første nye vælges. Er man allerede i *Needs review*, vokser listen bare, og den valgte bliver stående.
- Er den sidste i *Needs review* godkendt eller afvist, og er der noget i *Ready for AI*, skiftes dertil. Er der ikke, bliver *All canvas edges reviewed* stående.
- Står man i *All*, som appen selv har valgt, og kommer der noget i *Ready for AI*, skiftes dertil.
- Et filter man selv klikker på, bliver stående, til der kommer nye til godkendelse. *Open in Canvas* viser stadig den beskæring, man kom fra.

**Test.**
- Unit (`kantNav`): valget ved åbning; nye til godkendelse; den sidste godkendt med og uden noget i *Ready for AI*; eget valg bliver stående; ens data to gange skifter intet.
- smoke:crop: med noget i *Ready for AI* åbner fanen på den liste; en udvidet fil lægges i mappen, og listen skifter selv til *Needs review*; efter den sidste afvisning vises *Ready for AI*; klik på *Needs review* med 0 viser stadig intet værk.

### Print: ryd op i højre kolonne og over listen

Stef vil have sektionen *Print file* ned i bunden, *Title* væk fra højre kolonne og bjælken *Canvas edges* væk fra listen.

**Diagnose.** Højre kolonne i Print (`Inspector.jsx`, fase 4) har titelfeltet (`VaerkNavn`), *Enlargement*, *Print file*, *Canvas edges*, *Ready for Product* og *Show in Finder*. Over listen står `KantLinje` med *Canvas edges: all done · Open Canvas*, som fanen Canvas og dens boble allerede viser.

**Løsning.**
- Titelfeltet fjernes i Print. Navnet står i listen, og det kan stadig ændres i Sort, Edit, Crop og Product.
- Rækkefølgen i kolonnen: *Enlargement* med *Enlarge in Gigapixel* øverst, *Canvas edges*, *Not in Product yet*/*Ready for Product*, *Show in Finder* og til sidst *Print file* med forklaringen og knapperne.
- Bjælken over listen fjernes helt, også når der mangler noget. Boblen på fanen Canvas viser, hvor mange der skal godkendes, og værkets overskrift viser stadig *canvas edges not ready* og *Is it a photograph?*. Linjen om for store forstørrelser bliver, og bliver øverst.
- For en canvas-kant er kolonnen uændret ud over knappen øverst.

**Test.** smoke:crop: ingen `.kant-linje` og intet titelfelt i Print; *Print file* er den sidste sektion, og *Enlarge in Gigapixel* den første knap; *Make print file again* virker stadig. De steder testen brugte bjælken til at åbne Canvas, bruger den fanen.

### Print: uden discard work

Stef har ikke brug for knappen *X discard work* i Print.

**Diagnose.** Knappen kommer fra `HANDLINGER[4]` i `Toolbar.jsx`. Tasten X gør det samme i fase 2 til 5 (`App.jsx`).

**Løsning.** Knappen fjernes i Print, og tasten X gør ikke længere noget der, så der ikke er en skjult genvej til at kassere et værk. Knap og tast er uændrede i Edit, Crop og Product. Topbjælken må ikke have en tom række, når knappen er væk.

**Test.** smoke:crop: ingen *discard work* i Print, og X åbner ingen dialog, hverken på en beskæring eller en canvas-kant; i Crop er knappen der stadig.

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
