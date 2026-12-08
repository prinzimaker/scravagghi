import { Physics } from '../physics/Physics.js';
import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { WeaponDefinitions, WeaponType, explosionRadiusFor } from '../weapons/WeaponSystem.js';
import { SIM_HZ, NO_INPUT } from './GameSimulation.js';
import { clusterSeed, findClusterBurst, liftOutOfTerrain, predictBomblets } from './Cluster.js';

/**
 * Avversario controllato dal computer.
 *
 * Non tocca lo stato della partita: a ogni passo guarda la simulazione e
 * risponde come un giocatore umano, cioè con un input di movimento
 * ({left, right, pauseTimer}) e, quando serve, con azioni accodate
 * (selectWeapon, shoot). Così la partita resta deterministica e il registro
 * dei replay la contiene già tutta: per rivederla non serve l'IA.
 *
 * Il "caso" (errori di mira) viene da un generatore con seed preso dallo
 * stato della simulazione (turnSeed), quindi è ripetibile.
 */

export const Difficulty = {
  EASY: 'facile',
  MEDIUM: 'medio',
  HARD: 'difficile'
};

/**
 * Parametri per livello:
 * - weapons: armi che sa usare (mai la dinamite: si lancia troppo vicino e poi bisogna scappare)
 * - angleError / powerError: errore massimo di mira (gradi / frazione di potenza)
 * - thinkTicks: quanto "pensa" prima di sparare (il mirino si muove intanto)
 */
export const DIFFICULTY_SETTINGS = {
  [Difficulty.EASY]: {
    label: 'Facile',
    weapons: [WeaponType.POOP_BALL],
    angleError: 7,
    powerError: 0.08,
    thinkTicks: 100
  },
  [Difficulty.MEDIUM]: {
    label: 'Medio',
    weapons: [WeaponType.POOP_BALL, WeaponType.GRENADE, WeaponType.CLUSTER_BOMB],
    angleError: 3,
    powerError: 0.035,
    thinkTicks: 75
  },
  [Difficulty.HARD]: {
    label: 'Difficile',
    weapons: [WeaponType.POOP_BALL, WeaponType.GRENADE, WeaponType.BAZOOKA, WeaponType.CLUSTER_BOMB],
    angleError: 1,
    powerError: 0.01,
    thinkTicks: 55
  }
};

/**
 * Il computer impara combattendo: più turni gioca (in questo livello e in
 * quelli prima della serie), più diventa bravo.
 * - esperienza = turni giocati nel livello + perLevel × (livello - 1)
 * - abilità = esperienza / full, da 0 (inizio) a 1 (al massimo)
 * Con l'abilità al massimo:
 * - errori di mira ridotti di aimGain (es. 0,65 = 65% in meno)
 * - pensa thinkGain più in fretta
 * - fa fino a extraWalks spostamenti in più per trovare un colpo buono
 * - impara a usare le armi di `weapons` quando l'abilità arriva alla soglia
 */
export const LEARNING = Object.freeze({
  perLevel: 4,
  full: 14,
  aimGain: 0.65,
  thinkGain: 0.3,
  extraWalks: 2,
  weapons: Object.freeze({
    [Difficulty.EASY]: Object.freeze([
      { weapon: WeaponType.GRENADE, skill: 0.35 },
      { weapon: WeaponType.CLUSTER_BOMB, skill: 0.7 }
    ]),
    [Difficulty.MEDIUM]: Object.freeze([
      { weapon: WeaponType.BAZOOKA, skill: 0.5 }
    ]),
    [Difficulty.HARD]: Object.freeze([])
  })
});

/**
 * Abilità (0..1) dopo `turnsPlayed` turni nel livello `level` della serie
 */
export function learnedSkill(turnsPlayed, level = 1) {
  const experience = Math.max(0, turnsPlayed) + LEARNING.perLevel * Math.max(0, level - 1);
  return Math.min(1, experience / LEARNING.full);
}

