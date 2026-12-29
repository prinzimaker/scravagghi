/**
 * Stato di gioco in forma di dati semplici, senza oggetti Phaser.
 *
 * Serve come base per multiplayer e replay: due client (o un replay) che
 * partono dallo stesso seed e ricevono gli stessi input devono arrivare alla
 * stessa fotografia, e quindi alla stessa impronta (hash).
 *
 * Le coordinate sono arrotondate al centesimo di pixel: piccole differenze
 * di calcolo in virgola mobile non contano, una posizione diversa sì.
 */

const round = (v) => Math.round(v * 100) / 100;

/**
 * Impronta FNV-1a a 32 bit di una stringa o di un array di byte
 */
export function fnv1a(input, hash = 0x811c9dc5) {
  let h = hash >>> 0;
  if (typeof input === 'string') {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  } else {
    for (let i = 0; i < input.length; i++) {
      h ^= input[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

/**
 * Fotografia dello stato di una GameSimulation
 */
export function snapshotGameState(sim) {
  return {
    seed: sim.seed,
    tick: sim.tick,
    turn: sim.turn,
    team: sim.teamId,
    phase: sim.phase,
    activeBeetle: sim.activeBeetle ? sim.activeBeetle.id : null,
    turnTimeLeft: round(sim.turnTimeLeft),
    beetles: sim.beetles.map(b => ({
      id: b.id,
      x: round(b.position.x),
      y: round(b.position.y),
      vx: round(b.vx),
      vy: round(b.vy),
      airborne: b.airborne,
      blasted: !!b.blasted,
      facing: b.facing,
      health: b.health,
      score: b.score,
      weapon: b.weaponInventory.currentWeapon,
      ammo: { ...b.weaponInventory.ammo }
    })),
    crates: sim.crates.crates.map(c => ({
      x: round(c.x),
      y: round(c.y),
      revealed: c.revealed,
      collected: c.collected
    })),
    livesFound: [...sim.crates.livesFound],
    projectiles: sim.projectiles.map(p => ({
      id: p.id,
      weaponType: p.weaponType,
      x: round(p.x),
      y: round(p.y),
      countdown: p.countdown
    })),
    rocks: sim.rocks ? sim.rocks.moving.map(r => ({
      id: r.id,
      x: r.ax,
      y: r.ay,
      vx: round(r.vx),
      vy: round(r.vy)
    })) : [],
    ...(sim.mind ? { mind: sim.mind.ticks } : {}),
    antsWave: sim.antsWave || 0,
    ants: sim.ants ? sim.ants.ants.map(a => ({ id: a.id, x: a.x, y: a.y, h: a.heading, hand: a.hand, bite: a.biteWait, budget: round(a.budget) })) : [],
    // Solo nei livelli con gli ufo (così le impronte degli altri livelli non cambiano)
    ...(sim.ufoActive ? {
      ufo: sim.ufo ? { x: round(sim.ufo.x), dir: sim.ufo.dir, team: sim.ufo.team, flying: sim.ufo.flying, dropped: sim.ufo.dropped } : null,
      nextUfoTick: sim.nextUfoTick,
      ufoTeam: sim.ufoTeam,
      ufoDodge: sim.ufoDodge ? sim.ufoDodge.beetleId : null
    } : {}),
    terrainHash: fnv1a(sim.terrain.data)
  };
}

/**
 * Impronta dello stato: stringa esadecimale di 8 caratteri
 */
export function hashGameState(snapshot) {
  // Infinity non è rappresentabile in JSON: lo scrive come stringa
  const json = JSON.stringify(snapshot, (key, value) => (value === Infinity ? 'inf' : value));
  return fnv1a(json).toString(16).padStart(8, '0');
}
