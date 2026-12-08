/**
 * Formiche: dai livelli avanzati entrano dai bordi destro e sinistro del
 * campo e vanno verso lo scarafaggio di turno. Si arrampicano su qualunque
 * terreno o roccia (non saltano) e mordono chi trovano sotto le zampe.
 *
 * Solo dati e regole, niente Phaser: fa parte della simulazione
 * deterministica (stessi input = stesse formiche, anche online e nei replay).
 * Il disegno è in views/AntView.js.
 */

/** Livello della serie da cui compaiono le formiche */
export const ANTS_FROM_LEVEL = 3;

/** Secondi di gioco prima che entrino le prime formiche, al livello ANTS_FROM_LEVEL */
export const ANTS_FIRST_DELAY_S = 120;
/** A ogni livello successivo le formiche arrivano questi secondi prima */
export const ANTS_DELAY_STEP_S = 5;
/** Non arrivano mai prima di così (secondi) */
export const ANTS_MIN_DELAY_S = 30;

/**
 * Dopo quanti secondi di gioco entrano le prime formiche in questo livello:
 * livello 3 → 120 s, 4 → 115 s, 5 → 110 s, ... mai meno di 30 s
 */
export function antsDelaySeconds(level) {
  const steps = Math.max(0, level - ANTS_FROM_LEVEL);
  return Math.max(ANTS_MIN_DELAY_S, ANTS_FIRST_DELAY_S - ANTS_DELAY_STEP_S * steps);
}

/** Velocità in piano, come lo scarafaggio che cammina (px al secondo) */
export const ANT_SPEED = 80;
/** Velocità su per le pareti (px al secondo) */
export const ANT_CLIMB_SPEED = 60;
/** Velocità di caduta da un gradino (px per passo) */
const ANT_FALL_STEP = 6;

/** Ogni morso toglie il 3% della vita massima */
export const ANT_BITE_PERCENT = 3;
/** Una formica sopra uno scarafaggio morde una volta al secondo */
export const ANT_BITE_TICKS = 60;

/** Formiche al massimo in campo (oltre non ne entrano altre) */
export const MAX_ANTS = 80;
/** Distanza tra due formiche che entrano dallo stesso lato (px, in fila) */
const ENTRY_GAP = 18;

export const ANT_WIDTH = 13;
export const ANT_HEIGHT = 7;

/**
 * Quante formiche entrano da OGNI lato alla `wave`-esima entrata.
 * La prima entrata è quando scade il ritardo (antsDelaySeconds), le altre
 * all'inizio di ogni "Turno N" successivo:
 * entrate 1-3: 1 · 4-5: 2 · 6: 3 · dalla 7: 2 in più ogni volta (5, 7, 9, ...)
 */
export function antsPerSide(turn) {
  if (turn <= 3) return 1;
  if (turn <= 5) return 2;
  if (turn === 6) return 3;
  return 3 + 2 * (turn - 6);
}

/**
 * Le formiche ci sono in questo livello?
 */
export function antsInLevel(level) {
  return Number.isInteger(level) && level >= ANTS_FROM_LEVEL;
}

export class AntColony {
  /**
   * @param {object} world - { terrain, width, waterLevel }
   */
  constructor({ terrain, width, waterLevel }) {
    this.terrain = terrain;
    this.width = width;
    this.waterLevel = waterLevel;
    this.ants = [];
    this.nextId = 1;
  }

  /**
   * Altezza su cui camminano le formiche nella colonna x: la cima del terreno
   * (sull'acqua galleggiano e passano). Fuori dal campo vale il bordo.
   */
  surfaceY(x) {
    const col = Math.max(0, Math.min(this.width - 1, Math.floor(x)));
    return Math.min(this.terrain.getGroundY(col), this.waterLevel);
  }

  /**
   * Entrano `count` formiche per lato, in fila appena fuori dallo schermo
   * @returns {Array} le formiche entrate
   */
  spawn(count) {
    const added = [];
    for (let i = 0; i < count; i++) {
      for (const side of [-1, 1]) {
        if (this.ants.length >= MAX_ANTS) return added;
        const x = side < 0 ? -4 - i * ENTRY_GAP : this.width + 3 + i * ENTRY_GAP;
        const ant = { id: this.nextId++, x, y: this.surfaceY(x), dir: -side, biteWait: 0, climbing: false };
        this.ants.push(ant);
        added.push(ant);
      }
    }
    return added;
  }

