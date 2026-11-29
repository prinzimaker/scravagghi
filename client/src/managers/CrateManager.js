import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { CrateContents } from '../weapons/WeaponSystem.js';

/**
 * Casse di armi nascoste nel terreno: si scoprono scavando con le esplosioni,
 * cadono fino al terreno sottostante e si raccolgono passandoci sopra.
 *
 * Prima questa logica stava in GameScene, scritta due volte: la seconda
 * versione sovrascriveva la prima e, per un errore negli indici,
 * il bazooka non usciva mai dalle casse.
 */
export class CrateManager {
  static PICKUP_RADIUS = 30;   // px
  static REST_OFFSET = 12;     // la cassa (24 px) si appoggia con il centro 12 px sopra il terreno

  /**
   * @param {Phaser.Scene} scene
   * @param {TerrainMask} terrain
   * @param {BeetlePhysics} physics - per cercare il terreno SOTTO la cassa
   * @param {number} seed
   * @param {function} onCollected - chiamata dopo una raccolta (es. aggiornare la UI)
   */
  constructor(scene, terrain, physics, seed, onCollected = () => {}) {
    this.scene = scene;
    this.terrain = terrain;
    this.physics = physics;
    this.onCollected = onCollected;
    this.crates = [];
    this.hide(seed);
  }

  /**
   * Nasconde 5-7 casse sotto la superficie, in modo deterministico dal seed
   */
  hide(seed) {
    const rng = new DeterministicRandom(seed + 1000);
    const width = this.terrain.width;
    const numCrates = rng.nextInt(5, 8);

    for (let i = 0; i < numCrates; i++) {
      const x = rng.nextInt(100, width - 100);
      const y = this.terrain.getGroundY(x) + rng.nextInt(20, 60);
      // nextInt esclude il massimo: con length - 1 l'ultimo contenuto non usciva mai
      const content = CrateContents[rng.nextInt(0, CrateContents.length)];

      if (y < this.terrain.height && this.terrain.isSolid(x, y)) {
        this.crates.push({
          x,
          y,
          content,
          revealed: false,
          collected: false,
          sprite: null,
          floatTween: null,
          fallTween: null
        });
      }
    }

    console.log(`📦 ${this.crates.length} weapon crates hidden in terrain`);
  }

  /**
   * Da chiamare dopo ogni modifica del terreno: scopre le casse rimaste
   * all'aria e fa ricadere quelle a cui è stato tolto il terreno sotto.
   */
  onTerrainChanged() {
    for (const crate of this.crates) {
      if (crate.collected) continue;

      if (!crate.revealed) {
        if (!this.terrain.isSolid(crate.x, crate.y)) {
          this.reveal(crate);
        }
      } else if (this.restY(crate) > crate.y + 1) {
        this.fall(crate);
      }
    }
  }

  /**
   * Altezza a cui la cassa si appoggia: primo terreno SOTTO di lei
   * (non il primo dall'alto, che sotto una sporgenza la porterebbe in cima)
   */
  restY(crate) {
    const surface = this.physics.surfaceBelow(crate.x, crate.y);
    return surface - CrateManager.REST_OFFSET;
  }

  reveal(crate) {
    crate.revealed = true;

    crate.sprite = this.scene.add.text(crate.x, crate.y, '📦', { fontSize: '24px' });
    crate.sprite.setOrigin(0.5);
    crate.sprite.setDepth(8);
    crate.sprite.setScale(0);

    this.scene.tweens.add({
      targets: crate.sprite,
      scale: 1,
      duration: 200,
      ease: 'Back.easeOut'
    });

    console.log(`📦 Crate revealed at (${crate.x}, ${crate.y}) - ${crate.content.name}`);
    this.fall(crate);
  }

  /**
   * Fa cadere la cassa fino al terreno sottostante, poi la fa fluttuare.
   * La posizione logica (crate.y, usata per la raccolta) passa subito a terra:
   * così non dipende dalla durata dell'animazione, che è solo grafica.
   */
  fall(crate) {
    if (!crate.sprite || crate.collected) return;

    const targetY = this.restY(crate);
    if (targetY <= crate.y + 1 && crate.floatTween) return; // già appoggiata

    const sprite = crate.sprite;
    if (crate.floatTween) {
      crate.floatTween.stop();
      crate.floatTween = null;
    }
    if (crate.fallTween) {
      crate.fallTween.stop();
      crate.fallTween = null;
    }

    crate.y = Math.max(crate.y, targetY);
    const fallDistance = Math.max(0, crate.y - sprite.y);
    if (fallDistance < 1) {
      sprite.y = crate.y;
      this.startFloating(crate);
      return;
    }

    crate.fallTween = this.scene.tweens.add({
      targets: sprite,
      y: crate.y,
      duration: Math.min(800, Math.max(200, fallDistance * 3)),
      ease: 'Bounce.easeOut',
      onComplete: () => {
        crate.fallTween = null;
        this.startFloating(crate);
      }
    });
  }

  startFloating(crate) {
    if (!crate.sprite || crate.collected) return;
    crate.floatTween = this.scene.tweens.add({
      targets: crate.sprite,
      y: crate.y - 5,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  /**
   * Raccoglie le casse vicine al giocatore. Restituisce true se ne ha raccolta una.
   */
  checkCollection(player) {
    if (!player || !player.isAlive()) return false;

    let collected = false;
    for (const crate of this.crates) {
      if (!crate.revealed || crate.collected) continue;

      const dx = player.position.x - crate.x;
      const dy = player.position.y - crate.y;
      if (Math.sqrt(dx * dx + dy * dy) < CrateManager.PICKUP_RADIUS) {
        this.collect(crate, player);
        collected = true;
      }
    }
    return collected;
  }

  collect(crate, player) {
    crate.collected = true;
    player.weaponInventory.addAmmo(crate.content.type, crate.content.amount);

    if (crate.floatTween) {
      crate.floatTween.stop();
      crate.floatTween = null;
    }
    if (crate.fallTween) {
      crate.fallTween.stop();
      crate.fallTween = null;
    }
    if (crate.sprite) {
      const sprite = crate.sprite;
      crate.sprite = null;
      this.scene.tweens.add({
        targets: sprite,
        scale: 0,
        alpha: 0,
        y: crate.y - 30,
        duration: 300,
        onComplete: () => sprite.destroy()
      });
    }

    const text = this.scene.add.text(
      player.position.x,
      player.position.y - 50,
      `${crate.content.icon} ${crate.content.name}`,
      {
        fontSize: '20px',
        fill: '#00ff00',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3
      }
    );
    text.setOrigin(0.5);
    text.setDepth(25);
    this.scene.tweens.add({
      targets: text,
      y: player.position.y - 100,
      alpha: 0,
      duration: 1500,
      onComplete: () => text.destroy()
    });

    console.log(`📦 ${player.name} collected ${crate.content.name}!`);
    this.onCollected(player, crate);
  }
}
