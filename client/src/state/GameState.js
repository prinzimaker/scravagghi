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
 * Fotografia dello stato di gioco di una GameScene
 */
export function snapshotGameState(scene) {
  return {
    seed: scene.gameSeed,
    tick: scene.simTick,
    turn: scene.currentTurn,
    team: scene.currentTeamId,
    phase: scene.gamePhase,
    activePlayer: scene.activePlayer ? scene.activePlayer.id : null,
    turnTimeLeft: round(scene.turnTimeLeft),
    players: scene.players.map(p => ({
      id: p.id,
      x: round(p.position.x),
      y: round(p.position.y),
      vx: round(p.vx || 0),
      vy: round(p.vy || 0),
      airborne: !!p.airborne,
      health: p.health,
      score: p.score,
      ammo: { ...p.weaponInventory.ammo }
    })),
    crates: scene.crates ? scene.crates.crates.map(c => ({
      x: round(c.x),
      y: round(c.y),
      revealed: c.revealed,
      collected: c.collected
    })) : [],
    terrainHash: fnv1a(scene.terrain.data)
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
