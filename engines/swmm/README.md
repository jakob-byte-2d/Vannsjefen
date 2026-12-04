# SWMM i WebAssembly

Vannsjefen bruker EPA SWMM 5.2.4 (offentlig eiendom), kompilert til WebAssembly med Zig (`wasm32-wasi`).

- `build.sh` henter kildekoden fra en fast commit i [USEPA/Stormwater-Management-Model](https://github.com/USEPA/Stormwater-Management-Model) og bygger `dist/swmm.wasm`.
- `wasi-compat.c` erstatter `mkstemp`, som WASI mangler. SWMM bruker den bare til å lage unike navn på midlertidige filer.
- Den ferdige filen `dist/swmm.wasm` er sjekket inn, så ingen trenger kompilatoren for å kjøre spillet.

## Bygge på nytt

```sh
pip install ziglang
pnpm build:swmm
```

## Hvorfor Zig og ikke Emscripten

Zig kan installeres med pip og bygger til WASI uten annet oppsett. WASI-modulen kjøres i nettleseren og i Node med `@bjorn3/browser_wasi_shim`, som gir et filsystem i minnet for `.inp`, `.rpt` og `.out`.

## Eksporterte funksjoner

`swmm_open`, `swmm_start`, `swmm_step`, `swmm_stride`, `swmm_end`, `swmm_report`, `swmm_close`, `swmm_run`, `swmm_getMassBalErr`, `swmm_getVersion`, `swmm_getError`, `swmm_getWarnings`, `swmm_getCount`, `swmm_getName`, `swmm_getIndex`, `swmm_getValue`, `swmm_setValue`, samt `malloc` og `free`.

`swmm_setValue(swmm_NODE_LATFLOW, …)` setter tilløp til en node underveis i beregningen, og `swmm_getValue(swmm_NODE_OVERFLOW, …)` henter overløp. Dette er grunnlaget for koblingen mellom ledningsnettet og terrenget.