/**
 * Parametri del livello di difficoltà migliorati dall'abilità
 * (stessi campi di DIFFICULTY_SETTINGS, più maxWalks e skill)
 */
export function settingsWithSkill(difficulty, skill) {
  const base = DIFFICULTY_SETTINGS[difficulty] || DIFFICULTY_SETTINGS[Difficulty.MEDIUM];
  const aim = 1 - LEARNING.aimGain * skill;
  const weapons = [...base.weapons];
  for (const { weapon, skill: needed } of LEARNING.weapons[difficulty] || []) {
    if (skill >= needed && !weapons.includes(weapon)) weapons.push(weapon);
  }
  return {
    ...base,
    weapons,
    angleError: Math.round(base.angleError * aim * 100) / 100,
    powerError: Math.round(base.powerError * aim * 10000) / 10000,
    thinkTicks: Math.round(base.thinkTicks * (1 - LEARNING.thinkGain * skill)),
    maxWalks: MAX_WALKS + Math.round(LEARNING.extraWalks * skill),
    skill
  };
}

// Stessi limiti del mirino umano (AimController)
const MIN_ANGLE = 5;
const MAX_ANGLE = 175;
const ANGLE_STEP = 2;
const POWER_STEPS = [];
for (let p = 0.2; p <= 1.0001; p += 0.025) POWER_STEPS.push(Math.round(p * 1000) / 1000);

const WALK_TICKS = 50;        // quanto cammina se non trova un colpo buono
const MAX_WALKS = 3;
const GOOD_SHOT_SCORE = 8;    // sotto questo punteggio prova ad avvicinarsi
const AMMO_COST = 6;          // "prezzo" di un colpo con munizioni limitate
const PROXIMITY_RANGE = 400;  // px
const PROXIMITY_BONUS = 5;    // < GOOD_SHOT_SCORE: avvicinarsi non basta per dirsi soddisfatti
const ROBUST_CANDIDATES = 40;

/**
 * Dove esploderebbe un colpo, con le stesse regole di GameSimulation.fireProjectile.
 * @returns {{x:number, y:number} | null} null = fuori dallo schermo
 */
export function predictExplosion(sim, beetle, weaponType, angle, power, targets = sim.physicsTargets()) {
  const weaponDef = WeaponDefinitions[weaponType];
  const startX = beetle.position.x;
  const startY = beetle.position.y - beetle.height;
  const result = Physics.simulateShot(
    startX, startY, angle, power, weaponDef.maxVelocity,
    sim.terrain, targets, null, weaponDef, sim.surface
  );

  const isTimed = weaponDef.delayedExplosion && !weaponDef.explodeOnImpact;
  if (isTimed) {
    const delayTicks = Math.round(weaponDef.explosionDelay / 1000 * SIM_HZ);
    const lastIndex = result.trajectory.length - 1;
    if (delayTicks < lastIndex) {
      const p = result.trajectory[delayTicks];
      return { x: p.x, y: p.y };
    }
  }
  if (!result.impactPoint) return null;
  const { x, y } = result.impactPoint;
  return { x, y, radius: explosionRadiusFor(weaponType, weaponDef, startX, x) };
}

/**
 * Tutti i punti dove esploderebbe un colpo: uno per le armi normali,
 * quelli delle bombette per la bomba a grappolo (con lo stesso seed che
 * userà la simulazione). Vuoto = fuori dallo schermo.
 * @returns {Array<{x:number, y:number}>}
 */
export function predictImpacts(sim, beetle, weaponType, angle, power, targets = sim.physicsTargets()) {
  const weaponDef = WeaponDefinitions[weaponType];
  if (!weaponDef.cluster) {
    const point = predictExplosion(sim, beetle, weaponType, angle, power, targets);
    return point ? [point] : [];
  }
  const startX = beetle.position.x;
  const startY = beetle.position.y - beetle.height;
  const result = Physics.simulateShot(
    startX, startY, angle, power, weaponDef.maxVelocity,
    sim.terrain, targets, null, weaponDef, sim.surface
  );
  const burst = findClusterBurst(result, weaponDef.cluster.burstMinTicks, sim.terrain);
  if (!burst) return [];
  const start = burst.onImpact ? liftOutOfTerrain(sim.terrain, burst.x, burst.y) : burst;
  const world = { terrain: sim.terrain, targets, waterLevel: sim.waterLevel, width: sim.width, height: sim.height };
  return predictBomblets(world, { ...burst, x: start.x, y: start.y }, clusterSeed(sim.turnSeed), weaponDef.cluster.count);
}

