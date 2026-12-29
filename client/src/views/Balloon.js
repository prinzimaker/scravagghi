import { BALLOON_RADIUS, BALLOON_ROPE } from '../sim/Balloon.js';

/** Quanto resta in mano il fucile dopo lo sparo (ms) */
const RIFLE_AFTER_SHOT_MS = 450;

/**
 * Palloncino rosso con la piccola bomba appesa (l'origine è il centro del palloncino)
 */
export function createBalloon(scene, x, y) {
  const g = scene.add.graphics();
  g.lineStyle(1.5, 0x333333, 1);
  g.lineBetween(0, BALLOON_RADIUS + 5, 0, BALLOON_ROPE - 8);
  g.fillStyle(0x8f1020, 1);
  g.fillEllipse(0, 0, BALLOON_RADIUS * 2 + 2, BALLOON_RADIUS * 2 + 7);
  g.fillStyle(0xe8283c, 1);
  g.fillEllipse(-0.5, -0.5, BALLOON_RADIUS * 2 - 1, BALLOON_RADIUS * 2 + 4);
  g.fillTriangle(-4, BALLOON_RADIUS + 7, 4, BALLOON_RADIUS + 7, 0, BALLOON_RADIUS + 1);
  g.fillStyle(0xffffff, 0.6);
  g.fillEllipse(-5, -7, 6, 9);
  const bomb = createSmallBomb(scene, 0, BALLOON_ROPE);
  return scene.add.container(x, y, [g, bomb]);
}

/**
 * La piccola bomba appesa al palloncino (anche mentre cade)
 */
export function createSmallBomb(scene, x, y) {
  const g = scene.add.graphics();
  g.fillStyle(0x1b1b1b, 1);
  g.fillCircle(0, 1, 7);
  g.fillStyle(0x4a4a4a, 1);
  g.fillRect(-2.5, -8, 5, 3);
  g.fillStyle(0x777777, 1);
  g.fillCircle(-2.5, -1.5, 2);
  g.setPosition(x, y);
  return g;
}

/**
 * Il fucile: lo scarafaggio che ha lasciato il palloncino lo tiene puntato da
 * solo sul palloncino; allo sparo si vedono la scia del colpo e lo scoppio.
 */
export class RifleView {
  constructor(scene) {
    this.scene = scene;
    this.graphics = scene.add.graphics().setDepth(12);
    this.after = 0;
    this.angle = 0;
    this.beetle = null;
  }

  /** @param {object} sim @param {number} delta - ms dall'ultimo frame */
  draw(sim, delta) {
    const g = this.graphics;
    g.clear();
    if (sim.balloon) {
      this.beetle = sim.activeBeetle;
      this.after = 0;
    } else {
      this.after = Math.max(0, this.after - delta);
      if (this.after === 0) return;
    }
    const beetle = this.beetle;
    if (!beetle || !beetle.isAlive()) return;
    const x = beetle.position.x;
    const y = beetle.position.y - beetle.height;
    if (sim.balloon) this.angle = Math.atan2(sim.balloon.y - y, sim.balloon.x - x);
    const at = (along) => [x + Math.cos(this.angle) * along, y + Math.sin(this.angle) * along];
    g.lineStyle(6, 0x7a4a22, 1);
    g.lineBetween(...at(-8), ...at(5));
    g.lineStyle(4, 0x2b2f33, 1);
    g.lineBetween(...at(4), ...at(32));
  }

  /** Sparo: lampo alla bocca del fucile e scia fino al palloncino */
  showShot({ fromX, fromY, x, y }) {
    this.after = RIFLE_AFTER_SHOT_MS;
    this.angle = Math.atan2(y - fromY, x - fromX);
    const s = this.scene;
    const mx = fromX + Math.cos(this.angle) * 34;
    const my = fromY + Math.sin(this.angle) * 34;
    const trail = s.add.graphics().setDepth(14);
    trail.lineStyle(2, 0xffee99, 0.95);
    trail.lineBetween(mx, my, x, y);
    trail.fillStyle(0xffcc33, 1);
    trail.fillCircle(mx, my, 6);
    s.tweens.add({ targets: trail, alpha: 0, duration: 220, onComplete: () => trail.destroy() });
  }

  /** Il palloncino scoppia: brandelli rossi */
  showPop({ x, y }) {
    const s = this.scene;
    const ring = s.add.circle(x, y, BALLOON_RADIUS, 0xffffff, 0.8).setDepth(14);
    s.tweens.add({ targets: ring, scale: 2, alpha: 0, duration: 180, onComplete: () => ring.destroy() });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const bit = s.add.triangle(x, y, 0, 0, 7, 2, 3, 7, 0xe8283c).setDepth(14);
      s.tweens.add({
        targets: bit, x: x + Math.cos(a) * 38, y: y + Math.sin(a) * 30 + 26, angle: 200 + i * 40, alpha: 0,
        duration: 600, ease: 'Quad.easeOut', onComplete: () => bit.destroy()
      });
    }
  }
}
