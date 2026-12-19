# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edges skal være enkle: ingen knapper, appen gør det selv (Stef, 19. december 2026)

**Stef:** "Jeg ser knapperne, alt for mange knapper. Og jeg skal trykke på den sidste …!? Det dur ikke." Og: Burnt står som *Not needed*, fordi det ikke er et fotografi. Men kategorien sættes først i 5 Product, og efter at Stef har sat Photography dér og er gået tilbage, laver appen stadig ikke kanter.

**Diagnose.**
1. **For mange knapper.** Boksen *Canvas edges* i 4 Print har fire statusknapper (Missing, Ready for AI, Needs review, Approved) og tre handlingsknapper (*Copy ready list*, *Check folder*, *Prepare canvas edges*). Hertil kommer mappelinjen med *Choose …* og *Show in Finder*. Den eneste, der er nødvendig, *Prepare canvas edges*, står sidst. *Check folder* er unødvendig, fordi appen selv holder øje med mappen. *Copy ready list* er unødvendig, fordi Firefly-skillen selv læser mappen.
2. **Kategorien kommer for sent.** Kun værker med kategorien Photography får kanter. Et værk uden kategori tælles som "ikke fotografi" og står som *Not needed*. Kategorien vælges først i 5 Product, altså efter 4 Print, så alle nye fotografier står forkert som *Not needed* i 4 Print.
3. **Burnt skifter ikke, selv med Photography.** Koden genberegner status, når kategorien gemmes (`work:save` sender `kanter`, og `_status` læser `work.category`). Alligevel laves der ikke kanter. Det kan skyldes, at *Prepare* kun tager beskæringer, der har en printfil (`_printDele` med token) og en canvasstørrelse i prislisten. Det kan også skyldes, at kategorien gemmes på et andet værk end det, der vises (fx en kopi eller en serie). Den præcise årsag skal findes på Stefs bibliotek. Appen skal derfor skrive i loggen, hvorfor et værk ikke får kanter.

**Løsning.**
1. **Appen forbereder af sig selv.** Når et fotografi har en færdig beskæring med printfil og canvasstørrelse, skriver appen opgaven i `Canvas edges` uden et tryk. Det sker ved åbning, når en printfil bliver færdig, og når kategorien sættes til Photography. Knappen *Prepare canvas edges* forsvinder. *Check folder* og *Copy ready list* forsvinder også, fordi appen allerede holder øje med mappen.
2. **Boksen viser kun næste skridt,** i én linje med højst én knap:
   - "3 works are waiting for Firefly. Write **lav kanterne** in the Firefly session."
   - "5 edges to review" med knappen **Review**, som åbner den første. A, R og pilene virker som nu.
   - "All canvas edges are done."
   - Mappelinjen (*Choose …*, *Show in Finder*) og de fire statustal flyttes ind under en lukket **Details**.
3. **Appen sætter selv Photography, når værket tydeligt er et fotografi** (Stef: "Kan appen ikke selv sætte værket til fotografi, hvis der er EXIF-data fra et kamera? Eller hvis originalen er i raw-format?"). Det gælder kun værker uden kategori, så et valg, Stef selv har truffet, overskrives aldrig. Tegnene er:
   - en af værkets filer (originalen i `Original` eller en anden version) er en raw-fil, altså en af `RAW_EXTS` i `electron/lib/util.mjs` (.dng, .cr2, .cr3, .nef, .arw osv.), eller
   - originalen har kameradata i EXIF, nemlig Make eller Model, fx "Canon" og "Canon EOS R5" eller "Apple" og "iPhone 15 Pro". Det læses med den EXIF-læser, appen har i forvejen (`electron/lib/exif.mjs`). Software-feltet alene (Photoshop, Affinity) tæller ikke.

   Det sker ved åbning for alle værker uden kategori og for hvert nyt værk. Det skrives i loggen med grunden, fx "Burnt: Photography (raw original Burnt.CR2)". I panelet står "Photography, set from the camera data", så Stef kan se hvorfor og ændre det i 5 Product. Seriereglen gælder stadig: værker i en serie uden kategori får seriens.
4. **Kategorien kan vælges, hvor den bruges.** Et værk uden kategori og uden kamerategn står ikke som *Not needed*, men som **"Is this a photograph?"** med knapperne **Yes** og **No**. Valget gemmes som værkets kategori (Photography, eller Graphic Design ved No), præcis som i 5 Product. Ved Yes gøres opgaven klar med det samme. Kun værker med en anden kategori end Photography står som *Not needed*.
5. **Når et værk ikke får kanter, står årsagen der,** både i panelet og i loggen, fx "no print file for 1:1 yet" eller "1:1 has no canvas size in the price list". Så kan Burnt-fejlen ses og rettes.
6. README opdateres.

**Test.**
- Vitest: et værk uden kategori med en .CR2-original, og et med Make/Model i EXIF, får Photography af sig selv. Et værk, der allerede har Graphic Design, beholder det, selv med en raw-original. Et PNG uden kameradata (kun Software) får ingen kategori.
- Vitest: et værk uden kategori og uden kamerategn får status *ask* og ikke *notNeeded*. Når kategorien sættes til Photography, skrives jobbet af sig selv uden kald til *forbered*. Et værk med en anden kategori er *notNeeded*. Når et værk ikke kan forberedes, angives årsagen.
- Smoke (smoke:crop): boksen viser én linje og ingen *Prepare*, *Check folder* eller *Copy ready list*. "Is this a photograph?" → Yes gør værket klar til Firefly. *Review* åbner den første til godkendelse.
- Stef: Burnt viser enten "waiting for Firefly" eller årsagen til, at den ikke kan forberedes.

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