/**
 * Quanto è buona un'esplosione in un punto per la squadra `teamId`:
 * + danni (e uccisioni) agli avversari, − danni ai propri scarafaggi,
 * più un piccolo premio se cade vicino a un avversario (così, quando
 * nessun colpo arriva, almeno "scava" nella sua direzione).
 * Stessa formula dei danni di Physics.applyExplosionDamage.
 */
export function scoreExplosion(sim, teamId, point, weaponType) {
  return point ? scoreImpacts(sim, teamId, [point], weaponType) : -1;
}

/**
 * Come scoreExplosion, per più esplosioni di fila (le bombette):
 * la vita tolta da una conta per le successive
 */
export function scoreImpacts(sim, teamId, points, weaponType) {
  if (points.length === 0) return -1;
  const weaponDef = WeaponDefinitions[weaponType];
  const health = new Map(sim.beetles.map(b => [b, b.health]));
  let score = 0;
  let nearestEnemy = Infinity;

  for (const point of points) {
    // La pallina lanciata lontano si allarga (vedi explosionRadiusFor)
    const radius = point.radius || weaponDef.explosionRadius;
    for (const b of sim.beetles) {
      const hp = health.get(b);
      if (hp <= 0) continue;
      const dx = b.position.x - point.x;
      const dy = b.position.y - point.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (b.team_id !== teamId) nearestEnemy = Math.min(nearestEnemy, distance);
      if (distance >= radius) continue;

      const percent = Physics.damagePercentAt(distance, radius, weaponDef);
      const damage = Math.min(hp, Math.ceil(b.maxHealth * percent / 100));
      const kills = damage >= hp;
      health.set(b, hp - damage);
      if (b.team_id === teamId) score -= damage * 1.5 + (kills ? 100 : 0);
      else score += damage + (kills ? 60 : 0);
    }
  }
  if (nearestEnemy < PROXIMITY_RANGE) score += PROXIMITY_BONUS * (1 - nearestEnemy / PROXIMITY_RANGE);
  return score;
}

/**
 * Cerca il colpo migliore per lo scarafaggio di turno.
 * Prima prova tutti gli angoli e le potenze, poi tra i colpi migliori sceglie
 * quello che resta buono anche sbagliando un po' la mira (`spread`).
 * @param {{angle:number, power:number}} [spread] - errore di mira da tollerare
 * @returns {{weapon, angle, power, score}}
 */
