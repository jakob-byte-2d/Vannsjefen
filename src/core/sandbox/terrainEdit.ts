import { PRICES } from './catalog';
import type { Ground } from './network';

/** Et terreng i spillet: rutenett med høyder, der cellen (i, j) har sentrum i ((i + 0,5)·cs, (j + 0,5)·cs). */
export interface TerrainGrid {
  size: number;
  cellSize: number;
  z: Float32Array;
}

/** Terrenghøyde i et punkt med bilineær interpolasjon. */
export function makeGround(t: TerrainGrid): Ground {
  const { size: N, cellSize: cs, z } = t;
  return (x: number, y: number) => {
    const fx = Math.max(0, Math.min(N - 1, x / cs - 0.5));
    const fy = Math.max(0, Math.min(N - 1, y / cs - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(N - 1, x0 + 1);
    const y1 = Math.min(N - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = z[y0 * N + x0] * (1 - tx) + z[y0 * N + x1] * tx;
    const b = z[y1 * N + x0] * (1 - tx) + z[y1 * N + x1] * tx;
    return a * (1 - ty) + b * ty;
  };
}

/** Summerer to høydelag. */
export function addLayers(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + b[i];
  return out;
}

/** Myk overgang fra 1 i sentrum til 0 i kanten. */
const falloff = (d: number, r: number) => (d >= r ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / r)));

function forCellsInCircle(
  t: TerrainGrid,
  cx: number,
  cy: number,
  r: number,
  fn: (i: number, d: number) => void,
): void {
  const { size: N, cellSize: cs } = t;
  const i0 = Math.max(0, Math.floor((cx - r) / cs));
  const i1 = Math.min(N - 1, Math.ceil((cx + r) / cs));
  const j0 = Math.max(0, Math.floor((cy - r) / cs));
  const j1 = Math.min(N - 1, Math.ceil((cy + r) / cs));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) * cs - cx, (j + 0.5) * cs - cy);
      if (d < r) fn(j * N + i, d);
    }
  }
}

/** Senker (negativ mengde) eller hever terrenget med en pensel. Endrer utkastet. */
export function brush(
  t: TerrainGrid,
  draft: Float32Array,
  cx: number,
  cy: number,
  radius: number,
  amount: number,
): void {
  forCellsInCircle(t, cx, cy, radius, (i, d) => {
    draft[i] += amount * falloff(d, radius);
  });
}

/** Flater ut terrenget mot en høyde. `strength` mellom 0 og 1. */
export function flatten(
  t: TerrainGrid,
  draft: Float32Array,
  cx: number,
  cy: number,
  radius: number,
  target: number,
  strength: number,
): void {
  forCellsInCircle(t, cx, cy, radius, (i, d) => {
    const z = t.z[i] + draft[i];
    draft[i] += (target - z) * strength * falloff(d, radius);
  });
}

export type LineKind = 'grøft' | 'voll';

export interface LineOptions {
  kind: LineKind;
  /** Bunnbredde for grøft, toppbredde for voll (m). */
  width: number;
  /** Dybde for grøft, høyde for voll (m). */
  depth: number;
  /** Sideskråning (horisontal per vertikal), f.eks. 2 betyr 1:2. */
  sideSlope: number;
}

/**
 * Grøft eller voll langs en linje. Grøfta får jevnt fall fra start til slutt:
 * bunnen går fra (terreng − dybde) i start til (terreng − dybde) i slutt.
 */
export function line(
  t: TerrainGrid,
  draft: Float32Array,
  points: { x: number; y: number }[],
  opts: LineOptions,
): void {
  if (points.length < 2) return;
  const ground = makeGround({ ...t, z: addLayers(t.z, draft) });
  const chain: number[] = [0];
  for (let k = 1; k < points.length; k++) {
    chain.push(
      chain[k - 1] + Math.hypot(points[k].x - points[k - 1].x, points[k].y - points[k - 1].y),
    );
  }
  const total = chain[chain.length - 1] || 1;
  const startLevel = ground(points[0].x, points[0].y);
  const endLevel = ground(points[points.length - 1].x, points[points.length - 1].y);
  const half = opts.width / 2;
  const reach = half + opts.depth * opts.sideSlope + t.cellSize;
  const { size: N, cellSize: cs } = t;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const i0 = Math.max(0, Math.floor((Math.min(...xs) - reach) / cs));
  const i1 = Math.min(N - 1, Math.ceil((Math.max(...xs) + reach) / cs));
  const j0 = Math.max(0, Math.floor((Math.min(...ys) - reach) / cs));
  const j1 = Math.min(N - 1, Math.ceil((Math.max(...ys) + reach) / cs));
  const snapshot = addLayers(t.z, draft);

  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const px = (i + 0.5) * cs;
      const py = (j + 0.5) * cs;
      // Nærmeste punkt på linjen og avstanden langs den
      let bestD = Number.POSITIVE_INFINITY;
      let bestS = 0;
      for (let k = 1; k < points.length; k++) {
        const a = points[k - 1];
        const b = points[k];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        const f = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2));
        const d = Math.hypot(px - (a.x + f * dx), py - (a.y + f * dy));
        if (d < bestD) {
          bestD = d;
          bestS = chain[k - 1] + f * Math.sqrt(len2);
        }
      }
      if (bestD > reach) continue;
      const idx = j * N + i;
      const z = snapshot[idx];
      const side = Math.max(0, bestD - half) / opts.sideSlope;
      if (opts.kind === 'grøft') {
        const bottom = startLevel + ((endLevel - startLevel) * bestS) / total - opts.depth;
        const target = bottom + side;
        if (target < z) draft[idx] += target - z;
      } else {
        const crest = ground(px, py) + opts.depth;
        const target = crest - side;
        if (target > z) draft[idx] += target - z;
      }
    }
  }
}

/** Forsenkning: flat bunn i et rektangel, med skråning 1:2 inn fra kantene. */
export function basin(
  t: TerrainGrid,
  draft: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth: number,
): void {
  const { size: N, cellSize: cs } = t;
  const ax = Math.min(x0, x1);
  const bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1);
  const by = Math.max(y0, y1);
  const i0 = Math.max(0, Math.floor(ax / cs));
  const i1 = Math.min(N - 1, Math.floor(bx / cs));
  const j0 = Math.max(0, Math.floor(ay / cs));
  const j1 = Math.min(N - 1, Math.floor(by / cs));
  let rim = Number.POSITIVE_INFINITY;
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) rim = Math.min(rim, t.z[j * N + i] + draft[j * N + i]);
  const bottom = rim - depth;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const px = (i + 0.5) * cs;
      const py = (j + 0.5) * cs;
      const edge = Math.min(px - ax, bx - px, py - ay, by - py);
      const target = bottom + Math.max(0, depth - edge / 2);
      const idx = j * N + i;
      const z = t.z[idx] + draft[idx];
      if (target < z) draft[idx] += target - z;
    }
  }
}

export interface DraftStats {
  /** Utgravd volum (m³). */
  cut: number;
  /** Fylt volum (m³). */
  fill: number;
  cost: number;
  cells: number;
}

export function draftStats(draft: Float32Array, cellSize: number): DraftStats {
  const area = cellSize * cellSize;
  let cut = 0;
  let fill = 0;
  let cells = 0;
  for (const d of draft) {
    if (d < -1e-4) {
      cut -= d * area;
      cells++;
    } else if (d > 1e-4) {
      fill += d * area;
      cells++;
    }
  }
  return { cut, fill, cost: (cut + fill) * PRICES.terrain, cells };
}
