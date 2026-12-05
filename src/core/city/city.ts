import { distanceToSegment, type Ground, type Network, nodeById } from '../sandbox/network';
import { connectedToSource, type WaterNetwork, waterPoint } from '../water/network';
import {
  BUILDINGS,
  type BuildingType,
  CITY,
  DAY,
  PURPOSES,
  type Purpose,
  placeName,
  ROOF_COLORS,
} from './catalog';

export type FieldStatus =
  | 'foreslått'
  | 'infrastruktur'
  | 'veibygging'
  | 'utbygging'
  | 'ferdig'
  | 'avslått';
export type PlotStatus = 'planlagt' | 'ledig' | 'søkt' | 'avslått' | 'bygges' | 'bebodd';

export interface Point {
  x: number;
  y: number;
}

/** Et felt i en reguleringsplan: et rotert rektangel med vei i midten og tomter på begge sider. */
export interface Field {
  id: number;
  name: string;
  purpose: Purpose;
  cx: number;
  cy: number;
  /** Lengde langs veien (m). */
  length: number;
  /** Bredde på tvers av veien (m). */
  width: number;
  /** Retning på veien (radianer). */
  angle: number;
  roadWidth: number;
  /** Veiens senterlinje, inkludert tilknytning til eksisterende vei. */
  road: Point[];
  plots: number[];
  status: FieldStatus;
  proposedAt: number;
  approvedAt?: number;
  infraDeadline?: number;
  roadDoneAt?: number;
  /** Plangebyr som betales ved godkjenning (kr). */
  payment: number;
  /** Fristen for infrastruktur er passert. */
  late: boolean;
  /** Antall dager dagmulkt er betalt. */
  finedDays: number;
}

export interface Plot {
  id: number;
  field: number;
  cx: number;
  cy: number;
  /** Bredde langs veien og dybde (m). */
  w: number;
  h: number;
  angle: number;
  /** Hvilken side av veien: 1 eller -1. Bygget ligger mot veien. */
  side: number;
  type: BuildingType;
  status: PlotStatus;
  basement: boolean;
  /** Når neste søknad kommer. */
  applyAt?: number;
  /** Når bygget står ferdig. */
  doneAt?: number;
  roof: number;
  waterNode?: number;
  sewerNode?: number;
}

export type CaseKind = 'plan' | 'søknad';

export interface Case {
  id: number;
  kind: CaseKind;
  /** Felt for plan, tomt for søknad. */
  ref: number;
  createdAt: number;
  deadline: number;
  open: boolean;
  /** Hvor mange tillitstrekk som er gitt for oversittet frist. */
  overdue: number;
  basement: boolean;
}

export interface LedgerEntry {
  id: number;
  t: number;
  text: string;
  amount: number;
  trust: number;
}

export interface CityState {
  /** Siste behandlede tidspunkt (spillsekunder). */
  t: number;
  rng: number;
  nextId: number;
  fields: Field[];
  plots: Plot[];
  cases: Case[];
  money: number;
  trust: number;
  spent: number;
  income: number;
  nextPlanAt: number;
  log: LedgerEntry[];
  /** Hvor maskinen helst bygger byen. */
  centre: Point;
}

export interface CityContext {
  ground: Ground;
  /** Kartets bredde og høyde (m). */
  extent: number;
  sewer: Network;
  water: WaterNetwork;
}

export function newCity(seed: number, centre: Point): CityState {
  return {
    t: 0,
    rng: seed >>> 0 || 1,
    nextId: 1,
    fields: [],
    plots: [],
    cases: [],
    money: CITY.startMoney,
    trust: CITY.startTrust,
    spent: 0,
    income: 0,
    nextPlanAt: CITY.firstPlanAfter,
    log: [],
    centre,
  };
}

// ---------------------------------------------------------------------------
// Hjelpere

/** Neste tilfeldige tall (mulberry32). Endrer tilstanden i byen. */
function random(c: CityState): number {
  c.rng = (c.rng + 0x6d2b79f5) >>> 0;
  let t = c.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const between = (c: CityState, [a, b]: [number, number]) => a + random(c) * (b - a);

/** Hjørnene i et rotert rektangel. */
export function rectCorners(cx: number, cy: number, w: number, h: number, angle: number): Point[] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const vx = -uy;
  const vy = ux;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => ({
    x: cx + (a * w * ux) / 2 + (b * h * vx) / 2,
    y: cy + (a * w * uy) / 2 + (b * h * vy) / 2,
  }));
}

