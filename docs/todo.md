# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Claude bruger et ord, som noterne forbyder (compass)

**Hvad Stef ser:** I noterne står "It's not a compass! Do not use the word compass!". Efter *Write texts* siger beskrivelsen alligevel "The bird's eye is a compass rose — look closely and you'll see it's not what guides the way", og alt-teksten siger "compass-rose eye". Det er sket flere gange i træk.

**Hvorfor:**
1. Prompten (`TEXT_SYSTEM_PROMPT` i `workTexts.mjs`) beskriver kun noterne som *fakta* om billedet: "write from them … build the text on the notes and keep their meaning". Den siger intet om, at noterne kan være en *besked* til Claude, fx et ord, der ikke må bruges. Claude bygger derfor teksten på noten og vender den til en pointe ("it's not what guides the way"). Ordet kommer med igen, og noten havner i teksten.
2. Teksterne skrives af den lille model (Haiku 4.5), som er dårlig til forbud i fri tekst. Den ser en kompasrose i øjet, og prompten siger "describe what can be seen".
3. Appen tjekker ikke bagefter. `lintTexts` kender kun sin egen faste liste og ikke de ord, noterne forbyder.

**Løsning:**
- **Prompten:** en ny regel om, at noterne også kan være beskeder til Claude ("do not use the word X", "it is not X"). Dem skal Claude følge, og den må aldrig skrive om beskeden i teksten (ingen "it's not X"). Et ord, noterne forbyder, må ikke stå i nogen af teksterne, heller ikke som del af et andet ord (compass-rose).
- **Svaret:** et nyt felt `forbidden_words` i `TEXT_SCHEMA`. Her lister Claude de ord, noterne siger ikke må bruges (her: `compass`). Det er tomt, når noterne ikke forbyder noget.
- **Tjek og et nyt forsøg:** appen søger efter ordene i beskrivelsen og alt-teksten, uden at skelne mellem store og små bogstaver og også inde i sammensatte ord (*compass-rose*, *compasses*). Står et af dem der, beder appen Claude én gang om at skrive teksterne igen. Det sker i samme samtale, med besked om hvilket ord der blev brugt, og at det skal væk helt, også omskrivningen.
- **Advarsel:** står ordet der stadig efter det andet forsøg, gemmes teksterne alligevel, så de kan rettes i hånden. Panelet viser så en advarsel som de andre: *The description says "compass", which your notes forbid*.
- Prisen for det ekstra forsøg lægges til, som når Claude ellers kaldes.

**Test:**
- vitest: prompten har reglen; skemaet har `forbidden_words`; et svar med *compass rose* og `forbidden_words: ['compass']` giver et nyt kald med beskeden, og det andet svar uden ordet gemmes uden advarsel; er ordet der stadig efter det andet svar, gemmes det med advarslen; `compasses` og `compass-rose` fanges, mens *encompass* ikke fanges (ordgrænse foran); uden forbudte ord er der kun ét kald.

### Sendte produkter bliver published med det samme

**Hvad Stef vil:** Et værk, der sendes til shoppen fra Product, skal automatisk være Published og ikke en kladde.

**Sådan er det nu:** `produktData` i `shop.mjs` sætter `status: 'draft'` på et nyt produkt, og en opdatering rører ikke status. Derfor skal *Publish* trykkes bagefter, før værket kommer på sitet og flytter til 6 Shop.

**Løsning:**
- Hver afsendelse (*Send to shop*, *Update shop*, *Send N to shop*, *Update all changed* og koblingen til et produkt, der allerede findes) sætter `status: 'publish'`. Det gælder både nye produkter og opdateringer af en kladde.
- Et produkt, der er taget af med *Remove from shop*, bliver også published igen, når det sendes. At sende er at sige "det skal i shoppen".
- Afsendelsen kræver allerede det, shoppen har brug for (godkendt og færdig, kategori, år, beskrivelse, alt-tekst og pris for et unikt værk). Et værk kommer først i Product, når beskæringer og printfiler er klar. Der kommer altså ikke halve produkter på sitet.
- Statussen fra shoppens svar gemmes (`setWooStatus`), så værket flytter fra 5 Product til 6 Shop, når det er sendt.
- *Publish*-knappen bliver stående til produkter, der er kladder af andre grunde, fx sat til kladde i WooCommerce.
- Teksterne ændres:
  - "Not in the shop yet. A new product is created as a draft." bliver til "Not in the shop yet. Sending publishes it in the shop."
  - Noten for en kladde siger, at *Update shop* også publicerer.
  - README'en opdateres.

**Test:**
- vitest: et nyt produkt sendes med `status: 'publish'`, og værkets status bliver `publish`. En opdatering af en kladde sendes også med `publish`. Et værk med mangler sendes stadig ikke.
- Smoke: teksten under Shop i Product siger, at afsendelse publicerer.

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
