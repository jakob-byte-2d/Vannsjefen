import * as Comlink from 'comlink';
import {
  advanceCity,
  type Decision,
  decideCase,
  newCity,
  reconnectPlots,
  runoffRaster,
  sewerInflows,
  spend,
  waterDemand,
} from '../../core/city/city';
import { INLET_SNAP_RADIUS, PRICES, RUNOFF_COEFFICIENT } from '../../core/sandbox/catalog';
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
import {
  addSource,
  buildEpanetModel,
  commitWaterRun,
  emptyWaterNetwork,
  findWaterNodeNear,
  nearestWaterPipe,
  planWaterRun,
  splitWaterPipe,
  type WaterNetwork,
} from '../../core/water/network';
import type { SandboxApi } from '../../sim/sandbox.worker';
import { kr } from './format';
import {
  CITY_SPEEDS,
  cityContext,
  currentGround,
  displayedZ,
  type GameState,
  getState,
  message,
  RAIN_SPEEDS,
  setState,
  useGame,
} from './store';

export const worker = Comlink.wrap<SandboxApi>(
  new Worker(new URL('../../sim/sandbox.worker.ts', import.meta.url), { type: 'module' }),
);

/** Lager terrenget, legger et utløp ved fjorden og et vannverk på en høyde, og grunnlegger byen. */
export async function initGame(seed: number): Promise<void> {
  message('Lager terreng …');
  const t = await worker.init(seed, 512, 2);
  const edits = new Float32Array(t.z.length);
  const z = t.z.slice();
  const analysis = await worker.setTerrain(z.slice());
  setState({
    terrain: { size: t.size, cellSize: t.cellSize, base: t.z, edits, z, analysis, version: 1 },
    message: undefined,
  });
  const N = t.size;
  const cs = t.cellSize;
  const ground = currentGround();
  const at = (c: number) => ({ x: ((c % N) + 0.5) * cs, y: (Math.floor(c / N) + 0.5) * cs });

  // Utløp på det laveste landpunktet i den nederste delen av kartet
  let outfall = -1;
  for (let j = Math.floor(N * 0.8); j < Math.floor(N * 0.9); j++) {
    for (let i = 0; i < N; i++) {
      const v = z[j * N + i];
      if (v > 0.5 && (outfall < 0 || v < z[outfall])) outfall = j * N + i;
    }
  }
  let net = getState().net;
  if (outfall >= 0) {
    const p = at(outfall);
    net = addOutfall(net, p.x, p.y, ground);
  }

  // Sentrum: slakt terreng over fjorden, nær midten av kartet
  const extent = N * cs;
  let centre = { x: extent / 2, y: extent * 0.65 };
  let bestScore = Number.POSITIVE_INFINITY;
  for (let y = extent * 0.5; y <= extent * 0.8; y += 16) {
    for (let x = extent * 0.2; x <= extent * 0.8; x += 16) {
      const h = ground(x, y);
      if (h < 3) continue;
      const slope =
        (Math.abs(ground(x + 50, y) - ground(x - 50, y)) +
          Math.abs(ground(x, y + 50) - ground(x, y - 50))) /
        100;
      const score = slope * 20 + Math.hypot(x - extent / 2, y - extent * 0.68) / 400;
      if (score < bestScore) {
        bestScore = score;
        centre = { x, y };
      }
    }
  }

  // Vannverk med høydebasseng på det høyeste punktet 150–350 m fra sentrum
  let source = { x: centre.x, y: centre.y - 250 };
  let top = Number.NEGATIVE_INFINITY;
  for (let y = centre.y - 350; y <= centre.y + 350; y += 8) {
    for (let x = centre.x - 350; x <= centre.x + 350; x += 8) {
      const d = Math.hypot(x - centre.x, y - centre.y);
      if (d < 150 || d > 350 || x < 30 || y < 30 || x > extent - 30 || y > extent - 30) continue;
      const h = ground(x, y);
      if (h > top) {
        top = h;
        source = { x, y };
      }
    }
  }
  const water = addSource(emptyWaterNetwork(), source.x, source.y, ground);
  setState({ net, water, city: newCity(seed, centre) });
}

// ---------------------------------------------------------------------------
// Penger