/** Er punktet inne i det roterte rektangelet? */
export function insideRect(
  x: number,
  y: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle: number,
): boolean {
  const dx = x - cx;
  const dy = y - cy;
  const a = dx * Math.cos(angle) + dy * Math.sin(angle);
  const b = -dx * Math.sin(angle) + dy * Math.cos(angle);
  return Math.abs(a) <= w / 2 && Math.abs(b) <= h / 2;
}

/** Bygningens fotavtrykk på tomta, trukket mot veien. */
export function buildingRect(p: Plot): {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
} {
  const [fw, fh] = BUILDINGS[p.type].footprint;
  const offset = -p.side * (p.h / 2 - fh / 2 - 4);
  const vx = -Math.sin(p.angle);
  const vy = Math.cos(p.angle);
  return { cx: p.cx + offset * vx, cy: p.cy + offset * vy, w: fw, h: fh, angle: p.angle };
}

function addLog(c: CityState, text: string, amount = 0, trust = 0): void {
  c.money += amount;
  if (amount > 0) c.income += amount;
  c.trust = Math.max(0, Math.min(100, c.trust + trust));
  c.log = [{ id: c.nextId++, t: c.t, text, amount, trust }, ...c.log].slice(0, 60);
}

export function activeFields(c: CityState): Field[] {
  return c.fields.filter(
    (f) => f.status === 'foreslått' || f.status === 'infrastruktur' || f.status === 'veibygging',
  );
}

// ---------------------------------------------------------------------------
// Forslag til reguleringsplan

function choosePurpose(c: CityState): Purpose {
  const r = random(c);
  let acc = 0;
  for (const [k, v] of Object.entries(PURPOSES) as [Purpose, (typeof PURPOSES)[Purpose]][]) {
    acc += v.weight;
    if (r <= acc) return k;
  }
  return 'bolig';
}

/** Prøver å finne et sted for et nytt felt. Returnerer undefined hvis ingen plass passer. */
export function proposeField(c: CityState, ctx: CityContext): Field | undefined {
  const purpose = choosePurpose(c);
  const spec = PURPOSES[purpose];
  const perSide = Math.round(between(c, spec.perSide));
  const types = Array.from(
    { length: perSide * 2 },
    () => spec.types[Math.floor(random(c) * spec.types.length)],
  );
  const plotW = Math.max(...types.map((t) => BUILDINGS[t].plot[0]));
  const plotD = Math.max(...types.map((t) => BUILDINGS[t].plot[1]));
  const length = perSide * plotW;
  const width = 2 * plotD + spec.roadWidth;
  const existing = c.fields.filter((f) => f.status !== 'avslått');
  const reach = 220 + 70 * existing.length;

  let best: { cx: number; cy: number; angle: number; score: number } | undefined;
  for (let k = 0; k < 160; k++) {
    const r = Math.sqrt(random(c)) * reach;
    const a = random(c) * Math.PI * 2;
    const cx = c.centre.x + r * Math.cos(a);
    const cy = c.centre.y + r * Math.sin(a);
    const angle = (Math.round(random(c) * 12) * Math.PI) / 12;
    const margin = 40;
    const corners = rectCorners(cx, cy, length, width, angle);
    if (
      corners.some(
        (p) =>
          p.x < margin || p.y < margin || p.x > ctx.extent - margin || p.y > ctx.extent - margin,
      )
    )
      continue;
    const samples = [...corners, { x: cx, y: cy }];
    for (let i = 0; i < 4; i++) {
      const a0 = corners[i];
      const b0 = corners[(i + 1) % 4];
      samples.push({ x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 });
    }
    const heights = samples.map((p) => ctx.ground(p.x, p.y));
    if (Math.min(...heights) < 1.5) continue;
    const slope = (Math.max(...heights) - Math.min(...heights)) / Math.max(length, width);
    if (slope > 0.1) continue;
    const diag = Math.hypot(length, width);
    const overlaps = existing.some(
      (f) => Math.hypot(f.cx - cx, f.cy - cy) < 0.5 * (diag + Math.hypot(f.length, f.width)) + 6,
    );
    if (overlaps) continue;
    const score = slope * 600 + r / reach;
    if (!best || score < best.score) best = { cx, cy, angle, score };
  }
  if (!best) return undefined;

  const id = c.nextId++;
  const { cx, cy, angle } = best;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const road: Point[] = [
    { x: cx - (ux * length) / 2, y: cy - (uy * length) / 2 },
    { x: cx + (ux * length) / 2, y: cy + (uy * length) / 2 },
  ];
  // Tilknytning til nærmeste eksisterende vei
  let link: { from: Point; to: Point; d: number } | undefined;
  for (const f of existing) {
    for (let i = 1; i < f.road.length; i++) {
      for (const end of road) {
        const a = f.road[i - 1];
        const b = f.road[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((end.x - a.x) * dx + (end.y - a.y) * dy) / len2));
        const q = { x: a.x + t * dx, y: a.y + t * dy };
        const d = Math.hypot(q.x - end.x, q.y - end.y);
        if (d < 260 && (!link || d < link.d)) link = { from: end, to: q, d };
      }
    }
  }
  if (link) {
    if (link.from === road[0]) road.unshift(link.to);
    else road.push(link.to);
  }

  const plots: number[] = [];
  const vx = -uy;
  const vy = ux;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < perSide; i++) {
      const type = types[(side < 0 ? 0 : perSide) + i];
      const [w, h] = BUILDINGS[type].plot;
      const s = -length / 2 + (i + 0.5) * plotW;
      const off = side * (spec.roadWidth / 2 + h / 2);
      const pid = c.nextId++;
      c.plots.push({
        id: pid,
        field: id,
        cx: cx + s * ux + off * vx,
        cy: cy + s * uy + off * vy,
        w,
        h,
        angle,
        side,
        type,
        status: 'planlagt',
        basement: false,
        roof: ROOF_COLORS[Math.floor(random(c) * ROOF_COLORS.length)],
      });
      plots.push(pid);
    }
  }
  const index = c.fields.length;
  return {
    id,
    name: placeName(index),
    purpose,
    cx,
    cy,
    length,
    width,
    angle,
    roadWidth: spec.roadWidth,
    road,
    plots,
    status: 'foreslått',
    proposedAt: c.t,
    payment: CITY.planBase + CITY.planPerPlot * plots.length,
    late: false,
    finedDays: 0,
  };
}

