import { CountType, InitHydOption, NodeProperty, Project, Workspace } from 'epanet-js';

export interface EpsResult {
  nodes: string[];
  /** Tid for hvert hydraulisk tidssteg, i sekunder. */
  times: number[];
  /** Trykk per tidssteg og node, i modellens trykkenhet. */
  pressure: number[][];
  millis: number;
}

let workspace: Promise<Workspace> | undefined;

async function getWorkspace(): Promise<Workspace> {
  workspace ??= (async () => {
    const ws = new Workspace();
    await ws.loadModule();
    return ws;
  })();
  return workspace;
}

/** Kjører en tidsserieberegning (EPS) med EPANET og samler trykk i alle noder. */
export async function runEps(inp: string, name = 'model'): Promise<EpsResult> {
  const ws = await getWorkspace();
  const project = new Project(ws);
  const t0 = performance.now();
  ws.writeFile(`${name}.inp`, inp);
  project.open(`${name}.inp`, `${name}.rpt`, '');

  const count = project.getCount(CountType.NodeCount);
  const nodes: string[] = [];
  for (let i = 1; i <= count; i++) nodes.push(project.getNodeId(i));

  const times: number[] = [];
  const pressure: number[][] = [];
  project.openH();
  project.initH(InitHydOption.NoSave);
  let step = 0;
  do {
    const t = project.runH();
    const row: number[] = [];
    for (let i = 1; i <= count; i++) row.push(project.getNodeValue(i, NodeProperty.Pressure));
    times.push(t);
    pressure.push(row);
    step = project.nextH();
  } while (step > 0);
  project.closeH();
  project.close();
  return { nodes, times, pressure, millis: performance.now() - t0 };
}
