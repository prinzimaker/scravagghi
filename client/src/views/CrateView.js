import { CrateField } from '../sim/CrateField.js';

/**
 * Disegno delle casse di armi: reagisce agli eventi della simulazione
 * (crateRevealed, crateFell, crateCollected). La logica è in sim/CrateField.js.
 */
export class CrateView {
  constructor(scene) {
    this.scene = scene;
    this.sprites = new Map(); // index -> { sprite, floatTween, fallTween, y }
  }

  onRevealed({ index, x, y }) {
    const sprite = this.scene.add.text(x, y, '📦', { fontSize: `${CrateField.SIZE}px` });
    sprite.setOrigin(0.5);
    sprite.setDepth(8);
    sprite.setScale(0);
    this.scene.tweens.add({ targets: sprite, scale: 1, duration: 200, ease: 'Back.easeOut' });
    const entry = { sprite, floatTween: null, fallTween: null, y };
    this.sprites.set(index, entry);
    this.startFloating(entry);
  }

  onFell({ index, y }) {
    const entry = this.sprites.get(index);
    if (!entry) return;
    this.stopTweens(entry);
    entry.y = y;
    const distance = Math.max(0, y - entry.sprite.y);
    entry.fallTween = this.scene.tweens.add({
      targets: entry.sprite,
      y,
      duration: Math.min(800, Math.max(200, distance * 3)),
      ease: 'Bounce.easeOut',
      onComplete: () => {
        entry.fallTween = null;
        this.startFloating(entry);
      }
    });
  }

  /**
   * @param {boolean} [lifeCounts=true] - false se la vita l'ha presa il computer, che non ne ha
   */
  onCollected({ index, content, healed }, beetlePosition, lifeCounts = true) {
    const entry = this.sprites.get(index);
    if (entry) {
      this.stopTweens(entry);
      this.sprites.delete(index);
      const sprite = entry.sprite;
      this.scene.tweens.add({
        targets: sprite,
        scale: 0,
        alpha: 0,
        y: sprite.y - 30,
        duration: 300,
        onComplete: () => sprite.destroy()
      });
    }

    const text = this.scene.add.text(
      beetlePosition.x,
      beetlePosition.y - 50,
      content.healPercent
        ? (healed > 0 ? `${content.icon} +${healed} vita` : `${content.icon} Vita già piena`)
        : content.life && !lifeCounts ? '💔 Vita persa: l\'ha presa il computer' : `${content.icon} ${content.name}`,
      { fontSize: '20px', fill: content.healPercent || content.life ? '#ff6b9d' : '#00ff00', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3 }
    );
    text.setOrigin(0.5);
    text.setDepth(25);
    this.scene.tweens.add({
      targets: text,
      y: beetlePosition.y - 100,
      alpha: 0,
      duration: 1500,
      onComplete: () => text.destroy()
    });
  }

  startFloating(entry) {
    entry.floatTween = this.scene.tweens.add({
      targets: entry.sprite,
      y: entry.y - 5,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  stopTweens(entry) {
    if (entry.floatTween) { entry.floatTween.stop(); entry.floatTween = null; }
    if (entry.fallTween) { entry.fallTween.stop(); entry.fallTween = null; }
  }
}
