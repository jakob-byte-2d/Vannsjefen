/**
 * Tall for byen i steg 2. Spillverdier, ikke fasit. Flyttes til datafiler i steg 4.
 */

export const DAY = 86_400;

export type BuildingType = 'enebolig' | 'rekkehus' | 'blokk' | 'næring';
export type Purpose = 'bolig' | 'blokk' | 'næring';

export interface BuildingSpec {
  name: string;
  /** Personekvivalenter. */
  pe: number;
  /** Vannbehov ved maksimal time (l/s). */
  water: number;
  /** Største spillvannsmengde (l/s). */
  wastewater: number;
  /** Takflate (m²). */
  roof: number;
  /** Bygningens fotavtrykk (m): lengde langs veien × dybde. */
  footprint: [number, number];
  /** Tomtestørrelse (m): bredde langs veien × dybde. */
  plot: [number, number];
  /** Tilknytningsgebyr ved godkjent søknad (kr). */
  fee: number;
  /** Sannsynlighet for at søknaden gjelder bygg med kjeller. */
  basementChance: number;
}

export const BUILDINGS: Record<BuildingType, BuildingSpec> = {
  enebolig: {
    name: 'Enebolig',
    pe: 4,
    water: 0.3,
    wastewater: 0.3,
    roof: 140,
    footprint: [12, 9],
    plot: [24, 28],
    fee: 150_000,
    basementChance: 0.7,
  },
  rekkehus: {
    name: 'Rekkehus (4 boliger)',
    pe: 14,
    water: 0.8,
    wastewater: 0.8,
    roof: 420,
    footprint: [30, 10],
    plot: [36, 26],
    fee: 450_000,
    basementChance: 0.4,
  },
  blokk: {
    name: 'Boligblokk (24 boliger)',
    pe: 60,
    water: 2,
    wastewater: 2,
    roof: 650,
    footprint: [38, 16],
    plot: [50, 36],
    fee: 1_500_000,
    basementChance: 0.8,
  },
  næring: {
    name: 'Næringsbygg',
    pe: 40,
    water: 1.5,
    wastewater: 1.2,
    roof: 1100,
    footprint: [42, 24],
    plot: [58, 40],
    fee: 1_100_000,
    basementChance: 0.3,
  },
};

export const PURPOSES: Record<
  Purpose,
  {
    name: string;
    weight: number;
    types: BuildingType[];
    perSide: [number, number];
    roadWidth: number;
  }
> = {
  bolig: {
    name: 'Boliger',
    weight: 0.6,
    types: ['enebolig', 'enebolig', 'rekkehus'],
    perSide: [4, 6],
    roadWidth: 8,
  },
  blokk: { name: 'Boligblokker', weight: 0.25, types: ['blokk'], perSide: [2, 3], roadWidth: 10 },
  næring: { name: 'Næring', weight: 0.15, types: ['næring'], perSide: [2, 2], roadWidth: 10 },
};

export const CITY = {
  startMoney: 60_000_000,
  startTrust: 60,
  /** Første reguleringsplan kommer etter så lang tid (s). */
  firstPlanAfter: 1 * DAY,
  /** Tid mellom planer (dager), skaleres med tilliten. */
  planInterval: [8, 18] as [number, number],
  /** Høyst så mange felt under arbeid samtidig. */
  maxActiveFields: 3,
  planResponse: 14 * DAY,
  infraTime: 45 * DAY,
  roadTime: 7 * DAY,
  applicationResponse: 14 * DAY,
  applicationDelay: [1, 20] as [number, number],
  reapplyDelay: [20, 40] as [number, number],
  buildTime: 30 * DAY,
  /** Avstand fra tomta til ledningen den kobles til (m). */
  connectionDistance: 40,
  /** Penger for godkjent plan: fast beløp + per tomt (kr). */
  planBase: 800_000,
  planPerPlot: 80_000,
  /** Dagmulkt per tomt per dag når infrastrukturen er forsinket (kr). */
  dailyFinePerPlot: 10_000,
  /** Søknad uten kjeller gir denne andelen av gebyret. */
  noBasementFeeFactor: 0.8,
  trust: {
    approvePlan: 2,
    rejectPlan: -3,
    approveApplication: 0.5,
    rejectApplication: -1,
    overduePlan: -4,
    overduePlanWeekly: -2,
    overdueApplication: -1.5,
    overdueApplicationWeekly: -1,
    lateInfrastructure: -3,
  },
};

/** Fargene på hustakene i byatlaset. */
export const ROOF_COLORS = [0xc4553a, 0xd8a03d, 0xe9e3d6, 0xa8432f, 0xc76b3e];

const PREFIX = [
  'Elve',
  'Bakke',
  'Skog',
  'Lunde',
  'Berg',
  'Myr',
  'Sol',
  'Furu',
  'Bjørke',
  'Stein',
  'Linde',
  'Eike',
];
const SUFFIX = [
  'bakken',
  'lia',
  'haugen',
  'jordet',
  'løkka',
  'åsen',
  'dalen',
  'tunet',
  'enga',
  'kroken',
];

export function placeName(index: number): string {
  const p = PREFIX[(index * 7) % PREFIX.length];
  const s = SUFFIX[(index * 3 + Math.floor(index / PREFIX.length)) % SUFFIX.length];
  return p + s;
}
