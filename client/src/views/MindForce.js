import { MIND_MAX_HEIGHT } from '../sim/MindForce.js';
import { WeaponType } from '../weapons/WeaponSystem.js';

const VIOLET = 0xb46bff;
const LIGHT = 0xe9d2ff;
/** Ogni quanto si ricalcolano le rocce evidenziate mentre si mira (ms) */
const PREVIEW_EVERY_MS = 200;

/**
 * Forza mentale: mentre si mira cerchia le rocce che si solleverebbero; mentre
 * si tiene premuto disegna le onde dalla testa dello scarafaggio, l'alone
 * attorno alle rocce e l'altezza raggiunta.
 */
export class MindForceView {
  constructor(scene) {
    this.scene = scene;
    this.graphics = scene.add.graphics().setDepth(12);
    this.label = scene.add.text(0, 0, '', {
      fontSize: '14px', fill: '#e9d2ff', fontStyle: 'bold', stroke: '#2a0a4a', strokeThickness: 4
    }).setOrigin(0.5).setDepth(13).setVisible(false);
    this.time = 0;
    this.preview = [];
    this.previewAge = Infinity;
  }

  /** @param {object} sim @param {object} aim - AimController @param {number} delta - ms */
  draw(sim, aim, delta) {
    this.time += delta;
    this.graphics.clear();
    this.label.setVisible(!!sim.mind);
    if (sim.mind) this.drawLift(sim);
    else if (sim.phase === 'aiming' && sim.activeBeetle && aim.isAiming && aim.currentWeapon === WeaponType.MIND_FORCE) {
      this.drawPreview(sim, delta);
    } else this.previewAge = Infinity;
  }

  drawPreview(sim, delta) {
    this.previewAge += delta;
    if (this.previewAge >= PREVIEW_EVERY_MS) {
      this.previewAge = 0;
      this.preview = sim.mindRocks(sim.activeBeetle);
    }
    const pulse = 0.55 + 0.35 * Math.sin(this.time / 160);
    this.graphics.lineStyle(2.5, VIOLET, pulse);
    for (const rock of this.preview) {
      this.graphics.strokeCircle(rock.x, rock.y, Math.sqrt(rock.pixels.length / Math.PI) + 6);
    }
  }

  drawLift(sim) {
    const g = this.graphics;
    const { height, rocks, beetleId } = sim.mind;
    const beetle = sim.getBeetle(beetleId);
    const x = beetle.position.x;
    const y = beetle.position.y - beetle.height - 4;

    // Onde che partono dalla testa
    for (let i = 0; i < 3; i++) {
      const k = (this.time / 700 + i / 3) % 1;
      g.lineStyle(2, VIOLET, 0.9 * (1 - k));
      g.strokeCircle(x, y, 6 + k * 34);
    }
    // Alone e scia sotto ogni roccia
    for (const rock of rocks) {
      const rx = rock.ax + rock.cx + 0.5;
      const ry = rock.ay + rock.cy + 0.5;
      const r = rock.radius + 5 + 2 * Math.sin(this.time / 90 + rock.id);
      g.fillStyle(VIOLET, 0.28);
      g.fillCircle(rx, ry, r + 4);
      g.lineStyle(2, LIGHT, 0.8);
      g.strokeCircle(rx, ry, r);
      g.lineStyle(2, VIOLET, 0.35);
      g.lineBetween(rx, ry + r, rx, rock.startY + rock.cy);
    }
    // Quanto sono salite
    const w = 60;
    g.fillStyle(0x000000, 0.6);
    g.fillRect(x - w / 2 - 2, y - 42, w + 4, 9);
    g.fillStyle(VIOLET, 1);
    g.fillRect(x - w / 2, y - 40, w * height / MIND_MAX_HEIGHT, 5);
    this.label.setPosition(x, y - 54).setText(`${height} px`);
  }
}
