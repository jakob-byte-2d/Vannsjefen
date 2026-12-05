import { distanceToSegment, type Ground, trenchCost } from '../sandbox/network';

/** Overdekning over vannledninger (m). */
export const WATER_COVER = 1.8;
/** Største avstand mellom knutepunkter på en vannledning (m). */
export const WATER_NODE_SPACING = 100;
/** Hazen-Williams ruhet for plastrør (PE). */
export const HAZEN_WILLIAMS_C = 140;
/** Ytre diametre for PE-rør i mm. Innvendig diameter regnes som 82 % av ytre. */
export const WATER_DIAMETERS_MM = [110, 160, 200, 250, 315, 400, 500] as const;
/** Laveste akseptable trykk (m vannsøyle). */
export const MIN_PRESSURE = 20;
/** Vannverket gir trykkhøyde så mye over terrenget (m). */
export const SOURCE_HEAD_ABOVE_GROUND = 45;

export interface WaterNode {
  id: number;
  x: number;
  y: number;
  /** Høyden ledningen ligger på (moh). */
  elevation: number;
}

export interface WaterPipe {
  id: number;
  from: number;
  to: number;
  /** Ytre diameter (m). */
  diameter: number;
}

export interface WaterSource {
  id: number;
  x: number;
  y: number;
  /** Trykkhøyde (moh). */
  head: number;
}

export interface WaterNetwork {
  source?: WaterSource;
  nodes: WaterNode[];
  pipes: WaterPipe[];
  nextId: number;
}

export function emptyWaterNetwork(): WaterNetwork {
  return { nodes: [], pipes: [], nextId: 1 };
}

export function addSource(water: WaterNetwork, x: number, y: number, ground: Ground): WaterNetwork {
  const id = water.nextId;
  return {
    ...water,
    source: { id, x, y, head: ground(x, y) + SOURCE_HEAD_ABOVE_GROUND },
    nextId: id + 1,
  };
}

/** Posisjon for en node eller vannverket. */
export function waterPoint(water: WaterNetwork, id: number): { x: number; y: number } {
  if (water.source?.id === id) return water.source;
  const n = water.nodes.find((v) => v.id === id);
  if (!n) throw new Error(`Fant ikke vannnode ${id}`);
  return n;
}

export function waterPipeLength(water: WaterNetwork, p: WaterPipe): number {
  const a = waterPoint(water, p.from);
  const b = waterPoint(water, p.to);
  return Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y));
}

/** Rørpris per meter for PE-rør. Øker progressivt med diameteren. */
export function waterPipePricePerMetre(diameter: number): number {
  return 900 * (diameter / 0.11) ** 1.5;
}

export function waterPipeCost(length: number, diameter: number): number {
  return (
    waterPipePricePerMetre(diameter) * length +
    trenchCost(length, diameter, WATER_COVER + diameter + 0.15)
  );
}

