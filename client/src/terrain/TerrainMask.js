import { DeterministicRandom } from '../utils/DeterministicRandom.js';

/**
 * Gestisce il terreno distruttibile come bitmap mask
 * Ogni pixel può essere solido o vuoto
 */
export class TerrainMask {
  static CRATER_POINTS = 28;      // punti del profilo del bordo di un cratere
  static CRATER_MAX_FACTOR = 1.3; // il bordo arriva al massimo a 1,3 volte il raggio

  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height);
    this.data.fill(0); // 0 = vuoto, 1 = solido
  }

  /**
   * Controlla se un pixel è solido
   */
  isSolid(x, y) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return false;
    }
    const index = Math.floor(y) * this.width + Math.floor(x);
    return this.data[index] === 1;
  }

  /**
   * Imposta un pixel come solido o vuoto
   */
  setPixel(x, y, solid) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return;
    }
    const index = Math.floor(y) * this.width + Math.floor(x);
    this.data[index] = solid ? 1 : 0;
  }

  /**
   * Scava un cratere irregolare, come una zolla di terra che si sbriciola.
   *
   * Il bordo non è un cerchio: il raggio cambia lungo il giro (punti a caso
   * fra 78% e 115%, con qualche "morso" più profondo fino al 130%), ha una
   * grana fine pixel per pixel e qualche zolla staccata sul bordo. Alla fine
   * si tolgono i granelli rimasti isolati, così nessuno resta appoggiato su
   * un pixel volante.
   *
   * Tutto dipende solo da `seed` e dalle coordinate (DeterministicRandom e
   * un hash intero, niente Math.random né trigonometria): stessa partita =
   * stesso cratere, quindi i replay restano identici.
   *
   * @param {number} centerX
   * @param {number} centerY
   * @param {number} radius - raggio nominale (quello usato per i danni)
   * @param {number} [seed=0] - seme del cratere (vedi GameSimulation.explode)
   * @returns {{minX:number, minY:number, maxX:number, maxY:number, maxRadius:number, removed:number}}
   */
  excavate(centerX, centerY, radius, seed = 0) {
    const maxRadius = Math.ceil(radius * TerrainMask.CRATER_MAX_FACTOR) + 2;
    const minX = Math.max(0, Math.floor(centerX - maxRadius));
    const maxX = Math.min(this.width, Math.ceil(centerX + maxRadius));
    const minY = Math.max(0, Math.floor(centerY - maxRadius));
    const maxY = Math.min(this.height, Math.ceil(centerY + maxRadius));
    const bounds = { minX, minY, maxX, maxY, maxRadius, removed: 0 };
    if (radius <= 0 || minX >= maxX || minY >= maxY) return bounds;

    const rng = new DeterministicRandom(TerrainMask.craterSeed(seed, centerX, centerY, radius));
    const grainSeed = rng.nextInt(1, 2147483646);

    // Profilo del bordo: un fattore di raggio per ognuno dei punti del giro
    const n = TerrainMask.CRATER_POINTS;
    const rim = [];
    for (let i = 0; i < n; i++) rim.push(rng.nextFloat(0.78, 1.15));
    const bites = rng.nextInt(2, 5);
    for (let b = 0; b < bites; b++) {
      const i = rng.nextInt(0, n);
      rim[i] = rng.nextFloat(1.15, TerrainMask.CRATER_MAX_FACTOR);
      rim[(i + 1) % n] = Math.max(rim[(i + 1) % n], (rim[i] + 1) / 2);
    }

    // Zolle staccate sul bordo (solo per esplosioni vere, non per la pistola)
    const chunks = [];
    if (radius >= 10) {
      const count = rng.nextInt(2, 6);
      for (let c = 0; c < count; c++) {
        const ux = rng.nextFloat(-1, 1);
        const uy = (rng.nextBool() ? 1 : -1) * Math.sqrt(1 - ux * ux);
        const dist = radius * rng.nextFloat(0.8, 1.0);
        const r = radius * rng.nextFloat(0.15, 0.28);
        chunks.push({ x: centerX + ux * dist, y: centerY + uy * dist, rSq: r * r });
      }
    }

    // Grana fine del bordo (in pixel)
    const grain = Math.min(3, radius * 0.08);

    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        if (!this.isSolid(x, y)) continue;
        const dx = x - centerX;
        const dy = y - centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // Posizione lungo il giro in [0, n) senza trigonometria ("angolo a diamante")
        const t = TerrainMask.diamondAngle(dx, dy) / 4 * n;
        const i0 = Math.floor(t) % n;
        const i1 = (i0 + 1) % n;
        const f = t - Math.floor(t);
        const s = f * f * (3 - 2 * f);
        let edge = radius * (rim[i0] + (rim[i1] - rim[i0]) * s);
        edge += (TerrainMask.hash(grainSeed, x, y) - 0.5) * 2 * grain;

        let remove = dist <= edge;
        for (let c = 0; c < chunks.length && !remove; c++) {
          const cx = x - chunks[c].x;
          const cy = y - chunks[c].y;
          remove = cx * cx + cy * cy <= chunks[c].rSq;
        }
        if (remove) {
          this.data[y * this.width + x] = 0;
          bounds.removed++;
        }
      }
    }

    bounds.removed += this.removeLooseGrains(minX - 1, minY - 1, maxX + 1, maxY + 1);
    return bounds;
  }

  /**
   * Toglie i pixel di terra quasi isolati (meno di 2 vicini solidi in croce)
   * in un rettangolo. Ripete finché non resta più niente da togliere
   * (ogni passata può scoprire nuovi granelli), al massimo 8 volte.
   */
  removeLooseGrains(x0, y0, x1, y1) {
    const minX = Math.max(0, x0);
    const minY = Math.max(0, y0);
    const maxX = Math.min(this.width, x1);
    const maxY = Math.min(this.height, y1);
    let removed = 0;
    for (let pass = 0; pass < 8; pass++) {
      const before = removed;
      for (let y = minY; y < maxY; y++) {
        for (let x = minX; x < maxX; x++) {
          if (!this.isSolid(x, y)) continue;
          const neighbours = (this.isSolid(x - 1, y) ? 1 : 0) + (this.isSolid(x + 1, y) ? 1 : 0) +
                             (this.isSolid(x, y - 1) ? 1 : 0) + (this.isSolid(x, y + 1) ? 1 : 0);
          // Il fondo della mappa conta come appoggio
          if (neighbours < 2 && y < this.height - 1) {
            this.data[y * this.width + x] = 0;
            removed++;
          }
        }
      }
      if (removed === before) break;
    }
    return removed;
  }

  /**
   * "Angolo" in [0, 4) che cresce col giro come l'angolo vero, ma usa solo
   * somme e divisioni: risultato identico su ogni computer.
   */
  static diamondAngle(dx, dy) {
    if (dx === 0 && dy === 0) return 0;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (dy >= 0) return dx >= 0 ? dy / (ax + ay) : 1 + ax / (ax + ay);
    return dx < 0 ? 2 - dy / (ax + ay) : 3 + dx / (ax + ay);
  }

  /**
   * Hash intero → [0, 1) per un pixel
   */
  static hash(seed, x, y) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  /**
   * Seme di un cratere: mescola il seme dato con centro e raggio arrotondati
   */
  static craterSeed(seed, x, y, radius) {
    let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ Math.round(x), 0xc2b2ae35);
    h = Math.imul(h ^ Math.round(y), 0x27d4eb2f);
    h = Math.imul(h ^ Math.round(radius), 0x165667b1);
    h ^= h >>> 15;
    return ((h >>> 0) % 2147483646) + 1;
  }

  /**
   * Trova il punto più alto del terreno in una colonna x
   */
  getGroundY(x) {
    if (x < 0 || x >= this.width) return this.height;

    for (let y = 0; y < this.height; y++) {
      if (this.isSolid(x, y)) {
        return y;
      }
    }
    return this.height;
  }
}
