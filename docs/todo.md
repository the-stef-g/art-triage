# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### sculpture og painting skal ikke være søgeord

**Hvad Stef ser:** Allura 03 (Graphic Design, digital kunst af en buste) har søgeordet *sculpture*. Det skal ikke være et søgeord. Det samme gælder *painting*: *Paintings* er også en kategori for originaler.

**Hvorfor:** *Sculptures* er en kategori i shoppen for rigtige skulpturer, som sælges som originalen. En kunde, der søger på *sculpture*, får en print af et billede. Claude giver ordet, fordi prompten i `keywords.mjs` ikke forbyder det: motivet er en buste, og Claude beskriver det som en skulptur. Serieordene (`synkSerieOrd`) spreder et ord, som mindst halvdelen af en series værker har, til resten af serien. Derfor står det sandsynligvis på alle tre Allura-værker.

**Løsning:**
- I prompten under "Hard rules": aldrig *sculpture*, *sculptures*, *painting* eller *paintings*. De er shoppens kategorier for originaler. Et billede af en buste eller statue hedder *bust* eller *statue*.
- I `keywords.mjs` sorteres de fire ord fra Claudes svar, ligesom *grey* (et værn, hvis Claude giver dem alligevel).
- `synkSerieOrd` spreder aldrig de fire ord.
- Én gang, når biblioteket åbnes (meta `kategoriOrdFjernet`), fjernes de fire ord fra alle filer, også dem du selv har tilføjet. Bagefter kan du stadig selv tilføje et af dem til en fil, og så bliver det stående.
- Værker i shoppen, der havde et af ordene, står bagefter som ændrede (ordet er en del af aftrykket). *Update all changed* sender dem, og så forsvinder tagget fra produkterne.

**Test:**
- vitest: Claudes svar med *sculpture* eller *painting* gemmes uden dem; den ene oprydning fjerner alle fire ord fra alle filer og kører ikke igen; en *sculpture*, du selv tilføjer bagefter, bliver stående; `synkSerieOrd` spreder ikke ordene; prompten indeholder reglen.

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
