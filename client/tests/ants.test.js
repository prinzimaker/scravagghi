// Formiche dei livelli avanzati: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, SIM_HZ } from '../src/sim/GameSimulation.js';
import { ANTS_FROM_LEVEL, ANT_BITE_PERCENT, ANT_BITE_TICKS, antsPerSide, antsPerSideForLevel, antsInLevel, antsDelaySeconds, ANT_KILL_POINTS } from '../src/sim/Ants.js';
import { AntColony } from '../src/sim/Ants.js';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { newSeries, levelResult, advanceSeries } from '../src/sim/Series.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

/**
 * Livello con le formiche che entrano subito (senza aspettare il ritardo):
 * entrano al primo passo
 */
function antSim(seed, level = 3) {
  const sim = new GameSimulation({ seed, level });
  sim.antsStartTick = 0;
  sim.start();
  sim.step(NO_INPUT);
  sim.drainEvents();
  return sim;
}

/** Lascia passare il tempo senza fare niente (i turni scadono da soli) */
function idle(sim, ticks) {
  for (let i = 0; i < ticks && sim.phase !== 'gameOver'; i++) sim.step(NO_INPUT);
}

test('quante formiche entrano per lato a ogni turno', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(antsPerSide), [1, 1, 1, 2, 2, 3, 5, 7, 9]);
  // Per livello: 3-5 una per lato, 6-7 due, 8 tre, poi 5, 7, ...
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(antsPerSideForLevel), [1, 1, 1, 2, 2, 3, 5, 7]);
});

test('le formiche ci sono solo dal livello 3', () => {
  assert.equal(ANTS_FROM_LEVEL, 3);
  assert.equal(antsInLevel(1), false);
  assert.equal(antsInLevel(2), false);
  assert.equal(antsInLevel(3), true);
  assert.equal(new GameSimulation({ seed: 777 }).ants, null);
  assert.equal(new GameSimulation({ seed: 777, level: 2 }).ants, null);
  assert.ok(new GameSimulation({ seed: 777, level: 3 }).ants);
});

test('le prime formiche arrivano dopo 120 s al livello 3, 5 s prima a ogni livello', () => {
  assert.equal(antsDelaySeconds(3), 120);
  assert.equal(antsDelaySeconds(4), 115);
  assert.equal(antsDelaySeconds(5), 110);
  assert.equal(antsDelaySeconds(20), 35);
  assert.equal(antsDelaySeconds(21), 30);
  assert.equal(antsDelaySeconds(50), 30); // mai prima di 30 s

  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  idle(sim, 120 * SIM_HZ - 1);
  assert.equal(sim.ants.ants.length, 0);
  sim.step(NO_INPUT);
  const events = sim.drainEvents();
  assert.ok(events.some(e => e.type === 'antsEntered' && e.count === 2 && e.wave === 1));
  const ants = sim.ants.ants;
  assert.equal(ants.length, 2);
  assert.ok(ants.some(a => a.x < 0));
  assert.ok(ants.some(a => a.x > sim.width));
});

test('le formiche entrano una volta sola, poi restano quelle', () => {
  const sim = antSim(777, 6);
  assert.equal(sim.ants.ants.length, 4); // livello 6: due per lato
  idle(sim, 60 * 13 * 4);
  assert.ok(sim.turn >= 3);
  assert.equal(sim.antsWave, 1);
  assert.equal(sim.ants.ants.length, 4);
});

test('le formiche vanno verso lo scarafaggio di turno, superano il terreno e mordono l\'1%', () => {
  const sim = antSim(4242);
  const target = sim.activeBeetle;
  const left = sim.ants.ants.find(a => a.x < 0);
  const startDistance = Math.abs(target.position.x - left.x);
  sim.turnTimeLeft = Infinity; // il turno non scade: le formiche hanno tempo di arrivare
  let bite = null;
  for (let i = 0; i < 60 * 40 && !bite; i++) {
    sim.step(NO_INPUT);
    bite = sim.drainEvents().find(e => e.type === 'antBite');
  }
  assert.ok(bite, 'nessun morso');
  assert.ok(Math.abs(target.position.x - left.x) < startDistance);
  const victim = sim.getBeetle(bite.beetleId);
  assert.equal(bite.percent, ANT_BITE_PERCENT);
  assert.equal(bite.damage, Math.ceil(victim.maxHealth * 0.01));
  // Le formiche non stanno mai dentro il terreno e lo toccano sempre
  for (const ant of sim.ants.ants) {
    assert.ok(!sim.ants.solid(ant.x, ant.y));
    assert.ok(sim.ants.touchesGround(ant.x, ant.y));
  }
  // Una formica non morde più di una volta al secondo
  const health = victim.health;
  const ants = sim.ants.ants.filter(a => a.biteWait > 0).length;
  for (let i = 0; i < ANT_BITE_TICKS - 1; i++) sim.step(NO_INPUT);
  assert.ok(victim.health >= health - ants * bite.damage);
});

