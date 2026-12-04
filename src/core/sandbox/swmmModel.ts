import { MATERIALS } from './catalog';
import { type Ground, type Network, nodeById, pipeLength } from './network';

export interface SwmmModel {
  inp: string;
  /** Noder i samme rekkefølge som SWMM nummererer dem. */
  nodeIds: number[];
  /** Ledninger i samme rekkefølge som SWMM nummererer dem. */
  pipeIds: number[];
}

const nodeName = (id: number) => `N${id}`;
const pipeName = (id: number) => `L${id}`;

/**
 * Lager en SWMM-modell av ledningsnettet. Tilløp kommer fra sluk og settes
 * underveis via API-et, så modellen har ingen delfelt. Overløp fra kummer
 * forsvinner fra SWMM og legges på terrenget av spillet.
 */
export function buildSwmmModel(net: Network, ground: Ground, hours: number): SwmmModel {
  const connected = new Set<number>();
  for (const p of net.pipes) {
    connected.add(p.from);
    connected.add(p.to);
  }
  const nodes = net.nodes.filter((n) => connected.has(n.id));
  const junctions = nodes.filter((n) => n.kind === 'manhole');
  const outfalls = nodes.filter((n) => n.kind === 'outfall');
  const end = `${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.round((hours % 1) * 60)).padStart(2, '0')}:00`;

  const lines = [
    '[TITLE]',
    'Vannsjefen sandkasse',
    '',
    '[OPTIONS]',
    'FLOW_UNITS CMS',
    'FLOW_ROUTING DYNWAVE',
    'START_DATE 06/01/2026',
    'START_TIME 00:00:00',
    'REPORT_START_DATE 06/01/2026',
    'REPORT_START_TIME 00:00:00',
    'END_DATE 06/01/2026',
    `END_TIME ${end}`,
    'ROUTING_STEP 1',
    'VARIABLE_STEP 0.75',
    'REPORT_STEP 00:05:00',
    'ALLOW_PONDING NO',
    'INERTIAL_DAMPING PARTIAL',
    'NORMAL_FLOW_LIMITED BOTH',
    'MIN_SURFAREA 1.167',
    '',
    '[JUNCTIONS]',
    ';;Navn Bunn Dybde Startdybde Overtrykksdybde Damareal',
    ...junctions.map((n) => {
      const depth = Math.max(0.1, ground(n.x, n.y) - n.invert);
      return `${nodeName(n.id)} ${n.invert.toFixed(3)} ${depth.toFixed(3)} 0 0 0`;
    }),
    '',
    '[OUTFALLS]',
    ...outfalls.map((n) => `${nodeName(n.id)} ${n.invert.toFixed(3)} FREE NO`),
    '',
    '[CONDUITS]',
    ...net.pipes.map(
      (p) =>
        `${pipeName(p.id)} ${nodeName(p.from)} ${nodeName(p.to)} ${pipeLength(net, p).toFixed(2)} ${MATERIALS[p.material].manningN} 0 0 0 0`,
    ),
    '',
    '[XSECTIONS]',
    ...net.pipes.map((p) => `${pipeName(p.id)} CIRCULAR ${p.diameter} 0 0 0 1`),
    '',
    '[REPORT]',
    'INPUT NO',
    'CONTINUITY YES',
    'FLOWSTATS YES',
    'CONTROLS NO',
    'SUBCATCHMENTS NONE',
    'NODES NONE',
    'LINKS NONE',
    '',
  ];
  // SWMM nummererer i den rekkefølgen objektene står: først knutepunkt, så utløp
  const nodeIds = [...junctions, ...outfalls].map((n) => n.id);
  const pipeIds = net.pipes.map((p) => p.id);
  // Kontroll: alle ledninger må ha noder i modellen
  for (const p of net.pipes) {
    nodeById(net, p.from);
    nodeById(net, p.to);
  }
  return { inp: lines.join('\n'), nodeIds, pipeIds };
}
