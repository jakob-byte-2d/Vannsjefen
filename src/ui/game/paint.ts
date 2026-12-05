import type { RainSnapshot } from '../../sim/sandbox/rainSim';
import type { AnalysisPayload } from '../../sim/sandbox.worker';
import type { Layers } from './store';

/** Tilrenningsareal som tegnes som bekk i tørt vær (m²). */
const DRAINAGE_AREA = 20_000;
/** Vannføring som tegnes som strømmende vann under regn (m³/s). */
const FLOW_THRESHOLD = 0.01;

/** Fargene i byatlaset. */
export const ATLAS = {
  paper: [239, 230, 206],
  lowland: [224, 221, 186],
  upland: [190, 196, 146],
  sea: [126, 178, 180],
  seaDeep: [96, 156, 164],
  shore: [92, 132, 128],
  contour: [150, 128, 92],
  stream: [74, 150, 160],
  tree: '#6f7f45',
  treeDark: '#55663a',
  treeLight: '#8c9a5a',
  rock: '#b7ad9a',
  rockEdge: '#8d8473',
};

/** Rask, fast pseudotilfeldig verdi for en rute. */
function hash(i: number, j: number, seed = 0): number {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Glatt verdistøy i [0, 1] med rutenett på `cell` ruter. */
function valueNoise(i: number, j: number, cell: number, seed: number): number {
  const fx = i / cell;
  const fy = j / cell;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0, seed) * (1 - sx) + hash(x0 + 1, y0, seed) * sx;
  const b = hash(x0, y0 + 1, seed) * (1 - sx) + hash(x0 + 1, y0 + 1, seed) * sx;
  return a * (1 - sy) + b * sy;
}

export interface TerrainPaintInput {
  z: Float32Array;
  N: number;
  cellSize: number;
  /** Tilrenningsareal per rute (m²), for bekker. */
  accumulation?: Float32Array;
  /** Piksler per rute i lerretet. */
  scale: number;
  /** Ruter der det er bygget (ingen trær eller stein). 1 = bebygd. */
  built?: Uint8Array;
}

/**
 * Terrenget som byatlas: pergament mot oliven etter høyde, skyggerelieff,
 * høydekurver hver 2. og 10. meter, sjø, bekker, trær og stein.
 */
