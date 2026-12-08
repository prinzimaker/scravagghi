/**
 * Formiche: dai livelli avanzati entrano dai bordi destro e sinistro del
 * campo e vanno verso lo scarafaggio di turno. Camminano sempre attaccate al
 * contorno del terreno (pareti, sporgenze a testa in giù), non saltano e non
 * volano, e mordono solo lo scarafaggio di turno.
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

/** Ogni morso toglie l'1% della vita massima */
export const ANT_BITE_PERCENT = 1;
/** Punti a chi uccide una formica (con un colpo) */
export const ANT_KILL_POINTS = 250;
/** Una formica sopra uno scarafaggio morde una volta al secondo */
export const ANT_BITE_TICKS = 60;

/** Formiche al massimo in campo (oltre non ne entrano altre) */
export const MAX_ANTS = 80;
/** Distanza tra due formiche che entrano dallo stesso lato (px, in fila) */
const ENTRY_GAP = 18;

/** Direzioni di cammino: est, sud, ovest, nord (y verso il basso) */
const HEADINGS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export const ANT_WIDTH = 13;
export const ANT_HEIGHT = 7;

/**
 * Schema di crescita: 1, 1, 1, 2, 2, 3, 5, 7, 9, ... (n = 1, 2, 3, ...)
 */
export function antsPerSide(turn) {
  if (turn <= 3) return 1;
  if (turn <= 5) return 2;
  if (turn === 6) return 3;
  return 3 + 2 * (turn - 6);
}

/**
 * Quante formiche entrano da OGNI lato nel livello. Entrano una volta sola,
 * quando scade il ritardo (antsDelaySeconds), e poi restano quelle.
 * Livelli 3-5: 1 · 6-7: 2 · 8: 3 · dal 9: 2 in più a ogni livello (5, 7, ...)
 */
export function antsPerSideForLevel(level) {
  return antsPerSide(Math.max(1, level - ANTS_FROM_LEVEL + 1));
}

/**
 * Le formiche ci sono in questo livello?
 */
export function antsInLevel(level) {
  return Number.isInteger(level) && level >= ANTS_FROM_LEVEL;
}

export class AntColony {
  /**
   * @param {object} world - { terrain, width, waterLevel, sea }
   *   sea: true sulle isole, il mare in tempesta non regge: chi ci cade annega
   */
  constructor({ terrain, width, waterLevel, sea = false }) {
    this.terrain = terrain;
    this.sea = sea;
    this.width = width;
    this.waterLevel = waterLevel;
    this.ants = [];
    this.nextId = 1;
  }

  /**
   * Il pixel (x, y) è pieno per le formiche? Terreno, marmo, la superficie
   * dell'acqua (ci camminano sopra) e il fondo. Fuori dal campo a destra e
   * a sinistra vale la colonna del bordo (le formiche entrano da lì).
   */
  solid(x, y) {
    if (y < 0) return false;
    if (y >= this.waterLevel) return !this.sea;
    const col = Math.max(0, Math.min(this.width - 1, x));
    return this.terrain.isSolid(col, y);
  }

  /**
   * Prima riga piena dall'alto nella colonna x (la cima del terreno o l'acqua)
   */
  surfaceY(x) {
    const col = Math.max(0, Math.min(this.width - 1, Math.floor(x)));
    return Math.min(this.terrain.getGroundY(col), this.waterLevel);
  }

