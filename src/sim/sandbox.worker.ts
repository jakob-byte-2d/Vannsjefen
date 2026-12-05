/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import swmmWasmUrl from '../../engines/swmm/dist/swmm.wasm?url';
import type { Network } from '../core/sandbox/network';
import { RAIN_PRESETS } from '../core/sandbox/rain';
import { makeGround } from '../core/sandbox/terrainEdit';
import { type RainOptions, RainSimulation, type RainSnapshot } from './sandbox/rainSim';
import { analyseTerrain, type TerrainAnalysis } from './terrain/analyse';
import { generateTestTerrain } from './terrain/generate';

let swmmModule: Promise<WebAssembly.Module> | undefined;
function getSwmmModule(): Promise<WebAssembly.Module> {
  swmmModule ??= WebAssembly.compileStreaming(fetch(swmmWasmUrl));
  return swmmModule;
}

let size = 0;
let cellSize = 0;
let current: { z: Float32Array; analysis: TerrainAnalysis } | undefined;
let rain: RainSimulation | undefined;

export interface AnalysisPayload {
  filled: Float32Array;
  depressionOf: Int32Array;
  accumulation: Float32Array;
  depressions: number;
  capacity: number;
  millis: number;
}

function payload(a: TerrainAnalysis, millis: number): AnalysisPayload {
  const filled = a.filled.slice();
  const depressionOf = a.depressionOf.slice();
  const accumulation = a.accumulation.slice();
  return Comlink.transfer(
    {
      filled,
      depressionOf,
      accumulation,
      depressions: a.depressions.length,
      capacity: a.depressions.reduce((s, d) => s + d.capacity, 0),
      millis,
    },
    [filled.buffer, depressionOf.buffer, accumulation.buffer],
  );
}

function analyse(z: Float32Array): { analysis: TerrainAnalysis; millis: number } {
  const t0 = performance.now();
  const analysis = analyseTerrain({ width: size, height: size, cellSize, z });
  return { analysis, millis: performance.now() - t0 };
}

function transferSnapshot(s: RainSnapshot): RainSnapshot {
  return Comlink.transfer(s, [s.levels.buffer, s.flow.buffer]);
}

const api = {
  /** Lager startterrenget. */
  init(seed: number, n = 512, cs = 2) {
    size = n;
    cellSize = cs;
    const hm = generateTestTerrain(seed, n, n, cs);
    return Comlink.transfer({ size: n, cellSize: cs, z: hm.z }, [hm.z.buffer]);
  },

  /** Analyserer terrenget og gjør det til det gjeldende. */
  setTerrain(z: Float32Array): AnalysisPayload {
    const { analysis, millis } = analyse(z);
    current = { z, analysis };
    return payload(analysis, millis);
  },

  /** Analyserer et utkast uten å lagre det. */
  preview(z: Float32Array): AnalysisPayload {
    const { analysis, millis } = analyse(z);
    return payload(analysis, millis);
  },

  async startRain(
    net: Network,
    presetId: string,
    options: RainOptions = {},
  ): Promise<RainSnapshot> {
    if (!current) throw new Error('Terrenget er ikke klart');
    rain?.close();
    const preset = RAIN_PRESETS.find((p) => p.id === presetId) ?? RAIN_PRESETS[0];
    const ground = makeGround({ size, cellSize, z: current.z });
    rain = await RainSimulation.create(
      current.analysis,
      net,
      ground,
      preset,
      await getSwmmModule(),
      options,
    );
    return transferSnapshot(rain.snapshot());
  },

  advanceRain(seconds: number): RainSnapshot {
    if (!rain) throw new Error('Ingen regn');
    return transferSnapshot(rain.advance(seconds));
  },

  stopRain(): void {
    rain?.close();
    rain = undefined;
  },

  /** Regner vannforsyningen et døgn med EPANET. Gir trykk per node og time. */
  async runWater(inp: string): Promise<WaterResult> {
    const { runEps } = await import('./epanet/epanet');
    try {
      const r = await runEps(inp, 'vann');
      return { nodes: r.nodes, pressure: r.pressure, millis: r.millis };
    } catch (e) {
      return {
        nodes: [],
        pressure: [],
        millis: 0,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  },
};

export interface WaterResult {
  /** EPANET-navn på nodene (R… for vannverket, J… for knutepunkter). */
  nodes: string[];
  /** Trykk (m) per time og node. */
  pressure: number[][];
  millis: number;
  error?: string;
}

export type SandboxApi = typeof api;

Comlink.expose(api);
