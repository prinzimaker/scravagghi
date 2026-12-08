/**
 * Ufo: dal livello 10, di tanto in tanto, un ufo attraversa il cielo da un
 * orizzonte all'altro e sgancia candelotti di dinamite su una squadra,
 * mirati al suo scarafaggio attivo (preciso, ma con un piccolo errore).
 * Mentre passa il gioco si ferma (il tempo del turno non scorre). Il candelotto cade in verticale ed
 * esplode dove tocca: il terreno, una roccia o uno scarafaggio. Una montagna
 * sopra lo scarafaggio quindi lo protegge.
 *
 * Solo dati e regole, niente Phaser: fa parte della simulazione
 * deterministica (stesso seed = stessi passaggi, anche online e nei replay).
 * Il disegno è in views/UfoView.js.
 */

/** Livello della serie da cui compaiono gli ufo */
export const UFO_FROM_LEVEL = 10;

/**
 * Quando passa (secondi di gioco, contati dall'inizio del livello):
 * il primo passaggio dopo UFO_FIRST_DELAY_S secondi al livello 10, 5 secondi
 * prima a ogni livello successivo (11: 85 s, 12: 80 s, ...), mai prima di
 * UFO_MIN_DELAY_S. Colpisce la squadra di turno; finito il passaggio torna
 * dopo 10-30 s (scelti dal seed) per l'altra squadra; poi, dopo di nuovo
 * il tempo iniziale, il ciclo ricomincia.
 * Se è ora mentre qualcuno sta sparando, l'ufo aspetta che il colpo sia
 * finito e arriva appena il prossimo scarafaggio comincia a mirare.
 */
export const UFO_FIRST_DELAY_S = 90;
export const UFO_DELAY_STEP_S = 5;
export const UFO_MIN_DELAY_S = 20;
export const UFO_RETURN_MIN_S = 10;
export const UFO_RETURN_MAX_S = 30;

export function ufoFirstDelaySeconds(level) {
  const steps = Math.max(0, level - UFO_FROM_LEVEL);
  return Math.max(UFO_MIN_DELAY_S, UFO_FIRST_DELAY_S - UFO_DELAY_STEP_S * steps);
}

/** Velocità dell'ufo (px al secondo) */
export const UFO_SPEED = 320;
/** Altezza a cui vola l'ufo (y del centro, px dall'alto) */
export const UFO_Y = 55;
/** Errore di mira massimo: il candelotto cade entro ± questi px dal bersaglio */
export const UFO_AIM_ERROR = 14;
/** Caduta del candelotto */
export const UFO_BOMB_GRAVITY = 700;   // px/s²
export const UFO_BOMB_MAX_SPEED = 600; // px/s
/** Mezza larghezza dell'ufo (per farlo entrare e uscire tutto dallo schermo) */
export const UFO_HALF_WIDTH = 40;

/**
 * Candelotti sganciati sulla squadra a ogni passaggio:
 * livelli 10-11: 1 · 12-13: 2 · dal 14 uno in più a ogni livello (14: 3, 15: 4, ...)
 */
export function ufoBombsPerTeam(level) {
  if (!Number.isInteger(level) || level < UFO_FROM_LEVEL) return 0;
  if (level < 12) return 1;
  if (level < 14) return 2;
  return level - 11;
}

/**
 * Gli ufo ci sono in questo livello?
 */
export function ufoInLevel(level) {
  return ufoBombsPerTeam(level) > 0;
}

/**
 * Seme dei numeri casuali dell'ufo (attese, lato, errori di mira):
 * dipende solo dalla partita, quindi è sempre lo stesso nei replay
 */
export function ufoSeed(seed) {
  return ((seed * 7 + 424242) % 999999937) + 1;
}

/**
 * Un passo (1/60 s) di un candelotto che cade in verticale.
 * @param {object} bomb - { x, y, vy }
 * @param {object} world - { terrain, beetles, waterLevel, height }
 * @returns {null|{type:'impact'|'water', x, y, beetle?}} null se cade ancora
 */
export function stepUfoBomb(bomb, world) {
  const dt = 1 / 60;
  bomb.vy = Math.min(UFO_BOMB_MAX_SPEED, bomb.vy + UFO_BOMB_GRAVITY * dt);
  const fromY = bomb.y;
  const toY = bomb.y + bomb.vy * dt;
  const x = Math.round(bomb.x);

  // Controlla pixel per pixel la strada fatta in questo passo
  for (let y = Math.floor(fromY) + 1; y <= Math.floor(toY); y++) {
    if (y >= world.waterLevel) {
      bomb.y = world.waterLevel;
      return { type: 'water', x: bomb.x, y: world.waterLevel };
    }
    const beetle = world.beetles.find(b => b.isAlive() &&
      Math.abs(bomb.x - b.position.x) <= b.width / 2 &&
      y >= b.position.y - b.height && y <= b.position.y);
    if (beetle) {
      bomb.y = y;
      return { type: 'impact', x: bomb.x, y, beetle };
    }
    if (world.terrain.isSolid(x, y)) {
      bomb.y = y;
      return { type: 'impact', x: bomb.x, y };
    }
    if (y >= world.height) {
      bomb.y = world.height;
      return { type: 'water', x: bomb.x, y: world.height };
    }
  }
  bomb.y = toY;
  return null;
}
