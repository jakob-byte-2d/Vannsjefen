# Vannsjefen – teknisk oppbygging og verktøy

Sist oppdatert: 4. desember 2026

## Prinsipper

1. **Spillmotoren skilles fra grafikken.** All spillogikk er ren TypeScript uten grafikk, så den kan testes uten skjerm og senere få 3D-visning.
2. **Tunge beregninger går i bakgrunnen.** EPANET, SWMM og terrenganalysen kjører i hver sin Web Worker, så kartet aldri henger.
3. **Innhold er data.** Utviklingstre, levetider, priser, landprofiler og tekster ligger i datafiler, ikke i koden.
4. **Alt lagres med x, y og z** fra første dag.
5. **Tilfeldighet med fast startverdi**, så samme startverdi gir samme spill.
6. **Ett steg av gangen.** Hvert steg i utviklingsplanen skal kunne spilles eller testes i nettleseren.

## Verktøy

| Område | Verktøy | Hvorfor |
|---|---|---|
| Programmeringsspråk | TypeScript | Typer fanger feil tidlig, og samme språk brukes overalt |
| Byggverktøy | Vite | Rask utvikling, støtter Web Workers og WebAssembly |
| Pakkehåndtering | pnpm | Raskt og ryddig |
| Kartet (2D) | PixiJS | Rask 2D-grafikk med WebGL/WebGPU, tåler mange objekter |
| Paneler og menyer | React | Søknader, utviklingstre, økonomi og lengdeprofil |
| Lengdeprofil | SVG i React | Enkle, skarpe linjer og enkle dra-håndtak |
| Tilstand i grensesnittet | Zustand | Liten og enkel |
| Kommunikasjon med workers | Comlink | Funksjoner i workers kalles som vanlige funksjoner |
| Vannforsyning | epanet-js (`@epanet-js/epanet-engine`) | EPANET kompilert til WebAssembly, MIT-lisens |
| Avløp og overvann | SWMM 5.2 kompilert med Emscripten | Egen WebAssembly-bygg. EPA- eller OWA-varianten velges i steg 0 |
| Terrenganalyse | Egen kode (Priority-Flood og D8) | Enkle, kjente algoritmer uten tunge avhengigheter |
| Kartgenerering | simplex-noise, finpusset for hånd | Fiktiv by med elv, innsjø, ås og fjord |
| Kontroll av datafiler | Zod | Sjekker at utviklingstre, priser og landprofiler er riktige |
| Oversettelse | i18next | Norsk først, engelsk senere |
| Lagrede spill | IndexedDB (idb-keyval) | Lagring lokalt i nettleseren. Supabase kan gi skylagring senere |
| Testing | Vitest, senere Playwright | Enhetstester av beregninger og regler, og senere tester av hele spillet |
| Kodekvalitet | Biome | Lint og formatering i ett verktøy |
| Bygg og publisering | GitHub Actions og GitHub Pages | Automatisk bygg og test, og spillbar lenke etter hver endring |
| 3D (senere) | Three.js | Leser de samme dataene som 2D-kartet |
| Skrivebord og Steam (senere) | Tauri eller Electron | Pakker nettleserspillet som et vanlig program |

## Mappestruktur

```
vannsjefen/
├─ docs/            plan og teknisk dokumentasjon
├─ data/            utviklingstre, levetider, priser og landprofiler (JSON)
├─ locales/         nb.json og en.json
├─ engines/swmm/    SWMM-kildekode og byggeskript for WebAssembly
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

## Steg 0 i praksis

1. Sett opp prosjektet: Vite, TypeScript, Biome, Vitest, GitHub Actions og GitHub Pages.
2. Bygg SWMM til WebAssembly i GitHub Actions med Emscripten. Den ferdige filen sjekkes inn, så ingen trenger Emscripten lokalt.
3. Kjør et eksempel-.inp i nettleseren og sammenlign resultatet med EPA SWMM.
4. Test vannutveksling underveis i beregningen: hent overløp fra en kum, og sett tilløp til en kum. Avgjør om EPA- eller OWA-varianten av SWMM skal brukes, og sjekk lisensen.
5. Kjør EPANET via epanet-js med et eksempelnett.
6. Kjør terrenganalysen på et testkart og mål tiden.
7. Stresstest: lag et nett med for eksempel 5 000 ledninger og mål hvor raskt SWMM og EPANET går.

## Arbeidsform

- Claude bygger i repoet, ett steg om gangen, med hver endring som en pull request.
- GitHub Pages gir en spillbar lenke etter hver sammenslåing.
- Hydraulikken kontrolleres ved å eksportere .inp og åpne filen i EPA SWMM og EPANET.
- Til testing trengs bare en nettleser. For å kjøre spillet lokalt trengs Node.js (LTS) og pnpm.
