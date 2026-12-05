import { describe, expect, it } from 'vitest';
import { MAX_MANHOLE_SPACING, MIN_COVER, MIN_SLOPE } from '../src/core/sandbox/catalog';
import {
  addInlet,
  addOutfall,
  commitRun,
  emptyNetwork,
  fullFlowCapacity,
  type Ground,
  networkWarnings,
  nodeById,
  pipeSlope,
  planRun,
  relayCost,
  runProfile,
  setNodeInvert,
  upgradeCost,
  upgradePipes,
} from '../src/core/sandbox/network';
import { RAIN_PRESETS, rainDepthBetween } from '../src/core/sandbox/rain';
import { buildSwmmModel } from '../src/core/sandbox/swmmModel';
import { basin, brush, draftStats, line, makeGround } from '../src/core/sandbox/terrainEdit';
import { RainSimulation } from '../src/sim/sandbox/rainSim';
import { SwmmEngine } from '../src/sim/swmm/swmm';
import { analyseTerrain } from '../src/sim/terrain/analyse';
import { createHeightmap } from '../src/sim/terrain/heightmap';
import { loadSwmmModule } from './helpers';

/** Plan som faller 2 % mot øst (x øker). */
const plane: Ground = (x) => 50 - 0.02 * x;

describe('Ledningsnett', () => {
  it('lager kummer, overdekning og fall automatisk', () => {
    const plan = planRun(
      emptyNetwork(),
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
      ],
      0.4,
      'betong',
      plane,
    );
    // 200 m deles i strekk på høyst 80 m: 3 strekk, 4 kummer
    expect(plan.nodes).toHaveLength(4);
    for (let i = 1; i < plan.nodes.length; i++) {
      const a = plan.nodes[i - 1];
      const b = plan.nodes[i];
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(MAX_MANHOLE_SPACING + 1e-9);
      expect((a.invert - b.invert) / Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(
        MIN_SLOPE - 1e-9,
      );
    }
    for (const n of plan.nodes) expect(n.ground - n.invert - 0.4).toBeCloseTo(MIN_COVER, 6);
    expect(plan.warnings).toHaveLength(0);
    expect(plan.cost).toBeGreaterThan(0);
  });

  it('går dypere når terrenget stiger nedstrøms', () => {
    const uphill: Ground = (x) => 50 + 0.01 * x;
    const plan = planRun(
      emptyNetwork(),
      [
        { x: 0, y: 0 },
        { x: 160, y: 0 },
      ],
      0.3,
      'plast',
      uphill,
    );
    const first = plan.nodes[0];
    const last = plan.nodes[plan.nodes.length - 1];
    expect(first.invert - last.invert).toBeCloseTo(MIN_SLOPE * 160, 6);
    expect(last.ground - last.invert - 0.3).toBeGreaterThan(MIN_COVER + 1);
  });

  it('senker et utløp til ledningen som kommer inn', () => {
    let net = addOutfall(emptyNetwork(), 100, 0, plane);
    const outfall = net.nodes[0];
    const plan = planRun(
      net,
      [
        { x: 0, y: 0 },
        { x: 100, y: 0, node: outfall.id },
      ],
      0.4,
      'betong',
      plane,
    );
    expect(plan.warnings).toHaveLength(0);
    net = commitRun(net, plan);
    expect(nodeById(net, outfall.id).invert).toBeCloseTo(plan.nodes.at(-1)?.invert ?? 0, 9);
    expect(nodeById(net, outfall.id).invert).toBeLessThan(outfall.invert);
  });

  it('hever kummene oppstrøms når den nederste kummen ligger høyt', () => {
    let net = commitRun(
      emptyNetwork(),
      planRun(
        emptyNetwork(),
        [
          { x: 100, y: 0 },
          { x: 150, y: 0 },
        ],
        0.4,
        'betong',
        plane,
      ),
    );
    const target = net.runs[0].nodes[0];
    // Flytt den eksisterende kummen høyt opp
    net = setNodeInvert(net, target, plane(100, 0) - 0.5);
    const plan = planRun(
      net,
      [
        { x: 0, y: 0 },
        { x: 100, y: 0, node: target },
      ],
      0.4,
      'betong',
      plane,
    );
    const last = plan.nodes[plan.nodes.length - 1];
    expect(last.invert).toBe(plane(100, 0) - 0.5);
    // Kummene oppstrøms er hevet for å holde minste fall, og får for lite overdekning
    expect(plan.warnings.some((w) => w.text.startsWith('For liten overdekning'))).toBe(true);
    net = commitRun(net, plan);
    for (const p of net.pipes) expect(pipeSlope(net, p)).toBeGreaterThanOrEqual(MIN_SLOPE - 1e-9);
  });

  it('regner kapasitet med Manning', () => {
    // D = 0,4 m, n = 0,013, fall 1 %: Q = A · R^(2/3) · √S / n
    const a = (Math.PI * 0.4 * 0.4) / 4;
    const expected = (a * 0.1 ** (2 / 3) * 0.1) / 0.013;
    expect(fullFlowCapacity(0.4, 'betong', 0.01)).toBeCloseTo(expected, 6);
    expect(fullFlowCapacity(0.4, 'betong', 0)).toBe(0);
    // Plast er glattere enn betong
    expect(fullFlowCapacity(0.4, 'plast', 0.01)).toBeGreaterThan(expected);
  });

  it('oppgraderer, flytter bunnhøyder og priser endringene', () => {
    let net = addOutfall(emptyNetwork(), 200, 0, plane);
    net = commitRun(
      net,
      planRun(
        net,
        [
          { x: 0, y: 0 },
          { x: 200, y: 0, node: net.nodes[0].id },
        ],
        0.3,
        'betong',
        plane,
      ),
    );
    const ids = net.pipes.map((p) => p.id);
    expect(upgradeCost(net, ids, { diameter: 0.5 }, plane)).toBeGreaterThan(0);
    const bigger = upgradePipes(net, ids, { diameter: 0.5 });
    expect(bigger.pipes.every((p) => p.diameter === 0.5)).toBe(true);

    const run = net.runs[0];
    const middle = run.nodes[1];
    const moved = setNodeInvert(net, middle, nodeById(net, middle).invert - 0.5);
    expect(relayCost(net, moved, plane)).toBeGreaterThan(0);
    expect(relayCost(net, net, plane)).toBe(0);

    const profile = runProfile(net, run.id, plane);
    expect(profile.stations).toHaveLength(run.nodes.length);
    expect(profile.segments).toHaveLength(run.nodes.length - 1);
    expect(profile.terrain.at(-1)?.[0]).toBeCloseTo(200, 6);
    expect(networkWarnings(net, plane)).toHaveLength(0);
  });

  it('kobler sluk til nærmeste kum', () => {
    let net = emptyNetwork();
    net = commitRun(
      net,
      planRun(
        net,
        [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
        ],
        0.3,
        'betong',
        plane,
      ),
    );
    net = addInlet(net, 45, 10);
    expect(net.inlets[0].node).toBe(net.runs[0].nodes[1]);
    expect(() => addInlet(net, 500, 500)).toThrow();
  });
});

