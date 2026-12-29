import { TerrainMask } from '../terrain/TerrainMask.js';
import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { Beetle } from './Beetle.js';

/**
 * Rocce di marmo nel terreno e schiacciamento degli scarafaggi.
 *
 * - All'inizio della partita qualche roccia di marmo viene "annegata" nella
 *   terra (placeMarbleRocks). Nella maschera del terreno il marmo vale 2
 *   (TerrainMask.MARBLE): è solido come la terra ma resiste di più alle
 *   esplosioni (TerrainMask.MARBLE_RESISTANCE).
 * - Quando un'esplosione o una frana scopre una roccia e sotto/di lato c'è
 *   spazio, la roccia si stacca (RockField.wake) e diventa un masso che cade,
 *   scivola e rotola giù per la collina (RockField.step). Quando si ferma
 *   torna a far parte del terreno.
 * - Terra o marmo che cadono addosso a uno scarafaggio lo schiacciano
 *   (fallCrushPercent, rockCrushPercent).
 *
 * Il "volume" di uno scarafaggio è l'area del suo rettangolo:
 * Beetle.WIDTH x Beetle.HEIGHT = 28 x 17 = 476 pixel (BEETLE_VOLUME).
 *
 * Tutto è deterministico: niente Math.random, niente trigonometria
 * (solo somme, prodotti e radici quadrate, uguali su ogni computer).
 * Nessuna dipendenza da Phaser (si prova con `npm test`).
 */

/** Volume (area in pixel) di uno scarafaggio */
export const BEETLE_VOLUME = Beetle.WIDTH * Beetle.HEIGHT;
/** Vita persa per ogni volume-scarafaggio di terra caduta addosso (50%) */
export const DIRT_DAMAGE_PER_VOLUME = 50;
/** Vita persa per ogni volume-scarafaggio di marmo caduto addosso (100%) */
export const MARBLE_DAMAGE_PER_VOLUME = 100;

/**
 * Rocce sepolte in ogni partita (minimo incluso, massimo escluso).
 * Raddoppiate su richiesta di Aldus (prima 3-6, in media ~4,5 piazzate):
 * se un posto non va bene (sopra un'altra roccia, troppo vicino all'acqua)
 * se ne prova un altro, fino a MAX_ROCK_ATTEMPTS tentativi per roccia.
 */
export const ROCK_COUNT = Object.freeze({ min: 8, max: 12 });
const MAX_ROCK_ATTEMPTS = 4;
/** Raggio delle rocce (px) */
export const ROCK_RADIUS = Object.freeze({ min: 9, max: 16 });
/** Sassi di marmo più piccoli (pixel) restano incastrati: non rotolano */
export const MIN_ROLLING_ROCK = 30;
/** Pixel di terra che si sbriciolano attorno a una roccia che si stacca */
export const LOOSEN_SHELL = 2;
/** Sotto questa velocità (px/s) un masso non schiaccia nessuno */
export const CRUSH_MIN_SPEED = 40;

/**
 * Pietre scagliate dalle esplosioni (RockField.blast):
 * - reachFactor: fin dove arriva la spinta, in raggi dell'esplosione
 * - speed: velocità (px/s) data a un sasso medio attaccato al botto
 * - lift: quanto in più verso l'alto (frazione di speed)
 * - referencePixels: sasso "medio"; i più piccoli volano di più
 * - freeExposure: una roccia ferma è libera se è scoperta almeno per
 *   questa frazione del bordo
 */
export const BLAST = Object.freeze({
  reachFactor: 1.8, speed: 420, minSpeed: 60, maxSpeed: 700,
  lift: 0.45, referencePixels: 450, freeExposure: 0.5
});

const GRAVITY = 900;          // px/s², come gli scarafaggi
const MAX_FALL_SPEED = 900;   // px/s
const MAX_ROCK_TICKS = 8 * 60; // dopo 8 s un masso si ferma comunque
const REST_TICKS = 12;         // passi senza spostarsi prima di tornare terreno
const MAX_REVERSALS = 4;       // avanti e indietro in una buca: dopo 4 volte si ferma
/**
 * Masso che vibra sul posto (sbatte avanti e indietro, su e giù, in uno
 * spazio stretto): se per JITTER_TICKS passi resta dentro un quadratino di
 * ±JITTER_BOX pixel si ferma lì. Così una vibrazione dura al massimo 1 s
 * (richiesta di Aldus: mai più di 2 secondi) e il gioco va avanti.
 */
export const JITTER_TICKS = 60;
export const JITTER_BOX = 3;
const SIM_DT = 1 / 60;