// ---------------------------------------------------------------------------
// Tilknytning

export interface PlotConnection {
  water?: number;
  sewer?: number;
}

/**
 * Ledningene en tomt kan kobles til: nærmeste vannledning som henger sammen med vannverket,
 * og nærmeste avløpsledning, begge innenfor rekkevidde.
 */
export function plotConnection(
  p: Plot,
  ctx: CityContext,
  connected = connectedToSource(ctx.water),
): PlotConnection {
  let water: { node: number; d: number } | undefined;
  for (const pipe of ctx.water.pipes) {
    if (!connected.has(pipe.from) || !connected.has(pipe.to)) continue;
    const a = waterPoint(ctx.water, pipe.from);
    const b = waterPoint(ctx.water, pipe.to);
    const d = distanceToSegment(p.cx, p.cy, a.x, a.y, b.x, b.y);
    if (d <= CITY.connectionDistance && (!water || d < water.d)) {
      // Bygget kobles til nærmeste knutepunkt som ikke er selve vannverket
      const near =
        Math.hypot(a.x - p.cx, a.y - p.cy) <= Math.hypot(b.x - p.cx, b.y - p.cy)
          ? pipe.from
          : pipe.to;
      const other = near === pipe.from ? pipe.to : pipe.from;
      water = { node: near === ctx.water.source?.id ? other : near, d };
    }
  }
  let sewer: { node: number; d: number } | undefined;
  for (const pipe of ctx.sewer.pipes) {
    const a = nodeById(ctx.sewer, pipe.from);
    const b = nodeById(ctx.sewer, pipe.to);
    const d = distanceToSegment(p.cx, p.cy, a.x, a.y, b.x, b.y);
    if (d <= CITY.connectionDistance && (!sewer || d < sewer.d)) {
      // Spillvannet går til den øverste kummen av de to, slik at det renner gjennom ledningen
      const node = a.kind === 'manhole' ? a.id : b.id;
      sewer = { node, d };
    }
  }
  return { water: water?.node, sewer: sewer?.node };
}

