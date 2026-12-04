import { describe, expect, it } from 'vitest';
import { SwmmObject } from '../src/sim/swmm/constants';
import { runInflowExchange } from '../src/sim/swmm/exchange';
import { parseFlowContinuity, SwmmEngine } from '../src/sim/swmm/swmm';
import { loadSwmmModule, readData, withoutTimestamps } from './helpers';

describe('SWMM i WebAssembly', () => {
  it('gir samme rapport som vanlig EPA SWMM for Example 1', async () => {
    const swmm = await SwmmEngine.create(await loadSwmmModule());
    expect(swmm.version).toBe(52004);

    const { code, report } = swmm.run(readData('swmm-example1.inp'));
    expect(code).toBe(0);
    expect(withoutTimestamps(report)).toBe(withoutTimestamps(readData('swmm-example1.native.rpt')));
  });

  it('kan kjøres steg for steg', async () => {
    const swmm = await SwmmEngine.create(await loadSwmmModule());
    swmm.open(readData('swmm-example1.inp'));
    expect(swmm.count(SwmmObject.Node)).toBe(14);
    expect(swmm.count(SwmmObject.Link)).toBe(13);
    swmm.start();
    let steps = 0;
    let elapsed = 0;
    do {
      elapsed = swmm.step();
      steps++;
    } while (elapsed > 0);
    swmm.end();
    const continuity = parseFlowContinuity(swmm.report());
    swmm.close();
    expect(steps).toBeGreaterThan(100);
    expect(continuity['Wet Weather Inflow']).toBeCloseTo(0.675, 3);
  });

  it('tar imot tilløp underveis i beregningen', async () => {
    const swmm = await SwmmEngine.create(await loadSwmmModule());
    // 2 m³/s inn i kum 9 mellom time 1 og 2 gir 7 200 m³
    const r = runInflowExchange(swmm, readData('swmm-example1.inp'), {
      node: '9',
      flow: 2,
      fromHour: 1,
      toHour: 2,
    });
    expect(Math.abs(r.injectedVolume - 7200)).toBeLessThan(0.01 * 7200);
    // Rapporten oppgir ekstern tilrenning i 10^6 liter (= 1000 m³). SWMM regner
    // middelverdien over hvert tidssteg, så den avviker litt ved start og stopp.
    const registered = r.continuity['External Inflow'] * 1000;
    expect(Math.abs(registered - r.injectedVolume)).toBeLessThan(0.01 * r.injectedVolume);
    expect(r.continuity['Flooding Loss']).toBe(0);
  });

  it('gir overløp når kummen blir overbelastet', async () => {
    const swmm = await SwmmEngine.create(await loadSwmmModule());
    const r = runInflowExchange(swmm, readData('swmm-example1.inp'), {
      node: '9',
      flow: 20,
      fromHour: 1,
      toHour: 2,
    });
    expect(r.maxOverflow).toBeGreaterThan(10);
    expect(r.continuity['Flooding Loss']).toBeGreaterThan(50);
    // Største overløp vi leser underveis skal stemme med rapportens Node Flooding Summary
    expect(r.report).toContain(r.maxOverflow.toFixed(3));
  });
});