export function paintTerrain(ctx: CanvasRenderingContext2D, inp: TerrainPaintInput): void {
  const { z, N, cellSize, scale, accumulation, built } = inp;
  const W = N * scale;
  const img = ctx.createImageData(W, W);
  const px = img.data;
  let zMax = 1;
  for (const v of z) if (v > zMax) zMax = v;

  const at = (x: number, y: number) => {
    const i = Math.max(0, Math.min(N - 1, x));
    const j = Math.max(0, Math.min(N - 1, y));
    return z[j * N + i];
  };
  // Bilineær høyde i pikselsenteret
  const sample = (px: number, py: number) => {
    const fx = (px + 0.5) / scale - 0.5;
    const fy = (py + 0.5) / scale - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
    const b = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
    return a * (1 - ty) + b * ty;
  };

  const h = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) h[y * W + x] = sample(x, y);
  const step = cellSize / scale;
  const lx = -0.6;
  const ly = -0.7;
  const lz = 0.4;
  const ln = Math.hypot(lx, ly, lz);

  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const v = h[i];
      const xl = h[y * W + Math.max(0, x - 1)];
      const xr = h[y * W + Math.min(W - 1, x + 1)];
      const yu = h[Math.max(0, y - 1) * W + x];
      const yd = h[Math.min(W - 1, y + 1) * W + x];
      const dzdx = (xr - xl) / (2 * step);
      const dzdy = (yd - yu) / (2 * step);
      let r: number;
      let g: number;
      let b: number;
      if (v < 0) {
        const d = Math.min(1, -v / 8);
        r = ATLAS.sea[0] + (ATLAS.seaDeep[0] - ATLAS.sea[0]) * d;
        g = ATLAS.sea[1] + (ATLAS.seaDeep[1] - ATLAS.sea[1]) * d;
        b = ATLAS.sea[2] + (ATLAS.seaDeep[2] - ATLAS.sea[2]) * d;
        // Strandlinje
        if (xl >= 0 || xr >= 0 || yu >= 0 || yd >= 0) {
          [r, g, b] = ATLAS.shore;
        }
      } else {
        const t = Math.min(1, Math.max(0, v / zMax) ** 0.8);
        r = ATLAS.lowland[0] + (ATLAS.upland[0] - ATLAS.lowland[0]) * t;
        g = ATLAS.lowland[1] + (ATLAS.upland[1] - ATLAS.lowland[1]) * t;
        b = ATLAS.lowland[2] + (ATLAS.upland[2] - ATLAS.lowland[2]) * t;
        // Myk skygge fra nordvest
        const len = Math.hypot(dzdx, dzdy, 1);
        const shade = (-dzdx * lx - dzdy * ly + lz) / (len * ln);
        const k = 0.78 + 0.35 * shade;
        r *= k;
        g *= k;
        b *= k;
        // Høydekurver
        const c2 = Math.floor(v / 2);
        const crosses2 = Math.floor(xr / 2) !== c2 || Math.floor(yd / 2) !== c2;
        if (crosses2) {
          const c10 = Math.floor(v / 10);
          const major = Math.floor(xr / 10) !== c10 || Math.floor(yd / 10) !== c10;
          const a = major ? 0.55 : 0.22;
          r = r * (1 - a) + ATLAS.contour[0] * a;
          g = g * (1 - a) + ATLAS.contour[1] * a;
          b = b * (1 - a) + ATLAS.contour[2] * a;
        }
        // Papirstruktur
        const grain = (hash(x, y, 7) - 0.5) * 6;
        r += grain;
        g += grain;
        b += grain;
      }
      const o = i * 4;
      px[o] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Bekker langs dreneringslinjene
  if (accumulation) {
    ctx.save();
    ctx.fillStyle = `rgb(${ATLAS.stream.join(',')})`;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const c = j * N + i;
        const acc = accumulation[c];
        if (acc < DRAINAGE_AREA * 4 || z[c] < 0) continue;
        const w = Math.min(2.4, 0.7 + Math.log10(acc / (DRAINAGE_AREA * 4)) * 1.2) * scale * 0.6;
        ctx.globalAlpha = Math.min(0.85, 0.45 + Math.log10(acc / DRAINAGE_AREA) * 0.2);
        ctx.beginPath();
        ctx.arc((i + 0.5) * scale, (j + 0.5) * scale, w, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Trær og stein der det ikke er bygget
  const cellsPerTree = 3;
  for (let j = 1; j < N - 1; j += cellsPerTree) {
    for (let i = 1; i < N - 1; i += cellsPerTree) {
      const c = j * N + i;
      const v = z[c];
      if (v < 1.5) continue;
      if (built?.[c]) continue;
      const slope =
        Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * cellSize);
      // Skog i klynger: glatt støy i to skalaer, mer skog i bratt terreng
      const forest = 0.65 * valueNoise(i, j, 28, 1) + 0.35 * valueNoise(i, j, 9, 2) + slope * 1.2;
      const r = hash(i, j, 3);
      const x = (i + hash(i, j, 4) * cellsPerTree) * scale;
      const y = (j + hash(i, j, 5) * cellsPerTree) * scale;
      if (slope > 0.32 && r < 0.25) {
        // Stein i bratte partier
        const s = (1.2 + r * 3) * scale;
        ctx.fillStyle = ATLAS.rock;
        ctx.strokeStyle = ATLAS.rockEdge;
        ctx.lineWidth = Math.max(0.6, scale * 0.3);
        ctx.beginPath();
        ctx.moveTo(x - s, y + s * 0.4);
        ctx.lineTo(x - s * 0.3, y - s * 0.7);
        ctx.lineTo(x + s * 0.8, y - s * 0.4);
        ctx.lineTo(x + s, y + s * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (forest > 0.66 && r < 0.8) {
        const s = (1.4 + hash(i, j, 6) * 1.3) * scale;
        ctx.fillStyle = 'rgba(60, 60, 30, 0.18)';
        ctx.beginPath();
        ctx.arc(x + s * 0.35, y + s * 0.35, s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = r < 0.3 ? ATLAS.treeDark : ATLAS.tree;
        ctx.beginPath();
        ctx.arc(x, y, s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ATLAS.treeLight;
        ctx.beginPath();
        ctx.arc(x - s * 0.3, y - s * 0.3, s * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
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
      if (d < -0.02) blend(px, o, 200, 110, 50, Math.min(0.55, 0.2 + -d / 3));
      else if (d > 0.02) blend(px, o, 120, 90, 50, Math.min(0.55, 0.2 + d / 3));
    }
    if (z[i] < 0) continue;
    const dep = analysis.depressionOf[i];
    if (rain && layers.water) {
      if (dep >= 0 && rain.levels[dep] > z[i] + 0.005) {
        const depth = rain.levels[dep] - z[i];
        blend(px, o, 40, 110, 170, Math.min(0.9, 0.45 + depth / 1.2));
      } else {
        const q = rain.flow[i];
        if (q > FLOW_THRESHOLD) {
          blend(px, o, 40, 120, 175, Math.min(0.95, 0.35 + Math.log10(q / FLOW_THRESHOLD) / 2.5));
        }
      }
    } else {
      if (layers.depressions && dep >= 0 && analysis.filled[i] - z[i] > 0.02) {
        blend(px, o, 90, 150, 170, Math.min(0.6, 0.25 + (analysis.filled[i] - z[i]) / 2));
      }
      if (layers.drainage && analysis.accumulation[i] > DRAINAGE_AREA) {
        const a = Math.min(0.75, 0.25 + Math.log10(analysis.accumulation[i] / DRAINAGE_AREA) / 2.5);
        blend(px, o, 60, 130, 160, a);
      }
    }
  }
}
