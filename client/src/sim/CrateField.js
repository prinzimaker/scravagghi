import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { crateContentsForLevel, LifeCrateContent, LIFE_CRATE_CHANCE } from '../weapons/WeaponSystem.js';

/** Rimescola il seed: con seed vicini il generatore darebbe numeri quasi uguali */
function mixSeed(seed) {
  let h = Math.imul((seed >>> 0) ^ 0x5bd1e995, 2654435761) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * Casse (armi, kit medico o una vita) nascoste nel terreno (solo logica, niente grafica).
 * Si scoprono scavando, cadono sul terreno sottostante, si raccolgono
 * passandoci sopra. La grafica è in views/CrateView.js.
 */
export class CrateField {
  static SIZE = 40;            // lato della cassa in px (prima 24)
  static PICKUP_RADIUS = 36;   // px
  static REST_OFFSET = CrateField.SIZE / 2; // il centro della cassa sta mezzo lato sopra il terreno

  /**
   * @param {TerrainMask} terrain
   * @param {BeetlePhysics} physics - per cercare il terreno SOTTO la cassa
   * @param {number} seed
   * @param {function} emit - emit(type, data) verso la simulazione
   * @param {number|null} [seaLevel] - sulle isole: niente casse sott'acqua
   * @param {number} [weaponLevel] - niente armi che arrivano a un livello più avanti
   */
  constructor(terrain, physics, seed, emit, seaLevel = null, weaponLevel = Infinity) {
    this.terrain = terrain;
    this.seaLevel = seaLevel;
    this.physics = physics;
    this.emit = emit;
    this.crates = [];
    this.livesFound = [0, 0]; // vite raccolte dalle due squadre in questo livello
    this.hide(seed, crateContentsForLevel(weaponLevel));
  }

  /**
   * Nasconde 5-7 casse sotto la superficie, in modo deterministico dal seed
   */
  hide(seed, contents) {
    const rng = new DeterministicRandom(seed + 1000);
    // Generatore a parte: posizioni e altri contenuti restano quelli di sempre
    const lifeRng = new DeterministicRandom(mixSeed(seed));
    const numCrates = rng.nextInt(5, 8);

    for (let i = 0; i < numCrates; i++) {
      const x = rng.nextInt(100, this.terrain.width - 100);
      const y = this.terrain.getGroundY(x) + rng.nextInt(20, 60);
      // nextInt esclude il massimo
      const usual = contents[rng.nextInt(0, contents.length)];
      const content = lifeRng.nextFloat(0, 1) < LIFE_CRATE_CHANCE ? LifeCrateContent : usual;

      if (this.seaLevel !== null && y > this.seaLevel - CrateField.SIZE / 2) continue;
      if (y < this.terrain.height && this.terrain.isSolid(x, y)) {
        this.crates.push({ index: this.crates.length, x, y, content, revealed: false, collected: false });
      }
    }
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
          crate.revealed = true;
          this.emit('crateRevealed', { index: crate.index, x: crate.x, y: crate.y });
          this.settle(crate);
        }
      } else {
        this.settle(crate);
      }
    }
  }

  /**
   * Altezza a cui la cassa si appoggia: primo terreno SOTTO di lei
   */
  restY(crate) {
    return this.physics.surfaceBelow(crate.x, crate.y) - CrateField.REST_OFFSET;
  }

  /**
   * Porta subito la cassa a terra (la caduta che si vede è solo animazione)
   */
  settle(crate) {
    const target = this.restY(crate);
    if (target > crate.y + 1) {
      const fromY = crate.y;
      crate.y = target;
      this.emit('crateFell', { index: crate.index, fromY, y: crate.y });
    }
  }

  /**
   * Raccoglie le casse vicine allo scarafaggio. Restituisce true se ne ha raccolta una.
   */
  checkCollection(beetle) {
    if (!beetle || !beetle.isAlive()) return false;

    let collected = false;
    for (const crate of this.crates) {
      if (!crate.revealed || crate.collected) continue;

      const dx = beetle.position.x - crate.x;
      const dy = beetle.position.y - crate.y;
      if (Math.sqrt(dx * dx + dy * dy) < CrateField.PICKUP_RADIUS) {
        crate.collected = true;
        const content = crate.content;
        let healed = 0;
        if (content.life) {
          this.livesFound[beetle.team_id] += content.life;
        } else if (content.healPercent) {
          // Kit medico: percentuale della vita MASSIMA, senza superarla
          const before = beetle.health;
          beetle.heal(Math.round(beetle.maxHealth * content.healPercent / 100));
          healed = beetle.health - before;
        } else {
          beetle.weaponInventory.addAmmo(content.type, content.amount);
        }
        this.emit('crateCollected', { index: crate.index, beetleId: beetle.id, team: beetle.team_id, content, healed });
        collected = true;
      }
    }
    return collected;
  }
}