/**
 * Come si muove un masso sul terreno.
 * - slopeReach: pendenza minima per scivolare = 1 pixel di discesa ogni
 *   slopeReach pixel (2 = circa 27°, 3 = circa 18°)
 * - rolling: true = rotola (accelera di 5/7 g·sen), false = scivola (g·sen)
 * - friction: attrito (rallenta sempre, e in piano lo ferma)
 * - bounce: quanta velocità resta quando sbatte
 * - loosen: una roccia scoperta per almeno questa frazione del suo bordo
 *   si stacca dalla terra che la tiene (la terra attorno si sbriciola)
 *
 * Con la pioggia il fango è viscido: il masso parte anche su pendenze più
 * dolci e scivola più veloce in discesa, ma non rimbalza e, arrivato in
 * piano, il fango lo frena prima. La terra bagnata tiene meno le rocce:
 * si staccano anche se sono scoperte di meno.
 */
export const ROCK_GROUND = Object.freeze({
  dry: Object.freeze({ slopeReach: 2, rolling: true, friction: 0.08, bounce: 0.25, loosen: 0.45 }),
  mud: Object.freeze({ slopeReach: 3, rolling: false, friction: 0.15, bounce: 0, loosen: 0.3 })
});

/** Terreno per i massi: fango se piove */
export function rockGround(weather) {
  return weather && weather.rainy ? ROCK_GROUND.mud : ROCK_GROUND.dry;
}

/** Seme delle rocce: indipendente da quello delle colline */
function rockSeed(seed) {
  let h = Math.imul((Math.floor(Math.abs(seed)) | 0) ^ 0x5bd1e995, 0x27d4eb2f);
  h ^= h >>> 15;
  return ((h >>> 0) % 2147483646) + 1;
}

/**
 * Seppellisce qualche roccia di marmo nella terra (in posti diversi per
 * ogni seed). Trasforma in marmo solo pixel che sono già terra.
 * @returns {Array<{x:number, y:number, radius:number, pixels:number}>}
 */
export function placeMarbleRocks(terrain, seed, waterLevel) {
  const rng = new DeterministicRandom(rockSeed(seed));
  const w = terrain.width;
  const data = terrain.data;
  const count = rng.nextInt(ROCK_COUNT.min, ROCK_COUNT.max);
  const placed = [];

  for (let i = 0; i < count * MAX_ROCK_ATTEMPTS && placed.length < count; i++) {
    const radius = rng.nextFloat(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const x = rng.nextFloat(40, w - 40);
    const ground = terrain.getGroundY(Math.floor(x));
    const y = ground + rng.nextFloat(radius + 3, radius + 110);
    const rim = [];
    for (let k = 0; k < 12; k++) rim.push(rng.nextFloat(0.75, 1.1));
    const grainSeed = rng.nextInt(1, 2147483646);

    if (y + radius > waterLevel - 6) continue;
    const r = Math.ceil(radius * 1.1) + 1;
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(w, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(terrain.height, Math.ceil(y + r));

    // Non sopra un'altra roccia
    let overlaps = false;
    for (let py = y0; py < y1 && !overlaps; py++) {
      for (let px = x0; px < x1; px++) {
        if (data[py * w + px] === TerrainMask.MARBLE) { overlaps = true; break; }
      }
    }
    if (overlaps) continue;

    let pixels = 0;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const p = py * w + px;
        if (data[p] !== TerrainMask.DIRT) continue;
        const dx = px - x;
        const dy = py - y;
        const t = TerrainMask.diamondAngle(dx, dy) / 4 * rim.length;
        const i0 = Math.floor(t) % rim.length;
        const i1 = (i0 + 1) % rim.length;
        const f = t - Math.floor(t);
        const edge = radius * (rim[i0] + (rim[i1] - rim[i0]) * f) +
                     (TerrainMask.hash(grainSeed, px, py) - 0.5) * 1.2;
        if (dx * dx + dy * dy <= edge * edge) {
          data[p] = TerrainMask.MARBLE;
          pixels++;
        }
      }
    }
    if (pixels > 0) placed.push({ x, y, radius, pixels });
  }
  return placed;
}

/**
 * Danno (percentuale della vita massima) di una frana che cade dritta
 * addosso a uno scarafaggio.
 *
 * Conta i pixel del pezzo caduto nelle colonne occupate dallo scarafaggio
 * che partivano sopra i suoi piedi, se il pezzo è arrivato almeno alla sua
 * testa: è il materiale che gli è caduto addosso (anche quello ammucchiato
 * sopra).
 * - terra: 50% per volume-scarafaggio, ma solo se in tutto è caduto almeno
 *   un volume-scarafaggio (meno di così non fa niente)
 * - marmo: 100% per volume-scarafaggio, sempre
 *
 * @param {{pixels:number[], dy:number}} fall - da TerrainMask.settleFloating
 * @param {{position:{x:number,y:number}, width:number, height:number}} beetle
 * @param {TerrainMask} terrain - già aggiornato (il pezzo è atterrato)
 * @returns {{percent:number, dirt:number, marble:number}}
 */
