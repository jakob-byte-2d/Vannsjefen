import { describe, expect, it } from 'vitest';
import { BUILDINGS, CITY, DAY } from '../src/core/city/catalog';
import {
  advanceCity,
  type CityContext,
  type CityState,
  caseTitle,
  decideCase,
  type Field,
  insideRect,
  missingConnections,
  newCity,
  proposeField,
  reconnectPlots,
  runoffRaster,
  sewerInflows,
  waterDemand,
} from '../src/core/city/city';
import {
  addOutfall,
  commitRun,
  emptyNetwork,
  type Ground,
  type Network,
  planRun,
} from '../src/core/sandbox/network';
import {
  addSource,
  buildEpanetModel,
  commitWaterRun,
  emptyWaterNetwork,
  planWaterRun,
  splitWaterPipe,
  type WaterNetwork,
} from '../src/core/water/network';
import { runEps } from '../src/sim/epanet/epanet';

/** Svakt hellende terreng, 20–30 moh. */
const ground: Ground = (x, y) => 30 - 0.005 * x - 0.005 * y;

function context(
  sewer: Network = emptyNetwork(),
  water: WaterNetwork = emptyWaterNetwork(),
): CityContext {
  return { ground, extent: 1024, sewer, water };
}

function withPlan(seed = 3): { city: CityState; field: Field } {
  const city = advanceCity(
    newCity(seed, { x: 512, y: 512 }),
    context(),
    CITY.firstPlanAfter + 3600,
  );
  const field = city.fields[0];
  expect(field).toBeDefined();
  return { city, field };
}

/** Legger vann- og avløpsledning langs veien i feltet. */
function serve(field: Field): { sewer: Network; water: WaterNetwork } {
  const [a, b] = [field.road[field.road.length - 2], field.road[field.road.length - 1]];
  const low = ground(a.x, a.y) < ground(b.x, b.y) ? a : b;
  const high = low === a ? b : a;
  let sewer = addOutfall(emptyNetwork(), low.x, low.y, ground);
  const outfall = sewer.nodes[0].id;
  sewer = commitRun(sewer, planRun(sewer, [high, { ...low, node: outfall }], 0.3, 'plast', ground));
  let water = addSource(emptyWaterNetwork(), high.x + 30, high.y + 30, ground);
  const src = water.source?.id as number;
  water = commitWaterRun(
    water,
    planWaterRun(water, [{ x: 0, y: 0, node: src }, high, low], 0.16),
    ground,
  );
  return { sewer, water };
}

describe('Reguleringsplaner', () => {
  it('foreslår et felt på slakt terreng med tomter langs veien', () => {
    const { city, field } = withPlan();
    expect(field.status).toBe('foreslått');
    expect(field.plots.length).toBeGreaterThanOrEqual(4);
    expect(city.cases).toHaveLength(1);
    expect(city.cases[0].kind).toBe('plan');
    expect(caseTitle(city, city.cases[0])).toContain(field.name);
    for (const id of field.plots) {
      const p = city.plots.find((v) => v.id === id);
      expect(p).toBeDefined();
      // Tomtene ligger inne i feltet
      expect(
        insideRect(
          p?.cx ?? 0,
          p?.cy ?? 0,
          field.cx,
          field.cy,
          field.length + 1,
          field.width + 1,
          field.angle,
        ),
      ).toBe(true);
    }
  });

  it('lager felt som ikke overlapper', () => {
    const c = newCity(11, { x: 512, y: 512 });
    const ctx = context();
    for (let i = 0; i < 6; i++) {
      const f = proposeField(c, ctx);
      if (f) c.fields.push(f);
    }
    expect(c.fields.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < c.fields.length; i++) {
      for (let j = i + 1; j < c.fields.length; j++) {
        const a = c.fields[i];
        const b = c.fields[j];
        const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
        expect(d).toBeGreaterThan(Math.max(a.width, b.width) / 2);
      }
    }
  });

  it('gir penger og frist for infrastruktur når planen godkjennes', () => {
    const { city, field } = withPlan();
    const after = decideCase(city, city.cases[0].id, 'godkjenn');
    const f = after.fields[0];
    expect(f.status).toBe('infrastruktur');
    expect(f.infraDeadline).toBe(city.t + CITY.infraTime);
    expect(after.money - city.money).toBe(field.payment);
    expect(after.trust).toBe(city.trust + CITY.trust.approvePlan);
    // Saken er lukket og kan ikke behandles på nytt
    expect(decideCase(after, city.cases[0].id, 'avslå')).toBe(after);
  });

  it('fjerner tomtene når planen avslås', () => {
    const { city } = withPlan();
    const after = decideCase(city, city.cases[0].id, 'avslå');
    expect(after.fields[0].status).toBe('avslått');
    expect(after.plots).toHaveLength(0);
    expect(after.money).toBe(city.money);
    expect(after.trust).toBe(city.trust + CITY.trust.rejectPlan);
  });

  it('trekker tillit når fristen oversittes, og blir aldri godkjent automatisk', () => {
    const { city } = withPlan();
    const deadline = city.cases[0].deadline;
    const ctx = context();
    const atDeadline = advanceCity(city, ctx, deadline + 3600);
    expect(atDeadline.trust).toBeCloseTo(city.trust + CITY.trust.overduePlan);
    expect(atDeadline.cases[0].open).toBe(true);
    const weekLater = advanceCity(atDeadline, ctx, deadline + 7 * DAY + 3600);
    expect(weekLater.trust).toBeCloseTo(atDeadline.trust + CITY.trust.overduePlanWeekly);
    expect(weekLater.fields[0].status).toBe('foreslått');
  });
});

