export interface RainPreset {
  id: string;
  name: string;
  /** Total regnmengde (mm). */
  depth: number;
  /** Varighet (timer). */
  duration: number;
}

export const RAIN_PRESETS: RainPreset[] = [
  { id: 'lett', name: 'Vanlig regn: 10 mm på 1 time', depth: 10, duration: 1 },
  { id: 'kraftig', name: 'Kraftig regn: 25 mm på 1 time', depth: 25, duration: 1 },
  { id: 'skybrudd', name: 'Skybrudd: 50 mm på 1 time', depth: 50, duration: 1 },
  { id: 'ekstrem', name: 'Ekstremt: 80 mm på 1 time', depth: 80, duration: 1 },
];

/**
 * Regnintensitet (mm/t) ved tiden t (timer fra start). Trekantformet forløp
 * med toppen etter en tredjedel av varigheten, slik at summen blir `depth`.
 */
export function rainIntensity(preset: RainPreset, t: number): number {
  const T = preset.duration;
  if (t < 0 || t >= T) return 0;
  const peak = (2 * preset.depth) / T;
  const tp = T / 3;
  return t < tp ? (peak * t) / tp : (peak * (T - t)) / (T - tp);
}

/** Samlet regnmengde (mm) fra start til tiden t (timer). */
export function cumulativeRain(preset: RainPreset, t: number): number {
  const T = preset.duration;
  if (t <= 0) return 0;
  if (t >= T) return preset.depth;
  const peak = (2 * preset.depth) / T;
  const tp = T / 3;
  if (t <= tp) return (peak * t * t) / (2 * tp);
  const u = t - tp;
  return (peak * tp) / 2 + peak * (u - (u * u) / (2 * (T - tp)));
}

/** Regnmengde (mm) mellom t0 og t1 (timer). */
export function rainDepthBetween(preset: RainPreset, t0: number, t1: number): number {
  return cumulativeRain(preset, t1) - cumulativeRain(preset, t0);
}
