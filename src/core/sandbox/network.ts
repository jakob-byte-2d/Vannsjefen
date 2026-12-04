import {
  INLET_CAPACITY,
  MATERIALS,
  MAX_INLET_DISTANCE,
  MAX_MANHOLE_SPACING,
  type MaterialId,
  MIN_COVER,
  MIN_SLOPE,
  OUTFALL_DEPTH,
  PRICES,
} from './catalog';

/** Terrenghøyde (moh) i et punkt (x, y) i meter. */
export type Ground = (x: number, y: number) => number;

export type NodeKind = 'manhole' | 'outfall';

export interface NetNode {
  id: number;
  kind: NodeKind;
  x: number;
  y: number;
  /** Bunnhøyde (moh). Kumlokket følger terrenget. */
  invert: number;
}

export interface Pipe {
  id: number;
  /** Oppstrøms node. */
  from: number;
  /** Nedstrøms node. */
  to: number;
  /** Innvendig diameter (m). */
  diameter: number;
  material: MaterialId;
}

/** En strekning tegnet i ett strøk, fra oppstrøms til nedstrøms. Brukes i lengdeprofilet. */
export interface Run {
  id: number;
  nodes: number[];
}

export interface Inlet {
  id: number;
  x: number;
  y: number;
  /** Kummen sluket er koblet til. */
  node: number;
  /** Kapasitet (m³/s). */
  capacity: number;
}

export interface Network {
  nodes: NetNode[];
  pipes: Pipe[];
  runs: Run[];
  inlets: Inlet[];
  nextId: number;
}

export function emptyNetwork(): Network {
  return { nodes: [], pipes: [], runs: [], inlets: [], nextId: 1 };
}

export function nodeById(net: Network, id: number): NetNode {
  const n = net.nodes.find((v) => v.id === id);
  if (!n) throw new Error(`Fant ikke node ${id}`);
  return n;
}

