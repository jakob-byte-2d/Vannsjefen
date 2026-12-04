import * as Comlink from 'comlink';
import { INLET_SNAP_RADIUS, PRICES } from '../../core/sandbox/catalog';
import {
  addInlet,
  addOutfall,
  commitRun,
  findNodeNear,
  findPipeNear,
  inletCost,
  type Network,
  planRun,
  relayCost,
  upgradeCost,
  upgradePipes,
} from '../../core/sandbox/network';
import { draftStats } from '../../core/sandbox/terrainEdit';
import type { SandboxApi } from '../../sim/sandbox.worker';
import { currentGround, displayedZ, getState, message, SPEEDS, setState } from './store';

export const worker = Comlink.wrap<SandboxApi>(
  new Worker(new URL('../../sim/sandbox.worker.ts', import.meta.url), { type: 'module' }),
);

/** Lager terrenget og plasserer et utløp ved fjorden. */
export async function initSandbox(seed: number): Promise<void> {
  message('Lager terreng …');
  const t = await worker.init(seed, 512, 2);
  const edits = new Float32Array(t.z.length);
  const z = t.z.slice();
  const analysis = await worker.setTerrain(z.slice());
  setState({
    terrain: { size: t.size, cellSize: t.cellSize, base: t.z, edits, z, analysis, version: 1 },
    message: undefined,
  });
  // Utløp på det laveste landpunktet i den nederste delen av kartet
  const N = t.size;
  let best = -1;
  for (let j = Math.floor(N * 0.8); j < Math.floor(N * 0.9); j++) {
    for (let i = 0; i < N; i++) {
      const v = z[j * N + i];
      if (v > 0.5 && (best < 0 || v < z[best])) best = j * N + i;
    }
  }
  if (best >= 0) {
    const x = ((best % N) + 0.5) * t.cellSize;
    const y = (Math.floor(best / N) + 0.5) * t.cellSize;
    setState({ net: addOutfall(getState().net, x, y, currentGround()) });
  }
}

function changeNet(net: Network, cost: number): void {
  setState((s) => ({ net, spent: s.spent + cost }));
}

function blockedByRain(): boolean {
  if (getState().rain) {
    message('Stopp regnet før du bygger eller endrer terrenget.');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Ledningsnett

/** Fanger klikk nær en eksisterende node. Radius i meter. */
export function snapNode(x: number, y: number, radius: number) {
  return findNodeNear(getState().net, x, y, radius);
}

export function addDrawingPoint(x: number, y: number, snapRadius: number): void {
  if (blockedByRain()) return;
  const s = getState();
  const node = snapNode(x, y, snapRadius);
  const point = node ? { x: node.x, y: node.y, node: node.id } : { x, y };
  const drawing = [...s.drawing, point];
  setState({ drawing, message: undefined });
  // Klikk på en eksisterende node avslutter strekningen
  if (node && drawing.length >= 2) finishDrawing();
}

export function finishDrawing(): void {
  discardPendingProfileEdits();
  const s = getState();
  if (s.drawing.length < 2) {
    setState({ drawing: [] });
    return;
  }
  const plan = planRun(s.net, s.drawing, s.options.diameter, s.options.material, currentGround());
  const net = commitRun(s.net, plan);
  changeNet(net, plan.cost);
  const run = net.runs[net.runs.length - 1];
  setState({
    drawing: [],
    selectedRun: run.id,
    selectedPipe: undefined,
    profileBaseline: net,
    message: plan.warnings.length ? `Advarsel: ${plan.warnings[0].text}` : undefined,
  });
}

export function cancelDrawing(): void {
  setState({ drawing: [] });
}

export function placeOutfall(x: number, y: number): void {
  if (blockedByRain()) return;
  changeNet(addOutfall(getState().net, x, y, currentGround()), PRICES.outfall);
}

/** Finner punktet med størst tilrenning innenfor en radius, slik at sluket havner der vannet renner. */
export function snapToDrainage(x: number, y: number, radius = INLET_SNAP_RADIUS) {
  const t = getState().terrain;
  if (!t) return { x, y };
  const { size: N, cellSize: cs } = t;
  const acc = t.analysis.accumulation;
  let best = -1;
  const i0 = Math.max(0, Math.floor((x - radius) / cs));
  const i1 = Math.min(N - 1, Math.floor((x + radius) / cs));
  const j0 = Math.max(0, Math.floor((y - radius) / cs));
  const j1 = Math.min(N - 1, Math.floor((y + radius) / cs));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (Math.hypot((i + 0.5) * cs - x, (j + 0.5) * cs - y) > radius) continue;
      const c = j * N + i;
      if (best < 0 || acc[c] > acc[best]) best = c;
    }
  }
  if (best < 0) return { x, y };
  return { x: ((best % N) + 0.5) * cs, y: (Math.floor(best / N) + 0.5) * cs };
}

export function placeInlet(x: number, y: number): void {
  if (blockedByRain()) return;
  try {
    const p = snapToDrainage(x, y);
    const capacity = getState().options.inletCapacity;
    changeNet(addInlet(getState().net, p.x, p.y, capacity), inletCost(capacity));
    message(undefined);
  } catch (e) {
    message(e instanceof Error ? e.message : String(e));
  }
}

/** Velger strekningen nærmest et punkt. */
export function selectAt(x: number, y: number, radius: number): void {
  discardPendingProfileEdits();
  const s = getState();
  const pipe = findPipeNear(s.net, x, y, radius);
  const node = pipe ? undefined : findNodeNear(s.net, x, y, radius);
  let runId: number | undefined;
  if (pipe) {
    runId = s.net.runs.find((r) =>
      r.nodes.some((id, i) => i > 0 && r.nodes[i - 1] === pipe.from && id === pipe.to),
    )?.id;
  } else if (node) {
    runId = s.net.runs.find((r) => r.nodes.includes(node.id))?.id;
  }
  setState({
    selectedRun: runId,
    selectedPipe: pipe?.id,
    profileBaseline: runId !== undefined ? s.net : undefined,
  });
}

