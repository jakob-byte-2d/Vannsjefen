import { runEps } from '../epanet/epanet';
import { SwmmObject } from '../swmm/constants';
import { parseFlowContinuity, SwmmEngine } from '../swmm/swmm';
import { generateEpanetNetwork, generateSwmmNetwork } from './networks';

export interface StressResult {
  engine: 'SWMM' | 'EPANET';
  /** Antall ledninger. */
  links: number;
  nodes: number;
  simulatedHours: number;
  millis: number;
  /** Hvor mange simulerte sekunder som regnes per sekund. */
  speedup: number;
  steps: number;
  note: string;
}

export async function runSwmmStress(
  module: WebAssembly.Module,
  branches: number,
  perBranch: number,
  hours = 3,
): Promise<StressResult> {
  const inp = generateSwmmNetwork({ branches, perBranch, hours });
  const swmm = await SwmmEngine.create(module);
  const t0 = performance.now();
  swmm.open(inp);
  const links = swmm.count(SwmmObject.Link);
  const nodes = swmm.count(SwmmObject.Node);
  swmm.start();
  let steps = 0;
  while (swmm.step() > 0) steps++;
  swmm.end();
  const millis = performance.now() - t0;
  const continuity = parseFlowContinuity(swmm.report());
  swmm.close();
  return {
    engine: 'SWMM',
    links,
    nodes,
    simulatedHours: hours,
    millis,
    speedup: (hours * 3600) / (millis / 1000),
    steps,
    note: `Kontinuitetsfeil ${continuity['Continuity Error (%)']?.toFixed(2) ?? '?'} %, flom ${continuity['Flooding Loss']?.toFixed(1) ?? '?'} mill. liter`,
  };
}

export async function runEpanetStress(nx: number, ny: number, hours = 24): Promise<StressResult> {
  const inp = generateEpanetNetwork({ nx, ny, hours });
  const r = await runEps(inp, `stress${nx}x${ny}`);
  const links = nx * (ny - 1) + ny * (nx - 1) + 1;
  // Laveste trykk i forbrukspunktene (høydebassenget R1 har alltid trykk 0)
  const junctions = r.nodes.map((id, i) => (id === 'R1' ? -1 : i)).filter((i) => i >= 0);
  let minPressure = Number.POSITIVE_INFINITY;
  for (const row of r.pressure)
    for (const i of junctions) minPressure = Math.min(minPressure, row[i]);
  return {
    engine: 'EPANET',
    links,
    nodes: nx * ny + 1,
    simulatedHours: hours,
    millis: r.millis,
    speedup: (hours * 3600) / (r.millis / 1000),
    steps: r.times.length,
    note: `Laveste trykk ${minPressure.toFixed(1)} m`,
  };
}