export function fallCrushPercent(fall, beetle, terrain) {
  const w = terrain.width;
  const left = beetle.position.x - beetle.width / 2;
  const right = beetle.position.x + beetle.width / 2;
  const feet = beetle.position.y;
  const head = beetle.position.y - beetle.height;
  let dirt = 0;
  let marble = 0;
  let lowest = -1;

  for (const p of fall.pixels) {
    const x = p % w;
    if (x < left || x >= right) continue;
    const y = (p - x) / w;
    if (y >= feet) continue;
    if (y + fall.dy > lowest) lowest = y + fall.dy;
    if (terrain.data[p + fall.dy * w] === TerrainMask.MARBLE) marble++;
    else dirt++;
  }
  // Il pezzo si è fermato prima (su una sporgenza sopra la testa): non lo tocca
  if (lowest < head) return { percent: 0, dirt: 0, marble: 0 };

  let percent = 0;
  if (dirt + marble >= BEETLE_VOLUME) {
    percent = (dirt * DIRT_DAMAGE_PER_VOLUME + marble * MARBLE_DAMAGE_PER_VOLUME) / BEETLE_VOLUME;
  } else if (marble > 0) {
    percent = marble * MARBLE_DAMAGE_PER_VOLUME / BEETLE_VOLUME;
  }
  return { percent: Math.min(100, Math.round(percent)), dirt, marble };
}

/**
 * Danno (percentuale della vita) di un masso di marmo che rotola o cade
 * addosso a uno scarafaggio: conta tutta la roccia, 100% per
 * volume-scarafaggio (un masso grande come lo scarafaggio lo uccide).
 */
export function rockCrushPercent(rockPixels) {
  return Math.min(100, Math.round(rockPixels * MARBLE_DAMAGE_PER_VOLUME / BEETLE_VOLUME));
}

/**
 * Massi di marmo in movimento.
 *
 * Un masso in movimento NON è nella maschera del terreno: i suoi pixel sono
 * in `offsets` (relativi all'àncora ax, ay). Quando si ferma viene rimesso
 * nella maschera (eventualmente girato di un quarto di giro, perché ha
 * rotolato).
 */
export class RockField {
  /**
   * @param {TerrainMask} terrain
   * @param {object} options
   * @param {number} options.waterLevel - sotto questa riga il masso affonda
   * @param {object} [options.ground] - ROCK_GROUND.dry o ROCK_GROUND.mud
   */
  constructor(terrain, { waterLevel, ground = ROCK_GROUND.dry }) {
    this.terrain = terrain;
    this.waterLevel = waterLevel;
    this.ground = ground;
    this.moving = [];
    this.nextId = 1;
  }

  /**
   * Cerca le rocce di marmo che toccano `region` e stacca quelle che ora
   * possono muoversi (sotto o di lato in discesa c'è vuoto).
   * @returns {Array} massi appena staccati
   */
  wake(region, margin = 3) {
    const t = this.terrain;
    const w = t.width;
    const h = t.height;
    const data = t.data;
    const x0 = Math.max(0, Math.floor(region.minX) - margin);
    const y0 = Math.max(0, Math.floor(region.minY) - margin);
    const x1 = Math.min(w, Math.ceil(region.maxX) + margin);
    const y1 = Math.min(h, Math.ceil(region.maxY) + margin);
    const seen = new Set();
    const lifted = [];

    for (let sy = y0; sy < y1; sy++) {
      for (let sx = x0; sx < x1; sx++) {
        const start = sy * w + sx;
        if (data[start] !== TerrainMask.MARBLE || seen.has(start)) continue;

        const pixels = this.floodRock(start, seen);
        if (pixels.length < MIN_ROLLING_ROCK) continue;

        pixels.sort((a, b) => a - b);
        const exposed = this.exposure(pixels);
        const rock = this.makeRock(pixels);
        for (const p of pixels) data[p] = 0;
        if (this.canMove(rock)) {
          this.moving.push(rock);
          lifted.push(rock);
          continue;
        }
        if (exposed >= this.ground.loosen) {
          // Quasi tutta scoperta: la poca terra che la tiene si sbriciola
          const crumbled = this.crumbleAround(rock);
          if (this.canMove(rock)) {
            rock.crumbled = crumbled;
            this.moving.push(rock);
            lifted.push(rock);
            continue;
          }
          for (const p of crumbled) data[p] = TerrainMask.DIRT;
        }
        for (const p of pixels) data[p] = TerrainMask.MARBLE; // ancora incastrata
      }
    }
    return lifted;
  }

  /**
   * Tutta la roccia che contiene il pixel `start` (pixel di marmo collegati
   * in croce). Segna i pixel in `seen`.
   */
  floodRock(start, seen) {
    const t = this.terrain;
    const w = t.width;
    const h = t.height;
    const data = t.data;
    const pixels = [start];
    seen.add(start);
    for (let i = 0; i < pixels.length && pixels.length <= 6000; i++) {
      const p = pixels[i];
      const x = p % w;
      const neighbours = [
        x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1,
        p >= w ? p - w : -1, p + w < w * h ? p + w : -1
      ];
      for (const q of neighbours) {
        if (q >= 0 && data[q] === TerrainMask.MARBLE && !seen.has(q)) {
          seen.add(q);
          pixels.push(q);
        }
      }
    }
    return pixels;
  }

