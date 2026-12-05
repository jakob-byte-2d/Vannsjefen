import { RUNOFF_COEFFICIENT } from '../../core/sandbox/catalog';
import type { Ground, Network } from '../../core/sandbox/network';
import { type RainPreset, rainDepthBetween, rainIntensity } from '../../core/sandbox/rain';
import { buildSwmmModel } from '../../core/sandbox/swmmModel';
import { SwmmObject, SwmmProperty } from '../swmm/constants';
import { SwmmEngine } from '../swmm/swmm';
import { fillAndSpill, levelForVolume, type TerrainAnalysis } from '../terrain/analyse';

export interface RainTotals {
  /** Regn som rant av terrenget (m³). */
  runoff: number;
  /** Fanget av sluk og sendt inn i ledningsnettet (m³). */
  captured: number;
  /** Rant over fra kummer og ut på terrenget (m³). */
  overflow: number;
  /** Rant ut av kartet på overflaten (m³). */
  offMap: number;
  /** Rant ut gjennom utløp (m³). */
  outfall: number;
  /** Står i lavbrekk nå (m³). */
  stored: number;
  /** Spillvann og takvann fra bygg rett inn i ledningsnettet (m³). */
  buildings: number;
}

/** Bygg som er koblet til avløpsnettet. */
export interface BuildingInflow {
  node: number;
  /** Spillvann (m³/s). */
  dwf: number;
  /** Takflate (m²). */
  roof: number;
}

export interface RainOptions {
  /** Avrenningskoeffisient per rute. Uten denne brukes RUNOFF_COEFFICIENT overalt. */
  runoff?: Float32Array;
  inflows?: BuildingInflow[];
}

export interface RainSnapshot {
  /** Sekunder siden regnet startet. */
  t: number;
  /** Regnintensitet nå (mm/t). */
  intensity: number;
  running: boolean;
  /** Vannstand i hvert lavbrekk (moh). */
  levels: Float32Array;
  /** Vannføring gjennom hver celle i siste tidssteg (m³/s). */
  flow: Float32Array;
  /** Per node-id: overløp nå (m³/s). */
  nodeOverflow: Record<number, number>;
  /** Per node-id: høyeste vannstand (moh) så langt i regnet. */
  maxHead: Record<number, number>;
  /** Per ledning-id: vannføring / kapasitet ved fullt rør, nå. */
  pipeUse: Record<number, number>;
  /** Per ledning-id: høyeste vannføring / kapasitet så langt. */
  maxPipeUse: Record<number, number>;
  totals: RainTotals;
  /** Melding hvis ledningsnettet ikke kunne regnes. */
  note?: string;
}

/** Tidssteg for koblingen mellom terreng og ledningsnett (s). */
export const COUPLING_STEP = 30;

/** Ekstra tid etter regnet som SWMM regner videre (timer). */
const AFTER_RAIN = 2;

/**
 * Regnhendelse der terrenget og ledningsnettet regnes sammen.
 * For hvert koblingssteg:
 * 1. Regnet renner av terrenget og fyller lavbrekk (fyll-og-renn).
 * 2. Sluk fanger vann og sender det til kummen sin i SWMM.
 * 3. SWMM regner ledningsnettet ett koblingssteg fram.
 * 4. Overløp fra kummer legges på terrenget i neste steg.
 */
export class RainSimulation {
  t = 0;
  private stored: Float64Array;
  private overflowInput: Float32Array;
  private lastFlow: Float32Array;
  private readonly cellArea: number;
  private swmm?: SwmmEngine;
  private swmmRunning = false;
  private readonly nodeIndex = new Map<number, number>();
  private readonly pipeIndex = new Map<number, number>();
  private readonly nodeCell = new Map<number, number>();
  private readonly nodeMaxDepth = new Map<number, number>();
  private readonly outfalls: Set<number>;
  private readonly inletCells: Int32Array;
  private readonly inletNodes: number[];
  private readonly inletCapacity: number[];
  private nodeOverflow: Record<number, number> = {};
  private readonly maxHead: Record<number, number> = {};
  private pipeUse: Record<number, number> = {};
  private readonly maxPipeUse: Record<number, number> = {};
  private readonly totals: RainTotals = {
    runoff: 0,
    captured: 0,
    overflow: 0,
    offMap: 0,
    outfall: 0,
    stored: 0,
    buildings: 0,
  };
  private note?: string;

  private readonly runoff?: Float32Array;
  private readonly inflows: BuildingInflow[];

