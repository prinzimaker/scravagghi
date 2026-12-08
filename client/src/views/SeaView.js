import { DeterministicRandom } from '../utils/DeterministicRandom.js';

/**
 * Mare in tempesta fra le due isole (solo grafica, vedi sim/Scenario.js).
 *
 * - Onde: due strati (uno più scuro dietro, uno davanti con la cresta di
 *   schiuma) che si muovono in direzioni diverse. Sono disegnati DAVANTI al
 *   terreno e agli scarafaggi: chi cade in acqua sparisce fra le onde, e la
 *   parte delle isole sotto il pelo dell'acqua resta sommersa.
 * - Spruzzi: ogni tanto un'onda sbatte sulla spiaggia di un'isola.
 * - Tuffo: quando uno scarafaggio annega (o una bomba cade in mare) schizza
 *   l'acqua (splash).
 *
 * Per la simulazione il mare è piatto (la riga waterLevel): le onde sono alte
 * pochi pixel e non cambiano niente nel gioco.
 * Prestazioni: due Graphics ridisegnati a ogni fotogramma con un poligono
 * per strato (un punto ogni 8 pixel) e pochi spruzzi.
 */

const DEPTH_SEA = 10.8;   // sopra scarafaggi (10) e formiche (10.5), sotto barre della vita (11)
const STEP = 8;           // pixel fra due punti dell'onda
const GRAVITY = 600;      // pixel/s² per gli spruzzi

export class SeaView {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} options
   * @param {number} options.width
   * @param {number} options.height
   * @param {number} options.waterLevel
   * @param {number} options.seed
   * @param {object} options.terrain - TerrainMask: dove sono le spiagge
   * @param {number} [options.intensity=1] - forza della tempesta (0,85..1)
   * @param {number} [options.wind=0] - le onde corrono nel verso del vento
   */
  constructor(scene, { width, height, waterLevel, seed, terrain, intensity = 1, wind = 0 }) {
    this.scene = scene;
    this.width = width;
    this.height = height;
    this.waterLevel = waterLevel;
    this.terrain = terrain;
    this.amplitude = 6 + 6 * intensity;
    this.dir = wind < 0 ? -1 : 1;
    this.rng = new DeterministicRandom(seed + 4471);
    this.time = 0;
    this.drops = [];
    this.nextSpray = 600;

    this.back = scene.add.graphics().setDepth(DEPTH_SEA);
    this.front = scene.add.graphics().setDepth(DEPTH_SEA + 0.05);
    this.spray = scene.add.graphics().setDepth(DEPTH_SEA + 0.1);
  }

  /** Altezza dell'onda (pixel, negativa = sopra il pelo dell'acqua) */
  wave(x, layer) {
    const t = this.time;
    const a = this.amplitude;
    if (layer === 0) {
      return -a * 0.9 - a * 0.7 * Math.sin(x * 0.021 - t * 1.7 * this.dir) - a * 0.35 * Math.sin(x * 0.053 + t * 2.3);
    }
    // Davanti: onde più corte e "a punta" (cresta), che corrono col vento
    const s = Math.sin(x * 0.034 - t * 2.6 * this.dir + 1.3);
    const crest = s * Math.abs(s); // più appuntita in alto
    return a * 0.2 - a * 0.85 * crest - a * 0.3 * Math.sin(x * 0.09 - t * 3.1);
  }

  /** Spiagge: colonne dove la terra arriva a toccare il pelo dell'acqua */
  shoreColumns() {
    const cols = [];
    const y = this.waterLevel - 3;
    for (let x = 1; x < this.width - 1; x++) {
      const here = this.terrain.isSolid(x, y);
      if (here && (!this.terrain.isSolid(x - 1, y) || !this.terrain.isSolid(x + 1, y))) cols.push(x);
    }
    return cols;
  }

  /**
   * Tuffo: l'acqua schizza in x
   * @param {number} x
   * @param {number} [strength=1]
   */
  splash(x, strength = 1) {
    const n = Math.round(14 * strength);
    for (let i = 0; i < n; i++) {
      this.drops.push({
        x: x + this.rng.nextFloat(-8, 8),
        y: this.waterLevel - 2,
        vx: this.rng.nextFloat(-90, 90) * strength,
        vy: -this.rng.nextFloat(160, 330) * strength,
        r: this.rng.nextFloat(1.5, 3.2),
        life: 0
      });
    }
  }

  update(delta) {
    const dt = Math.min(delta, 50) / 1000;
    this.time += dt;
    const wl = this.waterLevel;
    const h = this.height;

    // Strato dietro: acqua scura
    const back = this.back;
    back.clear();
    back.fillStyle(0x1d4a63, 0.88);
    back.beginPath();
    back.moveTo(0, h);
    for (let x = 0; x <= this.width + STEP; x += STEP) back.lineTo(x, wl + this.wave(x, 0));
    back.lineTo(this.width + STEP, h);
    back.closePath();
    back.fillPath();

    // Strato davanti: più chiaro, con la cresta di schiuma
    const front = this.front;
    front.clear();
    front.fillStyle(0x2c6a80, 0.82);
    front.beginPath();
    front.moveTo(0, h);
    const crest = [];
    for (let x = 0; x <= this.width + STEP; x += STEP) {
      const y = wl + this.wave(x, 1) + 4;
      crest.push(x, y);
      front.lineTo(x, y);
    }
    front.lineTo(this.width + STEP, h);
    front.closePath();
    front.fillPath();
    // Fondo più scuro (profondità)
    front.fillStyle(0x0c2433, 0.45);
    front.fillRect(0, wl + 26, this.width, h - wl - 26);
    // Schiuma sulle creste: dove l'onda è più alta
    front.lineStyle(3, 0xe8f4f8, 0.9);
    for (let i = 2; i < crest.length - 2; i += 2) {
      const y = crest[i + 1];
      if (y < wl - this.amplitude * 0.35) front.lineBetween(crest[i - 2], crest[i - 1], crest[i], y);
    }
    front.lineStyle(1, 0xbfe0ea, 0.35);
    for (let x = 0; x < this.width; x += 46) {
      const y = wl + 12 + Math.sin(x * 0.7 + this.time * 1.3) * 4;
      front.lineBetween(x + ((this.time * 30 * this.dir) % 46), y, x + 18 + ((this.time * 30 * this.dir) % 46), y);
    }

    // Spruzzi sulle spiagge, ogni tanto
    this.nextSpray -= delta;
    if (this.nextSpray <= 0) {
      this.nextSpray = this.rng.nextFloat(500, 1400);
      const cols = this.shoreColumns();
      if (cols.length > 0) this.splash(cols[this.rng.nextInt(0, cols.length)], this.rng.nextFloat(0.4, 0.75));
    }

    // Gocce degli spruzzi
    const spray = this.spray;
    spray.clear();
    spray.fillStyle(0xeaf6fb, 0.9);
    this.drops = this.drops.filter(d => {
      d.life += dt;
      d.vy += GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.vy > 0 && d.y > wl + 4) return false;
      spray.fillCircle(d.x, d.y, d.r);
      return true;
    });
  }

  destroy() {
    for (const g of [this.back, this.front, this.spray]) if (g) g.destroy();
    this.drops = [];
  }
}