export function findBestShot(sim, teamId, weapons, spread = { angle: 1, power: 0.01 }) {
  const beetle = sim.activeBeetle;
  const inventory = beetle.weaponInventory;
  const targets = sim.physicsTargets();
  const evaluate = (weaponType, angle, power) => {
    const points = predictImpacts(sim, beetle, weaponType, angle, power, targets);
    return scoreImpacts(sim, teamId, points, weaponType);
  };

  const candidates = [];
  for (const weaponType of weapons) {
    if (!inventory.canUse(weaponType)) continue;
    const weaponDef = WeaponDefinitions[weaponType];
    // Le armi a grilletto sparano sempre a piena potenza, come per il giocatore
    const powers = weaponDef.instantFire ? [1] : POWER_STEPS;
    // Le munizioni limitate si usano solo se ne vale la pena
    const ammoCost = inventory.getAmmo(weaponType) === Infinity ? 0 : AMMO_COST;

    for (let angle = MIN_ANGLE; angle <= MAX_ANGLE; angle += ANGLE_STEP) {
      for (const power of powers) {
        const score = evaluate(weaponType, angle, power) - ammoCost;
        candidates.push({ weapon: weaponType, angle, power, score, ammoCost });
      }
    }
  }
  if (candidates.length === 0) {
    return { weapon: WeaponType.POOP_BALL, angle: beetle.facing === 1 ? 45 : 135, power: 0.5, score: -Infinity };
  }

  // Ordine stabile: a parità di punteggio vince il primo trovato
  candidates.forEach((c, i) => { c.index = i; });
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);

  // Robustezza: media del punteggio con piccoli errori di angolo e potenza
  let best = null;
  for (const c of candidates.slice(0, ROBUST_CANDIDATES)) {
    const instant = WeaponDefinitions[c.weapon].instantFire;
    const samples = [[0, 0], [-spread.angle, 0], [spread.angle, 0]];
    if (!instant) samples.push([0, -spread.power], [0, spread.power]);
    let total = 0;
    for (const [da, dp] of samples) {
      const angle = clamp(c.angle + da, MIN_ANGLE, MAX_ANGLE);
      const power = instant ? 1 : clamp(c.power + dp, 0.05, 1);
      total += evaluate(c.weapon, angle, power);
    }
    const robust = total / samples.length - c.ammoCost;
    if (!best || robust > best.score) {
      best = { weapon: c.weapon, angle: c.angle, power: c.power, score: robust };
    }
  }
  return best;
}

export class ComputerPlayer {
  /**
   * @param {object} options
   * @param {number} options.teamId - squadra controllata (0 o 1)
   * @param {string} [options.difficulty='medio']
   * @param {number} [options.level=1] - livello della serie: dai livelli
   *   precedenti il computer ha già imparato qualcosa (vedi LEARNING)
   */
  constructor({ teamId, difficulty = Difficulty.MEDIUM, level = 1 }) {
    this.teamId = teamId;
    this.difficulty = DIFFICULTY_SETTINGS[difficulty] ? difficulty : Difficulty.MEDIUM;
    this.level = Number.isInteger(level) && level > 0 ? level : 1;
    this.turnsPlayed = 0;
    this.settings = settingsWithSkill(this.difficulty, this.skill);
    this.turnKey = null;
    this.plan = null;
  }

  /** Abilità attuale (0..1): cresce turno dopo turno */
  get skill() {
    return learnedSkill(this.turnsPlayed, this.level);
  }

  /**
   * È il turno di questa squadra?
   */
  controls(sim) {
    return !!sim.activeBeetle && sim.teamId === this.teamId && sim.phase !== 'gameOver';
  }

  /**
   * Input del prossimo passo. Può accodare azioni nella simulazione.
   */
  nextInput(sim) {
    // Il candelotto dell'ufo è caduto vicino a un suo scarafaggio: scappa dalla parte opposta
    if (this.controls(sim) && sim.ufoDodge && sim.phase === 'escaping') {
      const bomb = sim.ufo && sim.ufo.bomb;
      if (!bomb) return NO_INPUT;
      const away = sim.activeBeetle.position.x >= bomb.x ? 1 : -1;
      return { left: away < 0, right: away > 0, pauseTimer: false };
    }
    if (!this.controls(sim) || sim.phase !== 'aiming') return NO_INPUT;

    // (lo scarafaggio può cambiare a metà turno se l'ufo uccide quello di turno)
    const key = `${sim.turn}:${sim.teamId}:${sim.activeBeetle.id}`;
    // Dopo il passaggio di un ufo il campo è cambiato: ripensa il colpo
    const passes = sim.ufoPasses || 0;
    if (key === this.turnKey && passes !== this.ufoPassesSeen) {
      this.ufoPassesSeen = passes;
      this.walks = 0;
      this.plan = this.makePlan(sim);
    }
    if (key !== this.turnKey) {
      this.ufoPassesSeen = passes;
      // Nuovo turno: quello che ha imparato finora lo rende più bravo
      if (this.turnKey !== null) this.turnsPlayed++;
      this.settings = settingsWithSkill(this.difficulty, this.skill);
      this.turnKey = key;
      this.walks = 0;
      this.plan = this.makePlan(sim);
    }
    const plan = this.plan;
    plan.elapsed++;

    // Prima si avvicina, poi ripensa al colpo
    if (plan.walkTicks > 0) {
      plan.walkTicks--;
      if (plan.walkTicks === 0) this.plan = this.makePlan(sim);
      return { left: plan.walkDir < 0, right: plan.walkDir > 0, pauseTimer: false };
    }

    if (plan.elapsed === 1 && plan.weapon !== sim.activeBeetle.weaponInventory.getCurrentWeapon()) {
      sim.queueAction({ type: 'selectWeapon', weapon: plan.weapon });
    }
    if (!plan.fired && plan.elapsed >= plan.thinkTicks) {
      sim.queueAction({ type: 'shoot', weapon: plan.weapon, angle: plan.angle, power: plan.power });
      plan.fired = true;
    }
    return NO_INPUT;
  }