  private constructor(
    private readonly a: TerrainAnalysis,
    net: Network,
    private readonly preset: RainPreset,
    options: RainOptions,
  ) {
    this.runoff =
      options.runoff && options.runoff.length === a.receiver.length ? options.runoff : undefined;
    const nodes = new Set(net.nodes.map((v) => v.id));
    this.inflows = (options.inflows ?? []).filter((v) => nodes.has(v.node));
    const n = a.receiver.length;
    this.cellArea = a.cellSize * a.cellSize;
    this.stored = new Float64Array(a.depressions.length);
    this.overflowInput = new Float32Array(n);
    this.lastFlow = new Float32Array(n);
    this.inletCells = new Int32Array(net.inlets.map((i) => this.cellAt(i.x, i.y)));
    this.inletNodes = net.inlets.map((i) => i.node);
    this.inletCapacity = net.inlets.map((i) => i.capacity);
    for (const node of net.nodes) this.nodeCell.set(node.id, this.cellAt(node.x, node.y));
    this.outfalls = new Set(net.nodes.filter((v) => v.kind === 'outfall').map((v) => v.id));
  }

  static async create(
    a: TerrainAnalysis,
    net: Network,
    ground: Ground,
    preset: RainPreset,
    swmmModule: WebAssembly.Module,
    options: RainOptions = {},
  ): Promise<RainSimulation> {
    const sim = new RainSimulation(a, net, preset, options);
    const hasOutfall = net.nodes.some((n) => n.kind === 'outfall');
    if (net.pipes.length > 0 && hasOutfall) {
      const model = buildSwmmModel(net, ground, preset.duration + AFTER_RAIN);
      const swmm = await SwmmEngine.create(swmmModule);
      try {
        swmm.open(model.inp);
        swmm.start(false);
        for (const id of model.nodeIds) {
          const idx = swmm.nodeIndex(`N${id}`);
          sim.nodeIndex.set(id, idx);
          sim.nodeMaxDepth.set(id, swmm.get(SwmmProperty.NodeMaxDepth, idx));
        }
        for (const id of model.pipeIds) {
          sim.pipeIndex.set(id, swmm.index(SwmmObject.Link, `L${id}`));
        }
        sim.swmm = swmm;
        sim.swmmRunning = true;
      } catch (e) {
        sim.note = `Ledningsnettet kunne ikke regnes: ${e instanceof Error ? e.message : e}`;
      }
    } else if (net.pipes.length > 0) {
      sim.note = 'Ledningsnettet mangler utløp, så bare terrenget regnes.';
    }
    return sim;
  }

  get running(): boolean {
    return this.t < (this.preset.duration + AFTER_RAIN) * 3600;
  }

  private cellAt(x: number, y: number): number {
    const N = this.a.width;
    const i = Math.max(0, Math.min(N - 1, Math.floor(x / this.a.cellSize)));
    const j = Math.max(0, Math.min(this.a.height - 1, Math.floor(y / this.a.cellSize)));
    return j * N + i;
  }

  /** Regner fram `seconds` sekunder i koblingssteg. */
  advance(seconds: number): RainSnapshot {
    let left = seconds;
    while (left > 1e-6 && this.running) {
      const dt = Math.min(COUPLING_STEP, left);
      this.couplingStep(dt);
      left -= dt;
    }
    return this.snapshot();
  }

