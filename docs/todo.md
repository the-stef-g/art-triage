# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Print: forstørrelsen skal have præcis den rigtige opløsning, og rød når den er for stor

**Stef:** "Den funktion der tjekker om opløsningen på forstørrelse er høj nok, skal kun acceptere den rigtige opløsning og blive rød hvis opløsningen er over det der skal bruges."

**Diagnose.** I `src/components/PrintList.jsx` regnes kolonnen *Enlarged* som `nok = giga.bredde >= maal.bredde * 0.99 && giga.hoejde >= maal.hoejde * 0.99`. Der er kun en nedre grænse, så en forstørrelse på 4× (fx 23622 px, hvor målet er 11811) får et grønt ✓, selvom den er dobbelt så stor som det, der skal bruges. Så bliver printfilen større end nødvendigt (over 300 DPI ved det største print) og kan ryge over Prodigis 300 MB. Printfilen laves også af en for stor fil i dag (`lavPrintfil` i `electron/lib/printfil.mjs` tjekker kun formatet, ikke størrelsen), og panelet i højre kolonne siger ikke noget om det.

**Løsning.**
- Én fælles funktion, `forstoerrelseStatus(giga, maal)` i `src/printmaal.js` (og den samme i `printfil.mjs`): `'ok'` når bredde og højde ligger inden for ±1 % af målet (samme tolerance som printfilen bruger, når den skærer en pixel eller to til), `'lille'` under, `'stor'` over, `'ikke'` når den ikke er større end beskæringen.
- Kolonnen *Enlarged* i Print: grøn ✓ kun ved `'ok'`; gul ○ ved for lille (som nu); **rød ✕ ved for stor**, med teksten *Too large: 23622 × 35434, should be 11811 × 17717*.
- Højre kolonne i Print siger det samme under *Enlargement*: *Too large: enlarge the crop again to 11811 px wide*.
- Printfilen laves ikke af en for stor forstørrelse, hverken automatisk eller med *Make print file*: beskeden siger *… is 23622 px wide; the target is 11811. Enlarge it again in Gigapixel.* (En printfil, der allerede er lavet af en for stor fil, bliver stående, men linjen er rød.)
- Canvas-linjerne under *Canvas edges for Gigapixel* får samme regel: ✓ kun ved målet ±1 %, rød når kant-filen er for stor.

**Testplan.**
- vitest for `forstoerrelseStatus`: præcis målet → ok; 1 px for lidt og 0,5 % for stor → ok; 2 % for lille → lille; 2 % og 2× for stor → stor.
- vitest i `printfil.test.mjs`: `lavPrintfil` af en -giga på 2× målet fejler med beskeden og skriver ingen fil; af en på målet virker som før.
- smoke:crop: en -giga på 2× målet giver en rød *Enlarged* (`.for-stor`) med *Too large*, og der laves ingen printfil; en -giga på målet giver grøn ✓ og en printfil.

### Print: pil ned springer op til toppen efter 13 tryk

**Stef:** "Når jeg trykker på pil ned 13 gange så fungerer det normalt, men 14. gang så hopper den op til toppen."

**Diagnose.** Pilene i `src/App.jsx` (`move`, `const next = ((fra + delta) % rs.length + rs.length) % rs.length`) går rundt ved enderne. Det er bevidst i grid'et (README: "right arrow on the last image lands on the first"), og listen i Print bruger den samme kode med ét skridt ad gangen (`columnsRef.current = 1`). Med 14 beskæringer i listen står man på den sidste efter 13 tryk, og det 14. tryk går rundt til den første. `rs` er kun beskæringslinjerne. Siden 0.89.0 står *Canvas edges for Gigapixel* lige under dem med samme slags linjer, så listen ser ud til at fortsætte, men pilene kan ikke komme derned, og springet til toppen ligner en fejl. Kolonnetallet er ikke årsagen: det er 1 i Print, så ellers ville hvert tryk springe flere linjer.

**Løsning.**
- I Print stopper ↓ på den sidste linje og ↑ på den første, i stedet for at gå rundt, som en liste i Finder. Skift+pil gør allerede sådan. I grid'et (Sort, Edit, Product, Shop) og i filmstriben i Crop går pilene stadig rundt som nu.
- ↓ på den sidste beskæring går videre ned i canvas-linjerne under den (de vælges så i deres egen markering, og højre kolonne viser kanten med *Enlarge in Gigapixel*), og ↑ fra den første canvas-linje går tilbage til den sidste beskæring. Ved den sidste canvas-linje stopper den.
- Den valgte linje rulles ind i billedet, også i canvas-delen.

**Testplan.**
- smoke:crop: med to beskæringer i Print giver ↓ ↓ ↓ den sidste linje (ikke den første); ↑ på den første bliver stående. Med en godkendt kant uden forstørrelse går ↓ fra den sidste beskæring til canvas-linjen (`.kant-giga-linje.valgt`), og ↑ derfra går tilbage.
- smoke: i Sort går → på det sidste billede stadig rundt til det første.

### Canvas: den stiplede ramme tones 50 % ned

**Stef:** "Den stiplede ramme i Canvas skal tones 50% ned."

**Diagnose.** Rammen om forsiden i det flade preview i Canvas er `.kant-front` i `src/styles.css`: `border: 1px dashed #fff` og `outline: 1px dashed rgba(0, 0, 0, 0.6)`. Den hvide streg er fuldt dækkende, så den fylder meget oven på billedet.

**Løsning.** `.kant-front` får `opacity: 0.5`, så både den hvide streg og den mørke kant uden om er halvt så kraftige og stadig kan ses på lyse og mørke billeder. Kun rammen i Canvas ændres; linjen i Crop (*Show canvas edge*) er en anden og bliver som den er.

**Testplan.** smoke:crop: `getComputedStyle(.canvas-midte .kant-front).opacity` er `0.5`; et skærmbillede af *Needs review* viser rammen tonet ned.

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