describe('Terrengverktøy', () => {
  const flat = () => {
    const hm = createHeightmap(40, 40, 2);
    hm.z.fill(10);
    return { size: 40, cellSize: 2, z: hm.z };
  };

  it('senker med pensel og regner volum', () => {
    const t = flat();
    const draft = new Float32Array(t.z.length);
    brush(t, draft, 40, 40, 10, -1);
    const centre = 20 * 40 + 20;
    expect(draft[centre]).toBeLessThan(-0.9);
    const s = draftStats(draft, 2);
    expect(s.cut).toBeGreaterThan(0);
    expect(s.fill).toBe(0);
    expect(s.cost).toBeGreaterThan(0);
  });

  it('lager en forsenkning som blir et lavbrekk', () => {
    const t = flat();
    // Litt helning så vannet har et sted å renne
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) t.z[j * 40 + i] = 10 + 0.01 * i;
    const draft = new Float32Array(t.z.length);
    basin(t, draft, 20, 20, 50, 50, 1.5);
    const z = new Float32Array(t.z.length);
    for (let i = 0; i < z.length; i++) z[i] = t.z[i] + draft[i];
    const a = analyseTerrain({ width: 40, height: 40, cellSize: 2, z });
    expect(a.depressions.length).toBe(1);
    expect(a.depressions[0].capacity).toBeGreaterThan(100);
  });

  it('graver en grøft langs en linje', () => {
    const t = flat();
    const draft = new Float32Array(t.z.length);
    line(
      t,
      draft,
      [
        { x: 10, y: 40 },
        { x: 70, y: 40 },
      ],
      { kind: 'grøft', width: 2, depth: 0.8, sideSlope: 2 },
    );
    const ground = makeGround({ ...t, z: t.z.map((v, i) => v + draft[i]) });
    expect(ground(40, 40)).toBeCloseTo(9.2, 1);
    expect(ground(40, 70)).toBeCloseTo(10, 3);
  });
});

