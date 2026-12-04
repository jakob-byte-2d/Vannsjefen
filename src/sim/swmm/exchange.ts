import { SwmmObject } from './constants';
import { parseFlowContinuity, type SwmmEngine } from './swmm';

export interface InflowExchangeOptions {
  /** Noden som får tilløp. */
  node: string;
  /** Tilløp i m³/s (modellen må bruke CMS). */
  flow: number;
  fromHour: number;
  toHour: number;
}

export interface ExchangeSample {
  hour: number;
  inflow: number;
  overflow: number;
  totalOverflow: number;
}

export interface InflowExchangeResult {
  steps: number;
  /** Tilført volum i m³, regnet ut her i JavaScript. */
  injectedVolume: number;
  /** Største overløp fra noden i m³/s. */
  maxOverflow: number;
  /** Overløp fra alle noder summert over tid, i m³. */
  overflowVolume: number;
  samples: ExchangeSample[];
  continuity: Record<string, number>;
  report: string;
  millis: number;
}

/**
 * Kjører en modell steg for steg, setter tilløp til en node i et tidsrom
 * og leser overløp underveis. Dette er koblingen terrenget skal bruke.
 */
export function runInflowExchange(
  swmm: SwmmEngine,
  inp: string,
  opts: InflowExchangeOptions,
): InflowExchangeResult {
  const t0 = performance.now();
  swmm.open(inp);
  swmm.start();
  const node = swmm.nodeIndex(opts.node);
  const nodeCount = swmm.count(SwmmObject.Node);

  let last = 0;
  let steps = 0;
  let injectedVolume = 0;
  let maxOverflow = 0;
  let overflowVolume = 0;
  let nextSample = 0;
  const samples: ExchangeSample[] = [];

  for (;;) {
    const hour = last * 24;
    const q = hour >= opts.fromHour && hour < opts.toHour ? opts.flow : 0;
    swmm.setNodeInflow(node, q);
    const elapsed = swmm.step();
    if (elapsed <= 0) break;
    const dt = (elapsed - last) * 86400;
    injectedVolume += q * dt;

    const overflow = swmm.nodeOverflow(node);
    let total = 0;
    for (let i = 0; i < nodeCount; i++) total += swmm.nodeOverflow(i);
    overflowVolume += total * dt;
    maxOverflow = Math.max(maxOverflow, overflow);

    if (elapsed * 24 >= nextSample) {
      samples.push({ hour: elapsed * 24, inflow: q, overflow, totalOverflow: total });
      nextSample += 5 / 60;
    }
    last = elapsed;
    steps++;
  }

  swmm.end();
  const report = swmm.report();
  swmm.close();
  return {
    steps,
    injectedVolume,
    maxOverflow,
    overflowVolume,
    samples,
    continuity: parseFlowContinuity(report),
    report,
    millis: performance.now() - t0,
  };
}
