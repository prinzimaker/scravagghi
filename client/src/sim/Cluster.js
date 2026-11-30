import { DeterministicRandom } from '../utils/DeterministicRandom.js';

/**
 * Bomba a grappolo: vola come una pallina e, mentre scende, si apre in aria
 * a circa BURST_HEIGHT pixel sopra il terreno (o quando tocca qualcosa prima),
 * lasciando cadere una pioggia di bombette sulla zona dove sarebbe caduta.
 * Ogni bombetta esplode appena tocca il terreno o uno scarafaggio.
 *
 * Tutto è deterministico: le velocità delle bombette vengono da un
 * generatore con seed preso dalla partita (seed del turno), il movimento
 * avanza a passi fissi di 1/60 s. Le stesse funzioni servono al computer
 * per prevedere dove cadranno (predictBomblets).
 */
const DT = 1 / 60;
export const BOMBLET_GRAVITY = 980;
export const BOMBLET_BEETLE_GRACE_TICKS = 10; // appena uscite non colpiscono chi sta sotto la bomba
const BOMBLET_MAX_TICKS = 6 * 60;
const SPREAD_SPEED = 130; // px/s: quanto si allarga il ventaglio di bombette
export const BURST_HEIGHT = 110; // px sopra il terreno a cui la bomba si apre

/**
 * Seed delle bombette: fisso per tutto il turno, così il computer può
 * prevedere il ventaglio prima di lanciare
 */
export function clusterSeed(turnSeed) {
  return ((turnSeed >>> 0) * 31 + 977) >>> 0;
}

/**
 * C'è terreno entro `height` pixel sotto il punto?
 */
function groundWithin(terrain, x, y, height) {
  const fx = Math.floor(x);
  for (let dy = 0; dy <= height; dy += 3) {
    if (terrain.isSolid(fx, Math.floor(y + dy))) return true;
  }
  return false;
}

/**
 * Dove si apre la bomba, data la sua traiettoria (un punto ogni 1/60 s,
 * vedi Physics.simulateShot): il primo punto in discesa, dopo almeno
 * `minTicks` passi, che ha il terreno a meno di BURST_HEIGHT pixel sotto;
 * se prima tocca terra o uno scarafaggio, lì.
 * @returns {{index, x, y, vx, vy, onImpact:boolean} | null} null = uscita dallo schermo
 */
export function findClusterBurst(result, minTicks, terrain) {
  const trajectory = result.trajectory;
  const last = trajectory.length - 1;
  for (let i = 1; i < last; i++) {
    const p = trajectory[i];
    const prev = trajectory[i - 1];
    if (i >= minTicks && p.y > prev.y && !p.event && groundWithin(terrain, p.x, p.y, BURST_HEIGHT)) {
      return { index: i, x: p.x, y: p.y, vx: (p.x - prev.x) / DT, vy: (p.y - prev.y) / DT, onImpact: false };
    }
  }
  if (!result.impactPoint) return null;
  const prev = trajectory[Math.max(0, last - 1)];
  const p = result.impactPoint;
  return { index: last, x: p.x, y: p.y, vx: (p.x - prev.x) / DT, vy: (p.y - prev.y) / DT, onImpact: true };
}

/**
 * Se il punto è dentro il terreno, lo sposta in su fino all'aria (max 30 px)
 */
export function liftOutOfTerrain(terrain, x, y) {
  let ly = y;
  for (let i = 0; i < 30 && terrain.isSolid(Math.floor(x), Math.floor(ly)); i++) ly -= 1;
  return { x, y: ly - 2 };
}

/**
 * Bombette appena uscite: ventaglio da sinistra a destra, un po' verso l'alto
 * @returns {Array<{x, y, vx, vy, age}>}
 */
export function spawnBomblets(burst, seed, count) {
  const rng = new DeterministicRandom(seed);
  const bomblets = [];
  for (let i = 0; i < count; i++) {
    const spread = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
    const vx = burst.vx * 0.5 + spread * SPREAD_SPEED + rng.nextFloat(-20, 20);
    let vy = -rng.nextFloat(80, 200);
    if (burst.onImpact) vy -= 60; // aperta per terra: salta più in alto
    bomblets.push({ x: burst.x, y: burst.y, vx, vy, age: 0 });
  }
  return bomblets;
}

/**
 * Un passo (1/60 s) di una bombetta. Modifica `b`.
 * @param {object} world - { terrain, targets, waterLevel, width, height }
 *   targets nel formato di Physics (x = centro, y = piedi, width, height, isAlive)
 * @returns {null | {type:'impact'|'water'|'gone', x, y}}
 */
export function stepBomblet(b, world) {
  b.age++;
  b.vy += BOMBLET_GRAVITY * DT;
  const nx = b.x + b.vx * DT;
  const ny = b.y + b.vy * DT;
  const steps = Math.max(1, Math.ceil(Math.hypot(nx - b.x, ny - b.y) / 2));
  const checkBeetles = b.age > BOMBLET_BEETLE_GRACE_TICKS;

  for (let s = 1; s <= steps; s++) {
    const px = b.x + (nx - b.x) * s / steps;
    const py = b.y + (ny - b.y) * s / steps;
    if (px < 0 || px >= world.width || py >= world.height) return finish(b, 'gone', px, py);
    if (py >= world.waterLevel) return finish(b, 'water', px, world.waterLevel);
    if (world.terrain.isSolid(Math.floor(px), Math.floor(py))) return finish(b, 'impact', px, py);
    if (checkBeetles) {
      for (const t of world.targets) {
        if (!t.isAlive) continue;
        if (px >= t.x - t.width / 2 - 4 && px <= t.x + t.width / 2 + 4 &&
            py >= t.y - t.height - 4 && py <= t.y + 4) {
          return finish(b, 'impact', px, py);
        }
      }
    }
  }
  b.x = nx;
  b.y = ny;
  if (b.age >= BOMBLET_MAX_TICKS) return finish(b, 'gone', b.x, b.y);
  return null;
}

function finish(b, type, x, y) {
  b.x = x;
  b.y = y;
  return { type, x, y };
}

/**
 * Previsione (per il computer): dove esploderanno le bombette, con il
 * terreno e gli scarafaggi di adesso
 * @returns {Array<{x, y}>}
 */
export function predictBomblets(world, burst, seed, count) {
  const points = [];
  for (const b of spawnBomblets(burst, seed, count)) {
    let r = null;
    while (!r) r = stepBomblet(b, world);
    if (r.type === 'impact') points.push({ x: r.x, y: r.y });
  }
  return points;
}
