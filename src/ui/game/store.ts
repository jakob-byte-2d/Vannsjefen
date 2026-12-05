import { create } from 'zustand';
import { type CityContext, type CityState, newCity } from '../../core/city/city';
import type { MaterialId } from '../../core/sandbox/catalog';
import { emptyNetwork, type Network, type RunPoint } from '../../core/sandbox/network';
import { type DraftStats, makeGround } from '../../core/sandbox/terrainEdit';
import { emptyWaterNetwork, type WaterNetwork } from '../../core/water/network';
import type { RainSnapshot } from '../../sim/sandbox/rainSim';
import type { AnalysisPayload, WaterResult } from '../../sim/sandbox.worker';

export const CITY_NAME = 'Elvevik';
export const ORGANISATION = `Vann- og avløpsetaten i ${CITY_NAME}`;

export type Tool =
  | 'velg'
  | 'vannledning'
  | 'ledning'
  | 'sluk'
  | 'utløp'
  | 'senk'
  | 'hev'
  | 'planer'
  | 'grøft'
  | 'voll'
  | 'forsenkning';

export const NETWORK_TOOLS: Tool[] = ['velg', 'vannledning', 'ledning', 'sluk', 'utløp'];
export const TERRAIN_TOOLS: Tool[] = ['senk', 'hev', 'planer', 'grøft', 'voll', 'forsenkning'];

export const TOOL_NAMES: Record<Tool, string> = {
  velg: 'Velg',
  vannledning: 'Vannledning',
  ledning: 'Avløpsledning',
  sluk: 'Sluk',
  utløp: 'Utløp',
  senk: 'Senk',
  hev: 'Hev',
  planer: 'Planer',
  grøft: 'Grøft / flomvei',
  voll: 'Voll / terskel',
  forsenkning: 'Forsenkning',
};

/** Spillsekunder per sekund når byen lever (uten regn). 1× er én time i sekundet. */
export const CITY_SPEEDS: Record<number, number> = {
  0: 0,
  1: 3600,
  2: 3 * 3600,
  4: 12 * 3600,
  8: 86_400,
};
/** Spillsekunder per sekund under regn, så flomforløpet kan følges. */
export const RAIN_SPEEDS: Record<number, number> = { 0: 0, 1: 60, 2: 120, 4: 240, 8: 600 };

/** Spillet starter 1. juni kl. 08.00. */
export const START_TIME = new Date(2026, 5, 1, 8, 0, 0).getTime();
/** Klokkeslett ved start (timer etter midnatt). */
export const START_HOUR = 8;

export interface TerrainState {
  size: number;
  cellSize: number;
  base: Float32Array;
  edits: Float32Array;
  /** Gjeldende terreng: base + endringer. */
  z: Float32Array;
  analysis: AnalysisPayload;
  version: number;
}

export interface DraftState {
  delta: Float32Array;
  stats: DraftStats;
  preview?: AnalysisPayload;
  version: number;
}

export interface Options {
  diameter: number;
  material: MaterialId;
  waterDiameter: number;
  brushRadius: number;
  brushAmount: number;
  lineWidth: number;
  lineDepth: number;
  basinDepth: number;
  inletCapacity: number;
  rainPreset: string;
}

export interface Layers {
  plans: boolean;
  depressions: boolean;
  drainage: boolean;
  water: boolean;
  capacity: boolean;
  pressure: boolean;
}

export type SideTab = 'saker' | 'felt' | 'logg';

export interface WaterState extends WaterResult {
  /** Node-id for hver kolonne i trykktabellen. */
  ids: number[];
  key: string;
}