test('cambiato il turno, le formiche vanno verso l\'altro scarafaggio', () => {
  const sim = antSim(777);
  idle(sim, 60 * 13);
  const target = sim.activeBeetle;
  assert.equal(target.team_id, 1);
  const before = sim.ants.ants.map(a => Math.abs(a.x - target.position.x));
  idle(sim, 60 * 3);
  const after = sim.ants.ants.map(a => Math.abs(a.x - target.position.x));
  after.forEach((d, i) => assert.ok(d < before[i], `formica ${i}`));
});

test('un\'esplosione uccide le formiche vicine e dà 250 punti a formica a chi ha sparato', () => {
  const sim = antSim(777);
  const ant = sim.ants.ants[0];
  ant.x = 600;
  ant.y = sim.ants.surfaceY(600) - 1;
  const shooter = sim.activeBeetle;
  const before = shooter.score;
  sim.explode(600, ant.y, { explosionRadius: 30, damage: 0 }, WeaponType.GRENADE);
  assert.ok(!sim.ants.ants.includes(ant));
  const killed = sim.drainEvents().find(e => e.type === 'antsKilled');
  assert.ok(killed);
  assert.equal(ANT_KILL_POINTS, 250);
  assert.equal(killed.points, 250 * killed.count);
  assert.equal(shooter.score, before + killed.points);
  assert.equal(killed.beetleId, shooter.id);
});

test('se le formiche uccidono l\'ultimo della squadra di turno nessuno vince e il livello si ripete', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  // Il compagno è già morto, a quello di turno resta poca vita
  sim.beetles.filter(b => b.team_id === active.team_id && b !== active).forEach(b => b.takeDamage(9999));
  active.health = 1;
  const ant = sim.ants.ants[0];
  ant.x = active.position.x;
  ant.y = active.position.y;
  sim.step(NO_INPUT);
  const events = sim.drainEvents();
  assert.ok(events.some(e => e.type === 'antBite' && e.killed));
  const over = events.find(e => e.type === 'gameOver');
  assert.ok(over);
  assert.equal(over.winnerTeam, -1);
  assert.equal(over.antsWon, true);

  const series = { ...newSeries(), level: 3, totals: [500, 200], playerTotals: { p0: 500 } };
  sim.beetles[2].addScore(300);
  const result = levelResult(series, sim);
  assert.equal(result.repeat, true);
  assert.deepEqual(result.totals, [500, 200]); // i punti del livello perso non contano
  const next = advanceSeries(series, result);
  assert.equal(next.level, 3);
  assert.deepEqual(next.totals, [500, 200]);
  assert.equal(next.history.length, 0);
});

test('se muore uno scarafaggio di turno ma la squadra ne ha altri si va avanti', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  active.health = 1;
  const ant = sim.ants.ants[0];
  ant.x = active.position.x;
  ant.y = active.position.y;
  sim.step(NO_INPUT);
  assert.notEqual(sim.phase, 'gameOver');
  assert.equal(sim.antsWon, false);
  assert.equal(sim.phase, 'animating'); // turno finito
});

test('con le formiche stessa partita = stessa impronta, e il replay si rigioca uguale', () => {
  const play = () => {
    const sim = new GameSimulation({ seed: 4242, level: 4 });
    const recorder = new ReplayRecorder(sim);
    const bot = new DeterministicRandom(99);
    sim.start();
    let input = { ...NO_INPUT };
    while (sim.phase !== 'gameOver' && sim.tick < 60 * 150) {
      if (sim.phase === 'aiming' && bot.nextInt(0, 400) === 0) {
        sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: bot.nextInt(20, 160), power: bot.nextInt(30, 90) / 100 });
      }
      if (bot.nextInt(0, 50) === 0) input = { ...NO_INPUT, left: bot.nextBool(), right: bot.nextBool() };
      const actions = sim.step(input);
      recorder.record(sim.tick, input, actions);
      sim.drainEvents();
    }
    return { sim, replay: recorder.toJSON() };
  };
  const a = play();
  const b = play();
  assert.equal(a.sim.hash(), b.sim.hash());
  assert.ok(a.sim.snapshot().ants.length > 0 || a.sim.phase === 'gameOver');
  assert.equal(a.replay.level, 4);
  const replayed = runReplay(JSON.parse(JSON.stringify(a.replay)));
  assert.ok(replayed.ok, JSON.stringify(replayed.mismatches.slice(0, 3)));
  assert.equal(replayed.sim.hash(), a.sim.hash());
});