/** Tomtene i feltet som mangler vann eller avløp. */
export function missingConnections(
  f: Field,
  c: CityState,
  ctx: CityContext,
): { water: number; sewer: number } {
  let water = 0;
  let sewer = 0;
  const connected = connectedToSource(ctx.water);
  for (const id of f.plots) {
    const p = c.plots.find((v) => v.id === id);
    if (!p) continue;
    const con = plotConnection(p, ctx, connected);
    if (con.water === undefined) water++;
    if (con.sewer === undefined) sewer++;
  }
  return { water, sewer };
}

/**
 * Kobler bebodde bygg til nettet på nytt etter at ledninger er bygget eller endret.
 * Returnerer samme by hvis ingen koblinger endret seg.
 */
export function reconnectPlots(city: CityState, ctx: CityContext): CityState {
  const connected = connectedToSource(ctx.water);
  let changed = false;
  const plots = city.plots.map((p) => {
    if (p.status !== 'bebodd') return p;
    const con = plotConnection(p, ctx, connected);
    if (con.water === p.waterNode && con.sewer === p.sewerNode) return p;
    changed = true;
    return { ...p, waterNode: con.water, sewerNode: con.sewer };
  });
  return changed ? { ...city, plots } : city;
}

// ---------------------------------------------------------------------------
// Saksbehandling

export type Decision = 'godkjenn' | 'uten-kjeller' | 'avslå';

export function decideCase(city: CityState, caseId: number, decision: Decision): CityState {
  const c = structuredClone(city);
  const k = c.cases.find((v) => v.id === caseId);
  if (!k?.open) return city;
  k.open = false;
  if (k.kind === 'plan') {
    const f = c.fields.find((v) => v.id === k.ref);
    if (!f) return city;
    if (decision === 'avslå') {
      f.status = 'avslått';
      c.plots = c.plots.filter((p) => p.field !== f.id);
      addLog(c, `Avslo reguleringsplanen for ${f.name}`, 0, CITY.trust.rejectPlan);
    } else {
      f.status = 'infrastruktur';
      f.approvedAt = c.t;
      f.infraDeadline = c.t + CITY.infraTime;
      addLog(c, `Godkjente reguleringsplanen for ${f.name}`, f.payment, CITY.trust.approvePlan);
    }
  } else {
    const p = c.plots.find((v) => v.id === k.ref);
    if (!p) return city;
    const spec = BUILDINGS[p.type];
    const field = c.fields.find((f) => f.id === p.field);
    const where = field ? ` i ${field.name}` : '';
    if (decision === 'avslå') {
      p.status = 'avslått';
      p.applyAt = c.t + between(c, CITY.reapplyDelay) * DAY;
      addLog(
        c,
        `Avslo søknad om ${spec.name.toLowerCase()}${where}`,
        0,
        CITY.trust.rejectApplication,
      );
    } else {
      p.status = 'bygges';
      p.basement = decision === 'godkjenn' && k.basement;
      p.doneAt = c.t + CITY.buildTime;
      const fee = decision === 'godkjenn' ? spec.fee : spec.fee * CITY.noBasementFeeFactor;
      const text =
        decision === 'godkjenn'
          ? `Godkjente ${spec.name.toLowerCase()}${where}${k.basement ? ' med kjeller' : ''}`
          : `Godkjente ${spec.name.toLowerCase()}${where} uten kjeller`;
      addLog(c, text, fee, CITY.trust.approveApplication);
    }
  }
  return c;
}

/** Trekker kostnader for bygging fra kassen. */
export function spend(city: CityState, amount: number, text: string): CityState {
  if (amount <= 0) return city;
  const c = structuredClone(city);
  c.spent += amount;
  addLog(c, text, -amount);
  return c;
}

// ---------------------------------------------------------------------------
// Tiden går

/** Er det noe som skal skje mellom c.t og t? Brukes for å slippe å kopiere byen hvert bilde. */
function somethingDue(c: CityState, t: number): boolean {
  if (t >= c.nextPlanAt) return true;
  for (const k of c.cases) if (k.open && t >= k.deadline + k.overdue * 7 * DAY) return true;
  for (const f of c.fields) {
    if (f.status === 'infrastruktur') return true;
    if (f.status === 'veibygging' && t >= (f.roadDoneAt ?? 0)) return true;
  }
  for (const p of c.plots) {
    if ((p.status === 'ledig' || p.status === 'avslått') && t >= (p.applyAt ?? 0)) return true;
    if (p.status === 'bygges' && t >= (p.doneAt ?? 0)) return true;
  }
  return false;
}

