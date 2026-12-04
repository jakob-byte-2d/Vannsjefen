# Vannsjefen

Et byggespill i sanntid der du er vannsjef i en fiktiv by fra 1624 og videre. Maskinen bygger byen, og du bygger og drifter vann og avløp. Beregningene bygger på EPANET og SWMM.

- [Spillplan](docs/plan.md)
- [Teknisk oppbygging, verktøy og resultater fra steg 0](docs/teknisk.md)
- Testside: https://jakob-byte-2d.github.io/Vannsjefen/ (publiseres automatisk fra `main`)

## Status

Steg 0 (tekniske tester) er ferdig. SWMM, EPANET og terrenganalysen kjører i nettleseren og er kontrollert mot vanlige versjoner av SWMM og EPANET. Neste steg er steg 1: sandkasse.

## Kjøre lokalt

Krever Node.js 22 og pnpm.

```sh
pnpm install
pnpm dev        # testsiden på http://localhost:5173
pnpm test       # tester mot fasit
pnpm stress     # stresstest med store nett
```

SWMM er ferdig bygget i `engines/swmm/dist/swmm.wasm`. Se [engines/swmm/README.md](engines/swmm/README.md) for å bygge den på nytt.
