# Vannsjefen – teknisk oppbygging og verktøy

Sist oppdatert: 4. desember 2026 (etter steg 0)

## Prinsipper

1. **Spillmotoren skilles fra grafikken.** All spillogikk er ren TypeScript uten grafikk, så den kan testes uten skjerm og senere få 3D-visning.
2. **Tunge beregninger går i bakgrunnen.** EPANET, SWMM og terrenganalysen kjører i hver sin Web Worker, så kartet aldri henger.
3. **Innhold er data.** Utviklingstre, levetider, priser, landprofiler og tekster ligger i datafiler, ikke i koden.
4. **Alt lagres med x, y og z** fra første dag.
5. **Tilfeldighet med fast startverdi**, så samme startverdi gir samme spill.
6. **Ett steg av gangen.** Hvert steg i utviklingsplanen skal kunne spilles eller testes i nettleseren.

## Verktøy

| Område                       | Verktøy                                | Hvorfor                                                                 |
| ---------------------------- | -------------------------------------- | ----------------------------------------------------------------------- |
| Programmeringsspråk          | TypeScript                             | Typer fanger feil tidlig, og samme språk brukes overalt                 |
| Byggverktøy                  | Vite                                   | Rask utvikling, støtter Web Workers og WebAssembly                      |
| Pakkehåndtering              | pnpm                                   | Raskt og ryddig                                                         |
| Kartet (2D)                  | PixiJS                                 | Rask 2D-grafikk med WebGL/WebGPU, tåler mange objekter                  |
| Paneler og menyer            | React                                  | Søknader, utviklingstre, økonomi og lengdeprofil                        |
| Lengdeprofil                 | SVG i React                            | Enkle, skarpe linjer og enkle dra-håndtak                               |
| Tilstand i grensesnittet     | Zustand                                | Liten og enkel                                                          |
| Kommunikasjon med workers    | Comlink                                | Funksjoner i workers kalles som vanlige funksjoner                      |
| Vannforsyning                | epanet-js (`@epanet-js/epanet-engine`) | EPANET kompilert til WebAssembly, MIT-lisens                            |
| Avløp og overvann            | EPA SWMM 5.2.4 kompilert med Zig       | WebAssembly (WASI), offentlig eiendom, tilløp og overløp underveis      |
| Kjøring av SWMM              | `@bjorn3/browser_wasi_shim`            | Filsystem i minnet for SWMM, i både nettleseren og Node                 |
| Terrenganalyse               | Egen kode (Priority-Flood og D8)       | Enkle, kjente algoritmer uten tunge avhengigheter                       |
| Kartgenerering               | simplex-noise, finpusset for hånd      | Fiktiv by med elv, innsjø, ås og fjord                                  |
| Kontroll av datafiler        | Zod                                    | Sjekker at utviklingstre, priser og landprofiler er riktige             |
| Oversettelse                 | i18next                                | Norsk først, engelsk senere                                             |
| Lagrede spill                | IndexedDB (idb-keyval)                 | Lagring lokalt i nettleseren. Supabase kan gi skylagring senere         |
| Testing                      | Vitest, senere Playwright              | Enhetstester av beregninger og regler, og senere tester av hele spillet |
| Kodekvalitet                 | Biome                                  | Lint og formatering i ett verktøy                                       |
| Bygg og publisering          | GitHub Actions og GitHub Pages         | Automatisk bygg og test, og spillbar lenke etter hver endring           |
| 3D (senere)                  | Three.js                               | Leser de samme dataene som 2D-kartet                                    |
| Skrivebord og Steam (senere) | Tauri eller Electron                   | Pakker nettleserspillet som et vanlig program                           |

## Mappestruktur

```
vannsjefen/
├─ docs/            plan og teknisk dokumentasjon
├─ data/            utviklingstre, levetider, priser og landprofiler (JSON)
│  └─ examples/     eksempelmodeller og fasit fra vanlig SWMM og EPANET
├─ locales/         nb.json og en.json
├─ engines/swmm/    byggeskript og ferdig bygget swmm.wasm
├─ src/
│  ├─ core/         spillogikk uten grafikk: by, økonomi, hendelser og regler
│  ├─ sim/          workers for EPANET, SWMM og terreng, og oversettelse til .inp
│  ├─ render/       PixiJS-kartet
│  └─ ui/           React-paneler
└─ tests/
```

## Slik henger spillet sammen

- **Spill-løkka:** Spilltiden går i faste steg. Tidskontrollen endrer bare hvor mange steg som tas per sekund.
- **Spilltilstand:** Én samlet datastruktur for by, nett, terreng og økonomi, som eies av `core`. Kartet og panelene leser bare fra den.
- **Kommandoer:** Alt spilleren gjør, er kommandoer, for eksempel «bygg ledning», «godkjenn søknad» og «renover». Det gjør angring, logg, lagring og avspilling enkelt.
- **Simulering:** `core` sender oppdatert modell til workerne. Workerne returnerer trykk, vannstander og overløp. Under regn utveksles vann mellom overflaten og SWMM ved hvert koblingssteg.
- **Ingen SharedArrayBuffer:** GitHub Pages kan ikke sette headerne som trengs. Data sendes derfor som overførbare ArrayBuffere, og SWMM bygges enkelttrådet.
- **Kontroll av beregningene:** Byen kan eksporteres som .inp-filer og åpnes i EPA SWMM og EPANET.

## Resultater fra steg 0

Steg 0 er gjennomført. Alt kjører i nettleseren, og resultatene er kontrollert mot vanlige (ikke-WebAssembly) versjoner av SWMM og EPANET.

