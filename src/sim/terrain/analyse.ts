import { type Heightmap, NEIGHBOUR_DIST, NEIGHBOUR_DX, NEIGHBOUR_DY } from './heightmap';

/** Lavbrekk grunnere enn dette regnes ikke med. */
export const MIN_DEPRESSION_DEPTH = 0.01;

export interface Depression {
  id: number;
  cells: number;
  /** Laveste terrenghøyde i lavbrekket (moh). */
  bottom: number;
  /** Vannstand når lavbrekket er fullt og renner over (moh). */
  spillLevel: number;
  /** Volum når lavbrekket er fullt (m³). */
  capacity: number;
  /** Cellen vannet renner videre til når lavbrekket er fullt. -1 betyr ut av kartet. */
  outlet: number;
  /** Volumkurve: nivå (moh) og volum (m³), stigende. */
  curveLevels: Float64Array;
  curveVolumes: Float64Array;
}

export interface TerrainAnalysis {
  width: number;
  height: number;
  cellSize: number;
  /** Terreng med alle lavbrekk fylt opp til spillnivå. */
  filled: Float32Array;
  /** Cellen vannet renner til. -1 betyr ut av kartet. */
  receiver: Int32Array;
  /** Hvilket lavbrekk cellen ligger i. -1 betyr ingen. */
  depressionOf: Int32Array;
  depressions: Depression[];
  /** Cellene i rekkefølge fra oppstrøms til nedstrøms. */
  order: Int32Array;
  /** Tilrenningsareal til hver celle (m²). */
  accumulation: Float32Array;
  timings: { fill: number; receivers: number; depressions: number; accumulation: number };
}

/** Binær minimumshaug over celleindekser. */
class MinHeap {
  private readonly idx: Int32Array;
  private readonly key: Float32Array;
  size = 0;

  constructor(capacity: number) {
    this.idx = new Int32Array(capacity);
    this.key = new Float32Array(capacity);
  }

  push(i: number, k: number): void {
    let n = this.size++;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (this.key[p] <= k) break;
      this.idx[n] = this.idx[p];
      this.key[n] = this.key[p];
      n = p;
    }
    this.idx[n] = i;
    this.key[n] = k;
  }

  pop(): number {
    const top = this.idx[0];
    const last = --this.size;
    const li = this.idx[last];
    const lk = this.key[last];
    let n = 0;
    for (;;) {
      let c = 2 * n + 1;
      if (c >= last) break;
      if (c + 1 < last && this.key[c + 1] < this.key[c]) c++;
      if (this.key[c] >= lk) break;
      this.idx[n] = this.idx[c];
      this.key[n] = this.key[c];
      n = c;
    }
    this.idx[n] = li;
    this.key[n] = lk;
    return top;
  }
}

/**
 * Finner lavbrekk, strømningsretninger og dreneringslinjer.
 *
 * 1. Priority-Flood (Barnes mfl. 2014) fyller lavbrekk fra kanten og innover,
 *    og husker hvilken celle hver celle ble nådd fra.
 * 2. Utenfor lavbrekk renner vannet til den bratteste nabocellen med lavere
 *    oppfylt høyde (D8). I lavbrekk og på flater følger vannet veien fra trinn 1,
 *    ut mot spillpunktet.
 * 3. Sammenhengende oppfylte celler blir ett lavbrekk, hvis det er dypere enn
 *    MIN_DEPRESSION_DEPTH.
 * 4. Tilrenningsareal regnes i rekkefølge fra oppstrøms til nedstrøms.
 */
