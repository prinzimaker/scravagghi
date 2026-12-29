/**
 * Palloncino con un candelotto di dinamite appeso (richiesta di Aldus).
 *
 * SPAZIO lascia andare il palloncino: sale e si sposta da solo verso il nemico
 * più vicino. Premendo ancora SPAZIO lo scarafaggio spara col fucile: la mira
 * è automatica, il colpo prende sempre il palloncino e lo fa scoppiare. Il
 * candelotto cade in verticale fino al terreno ed esplode come la dinamite
 * normale. Il palloncino vola al massimo BALLOON_LIFE_S secondi dal lancio: se
 * nessuno spara prima scoppia da solo e il candelotto cade lo stesso (scelta di
 * Aldus); se esce prima dallo schermo il colpo è perso.
 * Intanto il tempo del turno è fermo.
 *
 * Solo dati e regole, niente Phaser: fa parte della simulazione deterministica.
 * Il disegno è in views/Balloon.js.
 */

/** Salita (px/s) */
export const BALLOON_RISE_SPEED = 180;
/** Spostamento verso i nemici (px/s) in quota; mentre sale va più piano */
export const BALLOON_DRIFT_SPEED = 210;
export const BALLOON_RISING_DRIFT = 0.6;
/** Secondi di volo dal lancio: poi scoppia da solo e il candelotto cade (richiesta di Aldus) */
export const BALLOON_LIFE_S = 5;
/** Quota di volo (y del centro del palloncino); se una collina è più alta la scavalca */
export const BALLOON_CRUISE_Y = 120;
/** Raggio del palloncino e distanza del candelotto appeso sotto (px) */
export const BALLOON_RADIUS = 14;
export const BALLOON_ROPE = 36;
/** Prima di tanti passi dal lancio il fucile non spara (evita la doppia pressione per sbaglio) */
export const BALLOON_ARM_TICKS = 30;
/** Incastrato (per esempio sotto un tetto di terra) per tanti passi: scoppia da solo */
export const BALLOON_STUCK_TICKS = 120;

/**
 * Verso del palloncino: il nemico vivo più vicino (-1 sinistra, 1 destra)
 */
export function balloonDirection(beetle, beetles) {
  let nearest = null;
  for (const b of beetles) {
    if (!b.isAlive() || b.team_id === beetle.team_id) continue;
    const dx = b.position.x - beetle.position.x;
    if (nearest === null || Math.abs(dx) < Math.abs(nearest)) nearest = dx;
  }
  return Math.sign(nearest || 0) || beetle.facing;
}

/**
 * Un passo (1/60 s) del palloncino. Modifica `b` ({ x, y, dir, age, stuck }).
 * @param {object} world - { terrain, width }
 * @returns {null|'gone'|'stuck'|'expired'} null se vola ancora
 */
export function stepBalloon(b, { terrain, width }) {
  const dt = 1 / 60;
  const solid = (x, y) => terrain.isSolid(Math.round(x), Math.round(y));
  b.age++;

  const wallAhead = solid(b.x + b.dir * (BALLOON_RADIUS + 1), b.y) ||
    solid(b.x + b.dir * 7, b.y + BALLOON_ROPE) || solid(b.x + b.dir * 7, b.y + BALLOON_ROPE + 10);
  const roof = solid(b.x, b.y - BALLOON_RADIUS - 3);
  const wantsUp = b.y > BALLOON_CRUISE_Y || wallAhead;

  if (wantsUp && !roof) {
    b.y -= BALLOON_RISE_SPEED * dt;
    if (!wallAhead) b.y = Math.max(BALLOON_CRUISE_Y, b.y);
  }
  if (!wallAhead) b.x += b.dir * BALLOON_DRIFT_SPEED * (wantsUp ? BALLOON_RISING_DRIFT : 1) * dt;

  b.stuck = wallAhead && roof ? b.stuck + 1 : 0;
  if (b.stuck >= BALLOON_STUCK_TICKS) return 'stuck';
  if (b.age >= BALLOON_LIFE_S * 60) return 'expired';
  if (b.x < -BALLOON_RADIUS || b.x > width + BALLOON_RADIUS) return 'gone';
  return null;
}
