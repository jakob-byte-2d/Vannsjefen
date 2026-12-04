import { describe, expect, it } from 'vitest';
import { analyseTerrain, fillAndSpill, levelForVolume } from '../src/sim/terrain/analyse';
import { generateTestTerrain } from '../src/sim/terrain/generate';
import { createHeightmap } from '../src/sim/terrain/heightmap';

describe('Terrenganalyse', () => {
  it('finner et lavbrekk i en kasse med åpning i kanten', () => {
    // 21 × 21 ruter à 1 m. Kanten er 10 m høy, innsiden 0 m, og én åpning i kanten er 5 m.
    const hm = createHeightmap(21, 21, 1);
    for (let y = 0; y < 21; y++) {
      for (let x = 0; x < 21; x++) {
        const edge = x === 0 || y === 0 || x === 20 || y === 20;
        hm.z[y * 21 + x] = edge ? 10 : 0;
      }
    }
    const gap = 0 * 21 + 10;
    hm.z[gap] = 5;

    const a = analyseTerrain(hm);
    expect(a.depressions).toHaveLength(1);
    const d = a.depressions[0];
    expect(d.cells).toBe(19 * 19);
    expect(d.spillLevel).toBe(5);
    expect(d.bottom).toBe(0);
    expect(d.capacity).toBeCloseTo(19 * 19 * 5);
    expect(d.outlet).toBe(gap);
    expect(levelForVolume(d, d.capacity / 2)).toBeCloseTo(2.5);
  });

  it('har ingen lavbrekk på et skrått plan', () => {
    const hm = createHeightmap(50, 40, 2);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 50; x++) hm.z[y * 50 + x] = x * 0.01 + y * 0.02;
    const a = analyseTerrain(hm);
    expect(a.depressions).toHaveLength(0);
    // Alt vann renner ut av kartet
    let out = 0;
    for (let c = 0; c < a.receiver.length; c++) if (a.receiver[c] < 0) out += a.accumulation[c];
    expect(out).toBeCloseTo(50 * 40 * 4);
  });

  it('bevarer volumet ved fyll-og-renn på et tilfeldig terreng', () => {
    const hm = generateTestTerrain(42, 256, 256, 2);
    const a = analyseTerrain(hm);
    expect(a.depressions.length).toBeGreaterThan(0);
    expect(a.order.length).toBe(256 * 256);

    // 30 mm regn på alle ruter
    const rain = new Float32Array(256 * 256).fill(0.03 * 4);
    const r = fillAndSpill(a, rain);
    let stored = 0;
    for (const v of r.stored) stored += v;
    const total = 256 * 256 * 0.03 * 4;
    expect(stored + r.outflow).toBeCloseTo(total, 0);
    for (let d = 0; d < a.depressions.length; d++) {
      expect(r.stored[d]).toBeLessThanOrEqual(a.depressions[d].capacity + 1e-6);
    }
  });

  it('er rask nok for et kart på 1 × 1 km med 2 m ruter', () => {
    const hm = generateTestTerrain(7, 512, 512, 2);
    const t0 = performance.now();
    const a = analyseTerrain(hm);
    const ms = performance.now() - t0;
    console.log(
      `Terrenganalyse 512 × 512: ${ms.toFixed(0)} ms, ${a.depressions.length} lavbrekk`,
      a.timings,
    );
    expect(ms).toBeLessThan(5000);
  });
});
