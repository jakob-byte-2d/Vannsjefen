import { create } from 'zustand';
import type { MaterialId } from '../../core/sandbox/catalog';
import { emptyNetwork, type Network, type RunPoint } from '../../core/sandbox/network';
import { type DraftStats, makeGround } from '../../core/sandbox/terrainEdit';
import type { RainSnapshot } from '../../sim/sandbox/rainSim';
import type { AnalysisPayload } from '../../sim/sandbox.worker';

export type Tool =
  | 'velg'
  | 'ledning'
  | 'sluk'
  | 'utløp'
  | 'senk'
  | 'hev'
  | 'planer'
  | 'grøft'
  | 'voll'
  | 'forsenkning';

export const NETWORK_TOOLS: Tool[] = ['velg', 'ledning', 'sluk', 'utløp'];
export const TERRAIN_TOOLS: Tool[] = ['senk', 'hev', 'planer', 'grøft', 'voll', 'forsenkning'];

export const TOOL_NAMES: Record<Tool, string> = {
  velg: 'Velg',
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

/** Spillsekunder per sekund for hver hastighet. */
export const SPEEDS: Record<number, number> = { 0: 0, 1: 60, 2: 120, 4: 240, 8: 600 };

/** Spillet starter 1. juni kl. 08.00. */
export const START_TIME = new Date(2026, 5, 1, 8, 0, 0).getTime();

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
  brushRadius: number;
  brushAmount: number;
  lineWidth: number;
  lineDepth: number;
  basinDepth: number;
  inletCapacity: number;
  rainPreset: string;
}

export interface Layers {
  depressions: boolean;
  drainage: boolean;
  water: boolean;
  capacity: boolean;
}

export interface SandboxState {
  terrain?: TerrainState;
  draft?: DraftState;
  net: Network;
  tool: Tool;
  options: Options;
  /** Punkter i strekningen som tegnes nå. */
  drawing: RunPoint[];
  /** Punkter i grøfta eller vollen som tegnes nå. */
  terrainLine: { x: number; y: number }[];
  /** Rektangel for forsenkning som tegnes nå. */
  rect?: { x0: number; y0: number; x1: number; y1: number };
  selectedRun?: number;
  selectedPipe?: number;
  /** Nettet slik det var da profilet ble åpnet, for å regne pris på endringer. */
  profileBaseline?: Network;
  layers: Layers;
  /** Spillsekunder siden start. */
  clock: number;
  speed: number;
  rain?: { presetId: string; startClock: number; snapshot: RainSnapshot };
  /** Brukt så langt (kr). */
  spent: number;
  message?: string;
  cursor?: { x: number; y: number; ground: number };
}

export const useSandbox = create<SandboxState>(() => ({
  net: emptyNetwork(),
  tool: 'velg',
  options: {
    diameter: 0.315,
    material: 'betong',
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
  layers: { depressions: true, drainage: true, water: true, capacity: true },
  clock: 0,
  speed: 1,
  spent: 0,
}));

export const setState = useSandbox.setState;
export const getState = useSandbox.getState;

/** Terrenget slik det vises nå: med utkast hvis det finnes. */
export function displayedZ(s: SandboxState): Float32Array | undefined {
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

export function message(text: string | undefined): void {
  setState({ message: text });
}

// Lesetilgang for feilsøking og nettlesertester: window.vannsjefen.getState()
if (typeof window !== 'undefined') {
  (window as unknown as { vannsjefen: { getState: typeof getState } }).vannsjefen = { getState };
}