export function pipeById(net: Network, id: number): Pipe {
  const p = net.pipes.find((v) => v.id === id);
  if (!p) throw new Error(`Fant ikke ledning ${id}`);
  return p;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

export function pipeLength(net: Network, pipe: Pipe): number {
  const a = nodeById(net, pipe.from);
  const b = nodeById(net, pipe.to);
  return Math.max(0.5, dist(a.x, a.y, b.x, b.y));
}

export function pipeSlope(net: Network, pipe: Pipe): number {
  const a = nodeById(net, pipe.from);
  const b = nodeById(net, pipe.to);
  return (a.invert - b.invert) / pipeLength(net, pipe);
}

/** Kapasitet ved fullt rør etter Manning (m³/s). Null eller negativt fall gir 0. */
export function fullFlowCapacity(diameter: number, material: MaterialId, slope: number): number {
  if (slope <= 0) return 0;
  const area = (Math.PI * diameter * diameter) / 4;
  const r = diameter / 4;
  return (area * r ** (2 / 3) * Math.sqrt(slope)) / MATERIALS[material].manningN;
}

export function pipeCapacity(net: Network, pipe: Pipe): number {
  return fullFlowCapacity(pipe.diameter, pipe.material, pipeSlope(net, pipe));
}

/** Rørpris per meter. Øker progressivt med diameteren. */
export function pipePricePerMetre(diameter: number, material: MaterialId): number {
  return (
    PRICES.pipeBase * (diameter / 0.2) ** PRICES.pipeExponent * MATERIALS[material].priceFactor
  );
}

/** Gravekostnad for en grøft med gitt gjennomsnittlig dybde til bunn (kr). */
export function trenchCost(length: number, diameter: number, depth: number): number {
  const width = diameter + PRICES.trenchExtraWidth;
  return Math.max(0, depth) * width * length * PRICES.excavation;
}

export function manholeCost(depth: number): number {
  return PRICES.manholeBase + PRICES.manholePerMetre * Math.max(0, depth);
}

/** Pris for å legge en ledning: rør og graving (kr). */
export function pipeCost(
  length: number,
  diameter: number,
  material: MaterialId,
  depthUp: number,
  depthDown: number,
): number {
  const depth = (depthUp + depthDown) / 2 + 0.15;
  return pipePricePerMetre(diameter, material) * length + trenchCost(length, diameter, depth);
}

export function existingPipeCost(net: Network, pipe: Pipe, ground: Ground): number {
  const a = nodeById(net, pipe.from);
  const b = nodeById(net, pipe.to);
  return pipeCost(
    pipeLength(net, pipe),
    pipe.diameter,
    pipe.material,
    ground(a.x, a.y) - a.invert,
    ground(b.x, b.y) - b.invert,
  );
}

export function findNodeNear(
  net: Network,
  x: number,
  y: number,
  radius: number,
): NetNode | undefined {
  let best: NetNode | undefined;
  let bestD = radius;
  for (const n of net.nodes) {
    const d = dist(n.x, n.y, x, y);
    if (d <= bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/** Ledningen nærmest et punkt, innenfor en avstand. */
export function findPipeNear(net: Network, x: number, y: number, radius: number): Pipe | undefined {
  let best: Pipe | undefined;
  let bestD = radius;
  for (const p of net.pipes) {
    const a = nodeById(net, p.from);
    const b = nodeById(net, p.to);
    const d = distanceToSegment(x, y, a.x, a.y, b.x, b.y);
    if (d <= bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return dist(px, py, ax + t * dx, ay + t * dy);
}

// ---------------------------------------------------------------------------
// Tegning av nye strekninger

export interface RunPoint {
  x: number;
  y: number;
  /** Eksisterende node punktet er knyttet til. */
  node?: number;
}

export interface PlannedNode {
  /** Eksisterende node, eller undefined for ny kum. */
  existing?: number;
  x: number;
  y: number;
  ground: number;
  invert: number;
}

export interface Warning {
  /** Node- eller ledningsindeks i planen eller nettet. */
  where: string;
  text: string;
}

export interface RunPlan {
  nodes: PlannedNode[];
  diameter: number;
  material: MaterialId;
  cost: number;
  length: number;
  warnings: Warning[];
}

/**
 * Lager en ny strekning fra oppstrøms til nedstrøms.
 *
 * 1. Kummer settes i hvert knekkpunkt og med høyst MAX_MANHOLE_SPACING mellom.
 * 2. Bunnhøyder regnes ovenfra: så grunt som overdekningen tillater, men med minst MIN_SLOPE fall.
 * 3. Kobles strekningen til en eksisterende kum nederst, heves kummene ovenfor om
 *    nødvendig for å holde minste fall ned til kummens bunnhøyde.
 *    Ender strekningen i et utløp, senkes utløpet i stedet.
 */
export function planRun(
  net: Network,
  points: RunPoint[],
  diameter: number,
  material: MaterialId,
  ground: Ground,
): RunPlan {
  // 1. Kummer
  const raw: { x: number; y: number; existing?: number }[] = [];
  points.forEach((p, i) => {
    if (i > 0) {
      const prev = points[i - 1];
      const len = dist(prev.x, prev.y, p.x, p.y);
      const extra = Math.ceil(len / MAX_MANHOLE_SPACING) - 1;
      for (let k = 1; k <= extra; k++) {
        const f = k / (extra + 1);
        raw.push({ x: prev.x + f * (p.x - prev.x), y: prev.y + f * (p.y - prev.y) });
      }
    }
    raw.push({ x: p.x, y: p.y, existing: p.node });
  });

  // 2. Bunnhøyder ovenfra
  const nodes: PlannedNode[] = raw.map((r) => {
    const existing = r.existing !== undefined ? nodeById(net, r.existing) : undefined;
    return {
      existing: r.existing,
      x: existing?.x ?? r.x,
      y: existing?.y ?? r.y,
      ground: ground(existing?.x ?? r.x, existing?.y ?? r.y),
      invert: existing?.invert ?? Number.NaN,
    };
  });
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.existing !== undefined) {
      // Et utløp nederst senkes til ledningen som kommer inn
      const node = nodeById(net, n.existing);
      if (node.kind === 'outfall' && i > 0 && i === nodes.length - 1) {
        const prev = nodes[i - 1];
        const len = dist(prev.x, prev.y, n.x, n.y);
        n.invert = Math.min(node.invert, prev.invert - MIN_SLOPE * len);
      }
      continue;
    }
    const shallowest = n.ground - MIN_COVER - diameter;
    if (i === 0) {
      n.invert = shallowest;
    } else {
      const prev = nodes[i - 1];
      const len = dist(prev.x, prev.y, n.x, n.y);
      n.invert = Math.min(shallowest, prev.invert - MIN_SLOPE * len);
    }
  }

  // 3. Tilpasning til eksisterende kum nederst
  const last = nodes[nodes.length - 1];
  const lastIsManhole =
    last.existing !== undefined && nodeById(net, last.existing).kind === 'manhole';
  if (nodes.length > 1 && lastIsManhole) {
    for (let i = nodes.length - 2; i >= 0; i--) {
      const n = nodes[i];
      const next = nodes[i + 1];
      if (n.existing !== undefined) break;
      const len = dist(n.x, n.y, next.x, next.y);
      n.invert = Math.max(n.invert, next.invert + MIN_SLOPE * len);
    }
  }

  // Kostnad og advarsler
  let cost = 0;
  let length = 0;
  const warnings: Warning[] = [];
  nodes.forEach((n, i) => {
    if (n.existing === undefined) cost += manholeCost(n.ground - n.invert);
    const cover = n.ground - n.invert - diameter;
    if (n.existing === undefined && cover < MIN_COVER - 0.01) {
      warnings.push({
        where: `Kum ${i + 1}`,
        text: `For liten overdekning (${cover.toFixed(2)} m, krav ${MIN_COVER} m)`,
      });
    }
    if (i > 0) {
      const prev = nodes[i - 1];
      const len = dist(prev.x, prev.y, n.x, n.y);
      length += len;
      cost += pipeCost(len, diameter, material, prev.ground - prev.invert, n.ground - n.invert);
      const slope = (prev.invert - n.invert) / Math.max(len, 0.5);
      if (slope < 0) warnings.push({ where: `Strekk ${i}`, text: 'Motfall' });
      else if (slope < MIN_SLOPE - 1e-6)
        warnings.push({
          where: `Strekk ${i}`,
          text: `For lite fall (${(slope * 1000).toFixed(1)} ‰)`,
        });
    }
  });
  return { nodes, diameter, material, cost, length, warnings };
}

/** Legger en planlagt strekning inn i nettet. */
export function commitRun(net: Network, plan: RunPlan): Network {
  let nextId = net.nextId;
  const nodes = net.nodes.map((n) => {
    // Utløp kan ha blitt senket av planen
    const planned = plan.nodes.find((p) => p.existing === n.id);
    return planned && n.kind === 'outfall' && planned.invert < n.invert
      ? { ...n, invert: planned.invert }
      : n;
  });
  const ids = plan.nodes.map((p) => {
    if (p.existing !== undefined) return p.existing;
    const id = nextId++;
    nodes.push({ id, kind: 'manhole', x: p.x, y: p.y, invert: p.invert });
    return id;
  });
  const pipes = [...net.pipes];
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] === ids[i - 1]) continue;
    pipes.push({
      id: nextId++,
      from: ids[i - 1],
      to: ids[i],
      diameter: plan.diameter,
      material: plan.material,
    });
  }
  const runs = [...net.runs, { id: nextId++, nodes: ids }];
  return { ...net, nodes, pipes, runs, nextId };
}

export function addOutfall(net: Network, x: number, y: number, ground: Ground): Network {
  const id = net.nextId;
  return {
    ...net,
    nodes: [...net.nodes, { id, kind: 'outfall', x, y, invert: ground(x, y) - OUTFALL_DEPTH }],
    nextId: id + 1,
  };
}

/** Pris for et inntak med gitt kapasitet (kr). */
export function inletCost(capacity: number): number {
  return PRICES.inlet * (capacity / INLET_CAPACITY) ** PRICES.inletExponent;
}

/** Legger til et sluk koblet til nærmeste kum. Gir feilmelding hvis ingen kum er nær nok. */
export function addInlet(net: Network, x: number, y: number, capacity = INLET_CAPACITY): Network {
  const manholes = net.nodes.filter((n) => n.kind === 'manhole');
  let best: NetNode | undefined;
  let bestD = MAX_INLET_DISTANCE;
  for (const n of manholes) {
    const d = dist(n.x, n.y, x, y);
    if (d <= bestD) {
      best = n;
      bestD = d;
    }
  }
  if (!best) throw new Error(`Ingen kum nærmere enn ${MAX_INLET_DISTANCE} m`);
  const id = net.nextId;
  return {
    ...net,
    inlets: [...net.inlets, { id, x, y, node: best.id, capacity }],
    nextId: id + 1,
  };
}

export function setNodeInvert(net: Network, nodeId: number, invert: number): Network {
  return {
    ...net,
    nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, invert } : n)),
  };
}