| Test | Resultat |
|---|---|
| SWMM Example 1 | Rapporten er identisk med vanlig EPA SWMM 5.2.4 bygget med gcc |
| Tilløp underveis | `swmm_setValue(NODE_LATFLOW)` virker. Tilført volum og SWMMs regnskap avviker under 1 % fordi SWMM regner middelverdien over hvert tidssteg |
| Overløp underveis | `swmm_getValue(NODE_OVERFLOW)` virker. Største overløp lest underveis (11,282 m³/s) er det samme som i SWMM-rapporten |
| EPANET Net1 | Største avvik fra vanlig OWA EPANET 2.3.6 er 0,00005 psi over alle noder og tidssteg |
| Terrenganalyse 1 × 1 km, 2 m ruter | Om lag 125 ms i Chrome. Finner lavbrekk, volumkurver og dreneringslinjer. Fyll-og-renn tar om lag 15 ms |
| SWMM 1 000 ledninger | 3 timer kraftig regn på 1,7 s i Chrome (over 6 000 × sanntid) |
| SWMM 5 000 ledninger | 3 timer kraftig regn på 14,6 s i Chrome (over 700 × sanntid) |
| EPANET 5 000 ledninger | Ett døgn på 0,2 s i Chrome |

### Hva det betyr for spillet

- **SWMM:** EPA-versjonen dekker behovet, så OWA-varianten trengs ikke. Emscripten kunne ikke lastes ned i utviklingsmiljøet, så SWMM bygges med Zig til WASI i stedet. Bygget er reproduserbart: samme kildekode gir byte for byte samme fil.
- **Hastighet:** Med 1 spilltime per 5 sekunder under regn trengs 720 × sanntid. Det klarer vi med god margin opp til rundt 5 000 ledninger. Større byer må få forenklet gamle deler av nettet, eller regne med lengre tidssteg.
- **EPANET** er så raskt at det ikke begrenser spillet.
- **Terrenget:** Analysen er rask nok til å kjøre på nytt etter hver terrengendring, selv uten å begrense den til det berørte nedbørfeltet.
- **Kjent forenkling:** Lavbrekk som henger sammen, behandles som ett lavbrekk med felles vannstand. Det kan forbedres med et hierarki av lavbrekk hvis det trengs.

### Kjøre testene selv

```sh
pnpm install
pnpm test       # SWMM, EPANET og terreng mot fasit
pnpm stress     # stresstest i Node
pnpm dev        # testsiden i nettleseren
```

## Steg 1: sandkassen

Sandkassen er forsiden av spillet. Testene fra steg 0 ligger på `#/tester`.

### Slik er den bygget

- **Tilstand:** Zustand-lageret `src/ui/sandbox/store.ts` holder terreng, utkast, ledningsnett, verktøy, klokke og regn.
- **Kjerne uten grafikk:** `src/core/sandbox/` inneholder katalog og priser, ledningsnett med automatisk profil, kapasitet (Manning), oppgradering, sluk, terrengverktøy og SWMM-modellen. Alt er testet i `tests/sandbox.test.ts`.
- **Worker:** `src/sim/sandbox.worker.ts` analyserer terreng og utkast og kjører regnet.
- **Kartet:** PixiJS tegner terrenget og et gjennomsiktig lag med lavbrekk, dreneringslinjer, vann og utkast som teksturer, og ledningsnettet som vektorgrafikk.
- **Lengdeprofil:** SVG i React. Bunnhøydene endres ved å dra, og fall og kapasitet regnes ut mens du drar.

### Regnet

Terrenget og ledningsnettet kobles hvert 30. sekund spilltid (`src/sim/sandbox/rainSim.ts`):

1. Halvparten av regnet renner av terrenget (avrenningskoeffisient 0,5).
2. Fyll-og-renn fører vannet nedover og fyller lavbrekk. Sluk fanger vann på veien, og tapper lavbrekk de ligger i, så lenge kummen ikke er full.
3. Vannet sluket fanger, settes inn som tilløp i SWMM (`NODE_LATFLOW`).
4. SWMM regner 30 sekunder fram. Overløp fra kummer (`NODE_OVERFLOW`) legges på terrenget ved kummen i neste steg.

Overflaten har ingen reisetid. Vannet når lavbrekk og sluk i samme tidssteg som det faller. Regnskapet for vann på terrenget går opp: avrenning + overløp = lagret + ut av kartet + fanget av sluk (testet).

### Valg og funn

- **Bare avløp i sandkassen.** Vannledninger (EPANET) kommer i steg 2, sammen med bygg som trenger vann.
- **Sluk legges der vannet renner.** Fyll-og-renn følger én strømningslinje per celle, så et sluk som ligger én rute ved siden av dreneringslinjen, fanger nesten ingenting. Sluket flyttes derfor automatisk til ruta med størst tilrenning innenfor 12 m fra klikket.
- **Tre størrelser inntak:** sluk (20 l/s), stor rist (100 l/s) og bekkeinntak (500 l/s). Prisen øker progressivt med størrelsen.
- **Utløp senkes til ledningen.** Når en strekning tegnes ned til et utløp, senkes utløpet i stedet for at kummene oppstrøms heves.
- **Forsenkning** får flat bunn under det laveste punktet i rektangelet. I skrånende terreng gir det mye graving.
- **PixiJS:** En lerretstekstur som starter på 1 × 1 piksel og endrer størrelse, lastes ikke opp på nytt. Teksturene lages derfor først når lerretene har riktig størrelse.

## Arbeidsform

- Claude bygger i repoet, ett steg om gangen, med hver endring som en pull request.
- GitHub Pages gir en spillbar lenke etter hver sammenslåing.
- Hydraulikken kontrolleres ved å eksportere .inp og åpne filen i EPA SWMM og EPANET.
- Til testing trengs bare en nettleser. For å kjøre spillet lokalt trengs Node.js (LTS) og pnpm.
