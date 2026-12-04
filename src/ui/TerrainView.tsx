import { useEffect, useRef } from 'react';

export interface TerrainData {
  size: number;
  cellSize: number;
  z: Float32Array;
  filled: Float32Array;
  depressionOf: Int32Array;
  accumulation: Float32Array;
}

export interface RainData {
  levels: Float32Array;
  passed: Float32Array;
  /** Regnmengden i meter, brukt til å skalere dreneringslinjene. */
  depth: number;
}

interface Props {
  terrain: TerrainData;
  rain?: RainData;
  showDepressions: boolean;
  showDrainage: boolean;
}

/** Tegner terrenget som skyggerelieff med lavbrekk og dreneringslinjer. */
export function TerrainView({ terrain, rain, showDepressions, showDrainage }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const { size: N, cellSize, z, filled, depressionOf, accumulation } = terrain;
    canvas.width = N;
    canvas.height = N;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(N, N);
    const px = img.data;

    let zMin = Number.POSITIVE_INFINITY;
    let zMax = Number.NEGATIVE_INFINITY;
    for (const v of z) {
      zMin = Math.min(zMin, v);
      zMax = Math.max(zMax, v);
    }
    // Lys fra nordvest
    const lx = -0.5;
    const ly = -0.5;
    const lz = Math.SQRT1_2;
    const drainageThreshold = 20_000; // m² tilrenningsareal (2 ha)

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
        const shade = Math.max(0.25, (-dzdx * lx - dzdy * ly + lz) / len);

        const t = (z[i] - zMin) / (zMax - zMin || 1);
        let r = 120 + 90 * t;
        let g = 155 + 30 * t;
        let b = 100 + 40 * t;
        if (z[i] < 0) {
          r = 70;
          g = 110;
          b = 160;
        }
        r *= shade;
        g *= shade;
        b *= shade;

        const d = depressionOf[i];
        if (rain && d >= 0 && rain.levels[d] > z[i]) {
          const depth = rain.levels[d] - z[i];
          const a = Math.min(0.9, 0.35 + depth / 1.5);
          r = r * (1 - a) + 30 * a;
          g = g * (1 - a) + 90 * a;
          b = b * (1 - a) + 200 * a;
        } else if (showDepressions && !rain && d >= 0) {
          const depth = filled[i] - z[i];
          const a = Math.min(0.6, 0.2 + depth / 2);
          r = r * (1 - a) + 90 * a;
          g = g * (1 - a) + 160 * a;
          b = b * (1 - a) + 230 * a;
        }

        if (showDrainage && z[i] >= 0) {
          // Etter regn: volum som rant gjennom cellen, omregnet til tilsvarende tilrenningsareal
          const flow = rain ? rain.passed[i] / Math.max(rain.depth, 1e-6) : accumulation[i];
          const threshold = drainageThreshold;
          if (flow > threshold) {
            const a = Math.min(1, 0.4 + Math.log10(flow / threshold) / 2);
            r = r * (1 - a) + 20 * a;
            g = g * (1 - a) + 70 * a;
            b = b * (1 - a) + 190 * a;
          }
        }
        const o = i * 4;
        px[o] = r;
        px[o + 1] = g;
        px[o + 2] = b;
        px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [terrain, rain, showDepressions, showDrainage]);

  return <canvas ref={ref} className="terrain" aria-label="Testterreng" />;
}