export function setNetwork(net: Network): void {
  setState({ net });
}

export function profileEditCost(): number {
  const s = getState();
  if (!s.profileBaseline) return 0;
  return relayCost(s.profileBaseline, s.net, currentGround());
}

export function saveProfileEdits(): void {
  const cost = profileEditCost();
  setState((s) => ({ spent: s.spent + cost, profileBaseline: s.net }));
}

/** Setter bunnhøydene tilbake til slik de var da profilet ble åpnet. Annet i nettet beholdes. */
export function undoProfileEdits(): void {
  const s = getState();
  if (!s.profileBaseline) return;
  const inverts = new Map(s.profileBaseline.nodes.map((n) => [n.id, n.invert]));
  setState({
    net: {
      ...s.net,
      nodes: s.net.nodes.map((n) => {
        const inv = inverts.get(n.id);
        return inv === undefined ? n : { ...n, invert: inv };
      }),
    },
  });
}

/** Forkaster profilendringer som ikke er bygget. */
function discardPendingProfileEdits(): void {
  if (profileEditCost() > 0) {
    undoProfileEdits();
    message('Profilendringer som ikke var bygget, ble angret.');
  }
}

export function upgrade(
  pipeIds: number[],
  change: { diameter?: number; material?: 'betong' | 'plast' },
): void {
  if (blockedByRain()) return;
  const s = getState();
  const cost = upgradeCost(s.net, pipeIds, change, currentGround());
  const net = upgradePipes(s.net, pipeIds, change);
  setState((st) => ({ net, spent: st.spent + cost }));
}

// ---------------------------------------------------------------------------
// Terreng

let previewTimer: ReturnType<typeof setTimeout> | undefined;
let previewVersion = 0;

/** Oppdaterer utkastet og ber om ny analyse når brukeren har sluppet. */
export function draftChanged(analyseNow: boolean): void {
  const s = getState();
  if (!s.draft || !s.terrain) return;
  const version = s.draft.version + 1;
  setState({
    draft: { ...s.draft, stats: draftStats(s.draft.delta, s.terrain.cellSize), version },
  });
  if (!analyseNow) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    const z = displayedZ(getState());
    if (!z) return;
    const mine = ++previewVersion;
    const preview = await worker.preview(z);
    const cur = getState().draft;
    if (cur && mine === previewVersion) setState({ draft: { ...cur, preview } });
  }, 120);
}

export function ensureDraft(): Float32Array | undefined {
  if (blockedByRain()) return undefined;
  const s = getState();
  if (!s.terrain) return undefined;
  if (s.draft) return s.draft.delta;
  const delta = new Float32Array(s.terrain.z.length);
  setState({ draft: { delta, stats: draftStats(delta, s.terrain.cellSize), version: 0 } });
  return delta;
}

export async function applyDraft(): Promise<void> {
  const s = getState();
  if (!s.draft || !s.terrain) return;
  const t = s.terrain;
  const edits = new Float32Array(t.edits.length);
  const z = new Float32Array(t.z.length);
  for (let i = 0; i < z.length; i++) {
    edits[i] = t.edits[i] + s.draft.delta[i];
    z[i] = t.base[i] + edits[i];
  }
  const cost = s.draft.stats.cost;
  message('Analyserer terrenget …');
  const analysis = await worker.setTerrain(z.slice());
  setState((st) => ({
    terrain: { ...t, edits, z, analysis, version: t.version + 1 },
    draft: undefined,
    spent: st.spent + cost,
    message: undefined,
  }));
}

export function discardDraft(): void {
  setState({ draft: undefined });
}

// ---------------------------------------------------------------------------
// Regn og tid

let busy = false;
let pending = 0;

export async function startRain(): Promise<void> {
  const s = getState();
  if (s.drawing.length) cancelDrawing();
  if (s.draft) {
    message('Bekreft eller forkast terrengutkastet før regnet starter.');
    return;
  }
  if (profileEditCost() > 0) {
    message('Bygg eller angre endringene i profilet før regnet starter.');
    return;
  }
  message('Starter regn …');
  const snapshot = await worker.startRain(s.net, s.options.rainPreset);
  pending = 0;
  setState({
    rain: { presetId: s.options.rainPreset, startClock: getState().clock, snapshot },
    speed: getState().speed || 1,
    message: snapshot.note,
  });
}

export async function stopRain(): Promise<void> {
  await worker.stopRain();
  setState({ rain: undefined });
}

/** Kalles hvert bilde med forløpt tid i sekunder. */
export function tick(realSeconds: number): void {
  const s = getState();
  const rate = SPEEDS[s.speed] ?? 0;
  if (rate === 0) return;
  const gameSeconds = Math.min(realSeconds, 0.25) * rate;
  if (!s.rain) {
    setState({ clock: s.clock + gameSeconds });
    return;
  }
  if (!s.rain.snapshot.running) return;
  pending += gameSeconds;
  if (busy) return;
  busy = true;
  const chunk = Math.min(pending, 900);
  pending -= chunk;
  worker
    .advanceRain(chunk)
    .then((snapshot) => {
      const cur = getState();
      if (!cur.rain) return;
      setState({
        rain: { ...cur.rain, snapshot },
        clock: cur.rain.startClock + snapshot.t,
      });
    })
    .catch((e) => message(e instanceof Error ? e.message : String(e)))
    .finally(() => {
      busy = false;
      // Ligger vi langt etter, hopper vi over i stedet for å hope opp arbeid
      if (pending > 1800) pending = 1800;
    });
}
