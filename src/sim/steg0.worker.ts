/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import epanetNet1 from '../../data/examples/epanet-net1.inp?raw';
import epanetNet1Native from '../../data/examples/epanet-net1.native.json';
import swmmExample1 from '../../data/examples/swmm-example1.inp?raw';
import swmmExample1Native from '../../data/examples/swmm-example1.native.rpt?raw';
import swmmWasmUrl from '../../engines/swmm/dist/swmm.wasm?url';
import { runEps } from './epanet/epanet';
import { runEpanetStress, runSwmmStress } from './stress/run';
import { runInflowExchange } from './swmm/exchange';
import { parseFlowContinuity, SwmmEngine } from './swmm/swmm';
import {
  analyseTerrain,
  fillAndSpill,
  levelForVolume,
  type TerrainAnalysis,
} from './terrain/analyse';
import { generateTestTerrain } from './terrain/generate';

let swmmModule: Promise<WebAssembly.Module> | undefined;
function getSwmmModule(): Promise<WebAssembly.Module> {
  swmmModule ??= WebAssembly.compileStreaming(fetch(swmmWasmUrl));
  return swmmModule;
}

function withoutTimestamps(report: string): string {
  return report
    .split('\n')
    .filter((l) => !/Analysis begun|Analysis ended|Total elapsed/.test(l))
    .join('\n')
    .trim();
}

let terrain: TerrainAnalysis | undefined;

const api = {
  async swmmExample() {
    const t0 = performance.now();
    const swmm = await SwmmEngine.create(await getSwmmModule());
    const { code, report } = swmm.run(swmmExample1);
    return {
      version: swmm.version,
      code,
      millis: performance.now() - t0,
      continuity: parseFlowContinuity(report),
      identicalToNative: withoutTimestamps(report) === withoutTimestamps(swmmExample1Native),
    };
  },

  async swmmExchange(flow: number) {
    const swmm = await SwmmEngine.create(await getSwmmModule());
    const r = runInflowExchange(swmm, swmmExample1, { node: '9', flow, fromHour: 1, toHour: 2 });
    const { report: _report, ...rest } = r;
    return rest;
  },

  async epanetNet1() {
    const r = await runEps(epanetNet1, 'net1');
    let maxDeviation = 0;
    for (let t = 0; t < r.times.length; t++) {
      for (let n = 0; n < r.nodes.length; n++) {
        const d = Math.abs(r.pressure[t][n] - epanetNet1Native.pressure[t][n]);
        maxDeviation = Math.max(maxDeviation, d);
      }
    }
    const i10 = r.nodes.indexOf('10');
    return {
      millis: r.millis,
      steps: r.times.length,
      nodes: r.nodes.length,
      maxDeviation,
      series: r.times.map((t, i) => ({ hour: t / 3600, pressure: r.pressure[i][i10] })),
    };
  },

  terrain(seed: number, size: number) {
    const t0 = performance.now();
    const hm = generateTestTerrain(seed, size, size, 2);
    const tGen = performance.now() - t0;
    terrain = analyseTerrain(hm);
    const z = hm.z;
    const filled = terrain.filled.slice();
    const depressionOf = terrain.depressionOf.slice();
    const accumulation = terrain.accumulation.slice();
    return Comlink.transfer(
      {
        size,
        cellSize: hm.cellSize,
        z,
        filled,
        depressionOf,
        accumulation,
        depressions: terrain.depressions.length,
        totalCapacity: terrain.depressions.reduce((s, d) => s + d.capacity, 0),
        timings: { generate: tGen, ...terrain.timings },
      },
      [z.buffer, filled.buffer, depressionOf.buffer, accumulation.buffer],
    );
  },

  terrainRain(mm: number) {
    if (!terrain) throw new Error('Lag terrenget først');
    const a = terrain;
    const t0 = performance.now();
    const area = a.cellSize * a.cellSize;
    const input = new Float32Array(a.receiver.length).fill((mm / 1000) * area);
    const r = fillAndSpill(a, input);
    // Vannstand i hvert lavbrekk
    const levels = new Float32Array(a.depressions.length);
    let full = 0;
    let stored = 0;
    for (const d of a.depressions) {
      levels[d.id] = levelForVolume(d, r.stored[d.id]);
      if (r.stored[d.id] >= d.capacity - 1e-6) full++;
      stored += r.stored[d.id];
    }
    const millis = performance.now() - t0;
    return Comlink.transfer(
      { levels, passed: r.passed, stored, outflow: r.outflow, full, millis },
      [levels.buffer, r.passed.buffer],
    );
  },

  async stressSwmm(branches: number, perBranch: number) {
    return runSwmmStress(await getSwmmModule(), branches, perBranch, 3);
  },

  stressEpanet(nx: number, ny: number) {
    return runEpanetStress(nx, ny, 24);
  },
};

export type Steg0Api = typeof api;

Comlink.expose(api);
