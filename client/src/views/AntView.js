import { ANT_WIDTH, ANT_HEIGHT } from '../sim/Ants.js';

/**
 * Disegno delle formiche (la logica è in sim/Ants.js).
 * Un solo Graphics ridisegnato a ogni frame: anche con tante formiche costa poco.
 * Stanno davanti agli scarafaggi, così si vedono quando li mordono.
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

    for (const ant of ants) {
      // Le zampe si muovono a scatti, sfasate da formica a formica
      const step = Math.floor(this.time / 80 + ant.id) % 2;
      if (ant.climbing) this.drawClimbing(g, ant, step);
      else this.drawWalking(g, ant, step);
    }
  }

  /** Di fianco, la testa verso dove cammina; i piedi su ant.y */
  drawWalking(g, ant, step) {
    const d = ant.dir || 1;
    const x = ant.x;
    const y = ant.y;
    const w = ANT_WIDTH;
    const h = ANT_HEIGHT;
    const bodyY = y - h * 0.55;

    // Zampe: tre, alternate
    g.lineStyle(1.4, 0x120804, 1);
    for (let i = -1; i <= 1; i++) {
      const hipX = x + i * w * 0.12;
      const k = ((i + step) % 2 === 0 ? 1 : -1) * w * 0.12;
      g.lineBetween(hipX, bodyY, hipX + k - i * w * 0.08, y);
    }
    // Antenne
    g.lineBetween(x + d * w * 0.38, bodyY - h * 0.2, x + d * w * 0.55, bodyY - h * 0.75);
    g.lineBetween(x + d * w * 0.55, bodyY - h * 0.75, x + d * w * 0.66, bodyY - h * 0.55);

    // Corpo: addome grande dietro, torace sottile, testa davanti
    g.fillStyle(0x1c0d06, 1);
    g.fillEllipse(x - d * w * 0.3, bodyY - h * 0.05, w * 0.42, h * 0.62);
    g.fillEllipse(x, bodyY, w * 0.26, h * 0.32);
    g.fillEllipse(x + d * w * 0.3, bodyY - h * 0.12, w * 0.24, h * 0.42);
    // Riflesso: si stacca dal terreno scuro
    g.fillStyle(0x8a4a2a, 0.9);
    g.fillEllipse(x - d * w * 0.34, bodyY - h * 0.2, w * 0.14, h * 0.14);
    g.fillEllipse(x + d * w * 0.32, bodyY - h * 0.25, w * 0.07, h * 0.1);
  }

  /** Su per una parete: testa in alto, zampe contro la parete */
  drawClimbing(g, ant, step) {
    const d = ant.dir || 1;
    const x = ant.x;
    const y = ant.y;
    const w = ANT_WIDTH;
    const h = ANT_HEIGHT;
    const bodyX = x - d * h * 0.2;

    g.lineStyle(1.4, 0x120804, 1);
    for (let i = -1; i <= 1; i++) {
      const hipY = y - w * 0.5 + i * w * 0.12;
      const k = ((i + step) % 2 === 0 ? 1 : -1) * w * 0.1;
      g.lineBetween(bodyX, hipY, x + d * h * 0.35, hipY + k);
    }
    g.lineBetween(bodyX, y - w * 0.85, bodyX - d * 2, y - w * 1.05);

    g.fillStyle(0x1c0d06, 1);
    g.fillEllipse(bodyX, y - w * 0.2, h * 0.62, w * 0.42);
    g.fillEllipse(bodyX, y - w * 0.5, h * 0.32, w * 0.26);
    g.fillEllipse(bodyX, y - w * 0.8, h * 0.42, w * 0.24);
    g.fillStyle(0x8a4a2a, 0.9);
    g.fillEllipse(bodyX - d * 1, y - w * 0.24, h * 0.14, w * 0.14);
  }

  destroy() {
    this.graphics.destroy();
  }
}
