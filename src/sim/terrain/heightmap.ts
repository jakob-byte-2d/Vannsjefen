/** Terreng som et regulært høyderutenett. Celle (x, y) ligger på indeks y * width + x. */
export interface Heightmap {
  width: number;
  height: number;
  /** Rutestørrelse i meter. */
  cellSize: number;
  /** Høyde over havet i meter. */
  z: Float32Array;
}

export function createHeightmap(width: number, height: number, cellSize: number): Heightmap {
  return { width, height, cellSize, z: new Float32Array(width * height) };
}

/** Naboforskyvninger i rekkefølgen Ø, SØ, S, SV, V, NV, N, NØ. */
export const NEIGHBOUR_DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
export const NEIGHBOUR_DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;
export const NEIGHBOUR_DIST = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2] as const;
