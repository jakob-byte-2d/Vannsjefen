import { describe, expect, it } from 'vitest';
import { runEps } from '../src/sim/epanet/epanet';
import { readData } from './helpers';

interface NativeReference {
  nodes: string[];
  times: number[];
  pressure: number[][];
}

describe('EPANET via epanet-js', () => {
  it('gir samme trykk som vanlig EPANET for Net1', async () => {
    const reference: NativeReference = JSON.parse(readData('epanet-net1.native.json'));
    const result = await runEps(readData('epanet-net1.inp'), 'net1');

    expect(result.nodes).toEqual(reference.nodes);
    expect(result.times).toEqual(reference.times);
    for (let t = 0; t < reference.times.length; t++) {
      for (let n = 0; n < reference.nodes.length; n++) {
        expect(result.pressure[t][n]).toBeCloseTo(reference.pressure[t][n], 3);
      }
    }
  });
});