describe('Regn', () => {
  it('gir riktig total regnmengde', () => {
    const p = RAIN_PRESETS[1];
    expect(rainDepthBetween(p, 0, p.duration)).toBeCloseTo(p.depth, 1);
  });

  it('lager en SWMM-modell som kan kjøres', async () => {
    let net = addOutfall(emptyNetwork(), 300, 0, plane);
    net = commitRun(
      net,
      planRun(
        net,
        [
          { x: 0, y: 0 },
          { x: 300, y: 0, node: net.nodes[0].id },
        ],
        0.3,
        'betong',
        plane,
      ),
    );
    const model = buildSwmmModel(net, plane, 1);
    const swmm = await SwmmEngine.create(await loadSwmmModule());
    const { code, report } = swmm.run(model.inp);
    expect(code).toBe(0);
    expect(report).toContain('Flow Routing Continuity');
  });

  it('holder regnskapet med vann på terrenget', async () => {
    // Skrånende terreng med en forsenkning, en ledning og sluk
    const N = 128;
    const cs = 4;
    const hm = createHeightmap(N, N, cs);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hm.z[j * N + i] = 30 - 0.03 * i * cs;
    const t = { size: N, cellSize: cs, z: hm.z };
    const draft = new Float32Array(N * N);
    basin(t, draft, 200, 200, 260, 260, 1);
    for (let i = 0; i < hm.z.length; i++) hm.z[i] += draft[i];
    const ground = makeGround(t);
    const a = analyseTerrain(hm);

    let net = addOutfall(emptyNetwork(), 480, 300, ground);
    net = commitRun(
      net,
      planRun(
        net,
        [
          { x: 100, y: 300 },
          { x: 480, y: 300, node: net.nodes[0].id },
        ],
        0.3,
        'betong',
        ground,
      ),
    );
    // Sluk der dreneringslinjene krysser ledningen
    for (const x of [120, 200, 280, 360]) net = addInlet(net, x, 300);

    const sim = await RainSimulation.create(
      a,
      net,
      ground,
      RAIN_PRESETS[2],
      await loadSwmmModule(),
    );
    let snap = sim.advance(1800);
    expect(snap.running).toBe(true);
    expect(snap.totals.captured).toBeGreaterThan(0);
    snap = sim.advance(4 * 3600);
    expect(snap.running).toBe(false);
    sim.close();

    const s = snap.totals;
    // Inn på terrenget = lagret + ut av kartet + fanget av sluk
    const into = s.runoff + s.overflow;
    const out = s.stored + s.offMap + s.captured;
    expect(Math.abs(into - out) / into).toBeLessThan(1e-6);
    // Det sluket fanget, kom ut av utløpet eller rant over (SWMMs eget regnskap er ikke perfekt)
    expect(s.outfall + s.overflow).toBeGreaterThan(0.9 * s.captured);
  });

  it('sender takvann og spillvann fra bygg inn i ledningsnettet', async () => {
    const N = 64;
    const cs = 4;
    const hm = createHeightmap(N, N, cs);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hm.z[j * N + i] = 30 - 0.03 * i * cs;
    const ground = makeGround({ size: N, cellSize: cs, z: hm.z });
    const a = analyseTerrain(hm);
    let net = addOutfall(emptyNetwork(), 240, 120, ground);
    net = commitRun(
      net,
      planRun(
        net,
        [
          { x: 20, y: 120 },
          { x: 240, y: 120, node: net.nodes[0].id },
        ],
        0.3,
        'plast',
        ground,
      ),
    );
    const top = net.pipes[0].from;
    const preset = RAIN_PRESETS[1];
    const sim = await RainSimulation.create(a, net, ground, preset, await loadSwmmModule(), {
      runoff: new Float32Array(N * N),
      inflows: [{ node: top, dwf: 0.002, roof: 1000 }],
    });
    const snap = sim.advance((preset.duration + 3) * 3600);
    sim.close();
    const s = snap.totals;
    // Ingen avrenning fra terrenget når koeffisienten er 0
    expect(s.runoff).toBe(0);
    const roof = (1000 * rainDepthBetween(preset, 0, preset.duration)) / 1000;
    const dwf = 0.002 * (preset.duration + 2) * 3600;
    expect(s.buildings).toBeCloseTo(roof + dwf, 0);
    expect(s.outfall).toBeGreaterThan(0.9 * s.buildings);
  });
});
