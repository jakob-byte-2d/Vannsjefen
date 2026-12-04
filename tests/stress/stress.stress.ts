import { describe, expect, it } from 'vitest';
import { runEpanetStress, runSwmmStress, type StressResult } from '../../src/sim/stress/run';
import { loadSwmmModule } from '../helpers';

function show(r: StressResult): void {
  console.log(
    `${r.engine}: ${r.links} ledninger, ${r.nodes} noder, ${r.simulatedHours} t simulert på ${(r.millis / 1000).toFixed(2)} s ` +
      `(${r.speedup.toFixed(0)} × sanntid, ${r.steps} steg). ${r.note}`,
  );
}

describe('Stresstest', () => {
  it.each([
    [10, 99],
    [50, 99],
  ])('SWMM med %i grener à %i ledninger', async (branches, perBranch) => {
    const r = await runSwmmStress(await loadSwmmModule(), branches, perBranch, 3);
    show(r);
    expect(r.links).toBe(branches * (perBranch + 1));
  });

  it.each([
    [23, 23],
    [50, 51],
  ])('EPANET med %i × %i noder', async (nx, ny) => {
    const r = await runEpanetStress(nx, ny, 24);
    show(r);
    expect(r.steps).toBeGreaterThan(20);
  });
});