/**
 * Lar byen leve fram til tiden t. Maskinen foreslår planer, bygger veier,
 * sender søknader og fullfører bygg. Frister som passeres, koster tillit,
 * og forsinket infrastruktur gir dagmulkt.
 */
export function advanceCity(city: CityState, ctx: CityContext, t: number): CityState {
  if (t <= city.t) return city;
  if (!somethingDue(city, t)) {
    return { ...city, t };
  }
  const c = structuredClone(city);
  // Behandle i steg på høyst én time, så hendelser skjer i riktig rekkefølge
  while (c.t < t) {
    c.t = Math.min(t, c.t + 3600);
    stepHour(c, ctx);
  }
  return c;
}

function stepHour(c: CityState, ctx: CityContext): void {
  const now = c.t;

  // Nye reguleringsplaner
  if (now >= c.nextPlanAt) {
    const factor = 1.4 - c.trust / 100;
    if (activeFields(c).length < CITY.maxActiveFields) {
      const f = proposeField(c, ctx);
      if (f) {
        c.fields.push(f);
        c.cases.push({
          id: c.nextId++,
          kind: 'plan',
          ref: f.id,
          createdAt: now,
          deadline: now + CITY.planResponse,
          open: true,
          overdue: 0,
          basement: false,
        });
        addLog(
          c,
          `Ny reguleringsplan: ${f.name} (${PURPOSES[f.purpose].name.toLowerCase()}, ${f.plots.length} tomter)`,
        );
      }
    }
    c.nextPlanAt = now + between(c, CITY.planInterval) * factor * DAY;
  }

  // Frister for saker
  for (const k of c.cases) {
    if (!k.open || now < k.deadline + k.overdue * 7 * DAY) continue;
    const first = k.overdue === 0;
    const trust =
      k.kind === 'plan'
        ? first
          ? CITY.trust.overduePlan
          : CITY.trust.overduePlanWeekly
        : first
          ? CITY.trust.overdueApplication
          : CITY.trust.overdueApplicationWeekly;
    k.overdue++;
    addLog(c, `Frist oversittet: ${caseTitle(c, k)}`, 0, trust);
  }

  for (const f of c.fields) {
    if (f.status === 'infrastruktur') {
      const missing = missingConnections(f, c, ctx);
      if (missing.water === 0 && missing.sewer === 0) {
        f.status = 'veibygging';
        f.roadDoneAt = now + CITY.roadTime;
        addLog(c, `Vann og avløp er klart i ${f.name}. Veibyggingen starter.`);
      } else if (f.infraDeadline !== undefined && now >= f.infraDeadline) {
        if (!f.late) {
          f.late = true;
          addLog(
            c,
            `Fristen for vann og avløp i ${f.name} er passert`,
            0,
            CITY.trust.lateInfrastructure,
          );
        }
        const due = Math.floor((now - f.infraDeadline) / DAY) + 1;
        while (f.finedDays < due) {
          f.finedDays++;
          addLog(c, `Dagmulkt for ${f.name}`, -CITY.dailyFinePerPlot * f.plots.length);
        }
      }
    } else if (f.status === 'veibygging' && now >= (f.roadDoneAt ?? 0)) {
      f.status = 'utbygging';
      for (const id of f.plots) {
        const p = c.plots.find((v) => v.id === id);
        if (!p) continue;
        p.status = 'ledig';
        p.applyAt = now + between(c, CITY.applicationDelay) * DAY;
      }
      addLog(c, `Veien i ${f.name} er ferdig. Tomtene er klare for byggesøknader.`);
    } else if (f.status === 'utbygging') {
      const done = f.plots.every((id) => c.plots.find((p) => p.id === id)?.status === 'bebodd');
      if (done) {
        f.status = 'ferdig';
        addLog(c, `${f.name} er ferdig utbygd`);
      }
    }
  }

  for (const p of c.plots) {
    if (
      (p.status === 'ledig' || p.status === 'avslått') &&
      now >= (p.applyAt ?? Number.POSITIVE_INFINITY)
    ) {
      const reapply = p.status === 'avslått';
      const basement = !reapply && random(c) < BUILDINGS[p.type].basementChance;
      p.status = 'søkt';
      p.applyAt = undefined;
      c.cases.push({
        id: c.nextId++,
        kind: 'søknad',
        ref: p.id,
        createdAt: now,
        deadline: now + CITY.applicationResponse,
        open: true,
        overdue: 0,
        basement,
      });
    } else if (p.status === 'bygges' && now >= (p.doneAt ?? Number.POSITIVE_INFINITY)) {
      const con = plotConnection(p, ctx);
      p.status = 'bebodd';
      p.waterNode = con.water;
      p.sewerNode = con.sewer;
      const field = c.fields.find((f) => f.id === p.field);
      addLog(c, `${BUILDINGS[p.type].name} i ${field?.name ?? 'byen'} er tatt i bruk`);
    }
  }
}