test('le formiche mordono solo lo scarafaggio di turno, non gli altri', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  const other = sim.beetles.find(b => b !== active && b.team_id !== active.team_id);
  const ant = sim.ants.ants[0];
  const health = other.health;
  // Ferma sopra un avversario (lo scarafaggio di turno è lontano)
  for (let i = 0; i < 120; i++) {
    ant.x = other.position.x;
    ant.y = other.position.y;
    sim.step(NO_INPUT);
  }
  assert.equal(other.health, health);
  assert.ok(!sim.drainEvents().some(e => e.type === 'antBite' && e.beetleId === other.id));
});

test('le formiche seguono il contorno: su per la parete, a testa in giù sotto la sporgenza, mai nel vuoto', () => {
  // Piano a y=100 con un "fungo": gambo x 80-89 (y 60-99), cappello x 60-109 (y 50-59)
  const terrain = new TerrainMask(200, 140);
  for (let x = 0; x < 200; x++) for (let y = 100; y < 140; y++) terrain.setPixel(x, y, true);
  for (let x = 80; x < 90; x++) for (let y = 60; y < 100; y++) terrain.setPixel(x, y, true);
  for (let x = 60; x < 110; x++) for (let y = 50; y < 60; y++) terrain.setPixel(x, y, true);
  const colony = new AntColony({ terrain, width: 200, waterLevel: 130 });
  const [ant] = colony.spawn(1);
  ant.x = 10;
  ant.y = 99;
  const target = { position: { x: 150, y: 100 }, width: 28, height: 17, isAlive: () => true };

  let upsideDown = false;
  let onWall = false;
  let prev = { x: ant.x, y: ant.y };
  for (let t = 0; t < 60 * 20 && ant.x < 150; t++) {
    colony.step(target);
    assert.ok(!colony.solid(ant.x, ant.y), `dentro il terreno a ${ant.x},${ant.y}`);
    assert.ok(colony.touchesGround(ant.x, ant.y), `nel vuoto a ${ant.x},${ant.y}`);
    assert.ok(Math.abs(ant.x - prev.x) + Math.abs(ant.y - prev.y) <= 3, 'salto');
    if (colony.solid(ant.x, ant.y - 1) && !colony.solid(ant.x, ant.y + 1)) upsideDown = true;
    if (ant.y < 95 && ant.y > 62 && (colony.solid(ant.x + 1, ant.y) || colony.solid(ant.x - 1, ant.y))) onWall = true;
    prev = { x: ant.x, y: ant.y };
  }
  assert.ok(upsideDown, 'non è passata a testa in giù sotto il cappello');
  assert.ok(onWall, 'non è salita sul gambo');
  assert.ok(ant.x >= 140, `non è arrivata (x=${ant.x})`);
  assert.equal(ant.y, 99);
});

test('tra un turno e l\'altro le formiche non mordono nessuno', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  sim.turnTimeLeft = 1; // il turno scade al prossimo passo
  sim.step(NO_INPUT);
  assert.equal(sim.phase, 'animating');
  const ant = sim.ants.ants[0];
  const health = active.health;
  for (let i = 0; i < 40 && sim.activeBeetle === active; i++) {
    ant.x = active.position.x;
    ant.y = active.position.y - 1;
    ant.biteWait = 0;
    sim.step(NO_INPUT);
    assert.ok(!sim.drainEvents().some(e => e.type === 'antBite'), 'morso fuori turno');
  }
  assert.equal(active.health, health);
});

test('dopo che lo scarafaggio di turno ha sparato le formiche non lo mordono più', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  sim.queueAction({ type: 'shoot', weapon: WeaponType.BAZOOKA, angle: 45, power: 0.1 });
  sim.step(NO_INPUT);
  assert.notEqual(sim.phase, 'aiming');
  const ant = sim.ants.ants[0];
  const health = active.health;
  for (let i = 0; i < 30 && sim.phase !== 'aiming'; i++) {
    ant.x = active.position.x;
    ant.y = active.position.y - 1;
    ant.biteWait = 0;
    sim.step(NO_INPUT);
    assert.ok(!sim.drainEvents().some(e => e.type === 'antBite'), 'morso dopo lo sparo');
  }
});

test('prima dello sparo le formiche mordono lo scarafaggio di turno', () => {
  const sim = antSim(777);
  const active = sim.activeBeetle;
  const ant = sim.ants.ants[0];
  ant.x = active.position.x;
  ant.y = active.position.y - 1;
  ant.biteWait = 0;
  sim.step(NO_INPUT);
  assert.ok(sim.drainEvents().some(e => e.type === 'antBite' && e.beetleId === active.id));
});