describe('Utbygging', () => {
  it('gir dagmulkt når vann og avløp ikke er klart innen fristen', () => {
    const { city } = withPlan();
    const approved = decideCase(city, city.cases[0].id, 'godkjenn');
    const f = approved.fields[0];
    const deadline = f.infraDeadline as number;
    const ctx = context();
    const late = advanceCity(approved, ctx, deadline + 2.5 * DAY);
    expect(late.fields[0].late).toBe(true);
    expect(late.fields[0].finedDays).toBe(3);
    const fines = 3 * CITY.dailyFinePerPlot * f.plots.length;
    expect(approved.money - late.money).toBeCloseTo(fines);
    expect(late.trust).toBeLessThanOrEqual(approved.trust + CITY.trust.lateInfrastructure);
  });

  it('bygger vei, får søknader og tar husene i bruk når ledningene ligger der', () => {
    const { city, field } = withPlan();
    let c = decideCase(city, city.cases[0].id, 'godkjenn');
    const { sewer, water } = serve(field);
    const ctx = context(sewer, water);
    expect(missingConnections(c.fields[0], c, context())).toEqual({
      water: field.plots.length,
      sewer: field.plots.length,
    });
    expect(missingConnections(c.fields[0], c, ctx)).toEqual({ water: 0, sewer: 0 });

    c = advanceCity(c, ctx, c.t + 2 * 3600);
    expect(c.fields[0].status).toBe('veibygging');
    c = advanceCity(c, ctx, c.t + CITY.roadTime + 3600);
    expect(c.fields[0].status).toBe('utbygging');

    // Alle tomtene søker innen fristen for søknader
    c = advanceCity(c, ctx, c.t + CITY.applicationDelay[1] * DAY + 3600);
    const applications = c.cases.filter((k) => k.kind === 'søknad' && k.open);
    expect(applications).toHaveLength(field.plots.length);

    const before = c.money;
    let expected = 0;
    for (const [i, k] of applications.entries()) {
      const plot = c.plots.find((p) => p.id === k.ref);
      const fee = BUILDINGS[plot?.type ?? 'enebolig'].fee;
      const decision = i === 0 ? 'avslå' : i === 1 ? 'uten-kjeller' : 'godkjenn';
      expected +=
        decision === 'avslå'
          ? 0
          : decision === 'uten-kjeller'
            ? fee * CITY.noBasementFeeFactor
            : fee;
      c = decideCase(c, k.id, decision);
    }
    expect(c.money - before).toBeCloseTo(expected);

    c = advanceCity(c, ctx, c.t + CITY.buildTime + 3600);
    const lived = c.plots.filter((p) => p.status === 'bebodd');
    expect(lived).toHaveLength(field.plots.length - 1);
    for (const p of lived) {
      expect(p.waterNode).toBeDefined();
      expect(p.sewerNode).toBeDefined();
    }
    expect(c.plots.find((p) => p.id === applications[1].ref)?.basement).toBe(false);

    // Byggene belaster nettet
    const demand = waterDemand(c);
    const total = [...demand.values()].reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(lived.reduce((s, p) => s + BUILDINGS[p.type].water, 0));
    const inflows = sewerInflows(c);
    expect(inflows.reduce((s, v) => s + v.roof, 0)).toBe(
      lived.reduce((s, p) => s + BUILDINGS[p.type].roof, 0),
    );

    // Uten ledninger mister byggene tilknytningen, med ledningene får de den igjen
    const cut = reconnectPlots(c, context());
    expect(
      cut.plots.filter((p) => p.status === 'bebodd' && p.waterNode !== undefined),
    ).toHaveLength(0);
    expect(reconnectPlots(cut, ctx).plots.filter((p) => p.sewerNode !== undefined)).toHaveLength(
      lived.length,
    );
    expect(reconnectPlots(c, ctx)).toBe(c);

    // Veien og takene endrer avrenningen
    const raster = runoffRaster(c, 512, 2, 0.5);
    const values = new Set(raster);
    expect(values.has(Math.fround(0.85))).toBe(true);
    expect(values.has(0)).toBe(true);
  });
});