/** Oppgraderer ledninger til ny dimensjon og/eller nytt materiale. */
export function upgradePipes(
  net: Network,
  pipeIds: number[],
  change: { diameter?: number; material?: MaterialId },
): Network {
  const set = new Set(pipeIds);
  return {
    ...net,
    pipes: net.pipes.map((p) =>
      set.has(p.id)
        ? { ...p, diameter: change.diameter ?? p.diameter, material: change.material ?? p.material }
        : p,
    ),
  };
}

/** Pris for oppgradering: ny ledning lagt i samme grøft (kr). */
export function upgradeCost(
  net: Network,
  pipeIds: number[],
  change: { diameter?: number; material?: MaterialId },
  ground: Ground,
): number {
  const upgraded = upgradePipes(net, pipeIds, change);
  let cost = 0;
  for (const id of pipeIds) {
    const before = pipeById(net, id);
    const after = pipeById(upgraded, id);
    if (before.diameter === after.diameter && before.material === after.material) continue;
    cost += existingPipeCost(upgraded, after, ground);
  }
  return cost;
}

/** Pris for profilendringer: ledninger med endret bunnhøyde i en ende legges på nytt (kr). */
export function relayCost(before: Network, after: Network, ground: Ground): number {
  let cost = 0;
  for (const p of after.pipes) {
    const a0 = before.nodes.find((n) => n.id === p.from);
    const b0 = before.nodes.find((n) => n.id === p.to);
    const a1 = nodeById(after, p.from);
    const b1 = nodeById(after, p.to);
    if (!a0 || !b0) continue;
    if (Math.abs(a0.invert - a1.invert) > 1e-6 || Math.abs(b0.invert - b1.invert) > 1e-6) {
      cost += existingPipeCost(after, p, ground);
    }
  }
  return cost;
}

