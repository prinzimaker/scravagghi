import { WeaponInventory } from '../weapons/WeaponSystem.js';

/**
 * Stato di uno scarafaggio nella simulazione: niente grafica.
 * Il disegno è in views/BeetleView.js, che legge questi dati.
 */
export class Beetle {
  // Più piccoli di prima (40x24): il campo sembra più grande, come negli artillery
  static WIDTH = 28;
  static HEIGHT = 17;

  constructor(id, name, teamId, teamElement, x, y, weaponLevel = Infinity) {
    this.id = id;
    this.name = name;
    this.team_id = teamId;          // 0 o 1
    this.team_element = teamElement; // 1, 2, ...

    this.health = 100;
    this.maxHealth = 100;
    this.score = 0;
    this.weaponInventory = new WeaponInventory(weaponLevel);

    // Convenzione: position.y è la riga dei piedi (vedi BeetlePhysics)
    this.position = { x, y };
    this.lastX = x;
    this.vx = 0;
    this.vy = 0;
    this.airborne = false;
    this.blasted = false; // spinto da un'esplosione: può uscire dallo schermo
    this.facing = teamId === 1 ? -1 : 1; // 1 = destra, -1 = sinistra
    this.isActive = false;

    this.width = Beetle.WIDTH;
    this.height = Beetle.HEIGHT;
  }

  addScore(points) {
    this.score += points;
    return this.score;
  }

  getScore() {
    return this.score;
  }

  takeDamage(damage) {
    this.health = Math.max(0, this.health - damage);
    return this.health;
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health;
  }

  isAlive() {
    return this.health > 0;
  }

  isDead() {
    return this.health <= 0;
  }

  moveTo(x, y) {
    this.lastX = this.position.x;
    this.position.x = x;
    this.position.y = y;
  }
}