export function caseTitle(c: CityState, k: Case): string {
  if (k.kind === 'plan') {
    const f = c.fields.find((v) => v.id === k.ref);
    return `Reguleringsplan for ${f?.name ?? '?'}`;
  }
  const p = c.plots.find((v) => v.id === k.ref);
  const f = p ? c.fields.find((v) => v.id === p.field) : undefined;
  return `Byggesøknad: ${p ? BUILDINGS[p.type].name.toLowerCase() : '?'} i ${f?.name ?? '?'}`;
}

// ---------------------------------------------------------------------------
// Bygg i beregningene

/** Vannbehov ved maksimal time per vannnode (l/s) fra bebodde bygg. */
export function waterDemand(c: CityState): Map<number, number> {
  const demand = new Map<number, number>();
  for (const p of c.plots) {
    if (p.status !== 'bebodd' || p.waterNode === undefined) continue;
    demand.set(p.waterNode, (demand.get(p.waterNode) ?? 0) + BUILDINGS[p.type].water);
  }
  return demand;
}

export interface SewerInflow {
  node: number;
  /** Spillvann (m³/s). */
  dwf: number;
  /** Takflate koblet til ledningen (m²). */
  roof: number;
}

/** Spillvann og takvann fra bebodde bygg til avløpsnettet. */
export function sewerInflows(c: CityState): SewerInflow[] {
  const byNode = new Map<number, SewerInflow>();
  for (const p of c.plots) {
    if (p.status !== 'bebodd' || p.sewerNode === undefined) continue;
    const spec = BUILDINGS[p.type];
    const cur = byNode.get(p.sewerNode) ?? { node: p.sewerNode, dwf: 0, roof: 0 };
    cur.dwf += (spec.wastewater * 0.4) / 1000;
    cur.roof += spec.roof;
    byNode.set(p.sewerNode, cur);
  }
  return [...byNode.values()];
}

/**
 * Avrenningskoeffisient per rute: 0,5 i terrenget, 0,85 på vei,
 * og 0 under tak som er koblet til avløpsnettet (takvannet går i ledningen).
 */
export function runoffRaster(
  c: CityState,
  size: number,
  cellSize: number,
  base: number,
): Float32Array {
  const r = new Float32Array(size * size).fill(base);
  const mark = (fn: (x: number, y: number) => boolean, value: number, box: Point[]) => {
    const xs = box.map((p) => p.x);
    const ys = box.map((p) => p.y);
    const i0 = Math.max(0, Math.floor(Math.min(...xs) / cellSize));
    const i1 = Math.min(size - 1, Math.ceil(Math.max(...xs) / cellSize));
    const j0 = Math.max(0, Math.floor(Math.min(...ys) / cellSize));
    const j1 = Math.min(size - 1, Math.ceil(Math.max(...ys) / cellSize));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (fn((i + 0.5) * cellSize, (j + 0.5) * cellSize)) r[j * size + i] = value;
  };
  for (const f of c.fields) {
    if (f.status !== 'utbygging' && f.status !== 'ferdig') continue;
    for (let k = 1; k < f.road.length; k++) {
      const a = f.road[k - 1];
      const b = f.road[k];
      const half = f.roadWidth / 2;
      mark((x, y) => distanceToSegment(x, y, a.x, a.y, b.x, b.y) <= half, 0.85, [
        { x: Math.min(a.x, b.x) - half, y: Math.min(a.y, b.y) - half },
        { x: Math.max(a.x, b.x) + half, y: Math.max(a.y, b.y) + half },
      ]);
    }
  }
  for (const p of c.plots) {
    if (p.status !== 'bebodd' && p.status !== 'bygges') continue;
    const b = buildingRect(p);
    const value = p.status === 'bebodd' && p.sewerNode !== undefined ? 0 : 0.9;
    mark(
      (x, y) => insideRect(x, y, b.cx, b.cy, b.w, b.h, b.angle),
      value,
      rectCorners(b.cx, b.cy, b.w, b.h, b.angle),
    );
  }
  return r;
}