export function analyseTerrain(hm: Heightmap): TerrainAnalysis {
  const { width: W, height: H, cellSize, z } = hm;
  const n = W * H;
  const area = cellSize * cellSize;

  // 1. Priority-Flood
  let t = performance.now();
  const filled = new Float32Array(z);
  const floodFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap = new MinHeap(n);
  for (let x = 0; x < W; x++) {
    for (const y of H > 1 ? [0, H - 1] : [0]) {
      const i = y * W + x;
      if (!closed[i]) {
        closed[i] = 1;
        heap.push(i, z[i]);
      }
    }
  }
  for (let y = 1; y < H - 1; y++) {
    for (const x of W > 1 ? [0, W - 1] : [0]) {
      const i = y * W + x;
      if (!closed[i]) {
        closed[i] = 1;
        heap.push(i, z[i]);
      }
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    const cx = c % W;
    const cy = (c - cx) / W;
    for (let k = 0; k < 8; k++) {
      const nx = cx + NEIGHBOUR_DX[k];
      const ny = cy + NEIGHBOUR_DY[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nb = ny * W + nx;
      if (closed[nb]) continue;
      closed[nb] = 1;
      filled[nb] = Math.max(z[nb], filled[c]);
      floodFrom[nb] = c;
      heap.push(nb, filled[nb]);
    }
  }
  const tFill = performance.now() - t;

  // 2. Strømningsretninger
  t = performance.now();
  const receiver = new Int32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      // Oppfylte celler følger veien ut mot spillpunktet
      if (filled[c] > z[c]) {
        receiver[c] = floodFrom[c];
        continue;
      }
      // Ellers: bratteste nabo med lavere oppfylt høyde. Å bruke oppfylt høyde
      // hindrer at spillpunktet peker inn i sitt eget lavbrekk og lager en sykel.
      let best = -1;
      let bestSlope = 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + NEIGHBOUR_DX[k];
        const ny = y + NEIGHBOUR_DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nb = ny * W + nx;
        const slope = (filled[c] - filled[nb]) / NEIGHBOUR_DIST[k];
        if (slope > bestSlope) {
          bestSlope = slope;
          best = nb;
        }
      }
      receiver[c] = best >= 0 ? best : floodFrom[c];
    }
  }
  const tReceivers = performance.now() - t;

  // 3. Lavbrekk
  t = performance.now();
  const depressionOf = new Int32Array(n).fill(-1);
  const depressions: Depression[] = [];
  const queue = new Int32Array(n);
  const visited = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (visited[s] || filled[s] <= z[s]) continue;
    const id = depressions.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    visited[s] = 1;
    depressionOf[s] = id;
    let lowest = s;
    let spillLevel = filled[s];
    while (head < tail) {
      const c = queue[head++];
      if (z[c] < z[lowest]) lowest = c;
      if (filled[c] > spillLevel) spillLevel = filled[c];
      const cx = c % W;
      const cy = (c - cx) / W;
      for (let k = 0; k < 8; k++) {
        const nx = cx + NEIGHBOUR_DX[k];
        const ny = cy + NEIGHBOUR_DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nb = ny * W + nx;
        if (visited[nb] || filled[nb] <= z[nb]) continue;
        visited[nb] = 1;
        depressionOf[nb] = id;
        queue[tail++] = nb;
      }
    }
    // Svært grunne lavbrekk regnes ikke med
    if (spillLevel - z[lowest] < MIN_DEPRESSION_DEPTH) {
      for (let i = 0; i < tail; i++) depressionOf[queue[i]] = -1;
      continue;
    }
    // Utløp: følg strømningsretningen fra bunnen til vi er ute av lavbrekket
    let outlet = receiver[lowest];
    let guard = 0;
    while (outlet >= 0 && depressionOf[outlet] === id && guard++ < n) outlet = receiver[outlet];

    // Volumkurve
    const heights = new Float64Array(tail);
    for (let i = 0; i < tail; i++) heights[i] = z[queue[i]];
    heights.sort();
    const prefix = new Float64Array(tail + 1);
    for (let i = 0; i < tail; i++) prefix[i + 1] = prefix[i] + heights[i];
    const volumeAt = (level: number): number => {
      let lo = 0;
      let hi = tail;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (heights[mid] < level) lo = mid + 1;
        else hi = mid;
      }
      return (lo * level - prefix[lo]) * area;
    };
    const samples = 16;
    const curveLevels = new Float64Array(samples + 1);
    const curveVolumes = new Float64Array(samples + 1);
    const bottom = heights[0];
    for (let i = 0; i <= samples; i++) {
      const level = bottom + ((spillLevel - bottom) * i) / samples;
      curveLevels[i] = level;
      curveVolumes[i] = volumeAt(level);
    }
    depressions.push({
      id,
      cells: tail,
      bottom,
      spillLevel,
      capacity: curveVolumes[samples],
      outlet,
      curveLevels,
      curveVolumes,
    });
  }
  const tDepressions = performance.now() - t;

  // 4. Rekkefølge og tilrenningsareal (Kahns algoritme)
  t = performance.now();
  const indegree = new Int32Array(n);
  for (let c = 0; c < n; c++) if (receiver[c] >= 0) indegree[receiver[c]]++;
  const order = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let c = 0; c < n; c++) if (indegree[c] === 0) order[tail++] = c;
  const accumulation = new Float32Array(n).fill(area);
  while (head < tail) {
    const c = order[head++];
    const r = receiver[c];
    if (r < 0) continue;
    accumulation[r] += accumulation[c];
    if (--indegree[r] === 0) order[tail++] = r;
  }
  if (tail !== n) throw new Error(`Strømningsretningene har sykler (${n - tail} celler)`);
  const tAccumulation = performance.now() - t;

  return {
    width: W,
    height: H,
    cellSize,
    filled,
    receiver,
    depressionOf,
    depressions,
    order,
    accumulation,
    timings: {
      fill: tFill,
      receivers: tReceivers,
      depressions: tDepressions,
      accumulation: tAccumulation,
    },
  };
}