  /**
   * C'è qualcosa di pieno attorno al pixel (8 vicini)? Se no la formica è nel vuoto e cade
   */
  touchesGround(x, y) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && this.solid(x + dx, y + dy)) return true;
      }
    }
    return false;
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
        const y = this.surfaceY(x) - 1;
        // hand 1: terreno a destra (va verso destra sopra il terreno), -1: a sinistra
        const hand = side < 0 ? 1 : -1;
        const ant = {
          id: this.nextId++, x, y, hand, heading: side < 0 ? 0 : 2,
          fx: hand, fy: 0, budget: 0, lastVertical: false, biteWait: 0
        };
        this.ants.push(ant);
        added.push(ant);
      }
    }
    return added;
  }

  /**
   * Un passo (1/60 s): ogni formica va verso `target` e, se ci è sopra, lo morde.
   * @param {object|null} target - scarafaggio di turno (vivo) o null (stanno ferme)
   * @param {boolean} [canBite=true] - false tra un turno e l'altro: nessuno è di turno, nessun morso
   * @returns {Array<{ant, beetle}>} i morsi di questo passo
   */
  step(target, canBite = true) {
    const bites = [];
    if (this.sea) this.ants = this.ants.filter(ant => ant.y < this.waterLevel); // annegate
    for (const ant of this.ants) {
      this.move(ant, target);

      if (ant.biteWait > 0) ant.biteWait--;
      if (ant.biteWait === 0) {
        // Mordono SOLO lo scarafaggio di turno (gli altri li scavalcano)
        if (canBite && target && touches(ant, target)) {
          ant.biteWait = ANT_BITE_TICKS;
          bites.push({ ant, beetle: target });
        }
      }
    }
    return bites;
  }

  /**
   * Movimento: la formica cammina SEMPRE attaccata al contorno del terreno,
   * pixel per pixel, tenendo il terreno da un lato (regola della mano sulla
   * parete): in piano, su per le pareti e a testa in giù sotto le sporgenze.
   * Non salta e non vola: cade solo se sotto di lei non c'è più niente.
   */
  move(ant, target) {
    // Sepolta (terra caduta addosso): risale scavando
    if (this.solid(ant.x, ant.y)) {
      ant.y -= 1;
      ant.budget = 0;
      return;
    }
    // Nel vuoto (il terreno sotto è saltato): cade
    if (!this.touchesGround(ant.x, ant.y)) {
      for (let i = 0; i < ANT_FALL_STEP && !this.touchesGround(ant.x, ant.y); i++) ant.y += 1;
      ant.heading = 1;
      ant.budget = 0;
      return;
    }
    if (!target) return;

    // Da che parte del contorno andare: verso destra o verso sinistra del campo
    const dx = target.position.x - ant.x;
    if (Math.abs(dx) < 1 && touches(ant, target)) return; // arrivata
    const want = Math.abs(dx) < 2 ? ant.hand : Math.sign(dx);
    if (want !== ant.hand) {
      ant.hand = want;
      ant.heading = (ant.heading + 2) % 4; // si gira
    }

    ant.budget = Math.min(2, ant.budget + ANT_SPEED / 60);
    let guard = 0;
    while (ant.budget > 0 && guard++ < 6) {
      const moved = this.contourStep(ant);
      if (!moved) break;
      const vertical = HEADINGS[ant.heading][0] === 0;
      // Su una parete va un po' più piano; i gradini di un pendio costano poco
      ant.budget -= vertical ? (ant.lastVertical ? ANT_SPEED / ANT_CLIMB_SPEED : 0.5) : 1;
      ant.lastVertical = vertical;
      // Direzione del corpo, ammorbidita (solo per il disegno)
      const [mx, my] = HEADINGS[ant.heading];
      ant.fx = ant.fx * 0.8 + mx * 0.2;
      ant.fy = ant.fy * 0.8 + my * 0.2;
    }
  }

  /**
   * Un pixel lungo il contorno. Con il terreno a destra prova, in ordine:
   * girare a destra, dritto, a sinistra, indietro (a sinistra: al contrario).
   * @returns {boolean} se si è mossa
   */
  contourStep(ant) {
    const side = ant.hand > 0 ? 1 : 3;
    const order = [(ant.heading + side) % 4, ant.heading, (ant.heading + 4 - side) % 4, (ant.heading + 2) % 4];
    for (const heading of order) {
      const [mx, my] = HEADINGS[heading];
      const nx = ant.x + mx;
      const ny = ant.y + my;
      if (this.solid(nx, ny) || !this.touchesGround(nx, ny)) continue;
      ant.x = nx;
      ant.y = ny;
      ant.heading = heading;
      return true;
    }
    return false;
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