// ---------------------------------------------------------------------------
// Lengdeprofil

export interface ProfileStation {
  node: NetNode;
  /** Avstand fra starten av strekningen (m). */
  chainage: number;
  ground: number;
  cover: number;
}

export interface ProfileSegment {
  pipe: Pipe;
  slope: number;
  capacity: number;
  length: number;
}

export interface RunProfile {
  run: Run;
  stations: ProfileStation[];
  segments: ProfileSegment[];
  /** Terrenget langs strekningen: [avstand, høyde]. */
  terrain: [number, number][];
}

export function runProfile(
  net: Network,
  runId: number,
  ground: Ground,
  sampleStep = 2,
): RunProfile {
  const run = net.runs.find((r) => r.id === runId);
  if (!run) throw new Error(`Fant ikke strekning ${runId}`);
  const stations: ProfileStation[] = [];
  const segments: ProfileSegment[] = [];
  const terrain: [number, number][] = [];
  let chainage = 0;
  run.nodes.forEach((id, i) => {
    const node = nodeById(net, id);
    if (i > 0) {
      const prev = nodeById(net, run.nodes[i - 1]);
      const len = dist(prev.x, prev.y, node.x, node.y);
      const steps = Math.max(1, Math.ceil(len / sampleStep));
      for (let k = 1; k <= steps; k++) {
        const f = k / steps;
        terrain.push([
          chainage + f * len,
          ground(prev.x + f * (node.x - prev.x), prev.y + f * (node.y - prev.y)),
        ]);
      }
      chainage += len;
      const pipe = net.pipes.find((p) => p.from === prev.id && p.to === node.id);
      if (pipe) {
        segments.push({
          pipe,
          slope: pipeSlope(net, pipe),
          capacity: pipeCapacity(net, pipe),
          length: len,
        });
      }
    } else {
      terrain.push([0, ground(node.x, node.y)]);
    }
    const g = ground(node.x, node.y);
    const diameter = Math.max(
      0,
      ...net.pipes.filter((p) => p.from === id || p.to === id).map((p) => p.diameter),
    );
    stations.push({ node, chainage, ground: g, cover: g - node.invert - diameter });
  });
  return { run, stations, segments, terrain };
}

/** Advarsler for hele nettet. */
export function networkWarnings(net: Network, ground: Ground): Warning[] {
  const warnings: Warning[] = [];
  for (const p of net.pipes) {
    const s = pipeSlope(net, p);
    if (s < 0) warnings.push({ where: `Ledning ${p.id}`, text: 'Motfall' });
    else if (s < MIN_SLOPE - 1e-6)
      warnings.push({
        where: `Ledning ${p.id}`,
        text: `For lite fall (${(s * 1000).toFixed(1)} ‰)`,
      });
  }
  for (const n of net.nodes) {
    if (n.kind !== 'manhole') continue;
    const d = Math.max(
      0,
      ...net.pipes.filter((p) => p.from === n.id || p.to === n.id).map((p) => p.diameter),
    );
    const cover = ground(n.x, n.y) - n.invert - d;
    if (cover < MIN_COVER - 0.01)
      warnings.push({ where: `Kum ${n.id}`, text: `Overdekning ${cover.toFixed(2)} m` });
  }
  const hasOutfall = net.nodes.some((n) => n.kind === 'outfall');
  if (net.pipes.length > 0 && !hasOutfall)
    warnings.push({ where: 'Nettet', text: 'Mangler utløp' });
  return warnings;
}

/** Samlet pris for alt som er bygget (kr). */
export function networkCost(net: Network, ground: Ground): number {
  let cost = 0;
  for (const p of net.pipes) cost += existingPipeCost(net, p, ground);
  for (const n of net.nodes) {
    cost += n.kind === 'outfall' ? PRICES.outfall : manholeCost(ground(n.x, n.y) - n.invert);
  }
  for (const inlet of net.inlets) cost += inletCost(inlet.capacity);
  return cost;
}