  /**
   * Un'esplosione in (x, y) scaglia via le pietre libere vicine, nella
   * direzione opposta al botto e un po' verso l'alto:
   * - i massi già in movimento ricevono la spinta
   * - le rocce ferme ma "libere" (scoperte per almeno BLAST.freeExposure
   *   del bordo e con spazio sopra) si staccano dal terreno e volano
   * Più sono vicine e piccole, più vanno lontano; poi cadono, rotolano e
   * si fermano come gli altri massi.
   * @param {number} radius - raggio dell'esplosione
   * @param {number} power - moltiplicatore della spinta dell'arma
   * @returns {Array} massi scagliati (justLifted = appena staccati dal terreno)
   */
  blast(x, y, radius, power = 1) {
    const reach = radius * BLAST.reachFactor;
    const thrown = [];
    const push = (rock) => {
      const rx = rock.ax + rock.cx;
      const ry = rock.ay + rock.cy;
      const dx = rx - x;
      const dy = ry - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const edge = reach + rock.radius;
      if (d >= edge) return false;
      // Le rocce piccole volano di più, i massi grandi di meno
      const mass = Math.max(0.5, Math.min(1.4, Math.sqrt(BLAST.referencePixels / rock.count)));
      const speed = BLAST.speed * Math.min(2, power) * (1 - d / edge) * mass;
      if (speed < BLAST.minSpeed) return false;
      const ux = d > 0 ? dx / d : 0;
      const uy = d > 0 ? dy / d : -1;
      rock.vx += ux * speed;
      rock.vy += Math.min(uy * speed, 0) - speed * BLAST.lift;
      rock.vy = Math.max(rock.vy, -BLAST.maxSpeed);
      rock.vx = Math.max(-BLAST.maxSpeed, Math.min(BLAST.maxSpeed, rock.vx));
      // Riparte da capo: può volare e rotolare ancora
      rock.ticks = 0;
      rock.still = 0;
      rock.reversals = 0;
      rock.boxTicks = 0;
      rock.boxX = rock.ax;
      rock.boxY = rock.ay;
      rock.crushed = [];
      return true;
    };

    for (const rock of this.moving) {
      if (!rock.held && push(rock)) thrown.push(rock);
    }

    // Rocce ferme nel terreno vicino al botto
    const t = this.terrain;
    const w = t.width;
    const data = t.data;
    const x0 = Math.max(0, Math.floor(x - reach));
    const x1 = Math.min(w, Math.ceil(x + reach));
    const y0 = Math.max(0, Math.floor(y - reach));
    const y1 = Math.min(t.height, Math.ceil(y + reach));
    const seen = new Set();
    for (let sy = y0; sy < y1; sy++) {
      for (let sx = x0; sx < x1; sx++) {
        const start = sy * w + sx;
        if (data[start] !== TerrainMask.MARBLE || seen.has(start)) continue;
        const pixels = this.floodRock(start, seen);
        if (pixels.length < MIN_ROLLING_ROCK) continue;
        pixels.sort((a, b) => a - b);
        if (this.exposure(pixels) < BLAST.freeExposure) continue; // sepolta: resta lì

        const rock = this.makeRock(pixels);
        for (const p of pixels) data[p] = 0;
        // Serve spazio sopra per partire (non è incastrata sotto una sporgenza)
        if (!this.isFree(rock, rock.ax, rock.ay - 2) || !push(rock)) {
          for (const p of pixels) data[p] = TerrainMask.MARBLE;
          continue;
        }
        rock.justLifted = true;
        this.moving.push(rock);
        thrown.push(rock);
      }
    }
    return thrown;
  }

