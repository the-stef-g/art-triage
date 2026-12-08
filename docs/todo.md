# To-do

Det der venter. Stef siger "byg", før noget herfra bliver lavet.

## Venter på "byg"

### Canvas edges: tydeligere 3D-visning og hurtigere godkendelse

Stef: 3D-visningen kan ikke ses på værker med mørk baggrund, og godkendelsen skal gå hurtigere med "& next"-knapper og tastatur.

**1. 3D-visningen (`Laerred` i `src/components/CanvasKanter.jsx`, `.laerred-*` i `styles.css`)**
- *Diagnose:* Scenen har appens mørke baggrund. Siden er `brightness(0.75)` og toppen `0.9`, så en sort kant går i ét med baggrunden. Visningen er låst til 220 px. Dybden er hele den udvidede kant (4 cm), mens den synlige side kun er 3,8 cm; de sidste 0,2 cm går om bag på blindrammen.
- *Løsning:*
  - `.laerred-scene` får en lys, neutral flade (`#e8e4dc`) med luft omkring (ca. 24 px), også i mørkt tema.
  - En 1 px streg i `rgba(255,255,255,.35)` langs de to hjørnekanter, hvor forsiden møder siden og toppen (en `::after` på side og top, langs den kant der rører forsiden).
  - Siden bliver `brightness(0.88)` og toppen `0.94`: stadig tydeligt mørkere, men detaljerne bliver.
  - Bredden følger panelet (forsidens bredde = billedet over den, målt med en `ResizeObserver`), ikke 220 px.
  - Dybde i px = forsidens bredde i px × 3,8 / forsidens bredde i cm ved den mindste canvas-størrelse. `kanter:preview` sender den mindste størrelse i cm med. Siden og toppen viser kun de inderste 3,8 cm af kanten.
- *Test:* Smoke-screenshot af et værk med sort baggrund (Allium Stipitatum i Stefs bibliotek; i smoke en kunstig sort flade med en lys plet) og et lyst værk: siderne kan ses mod fladen, stregen er der, og dybden er 3,8/bredde-cm af forsiden (fx 3,8/30 af bredden ved 30 × 45 cm).

**2. Hurtigere godkendelse (`CanvasKantPanel`, `CanvasKanterSektion`, `App.jsx`, `Inspector.jsx`)**
- *Diagnose:* Efter *Approve* eller *Reject* skal man tilbage til listen øverst i 4 Print og klikke på den næste. Panelet kan ikke selv skifte værk; det kan kun App (`setActive`/`setSelected`, som `onVaelg` gør i sektionen). I 4 Print gør A i dag ingenting, R drejer billedet, og pil op/ned flytter i Print-listen.
- *Løsning:*
  - Knapperne *Approve & next* og *Reject & next* ved siden af *Approve* og *Reject*. De godkender/afviser og vælger den næste beskæring med status *Needs review*, i listens rækkefølge efter den aktuelle (rundt til starten). Inspector får en `onVaelgVersion` fra App, den samme som sektionens `onVaelg`.
  - Genveje i 4 Print, når den aktive beskæring er i *Needs review* og fokus ikke er i et felt: **A** = Approve & next, **R** = Reject & next, **pil op/ned** = forrige/næste i *Needs review*-listen uden at ændre status. Står den aktive beskæring ikke i *Needs review*, virker A og pilene som i dag, og R gør ingenting.
  - Genvejene lægges i App's tastaturhåndtering, ikke i panelet, så de ikke bliver dobbelt.
  - Tooltips: "Approve and go to the next (A)", "Reject and go to the next (R)", og "↑ ↓ previous / next to review" i panelet.
  - Når der ikke er flere i *Needs review*, står der "All canvas edges reviewed" i panelet (og i sektionen ved tallet).
- *Test:*
  - Vitest: funktionen der finder næste/forrige i review-listen (midt i, sidste → første, den aktuelle er lige forsvundet fra listen, tom liste).
  - Smoke: to expanded-filer i *Needs review*; tryk A, den første er Approved, og den anden er aktiv; tryk R på den, den er tilbage i *Ready for AI*, og panelet viser "All canvas edges reviewed". Pil ned skifter uden at ændre status. R i et tekstfelt gør ingenting.

**3. Manuel drejning fjernes** (Stef: "Jeg har ikke brug for at dreje billederne manuelt længere. Det havde jeg kun pga. af en fejl i en tidligere version af appen.")
- *Diagnose:* Genvejene *L*, *R*, *[* og *]* (`App.jsx`, tastaturhåndteringen) og knapperne *⟲ Left* / *⟳ Right* i Sort og Edit (`Inspector.jsx`, `.knapraekke.drej`) drejer billedet og gemmer det i `rotation`.
- *Løsning:* Fjern de fire genveje og de to knapper. Billeder, der allerede har en gemt drejning, beholder den (crop, printfil og canvas-kanter bruger den stadig), og *Reset* bliver stående, men vises kun på et billede med en gemt drejning, så den kan fjernes. `act.rotate` og `img:rotate` bliver kun brugt af *Reset*.
- *Test:* Smoke: i 1 Triage gør L, R, [ og ] ingenting, og der er ingen Left/Right-knapper; et billede med gemt drejning viser *Reset*, og efter *Reset* er drejningen væk. Vitest som i dag for drejning ved crop og printfil.

**README:** kort om den lyse flade, 3,8 cm-dybden, *& next* og genvejene A, R, ↑ ↓. Fjern omtalen af manuel drejning, hvis den står der.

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