export function findWaterNodeNear(
  water: WaterNetwork,
  x: number,
  y: number,
  radius: number,
): { id: number; x: number; y: number } | undefined {
  let best: { id: number; x: number; y: number } | undefined;
  let bestD = radius;
  const candidates = water.source ? [water.source, ...water.nodes] : water.nodes;
  for (const n of candidates) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d <= bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/** Nærmeste vannledning og nærmeste ende av den, innenfor en avstand. */
export function nearestWaterPipe(
  water: WaterNetwork,
  x: number,
  y: number,
  radius: number,
): { pipe: WaterPipe; node: number; distance: number } | undefined {
  let best: { pipe: WaterPipe; node: number; distance: number } | undefined;
  for (const p of water.pipes) {
    const a = waterPoint(water, p.from);
    const b = waterPoint(water, p.to);
    const d = distanceToSegment(x, y, a.x, a.y, b.x, b.y);
    if (d <= radius && (!best || d < best.distance)) {
      const node = Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? p.from : p.to;
      best = { pipe: p, node, distance: d };
    }
  }
  return best;
}

/** Deler en vannledning i to med et nytt knutepunkt nærmest (x, y). Gir id-en til det nye punktet. */
export function splitWaterPipe(
  water: WaterNetwork,
  pipeId: number,
  x: number,
  y: number,
  ground: Ground,
): { water: WaterNetwork; node: number } {
  const pipe = water.pipes.find((p) => p.id === pipeId);
  if (!pipe) throw new Error(`Fant ikke vannledning ${pipeId}`);
  const a = waterPoint(water, pipe.from);
  const b = waterPoint(water, pipe.to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(
    0.05,
    Math.min(0.95, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  const node = water.nextId;
  const first = { ...pipe, to: node };
  const second = { id: node + 1, from: node, to: pipe.to, diameter: pipe.diameter };
  return {
    water: {
      ...water,
      nodes: [...water.nodes, { id: node, x: px, y: py, elevation: ground(px, py) - WATER_COVER }],
      pipes: [...water.pipes.filter((p) => p.id !== pipeId), first, second],
      nextId: node + 2,
    },
    node,
  };
}

/** Bytter dimensjon på vannledninger. */
export function upgradeWaterPipes(
  water: WaterNetwork,
  ids: number[],
  diameter: number,
): WaterNetwork {
  const set = new Set(ids);
  return { ...water, pipes: water.pipes.map((p) => (set.has(p.id) ? { ...p, diameter } : p)) };
}

export interface WaterRunPoint {
  x: number;
  y: number;
  node?: number;
}

export interface WaterRunPlan {
  points: { x: number; y: number; existing?: number }[];
  diameter: number;
  length: number;
  cost: number;
}

/** Planlegger en vannledning: knutepunkt i hvert knekkpunkt og med høyst WATER_NODE_SPACING mellom. */
export function planWaterRun(
  water: WaterNetwork,
  points: WaterRunPoint[],
  diameter: number,
): WaterRunPlan {
  const out: WaterRunPlan['points'] = [];
  let length = 0;
  points.forEach((p, i) => {
    const pos = p.node !== undefined ? waterPoint(water, p.node) : p;
    if (i > 0) {
      const prev = out[out.length - 1];
      const len = Math.hypot(pos.x - prev.x, pos.y - prev.y);
      length += len;
      const extra = Math.ceil(len / WATER_NODE_SPACING) - 1;
      for (let k = 1; k <= extra; k++) {
        const f = k / (extra + 1);
        out.push({ x: prev.x + f * (pos.x - prev.x), y: prev.y + f * (pos.y - prev.y) });
      }
    }
    out.push({ x: pos.x, y: pos.y, existing: p.node });
  });
  return { points: out, diameter, length, cost: waterPipeCost(length, diameter) };
}

export function commitWaterRun(
  water: WaterNetwork,
  plan: WaterRunPlan,
  ground: Ground,
): WaterNetwork {
  let nextId = water.nextId;
  const nodes = [...water.nodes];
  const ids = plan.points.map((p) => {
    if (p.existing !== undefined) return p.existing;
    const id = nextId++;
    nodes.push({ id, x: p.x, y: p.y, elevation: ground(p.x, p.y) - WATER_COVER });
    return id;
  });
  const pipes = [...water.pipes];
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] !== ids[i - 1])
      pipes.push({ id: nextId++, from: ids[i - 1], to: ids[i], diameter: plan.diameter });
  }
  return { ...water, nodes, pipes, nextId };
}

/** Noder som henger sammen med vannverket. */
export function connectedToSource(water: WaterNetwork): Set<number> {
  const seen = new Set<number>();
  if (!water.source) return seen;
  const adj = new Map<number, number[]>();
  for (const p of water.pipes) {
    adj.set(p.from, [...(adj.get(p.from) ?? []), p.to]);
    adj.set(p.to, [...(adj.get(p.to) ?? []), p.from]);
  }
  const stack = [water.source.id];
  seen.add(water.source.id);
  while (stack.length) {
    const n = stack.pop() as number;
    for (const m of adj.get(n) ?? []) {
      if (!seen.has(m)) {
        seen.add(m);
        stack.push(m);
      }
    }
  }
  return seen;
}

/** Døgnvariasjon i vannforbruket, time for time (snitt 1). */
export const DEMAND_PATTERN = [
  0.5, 0.4, 0.35, 0.35, 0.45, 0.8, 1.5, 1.9, 1.6, 1.2, 1.0, 1.0, 1.1, 1.0, 0.95, 1.0, 1.2, 1.5, 1.7,
  1.5, 1.25, 1.0, 0.8, 0.6,
];

/** Gjennomsnittlig forbruk som andel av maksimal time. */
export const AVERAGE_OVER_PEAK = 1 / Math.max(...DEMAND_PATTERN);

export interface EpanetModel {
  inp: string;
  /** Noder som er med i modellen (vannverket først). */
  nodeIds: number[];
}

/**
 * Lager en EPANET-modell for et døgn med timessteg.
 * @param peakDemand Vannbehov ved maksimal time per node (l/s).
 */
export function buildEpanetModel(
  water: WaterNetwork,
  peakDemand: Map<number, number>,
): EpanetModel | undefined {
  const source = water.source;
  if (!source) return undefined;
  const connected = connectedToSource(water);
  const nodes = water.nodes.filter((n) => connected.has(n.id));
  const pipes = water.pipes.filter((p) => connected.has(p.from) && connected.has(p.to));
  if (pipes.length === 0) return undefined;
  const name = (id: number) => (id === source.id ? `R${id}` : `J${id}`);
  const lines = [
    '[TITLE]',
    'Vannsjefen',
    '',
    '[JUNCTIONS]',
    ...nodes.map((n) => {
      const base = (peakDemand.get(n.id) ?? 0) * AVERAGE_OVER_PEAK;
      return `${name(n.id)} ${n.elevation.toFixed(2)} ${base.toFixed(4)} DAY`;
    }),
    '',
    '[RESERVOIRS]',
    `${name(source.id)} ${source.head.toFixed(2)}`,
    '',
    '[PIPES]',
    ...pipes.map(
      (p) =>
        `P${p.id} ${name(p.from)} ${name(p.to)} ${waterPipeLength(water, p).toFixed(2)} ${(p.diameter * 1000 * 0.82).toFixed(1)} ${HAZEN_WILLIAMS_C} 0 Open`,
    ),
    '',
    '[PATTERNS]',
    `DAY ${DEMAND_PATTERN.map((v) => v.toFixed(2)).join(' ')}`,
    '',
    '[OPTIONS]',
    'Units LPS',
    'Headloss H-W',
    '',
    '[TIMES]',
    'Duration 23:00',
    'Hydraulic Timestep 1:00',
    'Pattern Timestep 1:00',
    '',
    '[REPORT]',
    'Status No',
    'Summary No',
    '',
    '[END]',
    '',
  ];
  return { inp: lines.join('\n'), nodeIds: [source.id, ...nodes.map((n) => n.id)] };
}

/** Navnet EPANET bruker på en node. */
export function epanetName(water: WaterNetwork, id: number): string {
  return water.source?.id === id ? `R${id}` : `J${id}`;
}