  /**
   * Rocce ferme nel terreno (anche sepolte) col centro entro `range` px da
   * uno dei punti. Non cambia niente.
   * @returns {Array<{pixels:number[], x:number, y:number}>} dall'alto in basso
   */
  findNear(points, range) {
    const t = this.terrain;
    const w = t.width;
    const seen = new Set();
    const found = [];
    for (const point of points) {
      const x0 = Math.max(0, Math.floor(point.x - range));
      const x1 = Math.min(w, Math.ceil(point.x + range) + 1);
      const y0 = Math.max(0, Math.floor(point.y - range));
      const y1 = Math.min(t.height, Math.ceil(point.y + range) + 1);
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const start = sy * w + sx;
          if (t.data[start] !== TerrainMask.MARBLE || seen.has(start)) continue;
          const pixels = this.floodRock(start, seen);
          if (pixels.length < MIN_ROLLING_ROCK) continue;
          pixels.sort((a, b) => a - b);
          let x = 0;
          let y = 0;
          for (const p of pixels) {
            x += p % w;
            y += Math.floor(p / w);
          }
          x /= pixels.length;
          y /= pixels.length;
          const near = points.some(q => (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) <= range * range);
          if (near) found.push({ pixels, x, y });
        }
      }
    }
    return found.sort((a, b) => a.pixels[0] - b.pixels[0]);
  }

  /**
   * Stacca dal terreno una roccia trovata da findNear e la tiene ferma a
   * mezz'aria (held): step() la ignora finché non si chiama drop()
   */
  hold({ pixels }) {
    const rock = this.makeRock(pixels);
    for (const p of pixels) this.terrain.data[p] = 0;
    rock.held = true;
    this.moving.push(rock);
    return rock;
  }

  /**
   * Lascia cadere una roccia tenuta da hold(). La terra franata al suo posto
   * si sbriciola. @returns {boolean} true se ha tolto della terra
   */
  drop(rock) {
    const t = this.terrain;
    let cleared = false;
    for (let i = 0; i < rock.offsets.length; i += 2) {
      const y = rock.ay + rock.offsets[i + 1];
      if (y < 0) continue;
      const p = y * t.width + rock.ax + rock.offsets[i];
      if (t.data[p] !== TerrainMask.DIRT) continue;
      t.data[p] = 0;
      cleared = true;
    }
    rock.held = false;
    rock.boxX = rock.ax;
    rock.boxY = rock.ay;
    return cleared;
  }

  canMove(rock) {
    return this.isFree(rock, rock.ax, rock.ay + 1) || !!this.slope(rock);
  }

  /**
   * Quanta parte del bordo della roccia tocca il vuoto (0..1) invece della
   * terra. Se la roccia è appesa (sotto è quasi tutta vuota) conta il doppio:
   * il marmo è pesante e la terra di lato non basta a tenerlo.
   */
  exposure(pixels) {
    const t = this.terrain;
    const w = t.width;
    const data = t.data;
    let open = 0;
    let held = 0;
    let bottom = 0;   // pixel del fondo della roccia (sotto non c'è marmo)
    let resting = 0;  // ...di cui appoggiati sulla terra
    for (const p of pixels) {
      const x = p % w;
      const y = (p - x) / w;
      if (y < t.height - 1 && data[p + w] !== TerrainMask.MARBLE) {
        bottom++;
        if (data[p + w] !== 0) resting++;
      }
      const around = [
        x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1,
        y > 0 ? p - w : -1, y < t.height - 1 ? p + w : -1
      ];
      for (const q of around) {
        if (q < 0 || data[q] === TerrainMask.MARBLE) continue;
        if (data[q] === 0) open++;
        else held++;
      }
    }
    if (open + held === 0) return 0;
    const exposed = open / (open + held);
    // Appesa quasi solo di lato (sotto è vuota): la terra la tiene la metà
    return bottom > 0 && resting / bottom < 0.25 ? Math.min(1, exposed * 2) : exposed;
  }

  /**
   * Toglie la terra (non il marmo) entro LOOSEN_SHELL pixel dalla roccia,
   * di lato e sopra (non sotto). @returns {number[]} pixel tolti
   */
  crumbleAround(rock) {
    const t = this.terrain;
    const w = t.width;
    const data = t.data;
    const o = rock.offsets;
    const removed = [];
    const d = LOOSEN_SHELL;
    // Fondo della roccia colonna per colonna: la terra sotto il fondo la
    // regge e non si sbriciola (fuori dalle colonne vale la più vicina)
    const bottom = new Int32Array(rock.width).fill(-1);
    for (let i = 0; i < o.length; i += 2) bottom[o[i]] = Math.max(bottom[o[i]], o[i + 1]);
    const bottomAt = (x) => {
      const c = Math.max(0, Math.min(rock.width - 1, x - rock.ax));
      return rock.ay + bottom[c];
    };
    for (let i = 0; i < o.length; i += 2) {
      const rx = rock.ax + o[i];
      const ry = rock.ay + o[i + 1];
      for (let y = ry - d; y <= ry + d; y++) {
        if (y < 0 || y >= t.height) continue;
        for (let x = rx - d; x <= rx + d; x++) {
          if (x < 0 || x >= w) continue;
          const q = y * w + x;
          if (data[q] !== TerrainMask.DIRT || y > bottomAt(x)) continue;
          data[q] = 0;
          removed.push(q);
        }
      }
    }
    return removed;
  }

  makeRock(pixels) {
    const w = this.terrain.width;
    let minX = w, minY = this.terrain.height, maxX = 0, maxY = 0;
    for (const p of pixels) {
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const offsets = new Int16Array(pixels.length * 2);
    let sx = 0, sy = 0;
    pixels.forEach((p, i) => {
      const x = p % w;
      const y = (p - x) / w;
      offsets[i * 2] = x - minX;
      offsets[i * 2 + 1] = y - minY;
      sx += x - minX;
      sy += y - minY;
    });
    return {
      id: this.nextId++,
      from: pixels,                  // dove era nella maschera (per la grafica)
      offsets,
      count: pixels.length,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      cx: sx / pixels.length,        // baricentro rispetto all'àncora
      cy: sy / pixels.length,
      radius: Math.max(1, Math.sqrt(pixels.length / Math.PI)),
      startX: minX, startY: minY,
      ax: minX, ay: minY,            // àncora (angolo in alto a sinistra)
      fx: 0, fy: 0,                  // frazioni di pixel accumulate
      vx: 0, vy: 0,
      angle: 0,                      // rotazione (radianti, + = orario)
      ticks: 0,
      still: 0,
      reversals: 0,
      boxX: minX, boxY: minY,        // quadratino della vibrazione (vedi JITTER_TICKS)
      boxTicks: 0,
      crushed: []
    };
  }

  /**
   * True se il masso con l'àncora in (ax, ay) non tocca terra né i bordi
   */
  isFree(rock, ax, ay) {
    const t = this.terrain;
    const w = t.width;
    const o = rock.offsets;
    for (let i = 0; i < o.length; i += 2) {
      const x = ax + o[i];
      const y = ay + o[i + 1];
      if (x < 0 || x >= w) return false;
      if (y < 0 || y >= t.height) continue;
      if (t.data[y * w + x] !== 0) return false;
    }
    return true;
  }

  /**
   * Il masso appoggiato è su una discesa? Cerca di quanti pixel dovrebbe
   * spostarsi di lato per poter scendere di uno.
   * @returns {{dir:number, k:number}|null} dir = -1 sinistra / 1 destra, k = 1 ripido ... slopeReach dolce
   */
  slope(rock) {
    let best = null;
    // Prima la direzione in cui sta già andando
    const first = rock.vx < 0 ? -1 : rock.vx > 0 ? 1 : (rock.id % 2 === 0 ? 1 : -1);
    for (const dir of [first, -first]) {
      for (let k = 1; k <= this.ground.slopeReach; k++) {
        if (!this.isFree(rock, rock.ax + dir * (k - 1), rock.ay)) break; // una parete in mezzo
        if (this.isFree(rock, rock.ax + dir * k, rock.ay + 1)) {
          if (!best || k < best.k) best = { dir, k };
          break;
        }
      }
    }
    if (best) return best;

    // In bilico: si appoggia solo da una parte del baricentro (su uno
    // spigolo) e dall'altra c'è vuoto: si inclina e scivola giù da quella parte
    const tip = this.tipDirection(rock);
    if (tip !== 0 && this.isFree(rock, rock.ax + tip, rock.ay)) return { dir: tip, k: 1 };
    return null;
  }

  /**
   * -1 / 1 se il masso poggia solo a destra / sinistra del baricentro, 0 se no
   */
  tipDirection(rock) {
    const t = this.terrain;
    const w = t.width;
    const o = rock.offsets;
    const center = rock.ax + rock.cx;
    let left = 0;
    let right = 0;
    for (let i = 0; i < o.length; i += 2) {
      const x = rock.ax + o[i];
      const y = rock.ay + o[i + 1] + 1;
      if (y < 0 || y >= t.height || x < 0 || x >= w || t.data[y * w + x] === 0) continue;
      if (x < center - 1) left++;
      else if (x > center + 1) right++;
      else return 0; // appoggiato sotto il baricentro: sta su
    }
    if (left > 0 && right === 0) return 1;
    if (right > 0 && left === 0) return -1;
    return 0;
  }

  /**
   * Sposta il masso di un pixel in verticale (dir = 1 giù, -1 su)
   */
  stepY(rock, dir) {
    if (!this.isFree(rock, rock.ax, rock.ay + dir)) return false;
    rock.ay += dir;
    return true;
  }

  /**
   * Sposta il masso di un pixel di lato; se appoggiato può superare un
   * gradino di 1 pixel e resta attaccato alla discesa.
   */
  stepX(rock, dir, grounded) {
    if (this.isFree(rock, rock.ax + dir, rock.ay)) {
      rock.ax += dir;
      if (grounded && this.isFree(rock, rock.ax, rock.ay + 1) && !this.isFree(rock, rock.ax, rock.ay + 2)) {
        rock.ay += 1; // segue la discesa
      }
      return true;
    }
    if (grounded && Math.abs(rock.vx) > 30 && this.isFree(rock, rock.ax + dir, rock.ay - 1)) {
      rock.ax += dir;
      rock.ay -= 1; // rotola sopra un gradino di un pixel...
      // ...e salire costa: perde l'energia di un pixel di altezza
      const lift = 2 * GRAVITY * (this.ground.rolling ? 5 / 7 : 1);
      rock.vx = Math.sign(rock.vx) * Math.sqrt(Math.max(0, rock.vx * rock.vx - lift));
      return true;
    }
    return false;
  }

  /**
   * Un passo (1/60 s) per tutti i massi in movimento.
   * @param {Array} beetles - per lo schiacciamento
   * @returns {{crushes:Array, landed:Array, sank:Array, bumps:Array}}
   */
  step(beetles = []) {
    const out = { crushes: [], landed: [], sank: [], bumps: [] };
    if (this.moving.length === 0) return out;
    const g = this.ground;

    this.moving = this.moving.filter(rock => {
      if (rock.held) return true; // sollevata con la forza mentale
      rock.ticks++;
      const fromX = rock.ax;
      const fromY = rock.ay;
      let grounded = !this.isFree(rock, rock.ax, rock.ay + 1);

      // --- Forze -------------------------------------------------------
      let pull = 0;     // spinta della discesa (px/s², con il segno)
      let grip = 0;     // attrito massimo (px/s²)
      if (!grounded) {
        rock.vy = Math.min(rock.vy + GRAVITY * SIM_DT, MAX_FALL_SPEED);
      } else {
        if (rock.vy > 0) rock.vy = 0;
        const s = this.slope(rock);
        let sin = 0;
        let cos = 1;
        if (s) {
          const len = Math.sqrt(1 + s.k * s.k);
          sin = 1 / len;
          cos = s.k / len;
          pull = s.dir * GRAVITY * sin * (g.rolling ? 5 / 7 : 1);
        }
        grip = GRAVITY * g.friction * cos;
        // L'attrito frena sempre (senza invertire il moto)
        if (rock.vx !== 0) {
          const brake = grip * SIM_DT;
          rock.vx = Math.abs(rock.vx) <= brake ? 0 : rock.vx - Math.sign(rock.vx) * brake;
        }
        // Parte (o continua) solo se la discesa vince l'attrito da fermo
        const before = rock.vx;
        if (rock.vx !== 0 || Math.abs(pull) > grip) rock.vx += pull * SIM_DT;
        // Dondola in fondo a una buca: ogni inversione conta
        if (before !== 0 && Math.sign(rock.vx) === -Math.sign(before)) rock.reversals++;
      }

      // --- Movimento di lato -------------------------------------------
      rock.fx += rock.vx * SIM_DT;
      let movedX = 0;
      while (Math.abs(rock.fx) >= 1) {
        const dir = rock.fx > 0 ? 1 : -1;
        if (!this.stepX(rock, dir, grounded)) {
          if (Math.abs(rock.vx) > 60) out.bumps.push({ id: rock.id, strength: Math.min(1, Math.abs(rock.vx) / 400) });
          if (rock.vx !== 0 && g.bounce > 0) rock.reversals++;
          rock.vx = -rock.vx * g.bounce;
          rock.fx = 0;
          break;
        }
        rock.fx -= dir;
        movedX += dir;
      }
      // Gira mentre rotola (nel fango scivola e gira poco)
      rock.angle += movedX / rock.radius * (g.rolling ? 1 : 0.3);

      // --- Movimento in verticale --------------------------------------
      const fallSpeed = Math.abs(rock.vy); // prima di toccare terra: chi sta sotto viene schiacciato lo stesso
      if (!grounded || rock.vy < 0) {
        rock.fy += rock.vy * SIM_DT;
        while (Math.abs(rock.fy) >= 1) {
          const dir = rock.fy > 0 ? 1 : -1;
          if (!this.stepY(rock, dir)) {
            if (dir > 0) {
              // Atterra: rimbalza un poco solo sul terreno asciutto e se cade forte
              if (rock.vy > 150) out.bumps.push({ id: rock.id, strength: Math.min(1, rock.vy / 600) });
              rock.vy = rock.vy > 250 ? -rock.vy * g.bounce * 0.6 : 0;
            } else {
              rock.vy = 0;
            }
            rock.fy = 0;
            break;
          }
          rock.fy -= dir;
        }
      }

      // --- Acqua --------------------------------------------------------
      if (rock.ay + rock.cy > this.waterLevel || rock.ay >= this.terrain.height) {
        out.sank.push(rock);
        return false;
      }

      // --- Schiacciamento -----------------------------------------------
      const vy = Math.max(fallSpeed, Math.abs(rock.vy));
      const speed = Math.sqrt(rock.vx * rock.vx + vy * vy);
      if (speed >= CRUSH_MIN_SPEED) {
        for (const beetle of beetles) {
          if (!beetle.isAlive() || rock.crushed.includes(beetle.id)) continue;
          if (this.touches(rock, beetle)) {
            rock.crushed.push(beetle.id);
            out.crushes.push({ rock, beetle, percent: rockCrushPercent(rock.count) });
          }
        }
      }

      // --- Fermo? ---------------------------------------------------------
      // Fermo (appoggiato e nello stesso pixel) per un po': torna terreno.
      // Conta la posizione, non la velocità: un masso che spinge contro una
      // parete senza spostarsi è fermo anche se "vorrebbe" andare.
      grounded = !this.isFree(rock, rock.ax, rock.ay + 1);
      const resting = grounded && rock.ax === fromX && rock.ay === fromY;
      rock.still = resting ? rock.still + 1 : 0;
      // Vibra sul posto? (resta in un quadratino senza andare da nessuna parte)
      if (Math.abs(rock.ax - rock.boxX) <= JITTER_BOX && Math.abs(rock.ay - rock.boxY) <= JITTER_BOX) {
        rock.boxTicks++;
      } else {
        rock.boxX = rock.ax;
        rock.boxY = rock.ay;
        rock.boxTicks = 0;
      }
      const jittering = rock.boxTicks >= JITTER_TICKS && this.canSettleHere(rock);
      if (rock.still >= REST_TICKS || rock.ticks >= MAX_ROCK_TICKS || jittering ||
          (grounded && rock.reversals >= MAX_REVERSALS)) {
        out.landed.push(this.settle(rock));
        return false;
      }
      return true;
    });
    return out;
  }

  /**
   * Un masso che vibra si può fermare dove si trova? Sì se è appoggiato
   * (sotto c'è qualcosa) oppure incastrato tra due pareti; in volo libero
   * (sta solo salendo e scendendo) no: deve prima cadere.
   */
  canSettleHere(rock) {
    if (!this.isFree(rock, rock.ax, rock.ay + 1)) return true;
    return !this.isFree(rock, rock.ax - 1, rock.ay) && !this.isFree(rock, rock.ax + 1, rock.ay);
  }

  /**
   * True se il masso tocca il rettangolo dello scarafaggio
   */
  touches(rock, beetle) {
    const left = beetle.position.x - beetle.width / 2;
    const right = beetle.position.x + beetle.width / 2;
    const top = beetle.position.y - beetle.height;
    const bottom = beetle.position.y;
    if (rock.ax + rock.width <= left || rock.ax >= right ||
        rock.ay + rock.height <= top || rock.ay >= bottom) return false;
    const o = rock.offsets;
    for (let i = 0; i < o.length; i += 2) {
      const x = rock.ax + o[i];
      const y = rock.ay + o[i + 1];
      if (x >= left && x < right && y >= top && y < bottom) return true;
    }
    return false;
  }

  /**
   * Rimette il masso fermo nella maschera. Se ha rotolato lo gira del
   * quarto di giro più vicino (se ci sta).
   * @returns {{rock, from:number[], to:number[], minX, minY, maxX, maxY, quarter:number}}
   */
  settle(rock) {
    const t = this.terrain;
    const w = t.width;
    const o = rock.offsets;
    let quarter = ((Math.round(rock.angle / (Math.PI / 2)) % 4) + 4) % 4;
    const rcx = Math.round(rock.cx);
    const rcy = Math.round(rock.cy);

    const place = (q) => {
      const cells = new Array(rock.count);
      for (let i = 0; i < rock.count; i++) {
        const dx = o[i * 2] - rcx;
        const dy = o[i * 2 + 1] - rcy;
        let rx = dx, ry = dy;
        if (q === 1) { rx = -dy; ry = dx; }
        else if (q === 2) { rx = -dx; ry = -dy; }
        else if (q === 3) { rx = dy; ry = -dx; }
        const x = rock.ax + rcx + rx;
        const y = rock.ay + rcy + ry;
        if (x < 0 || x >= w) return null;
        if (y < 0 || y >= t.height) { cells[i] = -1; continue; }
        const p = y * w + x;
        if (t.data[p] !== 0) return null;
        cells[i] = p;
      }
      return cells;
    };

    let to = quarter ? place(quarter) : null;
    if (!to) { quarter = 0; to = place(0); }
    if (!to) {
      // Non dovrebbe succedere (si muove solo dove c'è posto): rimette i
      // pixel che trovano spazio
      to = [];
      for (let i = 0; i < rock.count; i++) {
        const x = rock.ax + o[i * 2];
        const y = rock.ay + o[i * 2 + 1];
        const p = y * w + x;
        to.push(x >= 0 && x < w && y >= 0 && y < t.height && t.data[p] === 0 ? p : -1);
      }
    }

    let minX = w, minY = t.height, maxX = 0, maxY = 0;
    for (const p of to) {
      if (p < 0) continue;
      t.data[p] = TerrainMask.MARBLE;
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x + 1 > maxX) maxX = x + 1;
      if (y < minY) minY = y;
      if (y + 1 > maxY) maxY = y + 1;
    }
    return { rock, from: rock.from, to, minX, minY, maxX, maxY, quarter };
  }
}
