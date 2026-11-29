/**
 * Rumore deterministico (value noise + fBm) per generare terreno e texture.
 * Stesso seed → stesso risultato, senza Math.random().
 */
export class Noise {
  constructor(seed) {
    this.seed = Math.floor(Math.abs(seed)) % 2147483647 || 1;
  }

  /**
   * Valore pseudo-casuale in [0, 1) per una coppia di interi
   */
  hash(ix, iy) {
    let h = (ix * 374761393 + iy * 668265263 + this.seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  /**
   * Value noise 2D interpolato, in [0, 1)
   */
  value2(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const a = this.hash(ix, iy);
    const b = this.hash(ix + 1, iy);
    const c = this.hash(ix, iy + 1);
    const d = this.hash(ix + 1, iy + 1);

    const top = a + (b - a) * sx;
    const bottom = c + (d - c) * sx;
    return top + (bottom - top) * sy;
  }

  /**
   * Value noise 1D, in [0, 1)
   */
  value1(x) {
    return this.value2(x, 0.5);
  }

  /**
   * Rumore frattale (più ottave sommate), in [0, 1)
   */
  fbm2(x, y, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.value2(x * freq + o * 17.3, y * freq + o * 9.1);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  fbm1(x, octaves = 4) {
    return this.fbm2(x, 0.5, octaves);
  }
}
