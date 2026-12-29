// Test della simulazione senza browser: `npm test` (Node 20+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, SIM_HZ, TURN_TIME_MS, CLOCK_BEAT_MS, NO_INPUT, BOMB_PREP_TICKS } from '../src/sim/GameSimulation.js';
import { WeaponType, CrateContents } from '../src/weapons/WeaponSystem.js';
import { CrateField } from '../src/sim/CrateField.js';

// Zittisce i log della simulazione/armi durante i test
console.log = () => {};

/**
 * Fa girare una partita con un copione: { tick: azione | input }
 */
function play(seed, script, ticks) {
  const sim = new GameSimulation({ seed, allWeapons: true });
  sim.start();
  const events = [...sim.drainEvents()];
  let input = { ...NO_INPUT };
  const hashes = {};
  for (let t = 1; t <= ticks; t++) {
    const entry = script[t];
    if (entry) {
      if (entry.input) input = { ...input, ...entry.input };
      if (entry.action) sim.queueAction(entry.action);
    }
    sim.step(input);
    events.push(...sim.drainEvents());
    if (t % 300 === 0) hashes[t] = sim.hash();
  }
  return { sim, events, hashes };
}

const SCRIPT = {
  1: { input: { right: true } },
  80: { input: { right: false } },
  100: { action: { type: 'jump' } },
  200: { action: { type: 'shoot', weapon: WeaponType.GRENADE, angle: 70, power: 0.55 } },
  230: { input: { left: true } },
  320: { input: { left: false } },
  900: { action: { type: 'shoot', weapon: WeaponType.BAZOOKA, angle: 150, power: 0.6 } },
  1500: { action: { type: 'selectWeapon', weapon: WeaponType.CLUSTER_BOMB } },
  1510: { action: { type: 'shoot', weapon: WeaponType.CLUSTER_BOMB, angle: 20, power: 0.8 } }
};

test('stessi input, stessa partita (impronte identiche)', () => {
  for (const seed of [777, 4242, 1]) {
    const a = play(seed, SCRIPT, 2400);
    const b = play(seed, SCRIPT, 2400);
    assert.deepEqual(a.hashes, b.hashes, `seed ${seed}`);
    assert.deepEqual(a.sim.snapshot(), b.sim.snapshot(), `seed ${seed}`);
  }
});

test('seed diversi, mappe diverse', () => {
  const a = new GameSimulation({ seed: 1 });
  const b = new GameSimulation({ seed: 2 });
  assert.notEqual(a.snapshot().terrainHash, b.snapshot().terrainHash);
});

test('input diversi cambiano la partita', () => {
  const a = play(777, SCRIPT, 600);
  const b = play(777, { ...SCRIPT, 80: { input: { right: false } }, 60: { input: { right: false } } }, 600);
  assert.notEqual(a.hashes[600], b.hashes[600]);
});

test('camminata e salto', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const beetle = sim.activeBeetle;
  const x0 = beetle.position.x;
  for (let i = 0; i < 60; i++) sim.step({ ...NO_INPUT, right: true });
  assert.ok(beetle.position.x > x0 + 20, 'si è mosso a destra');
  assert.equal(beetle.facing, 1);

  for (let i = 0; i < 30; i++) sim.step(NO_INPUT);
  sim.queueAction({ type: 'jump' });
  sim.step(NO_INPUT);
  assert.ok(beetle.airborne, 'in aria dopo il salto');
  let landed = false;
  for (let i = 0; i < 120 && !landed; i++) {
    sim.step(NO_INPUT);
    landed = sim.drainEvents().some(e => e.type === 'landed' && e.beetleId === beetle.id);
  }
  assert.ok(landed, 'atterrato');
  assert.ok(!sim.isJumping);
});

