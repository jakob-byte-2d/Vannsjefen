/** Standard rørdimensjoner i meter. */
const DIAMETERS = [0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.4, 1.6, 2.0, 2.4, 3.0, 3.6, 4.2, 5.0];

/** Minste standarddimensjon som tar vannmengden ved fullt rør (Manning, n = 0,013). */
function sizePipe(flow: number, slope: number): number {
  for (const d of DIAMETERS) {
    const area = (Math.PI * d * d) / 4;
    const r = d / 4;
    if ((area * r ** (2 / 3) * Math.sqrt(slope)) / 0.013 >= flow) return d;
  }
  return DIAMETERS[DIAMETERS.length - 1];
}

export interface SwmmStressOptions {
  /** Antall sidegrener som renner inn i hovedledningen. */
  branches: number;
  /** Antall ledninger per sidegren. */
  perBranch: number;
  /** Simuleringstid i timer. */
  hours: number;
}

/**
 * Lager et avløpsnett formet som en kam: sidegrener renner vestover til en
 * hovedledning som renner sørover til et utløp. Hver kum har et delfelt
 * på 0,25 ha og får et kraftig regn på én time.
 */
export function generateSwmmNetwork({ branches, perBranch, hours }: SwmmStressOptions): string {
  const spacing = 50;
  const ground = (x: number, y: number) => 50 + 0.01 * x + 0.005 * y;
  const depth = 2;
  const runoffPerNode = 0.02; // m³/s per delfelt ved toppen av regnet, grovt anslag

  const junctions: string[] = [];
  const conduits: string[] = [];
  const xsections: string[] = [];
  const subcatchments: string[] = [];
  const subareas: string[] = [];
  const infiltration: string[] = [];

  const junction = (name: string, x: number, y: number) => {
    junctions.push(`${name} ${(ground(x, y) - depth).toFixed(3)} ${depth} 0 0 0`);
  };
  const conduit = (
    name: string,
    from: string,
    to: string,
    len: number,
    slope: number,
    q: number,
  ) => {
    conduits.push(`${name} ${from} ${to} ${len} 0.013 0 0 0 0`);
    xsections.push(`${name} CIRCULAR ${sizePipe(q, slope)} 0 0 0 1`);
  };

  for (let b = 0; b < branches; b++) {
    const y = b * spacing;
    const trunk = `T${b}`;
    junction(trunk, 0, y);
    for (let j = 1; j <= perBranch; j++) {
      const name = `J${b}_${j}`;
      junction(name, j * spacing, y);
      const downstream = j === 1 ? trunk : `J${b}_${j - 1}`;
      const upstreamNodes = perBranch - j + 1;
      conduit(`C${b}_${j}`, name, downstream, spacing, 0.01, upstreamNodes * runoffPerNode);
      subcatchments.push(`S${b}_${j} RG1 ${name} 0.25 50 50 1 0`);
      subareas.push(`S${b}_${j} 0.013 0.1 1.27 5.08 0 OUTLET`);
      infiltration.push(`S${b}_${j} 76 3 4 7 0`);
    }
    const downstream = b === 0 ? 'OUT' : `T${b - 1}`;
    conduit(`TR${b}`, trunk, downstream, spacing, 0.005, (b + 1) * perBranch * runoffPerNode);
  }

  // Kraftig regn på én time med topp etter 25 minutter (mm/t, 5-minutters verdier)
  const intensities = [5, 10, 20, 40, 80, 60, 30, 20, 12, 8, 5, 3];
  const rain = intensities.map((v, i) => {
    const m = i * 5;
    return `RAIN ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} ${v}`;
  });

  return `[TITLE]
Stresstest: ${branches} grener x ${perBranch} ledninger

[OPTIONS]
FLOW_UNITS CMS
INFILTRATION HORTON
FLOW_ROUTING DYNWAVE
START_DATE 01/01/2026
START_TIME 00:00:00
REPORT_START_DATE 01/01/2026
REPORT_START_TIME 00:00:00
END_DATE 01/01/2026
END_TIME ${String(hours).padStart(2, '0')}:00:00
WET_STEP 00:01:00
DRY_STEP 00:05:00
ROUTING_STEP 5
REPORT_STEP 00:15:00
ALLOW_PONDING NO
INERTIAL_DAMPING PARTIAL
VARIABLE_STEP 0.75
NORMAL_FLOW_LIMITED BOTH
MIN_SURFAREA 1.167

[RAINGAGES]
RG1 INTENSITY 0:05 1.0 TIMESERIES RAIN

[SUBCATCHMENTS]
${subcatchments.join('\n')}

[SUBAREAS]
${subareas.join('\n')}

[INFILTRATION]
${infiltration.join('\n')}

[JUNCTIONS]
${junctions.join('\n')}

[OUTFALLS]
OUT ${(ground(0, -spacing) - depth - 0.5).toFixed(3)} FREE NO

[CONDUITS]
${conduits.join('\n')}

[XSECTIONS]
${xsections.join('\n')}

[TIMESERIES]
${rain.join('\n')}

[REPORT]
INPUT NO
CONTINUITY YES
FLOWSTATS YES
CONTROLS NO
SUBCATCHMENTS NONE
NODES NONE
LINKS NONE
`;
}

export interface EpanetStressOptions {
  /** Antall noder i hver retning. Gir omtrent 2 · nx · ny ledninger. */
  nx: number;
  ny: number;
  hours: number;
}

/** Lager et maskenett for vannforsyning med ett høydebasseng i hjørnet. */
export function generateEpanetNetwork({ nx, ny, hours }: EpanetStressOptions): string {
  const spacing = 100;
  const junctions: string[] = [];
  const pipes: string[] = [];
  const coords: string[] = [];
  const name = (x: number, y: number) => `N${x}_${y}`;
  let p = 0;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const elev = 20 + 0.02 * (x + y) * spacing * 0.1;
      junctions.push(`${name(x, y)} ${elev.toFixed(2)} 0.2 DAY`);
      coords.push(`${name(x, y)} ${x * spacing} ${y * spacing}`);
      const main = x === 0 || y === 0;
      if (x > 0)
        pipes.push(
          `P${p++} ${name(x - 1, y)} ${name(x, y)} ${spacing} ${main ? 400 : 150} 120 0 Open`,
        );
      if (y > 0)
        pipes.push(
          `P${p++} ${name(x, y - 1)} ${name(x, y)} ${spacing} ${main ? 400 : 150} 120 0 Open`,
        );
    }
  }
  pipes.push(`P${p++} R1 ${name(0, 0)} 200 600 120 0 Open`);
  // Døgnvariasjon i forbruket, time for time
  const pattern = [
    0.6, 0.5, 0.5, 0.5, 0.6, 0.8, 1.3, 1.6, 1.4, 1.2, 1.1, 1.1, 1.2, 1.1, 1.0, 1.1, 1.3, 1.5, 1.6,
    1.4, 1.2, 1.0, 0.8, 0.7,
  ];
  return `[TITLE]
Stresstest: ${nx} x ${ny} noder

[JUNCTIONS]
${junctions.join('\n')}

[RESERVOIRS]
R1 120

[PIPES]
${pipes.join('\n')}

[PATTERNS]
DAY ${pattern.map((v) => v.toFixed(2)).join(' ')}

[OPTIONS]
Units LPS
Headloss H-W

[TIMES]
Duration ${hours}:00
Hydraulic Timestep 1:00
Pattern Timestep 1:00

[REPORT]
Status No
Summary No

[COORDINATES]
${coords.join('\n')}
R1 -200 0

[END]
`;
}
