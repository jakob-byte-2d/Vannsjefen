# Vannsjefen

Et byggespill i sanntid der du er vannsjef i en fiktiv by fra 1624 og videre. Maskinen bygger byen, og du bygger og drifter vann og avløp. Beregningene bygger på EPANET og SWMM.

- [Spillplan](docs/plan.md)
- [Teknisk oppbygging, verktøy og resultater](docs/teknisk.md)
- Spill: https://jakob-byte-2d.github.io/Vannsjefen/ (publiseres automatisk fra `main`)
- Tekniske tester fra steg 0: https://jakob-byte-2d.github.io/Vannsjefen/#/tester

## Status

- Steg 0 (tekniske tester) er ferdig.
- Steg 1 (sandkasse) er ferdig: terreng med lavbrekk og dreneringslinjer, terrengverktøy med utkast, tidskontroll, avløpsledninger med automatisk profil, lengdeprofil, oppgradering, sluk og regn der terreng og ledningsnett regnes sammen.

- Steg 2 (byen): reguleringsplaner og byggesøknader med godkjenning og avslag, penger ved godkjenning, frister og tillit, rekkefølgen infrastruktur → vei → tomter, dagmulkt, vannledninger med trykk fra EPANET og bygg som gir spillvann og takvann til avløpsnettet. Kartet er tegnet som et byatlas.

Neste steg er steg 3: økonomi, hendelser og målinger.

## Kjøre lokalt

Krever Node.js 22 og pnpm.

```sh
pnpm install
pnpm dev        # spillet på http://localhost:5173
pnpm test       # tester mot fasit
pnpm stress     # stresstest med store nett
```

SWMM er ferdig bygget i `engines/swmm/dist/swmm.wasm`. Se [engines/swmm/README.md](engines/swmm/README.md) for å bygge den på nytt.