  /**
   * Angolo e potenza da mostrare sul mirino mentre "pensa"
   */
  aimPreview() {
    const plan = this.plan;
    if (!plan || plan.walkTicks > 0) return null;
    const t = Math.min(1, plan.elapsed / Math.max(1, plan.thinkTicks * 0.7));
    return {
      angle: plan.startAngle + (plan.angle - plan.startAngle) * t,
      power: plan.power * t
    };
  }

  makePlan(sim) {
    const beetle = sim.activeBeetle;
    const settings = this.settings;
    const rng = new DeterministicRandom(sim.turnSeed + 7919 * (this.teamId + 1) + 104729 * (this.walks || 0));
    const best = findBestShot(sim, this.teamId, settings.weapons, {
      angle: Math.max(1, settings.angleError / 2),
      power: Math.max(0.01, settings.powerError / 2)
    });

    // Nessun colpo utile: fa qualche passo verso il nemico più vicino e riprova
    if (best.score < GOOD_SHOT_SCORE && this.walks < settings.maxWalks) {
      const dir = this.safeWalkDirection(sim, beetle);
      if (dir !== 0) {
        this.walks++;
        return { walkTicks: WALK_TICKS, walkDir: dir, elapsed: 0 };
      }
    }

    // Errore di mira, diverso per livello
    const weaponDef = WeaponDefinitions[best.weapon];
    const angle = clamp(best.angle + rng.nextFloat(-1, 1) * settings.angleError, MIN_ANGLE, MAX_ANGLE);
    const power = weaponDef.instantFire
      ? 1
      : clamp(best.power + rng.nextFloat(-1, 1) * settings.powerError, 0.05, 1);

    return {
      walkTicks: 0,
      weapon: best.weapon,
      angle: Math.round(angle * 10) / 10,
      power: Math.round(power * 1000) / 1000,
      startAngle: beetle.facing === 1 ? 45 : 135,
      thinkTicks: settings.thinkTicks,
      elapsed: 0,
      fired: false
    };
  }

  /**
   * Direzione verso il nemico più vicino, se davanti c'è terra (non acqua)
   * @returns {-1|0|1}
   */
  safeWalkDirection(sim, beetle) {
    let target = null;
    let bestDist = Infinity;
    for (const b of sim.beetles) {
      if (!b.isAlive() || b.team_id === this.teamId) continue;
      const d = Math.abs(b.position.x - beetle.position.x);
      if (d < bestDist) { bestDist = d; target = b; }
    }
    if (!target || bestDist < 60) return 0;

    const dir = target.position.x > beetle.position.x ? 1 : -1;
    // Controlla il terreno nel tratto che percorrerà (~70 px)
    for (let dx = 10; dx <= 70; dx += 10) {
      const x = Math.round(beetle.position.x + dir * dx);
      if (x < 5 || x > sim.width - 5) return 0;
      const ground = sim.physics.surfaceBelow(x, beetle.position.y - 30);
      if (ground >= sim.waterLevel - 5 || ground > beetle.position.y + 40) return 0;
    }
    return dir;
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