/** Vannstand i et lavbrekk for et gitt lagret volum (lineær interpolasjon i volumkurven). */
export function levelForVolume(d: Depression, volume: number): number {
  if (volume <= 0) return d.bottom;
  if (volume >= d.capacity) return d.spillLevel;
  const v = d.curveVolumes;
  let i = 1;
  while (i < v.length - 1 && v[i] < volume) i++;
  const f = (volume - v[i - 1]) / (v[i] - v[i - 1] || 1);
  return d.curveLevels[i - 1] + f * (d.curveLevels[i] - d.curveLevels[i - 1]);
}

export interface FillAndSpillResult {
  /** Lagret volum i hvert lavbrekk (m³). */
  stored: Float64Array;
  /** Volum som rant gjennom hver celle (m³). */
  passed: Float32Array;
  /** Volum som rant ut av kartet (m³). */
  outflow: number;
  /** Volum hvert sluk fanget (m³), i samme rekkefølge som `sinks.cells`. */
  captured: Float64Array;
}

/** Sluk som fanger vann i bestemte celler. */
export interface Sinks {
  cells: Int32Array;
  /** Hvor mye hvert sluk kan ta inn i dette tidssteget (m³). */
  capacity: Float64Array;
}

/**
 * Fyll-og-renn: vann følger strømningsretningene nedover, fyller lavbrekkene
 * og renner videre når de er fulle.
 *
 * Sluk tar vann først i cellen de ligger i. Sluk i et lavbrekk tapper også
 * vann som står der fra før.
 *
 * @param input Vann som tilføres hver celle (m³), for eksempel regn eller overløp fra kummer.
 * @param initial Volum som allerede står i lavbrekkene (m³).
 * @param sinks Sluk som fanger vann.
 */
export function fillAndSpill(
  a: TerrainAnalysis,
  input: Float32Array,
  initial?: Float64Array,
  sinks?: Sinks,
): FillAndSpillResult {
  const n = a.receiver.length;
  const flow = new Float64Array(input);
  const stored = initial ? new Float64Array(initial) : new Float64Array(a.depressions.length);
  const passed = new Float32Array(n);
  const sinkCount = sinks?.cells.length ?? 0;
  const captured = new Float64Array(sinkCount);
  const remaining = new Float64Array(sinkCount);
  let sinkAt: Int32Array | undefined;
  if (sinks && sinkCount > 0) {
    sinkAt = new Int32Array(n).fill(-1);
    for (let s = 0; s < sinkCount; s++) {
      remaining[s] = sinks.capacity[s];
      // Flere sluk i samme celle: det første tar imot, kapasiteten slås sammen
      const c = sinks.cells[s];
      if (sinkAt[c] < 0) {
        sinkAt[c] = s;
      } else {
        remaining[sinkAt[c]] += remaining[s];
        remaining[s] = 0;
      }
    }
  }
  let outflow = 0;
  for (let i = 0; i < n; i++) {
    const c = a.order[i];
    let v = flow[c];
    if (sinkAt && v > 0) {
      const s = sinkAt[c];
      if (s >= 0 && remaining[s] > 0) {
        const take = Math.min(v, remaining[s]);
        captured[s] += take;
        remaining[s] -= take;
        v -= take;
      }
    }
    const d = a.depressionOf[c];
    if (d >= 0 && v > 0) {
      const take = Math.min(v, a.depressions[d].capacity - stored[d]);
      if (take > 0) {
        stored[d] += take;
        v -= take;
      }
    }
    passed[c] = v;
    const r = a.receiver[c];
    if (r >= 0) flow[r] += v;
    else outflow += v;
  }
  // Sluk i lavbrekk tapper vann som står der
  if (sinks) {
    for (let s = 0; s < sinkCount; s++) {
      const d = a.depressionOf[sinks.cells[s]];
      if (d < 0 || remaining[s] <= 0 || stored[d] <= 0) continue;
      const take = Math.min(remaining[s], stored[d]);
      stored[d] -= take;
      captured[s] += take;
      remaining[s] -= take;
    }
  }
  return { stored, passed, outflow, captured };
}