export interface GameState {
  terrain?: TerrainState;
  draft?: DraftState;
  /** Avløpsnettet. */
  net: Network;
  water: WaterNetwork;
  /** Siste EPANET-beregning av vannforsyningen. */
  waterResult?: WaterState;
  city: CityState;
  tool: Tool;
  options: Options;
  /** Punkter i ledningen som tegnes nå. */
  drawing: RunPoint[];
  /** Punkter i grøfta eller vollen som tegnes nå. */
  terrainLine: { x: number; y: number }[];
  /** Rektangel for forsenkning som tegnes nå. */
  rect?: { x0: number; y0: number; x1: number; y1: number };
  selectedRun?: number;
  selectedPipe?: number;
  selectedField?: number;
  /** Nettet slik det var da profilet ble åpnet, for å regne pris på endringer. */
  profileBaseline?: Network;
  layers: Layers;
  tab: SideTab;
  /** Spillsekunder siden start. */
  clock: number;
  speed: number;
  rain?: { presetId: string; startClock: number; snapshot: RainSnapshot };
  message?: string;
  cursor?: { x: number; y: number; ground: number };
  /** Kartet flytter seg hit når n endres. */
  focus?: { x: number; y: number; n: number };
}

export const useGame = create<GameState>(() => ({
  net: emptyNetwork(),
  water: emptyWaterNetwork(),
  city: newCity(7, { x: 512, y: 512 }),
  tool: 'velg',
  options: {
    diameter: 0.315,
    material: 'betong',
    waterDiameter: 0.16,
    brushRadius: 12,
    brushAmount: 0.15,
    lineWidth: 2,
    lineDepth: 0.8,
    basinDepth: 1.5,
    inletCapacity: 0.1,
    rainPreset: 'skybrudd',
  },
  drawing: [],
  terrainLine: [],
  layers: {
    plans: true,
    depressions: false,
    drainage: true,
    water: true,
    capacity: true,
    pressure: true,
  },
  tab: 'saker',
  clock: 0,
  speed: 1,
}));

export const setState = useGame.setState;
export const getState = useGame.getState;

/** Terrenget slik det vises nå: med utkast hvis det finnes. */
export function displayedZ(s: GameState): Float32Array | undefined {
  if (!s.terrain) return undefined;
  if (!s.draft) return s.terrain.z;
  const z = new Float32Array(s.terrain.z.length);
  for (let i = 0; i < z.length; i++) z[i] = s.terrain.z[i] + s.draft.delta[i];
  return z;
}

let groundCache: { version: number; fn: ReturnType<typeof makeGround> } | undefined;

/** Terrenghøyde i gjeldende terreng (uten utkast). */
export function currentGround(): ReturnType<typeof makeGround> {
  const t = getState().terrain;
  if (!t) return () => 0;
  if (!groundCache || groundCache.version !== t.version) {
    groundCache = {
      version: t.version,
      fn: makeGround({ size: t.size, cellSize: t.cellSize, z: t.z }),
    };
  }
  return groundCache.fn;
}

/** Det byen trenger å vite om terrenget og ledningene. */
export function cityContext(s: GameState = getState()): CityContext {
  const t = s.terrain;
  return {
    ground: currentGround(),
    extent: t ? t.size * t.cellSize : 1024,
    sewer: s.net,
    water: s.water,
  };
}

/** Timen i døgnet (0–23) for en spilltid. */
export function hourOfDay(clock: number): number {
  return Math.floor((START_HOUR + clock / 3600) % 24);
}

/** Trykk (m) i en vannnode ved en spilltid, eller undefined hvis noden ikke er med i beregningen. */
export function pressureAt(
  r: WaterState | undefined,
  clock: number,
  node: number | undefined,
): number | undefined {
  if (!r || node === undefined || r.pressure.length === 0) return undefined;
  const col = r.ids.indexOf(node);
  if (col < 0) return undefined;
  const row = r.pressure[Math.min(r.pressure.length - 1, hourOfDay(clock))];
  return row?.[col];
}

/** Spilltiden rundet ned til hel time. Gir færre oppdateringer i panelene. */
export const useHourClock = () => useGame((s) => Math.floor(s.clock / 3600) * 3600);

export function message(text: string | undefined): void {
  setState({ message: text });
}

// Lesetilgang for feilsøking og nettlesertester: window.vannsjefen.getState()
if (typeof window !== 'undefined') {
  (window as unknown as { vannsjefen: { getState: typeof getState } }).vannsjefen = { getState };
}
