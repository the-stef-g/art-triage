# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

- **Claude skal tro på Stefs noter.** I dag siger reglerne "beskriv kun det der kan ses", og Claude stoler mere på sit eget gæt om billedet end på *Your notes*, så Stef må overbevise den. Nyt: reglerne siger, at kunstneren ved, hvad billedet viser, og at noterne og titlen er fakta. Siger de noget andet end det Claude tror, den ser, har noterne ret, og Claude skriver ud fra dem uden at modsige, tage forbehold eller nævne sit eget gæt. "Kun det der kan ses" gælder kun det, noterne ikke siger noget om. Noterne sendes også med, når keywords laves, så ordene følger dem (fx ingen *fish*, hvis noterne siger musling).

- **Serier kun med numrene 01 til 04.** I dag bliver værker til en serie, når titlen ender på et hvilket som helst tal på op til tre cifre (*Ild 27*, *Mo'fire 56*), og navnet foran er det samme. Det ramte to værker, mens de endnu hed som deres filer fra kameraets mappe. Nyt: kun en titel der ender på 01, 02, 03 eller 04 (med nul foran), og hvor navnet foran er præcis det samme, giver en serie af sig selv. Desuden ryddes automatiske serier op: får et værk en ny titel, der ikke længere passer til den automatiske serie, tages det ud af den, og en automatisk serie med under to værker forsvinder. En serie Stef selv har valgt eller lavet, røres aldrig.

- **Keywords: *sky* og *cloud* kun når himlen har en rolle.** *Rytterspiret Close Up* fik *sky* for en stump himmel. Claudes regler får en linje: *sky* og *cloud* bruges kun, når himlen eller skyerne er en del af motivet (en solnedgang, et dramatisk skydække, himlen fylder en stor del af billedet), ikke for en stump himmel bag noget andet. Det samme gælder de andre baggrundsting: et ord for baggrunden kun når den betyder noget for billedet. Gælder nye keywords og *Analyse again*.

- **Keywords: ingen *grey* fra Claude eller appen.** *grey* er ikke et ord, kunderne søger på for at finde et billede, men det dukker op på mange værker, fordi meget i fotos er gråt. Nyt: *grey* fjernes fra listen over farver, Claude må bruge, og appen lægger det aldrig på. Den *grey*, Claude allerede har givet værkerne, fjernes én gang. Stefs egne *grey* bliver stående.

- **Update shop er grå, når der ikke er ændringer.** Appen ved allerede, om et værk er ændret siden det sidst blev sendt (der står "✓ The shop has what is here." eller "● Changed in the app …"). Nyt: står der ✓, er *Update shop* grå med forklaringen "Nothing has changed since the work was last sent". Den bliver blå igen, så snart noget ændres i appen (tekster, titel, serie, keywords, billeder, priser). *Send to shop* for et nyt værk og *Send N to shop* for flere valgte virker som i dag.

- **Shop og Product: et tegn på værker med ændringer.** I dag ses det kun inde i hvert værk, om det er ændret siden det sidst blev sendt. Nyt: i Product og Shop får hver flise med et værk, der er i shoppen og ændret i appen siden, et lille orange mærke *●* (med forklaringen "Changed since it was last sent"). Fanen Shop viser antallet af ændrede værker ved siden af sit tal, og i sidepanelet står "N works changed" med knappen *Show only changed*, så de kan tages ét efter ét (eller vælges alle og sendes med *Send N to shop*).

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