  private couplingStep(dt: number): void {
    const n = this.a.receiver.length;
    const t0h = this.t / 3600;
    const t1h = (this.t + dt) / 3600;
    const rainM = rainDepthBetween(this.preset, t0h, t1h) / 1000;
    const rainPerCell = rainM * this.cellArea;

    // 1. Regn og overløp på terrenget
    const input = new Float32Array(n);
    let runoff = 0;
    for (let c = 0; c < n; c++) {
      const r = rainPerCell * (this.runoff ? this.runoff[c] : RUNOFF_COEFFICIENT);
      input[c] = r + this.overflowInput[c];
      runoff += r;
    }
    this.overflowInput.fill(0);
    this.totals.runoff += runoff;

    // 2. Sluk tar inn vann så lenge kummen ikke er full
    const capacity = new Float64Array(this.inletCells.length);
    for (let s = 0; s < capacity.length; s++) {
      const node = this.inletNodes[s];
      const idx = this.nodeIndex.get(node);
      let full = false;
      if (this.swmmRunning && idx !== undefined && this.swmm) {
        const depth = this.swmm.get(SwmmProperty.NodeDepth, idx);
        full = depth >= (this.nodeMaxDepth.get(node) ?? 0) - 0.01;
      }
      capacity[s] = this.swmmRunning && idx !== undefined && !full ? this.inletCapacity[s] * dt : 0;
    }
    const r = fillAndSpill(this.a, input, this.stored, { cells: this.inletCells, capacity });
    this.stored = r.stored;
    this.totals.offMap += r.outflow;
    for (let c = 0; c < n; c++) this.lastFlow[c] = r.passed[c] / dt;

    // 3. Ledningsnettet
    const inflow = new Map<number, number>();
    for (let s = 0; s < r.captured.length; s++) {
      if (r.captured[s] <= 0) continue;
      const node = this.inletNodes[s];
      inflow.set(node, (inflow.get(node) ?? 0) + r.captured[s]);
      this.totals.captured += r.captured[s];
    }
    // Spillvann og takvann fra byggene
    if (this.swmmRunning) {
      for (const b of this.inflows) {
        const v = b.dwf * dt + b.roof * rainM;
        inflow.set(b.node, (inflow.get(b.node) ?? 0) + v);
        this.totals.buildings += v;
      }
    }
    this.nodeOverflow = {};
    this.pipeUse = {};
    if (this.swmmRunning && this.swmm) {
      const swmm = this.swmm;
      for (const [id, idx] of this.nodeIndex) swmm.setNodeInflow(idx, (inflow.get(id) ?? 0) / dt);
      const target = (this.t + dt) / 86400;
      const overflowVol = new Map<number, number>();
      let last = this.t / 86400;
      while (last < target - 1e-9) {
        const elapsed = swmm.step();
        if (elapsed <= 0) {
          this.swmmRunning = false;
          break;
        }
        const stepS = (elapsed - last) * 86400;
        for (const [id, idx] of this.nodeIndex) {
          if (this.outfalls.has(id)) {
            this.totals.outfall += swmm.get(SwmmProperty.NodeInflow, idx) * stepS;
          } else {
            const q = swmm.nodeOverflow(idx);
            if (q > 0) overflowVol.set(id, (overflowVol.get(id) ?? 0) + q * stepS);
          }
          const head = swmm.get(SwmmProperty.NodeHead, idx);
          if (!(head <= (this.maxHead[id] ?? Number.NEGATIVE_INFINITY))) this.maxHead[id] = head;
        }
        last = elapsed;
      }
      for (const [id, vol] of overflowVol) {
        const cell = this.nodeCell.get(id);
        if (cell === undefined) continue;
        this.overflowInput[cell] += vol;
        this.totals.overflow += vol;
        this.nodeOverflow[id] = vol / dt;
      }
      for (const [id, idx] of this.pipeIndex) {
        const full = swmm.get(SwmmProperty.LinkFullFlow, idx);
        const use = full > 0 ? Math.abs(swmm.get(SwmmProperty.LinkFlow, idx)) / full : 0;
        this.pipeUse[id] = use;
        if (!(use <= (this.maxPipeUse[id] ?? 0))) this.maxPipeUse[id] = use;
      }
      if (!this.swmmRunning) this.closeSwmm();
    }
    this.t += dt;
  }

  snapshot(): RainSnapshot {
    const levels = new Float32Array(this.a.depressions.length);
    let stored = 0;
    for (const d of this.a.depressions) {
      levels[d.id] = levelForVolume(d, this.stored[d.id]);
      stored += this.stored[d.id];
    }
    this.totals.stored = stored;
    return {
      t: this.t,
      intensity: rainIntensity(this.preset, this.t / 3600),
      running: this.running,
      levels,
      flow: this.lastFlow.slice(),
      nodeOverflow: { ...this.nodeOverflow },
      maxHead: { ...this.maxHead },
      pipeUse: { ...this.pipeUse },
      maxPipeUse: { ...this.maxPipeUse },
      totals: { ...this.totals },
      note: this.note,
    };
  }

  /** Vann som står i kummene akkurat nå (m³). */
  manholeVolume(): number {
    if (!this.swmm || !this.swmmRunning) return 0;
    let v = 0;
    for (const idx of this.nodeIndex.values()) v += this.swmm.get(SwmmProperty.NodeVolume, idx);
    return v;
  }

  private closeSwmm(): void {
    if (!this.swmm) return;
    try {
      this.swmm.end();
      this.swmm.close();
    } catch {
      // SWMM er allerede lukket
    }
    this.swmm = undefined;
  }

  close(): void {
    this.closeSwmm();
  }
}
