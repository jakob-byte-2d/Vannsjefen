import type { RainSnapshot } from '../../sim/sandbox/rainSim';
import type { AnalysisPayload } from '../../sim/sandbox.worker';
import type { Layers } from './store';

/** Tilrenningsareal som tegnes som dreneringslinje i tørt vær (m²). */
const DRAINAGE_AREA = 20_000;
/** Vannføring som tegnes som strømmende vann under regn (m³/s). */
const FLOW_THRESHOLD = 0.01;

/** Terrenget som skyggerelieff med farge etter høyde. */
export function paintTerrain(img: ImageData, z: Float32Array, N: number, cellSize: number): void {
  const px = img.data;
  let zMin = Number.POSITIVE_INFINITY;
  let zMax = Number.NEGATIVE_INFINITY;
  for (const v of z) {
    if (v < zMin) zMin = v;
    if (v > zMax) zMax = v;
  }
  const lx = -0.5;
  const ly = -0.5;
  const lz = Math.SQRT1_2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const xl = z[y * N + Math.max(0, x - 1)];
      const xr = z[y * N + Math.min(N - 1, x + 1)];
      const yu = z[Math.max(0, y - 1) * N + x];
      const yd = z[Math.min(N - 1, y + 1) * N + x];
      const dzdx = (xr - xl) / (2 * cellSize);
      const dzdy = (yd - yu) / (2 * cellSize);
      const len = Math.hypot(dzdx, dzdy, 1);
      const shade = Math.max(0.3, (-dzdx * lx - dzdy * ly + lz) / len);
      const t = (z[i] - Math.max(0, zMin)) / (zMax - Math.max(0, zMin) || 1);
      let r = 118 + 92 * t;
      let g = 150 + 34 * t;
      let b = 96 + 44 * t;
      if (z[i] < 0) {
        r = 64;
        g = 104;
        b = 150;
      }
      const o = i * 4;
      px[o] = r * shade;
      px[o + 1] = g * shade;
      px[o + 2] = b * shade;
      px[o + 3] = 255;
    }
  }
}

export interface OverlayInput {
  N: number;
  cellSize: number;
  z: Float32Array;
  analysis: AnalysisPayload;
  layers: Layers;
  rain?: RainSnapshot;
  draft?: Float32Array;
}

function blend(px: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void {
  const a0 = px[o + 3] / 255;
  const out = a + a0 * (1 - a);
  if (out <= 0) return;
  px[o] = (r * a + px[o] * a0 * (1 - a)) / out;
  px[o + 1] = (g * a + px[o + 1] * a0 * (1 - a)) / out;
  px[o + 2] = (b * a + px[o + 2] * a0 * (1 - a)) / out;
  px[o + 3] = out * 255;
}

/** Lavbrekk, dreneringslinjer, vann og utkast som et gjennomsiktig lag over terrenget. */
export function paintOverlay(img: ImageData, inp: OverlayInput): void {
  const { N, z, analysis, layers, rain, draft } = inp;
  const px = img.data;
  px.fill(0);
  for (let i = 0; i < N * N; i++) {
    const o = i * 4;
    if (draft) {
      const d = draft[i];
      if (d < -0.02) blend(px, o, 230, 120, 40, Math.min(0.55, 0.2 + -d / 3));
      else if (d > 0.02) blend(px, o, 120, 90, 40, Math.min(0.55, 0.2 + d / 3));
    }
    if (z[i] < 0) continue;
    const dep = analysis.depressionOf[i];
    if (rain && layers.water) {
      if (dep >= 0 && rain.levels[dep] > z[i] + 0.005) {
        const depth = rain.levels[dep] - z[i];
        blend(px, o, 30, 95, 210, Math.min(0.9, 0.45 + depth / 1.2));
      } else {
        const q = rain.flow[i];
        if (q > FLOW_THRESHOLD) {
          blend(px, o, 25, 85, 220, Math.min(0.95, 0.35 + Math.log10(q / FLOW_THRESHOLD) / 2.5));
        }
      }
    } else {
      if (layers.depressions && dep >= 0 && analysis.filled[i] - z[i] > 0.02) {
        blend(px, o, 90, 160, 235, Math.min(0.6, 0.25 + (analysis.filled[i] - z[i]) / 2));
      }
      if (layers.drainage && analysis.accumulation[i] > DRAINAGE_AREA) {
        const a = Math.min(0.9, 0.35 + Math.log10(analysis.accumulation[i] / DRAINAGE_AREA) / 2);
        blend(px, o, 30, 80, 200, a);
      }
    }
  }
}
