import { DeterministicRandom } from '../utils/DeterministicRandom.js';

/**
 * Gestisce il terreno distruttibile come bitmap mask
 * Ogni pixel può essere solido o vuoto
 */
export class TerrainMask {
  static CRATER_POINTS = 28;      // punti del profilo del bordo di un cratere
  static CRATER_MAX_FACTOR = 1.3; // il bordo arriva al massimo a 1,3 volte il raggio
  static MIN_FALLING_CHUNK = 12;     // pezzi sospesi più piccoli (pixel) diventano polvere
  static MAX_FALLING_CHUNK = 40000;  // pezzi più grandi (pixel) si considerano appoggiati

  // Valori della maschera
  static EMPTY = 0;
  static DIRT = 1;
  static MARBLE = 2;
  /**
   * Il marmo resiste alle esplosioni: si sbriciola solo dentro questa
   * frazione del bordo del cratere (la terra fino al bordo intero)
   */
  static MARBLE_RESISTANCE = 0.4;

  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height);
    this.data.fill(0); // 0 = vuoto, 1 = solido
  }

  /**
   * Controlla se un pixel è solido (terra o marmo)
   */
  isSolid(x, y) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return false;
    }
    const index = Math.floor(y) * this.width + Math.floor(x);
    return this.data[index] !== 0;
  }

  /**
   * Controlla se un pixel è marmo
   */
  isMarble(x, y) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return false;
    }
    return this.data[Math.floor(y) * this.width + Math.floor(x)] === TerrainMask.MARBLE;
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
        const marble = this.data[y * this.width + x] === TerrainMask.MARBLE;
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

        // Il marmo si sbriciola solo vicino al centro, e le zolle non lo staccano
        let remove = dist <= (marble ? edge * TerrainMask.MARBLE_RESISTANCE : edge);
        for (let c = 0; c < chunks.length && !remove && !marble; c++) {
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
   * Fa cadere la terra rimasta sospesa nel vuoto.
   *
   * Un pezzo di terra è "appoggiato" se è collegato (in croce: sopra, sotto,
   * destra, sinistra) al fondo della mappa attraverso altra terra, oppure se
   * è più grande di `maxSize` pixel (una collina intera non crolla). Ogni pezzo
   * non collegato cade dritto, tutto intero, finché uno dei suoi pixel tocca
   * altra terra (o il fondo). I pezzi più bassi cadono per primi, così uno
   * può atterrare sull'altro. Le briciole più piccole di `minSize` pixel
   * spariscono (polvere).
   *
   * Deterministico: solo scansioni in ordine fisso, nessun numero casuale.
   *
   * @param {{minX:number, minY:number, maxX:number, maxY:number}|null} [region] - area appena
   *        scavata: i pezzi staccati la toccano per forza. null = tutta la mappa.
   * @param {number} [minSize]
   * @param {number} [maxSize] - un pezzo più grande si considera appoggiato (limita il lavoro)
   * @returns {{falls: Array<{pixels:number[], dy:number, minX:number, minY:number, maxX:number, maxY:number}>,
   *            dust: Array<{minX:number, minY:number, maxX:number, maxY:number}>}}
   *          `pixels` sono gli indici (y * width + x) PRIMA della caduta; i bordi max sono esclusi.
   *          Terra e marmo cadono insieme e restano quello che erano.
   */
  settleFloating(region = null, minSize = TerrainMask.MIN_FALLING_CHUNK, maxSize = TerrainMask.MAX_FALLING_CHUNK) {
    const w = this.width;
    const h = this.height;
    const data = this.data;
    // 0 = da vedere, 1 = appoggiato, 2 = sospeso, 3 = nel pezzo che sto esplorando
    // Buffer riusati fra una chiamata e l'altra (azzerati solo dove toccati)
    if (!this.settleMark || this.settleMark.length !== w * h) {
      this.settleMark = new Uint8Array(w * h);
      this.settleStack = new Int32Array(w * h);
    }
    const mark = this.settleMark;
    const stack = this.settleStack;
    const touched = [];

    const x0 = region ? Math.max(0, Math.floor(region.minX) - 1) : 0;
    const y0 = region ? Math.max(0, Math.floor(region.minY) - 1) : 0;
    const x1 = region ? Math.min(w, Math.ceil(region.maxX) + 1) : w;
    const y1 = region ? Math.min(h, Math.ceil(region.maxY) + 1) : h;

    // Un pezzo nuovo sospeso tocca per forza l'area scavata: si parte da lì.
    // Ogni pezzo si esplora (in croce) finché non si scopre che è appoggiato:
    // tocca il fondo, tocca terra già appoggiata o supera maxSize pixel.
    const chunks = [];
    for (let sy = y0; sy < y1; sy++) {
      for (let sx = x0; sx < x1; sx++) {
        const start = sy * w + sx;
        if (data[start] === 0 || mark[start] !== 0) continue;

        const visited = [];
        let top = 0;
        let anchored = false;
        let minX = w, minY = h, maxX = 0, maxY = 0;
        mark[start] = 3;
        stack[top++] = start;
        visited.push(start);

        while (top > 0 && !anchored) {
          const p = stack[--top];
          const x = p % w;
          const y = (p - x) / w;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (y === h - 1 || visited.length > maxSize) { anchored = true; break; }

          // Vicini in croce (giù per ultimo: si esplora prima verso il fondo)
          for (let k = 0; k < 4 && !anchored; k++) {
            let q;
            if (k === 0) { if (y === 0) continue; q = p - w; }
            else if (k === 1) { if (x === 0) continue; q = p - 1; }
            else if (k === 2) { if (x === w - 1) continue; q = p + 1; }
            else q = p + w;
            if (data[q] === 0) continue;
            if (mark[q] === 1) anchored = true;
            else if (mark[q] === 0) { mark[q] = 3; stack[top++] = q; visited.push(q); }
          }
        }

        const value = anchored ? 1 : 2;
        for (const p of visited) { mark[p] = value; touched.push(p); }
        if (!anchored) {
          visited.sort((a, b) => a - b);
          chunks.push({ pixels: visited, minX, minY, maxX: maxX + 1, maxY: maxY + 1 });
        }
      }
    }

    for (const p of touched) mark[p] = 0;

    const result = { falls: [], dust: [] };
    if (chunks.length === 0) return result;

    // Tolti tutti dalla mappa (ricordando se erano terra o marmo):
    // ognuno verrà rimesso dove atterra
    for (const chunk of chunks) {
      chunk.values = new Uint8Array(chunk.pixels.length);
      chunk.pixels.forEach((p, i) => { chunk.values[i] = data[p]; data[p] = 0; });
    }

    // Prima i più bassi; a parità, quello trovato prima
    const order = chunks.map((chunk, i) => i);
    order.sort((a, b) => (chunks[b].maxY - chunks[a].maxY) || (a - b));

    for (const i of order) {
      const chunk = chunks[i];
      if (chunk.pixels.length < minSize) {
        result.dust.push({ minX: chunk.minX, minY: chunk.minY, maxX: chunk.maxX, maxY: chunk.maxY });
        continue;
      }

      // Quanto può scendere: il minimo spazio libero sotto i suoi pixel
      const inChunk = new Set(chunk.pixels);
      let dy = h;
      for (const p of chunk.pixels) {
        if (inChunk.has(p + w)) continue;
        const x = p % w;
        let y = (p - x) / w + 1;
        let free = 0;
        while (y < h && data[y * w + x] === 0 && free < dy) { free++; y++; }
        if (free < dy) dy = free;
      }

      chunk.pixels.forEach((p, i) => { data[p + dy * w] = chunk.values[i]; });
      if (dy > 0) {
        const { values, ...fall } = chunk;
        // marble: quanti pixel del pezzo sono marmo (0 = solo terra)
        let marble = 0;
        for (let i = 0; i < values.length; i++) if (values[i] === TerrainMask.MARBLE) marble++;
        result.falls.push({ ...fall, dy, marble });
      }
    }
    return result;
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
