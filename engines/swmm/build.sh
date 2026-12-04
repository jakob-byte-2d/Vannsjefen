#!/usr/bin/env bash
# Bygger EPA SWMM 5.2 til WebAssembly (wasm32-wasi) med Zig.
# Krever python3 og Zig fra pip:  pip install ziglang
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENDOR="$HERE/.vendor/swmm"
OUT="$HERE/dist/swmm.wasm"

# Fast versjon av kildekoden (EPA SWMM 5.2.4, offentlig eiendom)
REPO="https://github.com/USEPA/Stormwater-Management-Model.git"
COMMIT="07c371f8a0d477da1d9d4e7c0d75719664f62fec"

if [ ! -d "$VENDOR/.git" ]; then
  mkdir -p "$VENDOR"
  git -C "$VENDOR" init -q
  git -C "$VENDOR" remote add origin "$REPO"
fi
if [ "$(git -C "$VENDOR" rev-parse HEAD 2>/dev/null || true)" != "$COMMIT" ]; then
  git -C "$VENDOR" fetch -q --depth 1 origin "$COMMIT"
  git -C "$VENDOR" checkout -q FETCH_HEAD
fi

SRC="$VENDOR/src/solver"
EXPORTS=(
  swmm_open swmm_start swmm_step swmm_stride swmm_end swmm_report swmm_close swmm_run
  swmm_getMassBalErr swmm_getVersion swmm_getError swmm_getWarnings
  swmm_getCount swmm_getName swmm_getIndex swmm_getValue swmm_setValue
  malloc free
)
EXFLAGS=()
for e in "${EXPORTS[@]}"; do EXFLAGS+=("-Wl,--export=$e"); done

mkdir -p "$HERE/dist"
python3 -m ziglang cc \
  -target wasm32-wasi -O2 -s -mexec-model=reactor \
  -include "$HERE/wasi-compat.h" \
  -I"$SRC" -I"$SRC/include" \
  "$SRC"/*.c "$HERE/wasi-compat.c" -lm \
  "${EXFLAGS[@]}" \
  -o "$OUT"

echo "Bygget $OUT ($(wc -c < "$OUT") byte)"