/** Trekker et beløp fra kassen. Gir false hvis det ikke er nok penger. */
function pay(cost: number, text: string): boolean {
  const s = getState();
  if (cost > s.city.money) {
    message(`Ikke nok penger i kassen. Det koster ${kr(cost)}, og du har ${kr(s.city.money)}.`);
    return false;
  }
  setState({ city: spend(s.city, cost, text) });
  return true;
}

/** Oppdaterer nettene og kobler byggene på nytt. */
function setNetworks(change: { net?: Network; water?: WaterNetwork }): void {
  const s = getState();
  const next = { ...s, ...change };
  setState({ ...change, city: reconnectPlots(s.city, cityContext(next)) });
}

function blockedByRain(): boolean {
  if (getState().rain) {
    message('Stopp regnet før du bygger eller endrer terrenget.');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Saker

export function decide(caseId: number, decision: Decision): void {
  setState((s) => ({ city: decideCase(s.city, caseId, decision) }));
}

// ---------------------------------------------------------------------------
// Ledningsnett

/** Fanger klikk nær en eksisterende node. Radius i meter. */
export function snapNode(x: number, y: number, radius: number) {
  const s = getState();
  if (s.tool === 'vannledning') return findWaterNodeNear(s.water, x, y, radius);
  return findNodeNear(s.net, x, y, radius);
}

export function addDrawingPoint(x: number, y: number, snapRadius: number): void {
  if (blockedByRain()) return;
  const s = getState();
  let node = snapNode(x, y, snapRadius);
  if (!node && s.tool === 'vannledning') {
    // Klikk på en vannledning lager et nytt knutepunkt der
    const hit = nearestWaterPipe(s.water, x, y, snapRadius);
    if (hit) {
      const split = splitWaterPipe(s.water, hit.pipe.id, x, y, currentGround());
      setNetworks({ water: split.water });
      const n = split.water.nodes.find((v) => v.id === split.node);
      if (n) node = { id: n.id, x: n.x, y: n.y };
    }
  }
  const point = node ? { x: node.x, y: node.y, node: node.id } : { x, y };
  const drawing = [...getState().drawing, point];
  setState({ drawing, message: undefined });
  // Klikk på en eksisterende node avslutter ledningen
  if (node && drawing.length >= 2) finishDrawing();
}

export function finishDrawing(): void {
  discardPendingProfileEdits();
  const s = getState();
  if (s.drawing.length < 2) {
    setState({ drawing: [] });
    return;
  }
  if (s.tool === 'vannledning') {
    const plan = planWaterRun(s.water, s.drawing, s.options.waterDiameter);
    if (!pay(plan.cost, `Vannledning, ${Math.round(plan.length)} m`)) return;
    setNetworks({ water: commitWaterRun(s.water, plan, currentGround()) });
    setState({ drawing: [] });
    return;
  }
  const plan = planRun(s.net, s.drawing, s.options.diameter, s.options.material, currentGround());
  if (!pay(plan.cost, `Avløpsledning, ${Math.round(plan.length)} m`)) return;
  const net = commitRun(s.net, plan);
  setNetworks({ net });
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
  if (!pay(PRICES.outfall, 'Utløp')) return;
  setNetworks({ net: addOutfall(getState().net, x, y, currentGround()) });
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
    const net = addInlet(getState().net, p.x, p.y, capacity);
    if (!pay(inletCost(capacity), 'Sluk')) return;
    setNetworks({ net });
    message(undefined);
  } catch (e) {
    message(e instanceof Error ? e.message : String(e));
  }
}

/** Velger ledningen eller feltet nærmest et punkt. */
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
  let field: number | undefined;
  if (runId === undefined) {
    const f = s.city.fields.find(
      (v) =>
        v.status !== 'avslått' &&
        Math.abs((x - v.cx) * Math.cos(v.angle) + (y - v.cy) * Math.sin(v.angle)) <= v.length / 2 &&
        Math.abs(-(x - v.cx) * Math.sin(v.angle) + (y - v.cy) * Math.cos(v.angle)) <= v.width / 2,
    );
    field = f?.id;
  }
  setState({
    selectedRun: runId,
    selectedPipe: pipe?.id,
    selectedField: field,
    profileBaseline: runId !== undefined ? s.net : undefined,
    tab: field !== undefined ? 'felt' : s.tab,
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
  if (cost > 0 && !pay(cost, 'Endring av lengdeprofil')) return;
  setState((s) => ({ profileBaseline: s.net }));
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
  if (!pay(cost, 'Oppgradering av avløpsledning')) return;
  const net = upgradePipes(s.net, pipeIds, change);
  setState({ net, profileBaseline: s.profileBaseline ? net : undefined });
}

// ---------------------------------------------------------------------------
// Vannforsyning

let waterTimer: ReturnType<typeof setTimeout> | undefined;
let waterKey = '';

function waterInputKey(s: GameState): string {
  const demand = [...waterDemand(s.city).entries()].sort((a, b) => a[0] - b[0]);
  return `${s.water.nextId}:${s.water.pipes.map((p) => `${p.id}/${p.diameter}`).join(',')}|${demand.join(';')}`;
}

/** Regner vannforsyningen på nytt når vannettet eller forbruket har endret seg. */
function scheduleWater(): void {
  const s = getState();
  const key = waterInputKey(s);
  if (key === waterKey) return;
  waterKey = key;
  clearTimeout(waterTimer);
  waterTimer = setTimeout(async () => {
    const cur = getState();
    const model = buildEpanetModel(cur.water, waterDemand(cur.city));
    if (!model) {
      setState({ waterResult: undefined });
      return;
    }
    const result = await worker.runWater(model.inp);
    if (key !== waterKey) return;
    const names = new Map(
      model.nodeIds.map((id) => [id === cur.water.source?.id ? `R${id}` : `J${id}`, id]),
    );
    const ids = result.nodes.map((n) => names.get(n) ?? -1);
    setState({ waterResult: { ...result, ids, key } });
    if (result.error) message(`Vannforsyningen kunne ikke regnes: ${result.error}`);
  }, 250);
}

useGame.subscribe((s, prev) => {
  if (s.water !== prev.water || s.city.plots !== prev.city.plots) scheduleWater();
});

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
  const cost = s.draft.stats.cost;
  if (!pay(cost, 'Terrengendring')) return;
  const edits = new Float32Array(t.edits.length);
  const z = new Float32Array(t.z.length);
  for (let i = 0; i < z.length; i++) {
    edits[i] = t.edits[i] + s.draft.delta[i];
    z[i] = t.base[i] + edits[i];
  }
  message('Analyserer terrenget …');
  const analysis = await worker.setTerrain(z.slice());
  setState({
    terrain: { ...t, edits, z, analysis, version: t.version + 1 },
    draft: undefined,
    message: undefined,
  });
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
  if (!s.terrain) return;
  message('Starter regn …');
  const runoff = runoffRaster(s.city, s.terrain.size, s.terrain.cellSize, RUNOFF_COEFFICIENT);
  const snapshot = await worker.startRain(
    s.net,
    s.options.rainPreset,
    Comlink.transfer({ runoff, inflows: sewerInflows(s.city) }, [runoff.buffer]),
  );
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

/** Byen regnes når klokka har gått så langt siden sist (s). */
const CITY_STEP = 900;

function advanceCityTo(clock: number): void {
  const s = getState();
  if (clock - s.city.t < CITY_STEP) return;
  const city = advanceCity(s.city, cityContext(s), clock);
  if (city !== s.city) setState({ city });
}

/** Kalles hvert bilde med forløpt tid i sekunder. */
export function tick(realSeconds: number): void {
  const s = getState();
  if (!s.terrain) return;
  const dt = Math.min(realSeconds, 0.25);
  if (!s.rain) {
    const rate = CITY_SPEEDS[s.speed] ?? 0;
    if (rate === 0) return;
    const clock = s.clock + dt * rate;
    setState({ clock });
    advanceCityTo(clock);
    return;
  }
  const rate = RAIN_SPEEDS[s.speed] ?? 0;
  if (rate === 0 || !s.rain.snapshot.running) return;
  pending += dt * rate;
  if (busy) return;
  busy = true;
  const chunk = Math.min(pending, 900);
  pending -= chunk;
  worker
    .advanceRain(chunk)
    .then((snapshot) => {
      const cur = getState();
      if (!cur.rain) return;
      const clock = cur.rain.startClock + snapshot.t;
      setState({ rain: { ...cur.rain, snapshot }, clock });
      advanceCityTo(clock);
    })
    .catch((e) => message(e instanceof Error ? e.message : String(e)))
    .finally(() => {
      busy = false;
      // Ligger vi langt etter, hopper vi over i stedet for å hope opp arbeid
      if (pending > 1800) pending = 1800;
    });
}
