import { createNoise2D } from 'simplex-noise';
import { createRandom } from '../../core/random';
import { createHeightmap, type Heightmap } from './heightmap';

/**
 * Lager et testterreng: en dal med elv fra nord mot en fjord i sør,
 * åser på sidene og ujevnheter som gir naturlige lavbrekk.
 */
export function generateTestTerrain(
  seed: number,
  width = 512,
  height = 512,
  cellSize = 2,
): Heightmap {
  const hm = createHeightmap(width, height, cellSize);
  const noise = createNoise2D(createRandom(seed));
  const sizeM = Math.max(width, height) * cellSize;
  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      // Ujevnheter i flere skalaer (fBm), målt i meter
      let fbm = 0;
      let amp = 1;
      let freq = sizeM / 400;
      for (let o = 0; o < 5; o++) {
        fbm += amp * noise(u * freq, v * freq);
        amp *= 0.5;
        freq *= 2;
      }
      const slope = 45 * (1 - v);
      const riverX = 0.5 + 0.12 * Math.sin(v * Math.PI * 2.5);
      const valley = -14 * Math.exp(-((u - riverX) ** 2) / (2 * 0.07 ** 2));
      const hills = 10 * Math.abs(u - riverX);
      const fjord = v > 0.88 ? -20 * ((v - 0.88) / 0.12) : 0;
      hm.z[y * width + x] = 20 + slope + valley + hills + fjord + 6 * fbm;
    }
  }
  return hm;
}