  /**
   * Un passo (1/60 s): ogni formica va verso `target` e morde chi ha sotto.
   * @param {object|null} target - scarafaggio verso cui vanno (vivo) o null (stanno ferme)
   * @param {Array} beetles - tutti gli scarafaggi
   * @returns {Array<{ant, beetle}>} i morsi di questo passo
   */
  step(target, beetles) {
    const bites = [];
    const walk = ANT_SPEED / 60;
    const climb = ANT_CLIMB_SPEED / 60;

    for (const ant of this.ants) {
      const dx = target ? target.position.x - ant.x : 0;
      const dir = Math.abs(dx) < 1 ? 0 : Math.sign(dx);
      if (dir !== 0) ant.dir = dir;
      this.move(ant, dir, Math.min(walk, Math.abs(dx)), climb);

      if (ant.biteWait > 0) ant.biteWait--;
      if (ant.biteWait === 0) {
        // Prima lo scarafaggio che cercava, poi chiunque abbia sotto le zampe
        const victim = (target && touches(ant, target) && target) ||
          beetles.find(b => b.isAlive() && touches(ant, b));
        if (victim) {
          ant.biteWait = ANT_BITE_TICKS;
          bites.push({ ant, beetle: victim });
        }
      }
    }
    return bites;
  }

  /**
   * Movimento lungo la superficie: in piano cammina, davanti a una parete
   * si arrampica, da un gradino scende, se resta sepolta risale.
   */
  move(ant, dir, distance, climb) {
    const here = this.surfaceY(ant.x);
    ant.climbing = false;

    // Sepolta (terra caduta addosso): risale in superficie
    if (ant.y > here + 0.5) {
      ant.y = Math.max(here, ant.y - climb);
      return;
    }

    // Parete davanti: si arrampica e in cima fa il passo
    if (dir !== 0) {
      const ahead = this.surfaceY(ant.x + dir);
      if (ahead < ant.y - 1.5) {
        ant.climbing = true;
        ant.y = Math.max(ahead, ant.y - climb);
        // Arrivata quasi in cima: fa il passo e si rimette in piano
        if (ant.y - ahead <= 1.5) {
          ant.x += dir;
          ant.y = ahead;
        }
        return;
      }
    }

    // Vuoto sotto (gradino o buco): cade
    if (ant.y < here - 0.5) {
      ant.y = Math.min(here, ant.y + ANT_FALL_STEP);
      return;
    }

    // Cammina, un pixel alla volta, fermandosi davanti a una parete
    let left = distance;
    while (left > 0) {
      const stepLen = Math.min(1, left);
      const nextX = ant.x + dir * stepLen;
      const ground = this.surfaceY(nextX);
      if (ground < ant.y - 1.5) break; // parete: si arrampica dal prossimo passo
      ant.x = nextX;
      if (ground <= ant.y + 2) ant.y = ground; // piccoli dislivelli: li segue
      else break;                              // gradino: cade dal prossimo passo
      left -= stepLen;
    }
  }

  /**
   * Il botto uccide le formiche vicine
   * @returns {Array} le formiche morte
   */
  blast(x, y, radius) {
    const dead = [];
    this.ants = this.ants.filter(ant => {
      const dx = ant.x - x;
      const dy = ant.y - ANT_HEIGHT / 2 - y;
      if (dx * dx + dy * dy <= radius * radius) {
        dead.push(ant);
        return false;
      }
      return true;
    });
    return dead;
  }
}

/**
 * La formica è sopra (o addosso a) lo scarafaggio?
 */
export function touches(ant, beetle) {
  if (!beetle.isAlive()) return false;
  const p = beetle.position;
  return Math.abs(ant.x - p.x) <= beetle.width / 2 + 1 &&
    ant.y >= p.y - beetle.height - 2 && ant.y - ANT_HEIGHT <= p.y + 3;
}