for (const weapon of [WeaponType.POOP_BALL, WeaponType.GRENADE, WeaponType.DYNAMITE, WeaponType.BAZOOKA]) {
  test(`arma ${weapon}: colpo, esplosione o mancato, turno all'altra squadra`, () => {
    const sim = new GameSimulation({ seed: 4242, allWeapons: true });
    sim.start();
    const shooter = sim.activeBeetle;
    const ammoBefore = shooter.weaponInventory.getAmmo(weapon);
    sim.queueAction({ type: 'shoot', weapon, angle: 45, power: 0.5 });

    const types = [];
    for (let i = 0; i < 12 * SIM_HZ && sim.teamId === 0; i++) {
      sim.step(NO_INPUT);
      types.push(...sim.drainEvents().map(e => e.type));
    }
    assert.ok(types.includes('shot'));
    assert.ok(types.includes('explosion') || types.includes('shotMissed'), types.join(','));
    assert.equal(sim.teamId, 1, 'tocca alla squadra rossa');
    if (ammoBefore !== Infinity) {
      assert.equal(shooter.weaponInventory.getAmmo(weapon), ammoBefore - 1);
    }
  });
}

test('granata e dinamite esplodono dopo 5 secondi di gioco', () => {
  for (const weapon of [WeaponType.GRENADE, WeaponType.DYNAMITE]) {
    const sim = new GameSimulation({ seed: 4242 });
    sim.start();
    sim.queueAction({ type: 'shoot', weapon, angle: 80, power: 0.3 });
    let explodedAt = null;
    for (let t = 1; t <= 8 * SIM_HZ && explodedAt === null; t++) {
      sim.step(NO_INPUT);
      if (sim.drainEvents().some(e => e.type === 'explosion')) explodedAt = t;
    }
    // azione applicata al passo 1, che è anche il primo dei 300 passi della miccia;
    // la bomba a mano prima si accende (BOMB_PREP_TICKS), poi viene lanciata
    // (anche il candelotto lanciato si accende prima)
    assert.equal(explodedAt, 5 * SIM_HZ + BOMB_PREP_TICKS, weapon);
  }
  // Candelotto posato (SPAZIO appena toccato): niente accensione prima, miccia subito
  const sim = new GameSimulation({ seed: 4242 });
  sim.start();
  sim.queueAction({ type: 'shoot', weapon: WeaponType.DYNAMITE, angle: 80, power: 0 });
  let explodedAt = null;
  for (let t = 1; t <= 8 * SIM_HZ && explodedAt === null; t++) {
    sim.step(NO_INPUT);
    if (sim.drainEvents().some(e => e.type === 'explosion')) explodedAt = t;
  }
  assert.equal(explodedAt, 5 * SIM_HZ, 'dinamite posata');
});

test('tempo scaduto: penalità del 5% e cambio turno', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const beetle = sim.activeBeetle;
  let timeout = null;
  for (let i = 0; i < TURN_TIME_MS / 1000 * SIM_HZ + 5 && !timeout; i++) {
    sim.step(NO_INPUT);
    timeout = sim.drainEvents().find(e => e.type === 'timeout');
  }
  assert.ok(timeout);
  assert.equal(beetle.health, 95);
  for (let i = 0; i < 70; i++) sim.step(NO_INPUT);
  assert.equal(sim.teamId, 1);
});

test('il timer si ferma con pauseTimer', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  for (let i = 0; i < 120; i++) sim.step({ ...NO_INPUT, pauseTimer: true });
  assert.equal(sim.turnTimeLeft, TURN_TIME_MS);
});

test('casse: si scoprono scavando, cadono a terra, si raccolgono', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const crate = sim.crates.crates[0];
  sim.terrain.excavate(crate.x, crate.y, 30);
  sim.crates.onTerrainChanged();
  assert.ok(crate.revealed);
  assert.equal(sim.physics.surfaceBelow(crate.x, crate.y) - crate.y, CrateField.REST_OFFSET);

  const beetle = sim.activeBeetle;
  crate.content = CrateContents.find(c => c.type === WeaponType.GRENADE);
  const type = crate.content.type;
  beetle.weaponInventory.ammo[type] = 0;
  beetle.position.x = crate.x;
  beetle.position.y = crate.y + 5;
  assert.ok(sim.crates.checkCollection(beetle));
  assert.equal(beetle.weaponInventory.getAmmo(type), crate.content.amount);
  assert.ok(sim.drainEvents().some(e => e.type === 'crateCollected'));
});

