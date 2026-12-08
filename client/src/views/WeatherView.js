import { DeterministicRandom } from '../utils/DeterministicRandom.js';

/**
 * Neve (solo grafica, vedi sim/Weather.js): fiocchi bianchi che scendono piano
 * ondeggiando e spariscono quando toccano il terreno o l'acqua; cielo e
 * terreno imbiancati sono nello sfondo e in TerrainRenderer.
 *
 * Pioggia con temporale (solo grafica, vedi sim/Weather.js):
 * - (cielo più scuro e banco di nuvole grigie: nello sfondo, vedi BackgroundRenderer.js)
 * - lampi sullo sfondo: un fulmine dietro le nuvole e il cielo che si illumina
 * - gocce di pioggia che cadono e schizzano sul terreno e sull'acqua
 *
 * Per non disturbare il gioco: il lampo illumina solo lo sfondo (il terreno,
 * gli scarafaggi e le scritte restano uguali), le gocce sono sottili e
 * semitrasparenti e passano DIETRO agli scarafaggi.
 * Prestazioni: due Graphics ridisegnati a ogni fotogramma (gocce e schizzi),
 * con un solo tratto per tutte le gocce; il lampo è un rettangolo nascosto
 * per quasi tutto il tempo; il cielo scuro è dentro la texture dello sfondo.
 */

const DEPTH_BOLT = -5.5;    // fulmine: esce da dietro le nuvole
const DEPTH_FLASH = -4.5;   // lampo: sopra le nuvole, sotto il terreno (0)
const DEPTH_RAIN = 9;       // sopra terreno e casse, sotto gli scarafaggi (10)

const DROP_SPEED = 620;     // pixel al secondo
const FLAKE_SPEED = 55;     // pixel al secondo (i fiocchi scendono piano)

