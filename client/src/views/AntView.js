import { ANT_WIDTH, ANT_HEIGHT } from '../sim/Ants.js';

/**
 * Disegno delle formiche (la logica è in sim/Ants.js).
 * Un solo Graphics ridisegnato a ogni frame: anche con tante formiche costa poco.
 * Stanno davanti agli scarafaggi, così si vedono quando li mordono.
 *
 * La formica è sempre disegnata con le zampe sul terreno: il corpo è ruotato
 * secondo la direzione in cui cammina lungo il contorno (in piano, su una
 * parete, a testa in giù sotto una sporgenza).
 */
export class AntView {
  constructor(scene) {
    this.scene = scene;
    this.graphics = scene.add.graphics();
    this.graphics.setDepth(10.5);
    this.time = 0;
  }

  /**
   * @param {Array} ants - sim.ants.ants
   * @param {number} delta - ms dall'ultimo frame
   */
  draw(ants, delta = 16) {
    this.time += delta;
    const g = this.graphics;
    g.clear();
    if (!ants || ants.length === 0) return;
    for (const ant of ants) this.drawAnt(g, ant, Math.floor(this.time / 80 + ant.id) % 2);
  }

  drawAnt(g, ant, step) {
    // Avanti (f) e "giù verso il terreno" (v): il terreno è dal lato della mano
    let fx = ant.fx;
    let fy = ant.fy;
    const len = Math.hypot(fx, fy) || 1;
    fx /= len;
    fy /= len;
    const vx = ant.hand > 0 ? -fy : fy;
    const vy = ant.hand > 0 ? fx : -fx;
    // I piedi toccano il bordo del pixel pieno accanto
    const ox = ant.x + 0.5 + vx * 0.5;
    const oy = ant.y + 0.5 + vy * 0.5;
    // Punto locale (a avanti, b verso il terreno) → schermo
    const P = (a, b) => [ox + a * fx + b * vx, oy + a * fy + b * vy];
    const line = (a1, b1, a2, b2) => {
      const [x1, y1] = P(a1, b1);
      const [x2, y2] = P(a2, b2);
      g.lineBetween(x1, y1, x2, y2);
    };
    const blob = (a, b, r) => {
      const [x, y] = P(a, b);
      g.fillCircle(x, y, r);
    };

    const w = ANT_WIDTH;
    const h = ANT_HEIGHT;
    const body = -h * 0.55;

    // Zampe: tre, alternate
    g.lineStyle(1.4, 0x120804, 1);
    for (let i = -1; i <= 1; i++) {
      const hip = i * w * 0.12;
      const k = ((i + step) % 2 === 0 ? 1 : -1) * w * 0.12;
      line(hip, body, hip + k - i * w * 0.08, 0);
    }
    // Antenne
    line(w * 0.38, body - h * 0.2, w * 0.55, body - h * 0.75);
    line(w * 0.55, body - h * 0.75, w * 0.66, body - h * 0.55);

    // Corpo: addome grande dietro, torace sottile, testa davanti
    g.fillStyle(0x1c0d06, 1);
    blob(-w * 0.3, body, h * 0.32);
    blob(-w * 0.17, body, h * 0.24);
    blob(0, body, h * 0.17);
    blob(w * 0.3, body - h * 0.1, h * 0.22);
    // Riflesso: si stacca dal terreno scuro
    g.fillStyle(0x8a4a2a, 0.9);
    blob(-w * 0.34, body - h * 0.15, h * 0.08);
    blob(w * 0.32, body - h * 0.2, h * 0.05);
  }

  destroy() {
    this.graphics.destroy();
  }
}