test('casse: il kit medico restituisce il 30% o il 50% della vita massima, senza superarla', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const medkits = CrateContents.filter(c => c.healPercent);
  assert.deepEqual(medkits.map(c => c.healPercent).sort(), [30, 50]);

  const beetle = sim.activeBeetle;
  const crate = sim.crates.crates[0];
  sim.terrain.excavate(crate.x, crate.y, 30);
  sim.crates.onTerrainChanged();
  sim.drainEvents();

  const cases = [
    { percent: 30, start: 40, expected: 70 },
    { percent: 50, start: 40, expected: 90 },
    { percent: 50, start: 80, expected: 100 } // non supera il massimo
  ];
  for (const { percent, start, expected } of cases) {
    crate.collected = false;
    crate.content = medkits.find(c => c.healPercent === percent);
    beetle.health = start;
    beetle.position.x = crate.x;
    beetle.position.y = crate.y + 5;
    assert.ok(sim.crates.checkCollection(beetle));
    assert.equal(beetle.health, expected);
    const event = sim.drainEvents().find(e => e.type === 'crateCollected');
    assert.equal(event.healed, expected - start);
  }
});

test('annegamento', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const beetle = sim.beetles[1];
  // Scava un pozzo fino all'acqua sotto lo scarafaggio
  for (let y = beetle.position.y; y < sim.height; y += 20) sim.terrain.excavate(beetle.position.x, y, 25);
  let drowned = false;
  for (let i = 0; i < 3 * SIM_HZ && !drowned; i++) {
    sim.step(NO_INPUT);
    drowned = sim.drainEvents().some(e => e.type === 'drowned' && e.beetleId === beetle.id);
  }
  assert.ok(drowned);
  assert.ok(beetle.isDead());
});

test('fine partita quando una squadra è eliminata', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  sim.beetles.filter(b => b.team_id === 1).forEach(b => b.takeDamage(999));
  sim.endTurn();
  let over = null;
  for (let i = 0; i < 200 && !over; i++) {
    sim.step(NO_INPUT);
    over = sim.drainEvents().find(e => e.type === 'gameOver');
  }
  assert.ok(over);
  assert.equal(over.winnerTeam, 0);
  assert.equal(sim.phase, 'gameOver');
});

test('la bomba a mano si accende prima del lancio, la pallina si prepara', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: 60, power: 0.4 });
  sim.step(NO_INPUT);
  const events = sim.drainEvents();
  assert.ok(events.some(e => e.type === 'bombPreparing' && e.ticks === BOMB_PREP_TICKS));
  assert.equal(sim.projectiles.length, 0);
  for (let i = 0; i < BOMB_PREP_TICKS; i++) sim.step(NO_INPUT);
  assert.ok(sim.drainEvents().some(e => e.type === 'projectileAdded'));
});

test('la bomba a mano manda un evento a ogni rimbalzo, sempre uguale', () => {
  const bounces = () => {
    const { events } = play(4242, { 1: { action: { type: 'shoot', weapon: WeaponType.GRENADE, angle: 45, power: 0.7 } } }, 600);
    return events.filter(e => e.type === 'bounced');
  };
  const a = bounces();
  assert.ok(a.length >= 2, 'almeno due rimbalzi');
  a.forEach((e, i) => {
    assert.equal(e.bounce, i + 1);
    assert.ok(e.strength >= 0 && e.strength <= 1, `forza ${e.strength}`);
    assert.equal(e.weaponType, WeaponType.GRENADE);
  });
  assert.deepEqual(bounces(), a);
});

test('il tempo del turno fa tic tac ogni mezzo secondo, sempre più forte, e si ferma in pausa', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  sim.drainEvents();
  const ticks = [];
  for (let t = 0; t < 700; t++) {
    sim.step({ ...NO_INPUT, pauseTimer: t >= 100 && t < 200 });
    ticks.push(...sim.drainEvents().filter(e => e.type === 'clockTick'));
  }
  assert.equal(ticks.length, TURN_TIME_MS / CLOCK_BEAT_MS - 1); // l'ultimo battito è lo scadere
  ticks.forEach((e, i) => {
    assert.equal(e.tock, i % 2 === 1, 'tic e tac alternati');
    if (i > 0) assert.ok(e.urgency > ticks[i - 1].urgency, 'sempre più forte');
  });
  // nessun tic tac mentre il tempo è fermo
  assert.ok(!ticks.some(e => e.tick > 101 + 1 && e.tick < 200));
});