describe('Vannforsyning med EPANET', () => {
  it('regner trykk i hver node gjennom døgnet', async () => {
    let water = addSource(emptyWaterNetwork(), 100, 100, ground);
    const src = water.source?.id as number;
    water = commitWaterRun(
      water,
      planWaterRun(
        water,
        [
          { x: 0, y: 0, node: src },
          { x: 500, y: 100 },
        ],
        0.11,
      ),
      ground,
    );
    // 400 m med knutepunkt hver 100 m
    expect(water.nodes.length).toBe(4);
    const last = water.nodes[water.nodes.length - 1];
    const model = buildEpanetModel(water, new Map([[last.id, 3]]));
    expect(model).toBeDefined();
    const result = await runEps(model?.inp ?? '', 'vann');
    expect(result.times).toHaveLength(24);
    const i = result.nodes.indexOf(`J${last.id}`);
    const head = water.source?.head ?? 0;
    const static_ = head - last.elevation;
    const pressures = result.pressure.map((row) => row[i]);
    // Trykket er lavere enn statisk trykk og lavest ved høyest forbruk
    for (const p of pressures) expect(p).toBeLessThan(static_ + 1e-6);
    expect(Math.min(...pressures)).toBe(pressures[7]);
    expect(static_ - Math.min(...pressures)).toBeGreaterThan(0.5);
  });

  it('deler en ledning slik at nye ledninger kan kobles til midt på', () => {
    let water = addSource(emptyWaterNetwork(), 0, 0, ground);
    const src = water.source?.id as number;
    water = commitWaterRun(
      water,
      planWaterRun(
        water,
        [
          { x: 0, y: 0, node: src },
          { x: 80, y: 0 },
        ],
        0.16,
      ),
      ground,
    );
    const { water: split, node } = splitWaterPipe(water, water.pipes[0].id, 30, 5, ground);
    expect(split.pipes).toHaveLength(2);
    const n = split.nodes.find((v) => v.id === node);
    expect(n?.x).toBeCloseTo(30);
    expect(n?.y).toBeCloseTo(0);
    const model = buildEpanetModel(split, new Map([[node, 1]]));
    expect(model?.nodeIds).toContain(node);
  });

  it('lar være å lage modell uten vannverk eller ledninger', () => {
    expect(buildEpanetModel(emptyWaterNetwork(), new Map())).toBeUndefined();
    expect(
      buildEpanetModel(addSource(emptyWaterNetwork(), 0, 0, ground), new Map()),
    ).toBeUndefined();
  });
});