export class WeatherView {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} weather - risultato di weatherForSeed
   * @param {object} options
   * @param {number} options.width
   * @param {number} options.height
   * @param {number} options.waterLevel
   * @param {number} options.seed
   * @param {object} [options.terrain] - TerrainMask, per far schizzare le gocce sul terreno
   * @param {Function} [options.onThunder] - chiamata col tuono: (distanza 0..1) => void
   */
  constructor(scene, weather, { width, height, waterLevel, seed, terrain = null, onThunder = null }) {
    this.scene = scene;
    this.weather = weather;
    this.width = width;
    this.height = height;
    this.waterLevel = waterLevel;
    this.terrain = terrain;
    this.onThunder = onThunder;
    this.rng = new DeterministicRandom(seed + 9157);
    this.objects = [];

    if (weather.snowy) {
      this.time = 0;
      this.snow = this.track(scene.add.graphics().setDepth(DEPTH_RAIN));
      const count = Math.round(90 + 130 * weather.intensity);
      this.flakes = [];
      for (let i = 0; i < count; i++) {
        this.flakes.push(this.newFlake(this.rng.nextFloat(-20, waterLevel)));
      }
      return;
    }
    if (!weather.rainy) return;

    // Cielo coperto e banco di nuvole sono disegnati nello sfondo (BackgroundRenderer.js)

    // Lampi
    this.bolt = this.track(scene.add.graphics().setDepth(DEPTH_BOLT));
    this.flash = this.track(scene.add.rectangle(0, 0, width, height, 0xe8f0ff, 1)
      .setOrigin(0, 0).setDepth(DEPTH_FLASH).setAlpha(0));
    this.flashTime = -1;      // ms dall'ultimo lampo (-1 = nessuno in corso)
    this.thunderAt = -1;      // ms che mancano al tuono
    this.thunderDistance = 0;
    this.nextLightning = 2500 + this.rng.nextFloat(0, weather.lightningEveryMs);

    // Pioggia
    this.rain = this.track(scene.add.graphics().setDepth(DEPTH_RAIN));
    this.splashes = this.track(scene.add.graphics().setDepth(DEPTH_RAIN));
    this.splashList = [];
    const count = Math.round(110 + 150 * weather.intensity);
    this.drops = [];
    for (let i = 0; i < count; i++) {
      this.drops.push(this.newDrop(this.rng.nextFloat(-20, waterLevel)));
    }
  }

  track(object) {
    this.objects.push(object);
    return object;
  }

  newFlake(y = this.rng.nextFloat(-30, -5)) {
    const size = this.rng.nextFloat(1, 2.6);
    return {
      x: this.rng.nextFloat(-40, this.width + 40),
      y,
      size,
      // i fiocchi più grandi sono "più vicini": scendono un po' più veloci
      speed: FLAKE_SPEED * this.rng.nextFloat(0.7, 1.1) * (0.7 + size * 0.2),
      phase: this.rng.nextFloat(0, Math.PI * 2),
      sway: this.rng.nextFloat(8, 22),
      alpha: this.rng.nextFloat(0.55, 0.95)
    };
  }

  newDrop(y = this.rng.nextFloat(-60, -10)) {
    return {
      x: this.rng.nextFloat(-60, this.width + 60),
      y,
      len: this.rng.nextFloat(8, 15),
      speed: DROP_SPEED * this.rng.nextFloat(0.85, 1.15)
    };
  }

  /** Un fulmine a zig-zag, con qualche ramo, dalle nuvole verso le colline */
  drawBolt() {
    const g = this.bolt;
    g.clear();
    const rng = this.rng;
    let x = rng.nextFloat(this.width * 0.08, this.width * 0.92);
    let y = 8;
    const bottom = this.height * rng.nextFloat(0.45, 0.6);
    const points = [[x, y]];
    while (y < bottom) {
      y += rng.nextFloat(12, 26);
      x += rng.nextFloat(-18, 18);
      points.push([x, y]);
    }
    const branches = [];
    for (let i = 2; i < points.length - 2; i++) {
      if (!rng.nextBool(0.25)) continue;
      let [bx, by] = points[i];
      const dir = rng.nextBool() ? 1 : -1;
      const branch = [[bx, by]];
      for (let k = 0; k < rng.nextInt(2, 5); k++) {
        bx += dir * rng.nextFloat(6, 18);
        by += rng.nextFloat(8, 18);
        branch.push([bx, by]);
      }
      branches.push(branch);
    }
    const stroke = (pts, width, color, alpha) => {
      g.lineStyle(width, color, alpha);
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.strokePath();
    };
    // alone azzurro e anima bianca
    stroke(points, 7, 0x9fc3ff, 0.35);
    branches.forEach(b => stroke(b, 4, 0x9fc3ff, 0.3));
    stroke(points, 2.5, 0xffffff, 0.95);
    branches.forEach(b => stroke(b, 1.5, 0xffffff, 0.8));
  }

  startLightning() {
    this.drawBolt();
    this.flashTime = 0;
    // Il tuono arriva dopo: più il lampo è lontano, più tardi e più piano
    this.thunderDistance = this.rng.next();
    this.thunderAt = 250 + this.thunderDistance * 1800;
    // Prossimo lampo: tra metà e una volta e mezzo la pausa media
    this.nextLightning = this.weather.lightningEveryMs * this.rng.nextFloat(0.5, 1.5);
  }

  /** Lampo: due bagliori veloci che si spengono in meno di mezzo secondo */
  flashAlpha(t) {
    const peak = 0.22 + 0.12 * this.weather.intensity;
    if (t < 70) return peak;
    if (t < 130) return peak * 0.15;
    if (t < 190) return peak * 0.8;
    return Math.max(0, peak * 0.8 * (1 - (t - 190) / 260));
  }

  /**
   * @param {number} delta - millisecondi dal fotogramma precedente
   */
  update(delta) {
    if (this.weather.snowy) {
      this.updateSnow(Math.min(delta, 100) / 1000);
      return;
    }
    if (!this.weather.rainy) return;
    const dt = Math.min(delta, 100);
    this.updateLightning(dt);
    this.updateRain(dt / 1000);
  }

  updateLightning(dt) {
    this.nextLightning -= dt;
    if (this.nextLightning <= 0) this.startLightning();

    if (this.flashTime >= 0) {
      this.flashTime += dt;
      const alpha = this.flashAlpha(this.flashTime);
      this.flash.setAlpha(alpha);
      this.bolt.setAlpha(this.flashTime < 70 || (this.flashTime > 130 && this.flashTime < 260) ? 1 : 0);
      if (alpha <= 0 && this.flashTime > 260) {
        this.flashTime = -1;
        this.flash.setAlpha(0);
        this.bolt.clear();
      }
    }
    if (this.thunderAt >= 0) {
      this.thunderAt -= dt;
      if (this.thunderAt < 0 && this.onThunder) this.onThunder(this.thunderDistance);
    }
  }

  updateRain(seconds) {
    const windX = this.weather.wind * DROP_SPEED;
    const slant = this.weather.wind;
    const rain = this.rain;
    rain.clear();
    rain.lineStyle(1.2, 0xc8d8ee, 0.32 + 0.12 * this.weather.intensity);
    rain.beginPath();
    for (const drop of this.drops) {
      drop.y += drop.speed * seconds;
      drop.x += windX * seconds * (drop.speed / DROP_SPEED);
      const landed = drop.y >= this.waterLevel || this.hitsGround(drop.x, drop.y);
      if (landed) {
        if (this.splashList.length < 80) this.splashList.push({ x: drop.x, y: Math.min(drop.y, this.waterLevel), t: 0 });
        Object.assign(drop, this.newDrop());
        continue;
      }
      if (drop.x < -80) drop.x += this.width + 140;
      else if (drop.x > this.width + 80) drop.x -= this.width + 140;
      rain.moveTo(drop.x, drop.y);
      rain.lineTo(drop.x - slant * drop.len, drop.y - drop.len);
    }
    rain.strokePath();

    // Schizzi: due trattini che si aprono a V e spariscono
    const splashes = this.splashes;
    splashes.clear();
    splashes.lineStyle(1, 0xd8e6f6, 0.5);
    splashes.beginPath();
    this.splashList = this.splashList.filter(s => (s.t += seconds) < 0.14);
    for (const s of this.splashList) {
      const r = 2 + s.t * 30;
      splashes.moveTo(s.x - 1, s.y);
      splashes.lineTo(s.x - r, s.y - r * 0.6);
      splashes.moveTo(s.x + 1, s.y);
      splashes.lineTo(s.x + r, s.y - r * 0.6);
    }
    splashes.strokePath();
  }

  updateSnow(seconds) {
    this.time += seconds;
    const windX = this.weather.wind * 70;
    const snow = this.snow;
    snow.clear();
    for (const flake of this.flakes) {
      flake.y += flake.speed * seconds;
      flake.x += windX * seconds;
      // Ondeggia a destra e a sinistra mentre scende
      const x = flake.x + Math.sin(this.time * 1.3 + flake.phase) * flake.sway;
      if (flake.y >= this.waterLevel || this.hitsGround(x, flake.y)) {
        Object.assign(flake, this.newFlake());
        continue;
      }
      if (flake.x < -60) flake.x += this.width + 100;
      else if (flake.x > this.width + 60) flake.x -= this.width + 100;
      snow.fillStyle(0xffffff, flake.alpha);
      snow.fillCircle(x, flake.y, flake.size);
    }
  }

  hitsGround(x, y) {
    if (!this.terrain) return false;
    const ix = Math.round(x);
    if (ix < 0 || ix >= this.width) return false;
    return this.terrain.isSolid(ix, Math.round(y));
  }

  destroy() {
    this.objects.forEach(o => o.destroy());
    this.objects = [];
    this.drops = [];
    this.flakes = [];
  }
}
