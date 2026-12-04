/**
 * Tall og priser for sandkassen. Flyttes til datafiler (landprofil) i steg 4.
 * Alle priser er spillverdier i kroner, ikke faktiske priser.
 */

/** Minste overdekning over rørtopp (m), for frostsikring. */
export const MIN_COVER = 2.0;
/** Minste fall for selvrens (5 ‰). */
export const MIN_SLOPE = 0.005;
/** Største avstand mellom kummer (m). Lengre strekk får kummer automatisk. */
export const MAX_MANHOLE_SPACING = 80;
/** Største avstand fra et sluk til kummen det kobles til (m). */
export const MAX_INLET_DISTANCE = 60;
/** Hvor mye vann et vanlig sluk kan ta inn (m³/s). */
export const INLET_CAPACITY = 0.02;
/** Sluket legges der vannet renner mest innenfor denne avstanden fra klikket (m). */
export const INLET_SNAP_RADIUS = 12;

/** Størrelser på inntak: fra vanlig sluk til bekkeinntak. */
export const INLET_SIZES = [
  { capacity: 0.02, name: 'Sluk, 20 l/s' },
  { capacity: 0.1, name: 'Stor rist, 100 l/s' },
  { capacity: 0.5, name: 'Bekkeinntak, 500 l/s' },
] as const;
/** Andel av regnet som renner av terrenget (resten infiltrerer). */
export const RUNOFF_COEFFICIENT = 0.5;
/** Utløp legges så dypt under terrenget (m). */
export const OUTFALL_DEPTH = 1.0;

/** Innvendige diametre i mm. */
export const DIAMETERS_MM = [200, 250, 315, 400, 500, 630, 800, 1000, 1200, 1400, 1600] as const;

export type MaterialId = 'betong' | 'plast';

export interface Material {
  id: MaterialId;
  name: string;
  /** Mannings ruhetstall. */
  manningN: number;
  /** Pris i forhold til betong. */
  priceFactor: number;
}

export const MATERIALS: Record<MaterialId, Material> = {
  betong: { id: 'betong', name: 'Betong', manningN: 0.013, priceFactor: 1 },
  plast: { id: 'plast', name: 'Plast (PVC/PE)', manningN: 0.01, priceFactor: 1.25 },
};

export const PRICES = {
  /** Rørpris for 200 mm betong (kr/m). */
  pipeBase: 1500,
  /** Eksponent for hvor raskt rørprisen øker med diameteren (over 1 gir progressiv pris). */
  pipeExponent: 1.6,
  /** Grøftebredde = diameter + dette (m). */
  trenchExtraWidth: 0.8,
  /** Graving (kr/m³). */
  excavation: 600,
  /** Kum: fast pris (kr) + pris per meter dybde. */
  manholeBase: 30_000,
  manholePerMetre: 10_000,
  /** Utløp (kr). */
  outfall: 50_000,
  /** Sluk på 20 l/s med stikkledning (kr). Større inntak blir progressivt dyrere. */
  inlet: 20_000,
  inletExponent: 1.1,
  /** Terrengarbeid (kr per m³ som graves eller fylles). */
  terrain: 400,
};
