// Formiche dei livelli avanzati: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { ANTS_FROM_LEVEL, ANT_BITE_PERCENT, ANT_BITE_TICKS, antsPerSide, antsInLevel } from '../src/sim/Ants.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { newSeries, levelResult, advanceSeries } from '../src/sim/Series.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

/** Lascia passare il tempo senza fare niente (i turni scadono da soli) */
function idle(sim, ticks) {
  for (let i = 0; i < ticks && sim.phase !== 'gameOver'; i++) sim.step(NO_INPUT);
}

test('quante formiche entrano per lato a ogni turno', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(antsPerSide), [1, 1, 1, 2, 2, 3, 5, 7, 9]);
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

test('al primo turno entra una formica per lato, dai bordi', () => {
  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  const events = sim.drainEvents();
  assert.ok(events.some(e => e.type === 'antsEntered' && e.count === 2));
  const ants = sim.ants.ants;
  assert.equal(ants.length, 2);
  assert.ok(ants.some(a => a.x < 0));
  assert.ok(ants.some(a => a.x > sim.width));

  // Al secondo scarafaggio dello stesso turno non ne entrano altre
  idle(sim, 60 * 13);
  assert.equal(sim.teamId, 1);
  assert.equal(sim.ants.ants.length, 2);
  // Al turno 2 sì
  idle(sim, 60 * 13);
  assert.equal(sim.turn, 2);
  assert.equal(sim.ants.ants.length, 4);
});

test('le formiche vanno verso lo scarafaggio di turno, superano il terreno e mordono il 3%', () => {
  const sim = new GameSimulation({ seed: 4242, level: 3 });
  sim.start();
  sim.drainEvents();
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
  assert.equal(bite.damage, Math.ceil(victim.maxHealth * 0.03));
  // Le formiche stanno sulla superficie, mai dentro il terreno
  for (const ant of sim.ants.ants) {
    assert.ok(ant.y <= sim.ants.surfaceY(ant.x) + 0.5);
  }
  // Una formica non morde più di una volta al secondo
  const health = victim.health;
  const ants = sim.ants.ants.filter(a => a.biteWait > 0).length;
  for (let i = 0; i < ANT_BITE_TICKS - 1; i++) sim.step(NO_INPUT);
  assert.ok(victim.health >= health - ants * bite.damage);
});

test('cambiato il turno, le formiche vanno verso l\'altro scarafaggio', () => {
  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  idle(sim, 60 * 13);
  const target = sim.activeBeetle;
  assert.equal(target.team_id, 1);
  const before = sim.ants.ants.map(a => Math.abs(a.x - target.position.x));
  idle(sim, 60 * 3);
  const after = sim.ants.ants.map(a => Math.abs(a.x - target.position.x));
  after.forEach((d, i) => assert.ok(d < before[i], `formica ${i}`));
});

test('un\'esplosione uccide le formiche vicine', () => {
  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  sim.drainEvents();
  const ant = sim.ants.ants[0];
  ant.x = 600;
  ant.y = sim.ants.surfaceY(600);
  sim.explode(600, ant.y, { explosionRadius: 30, damage: 0 }, WeaponType.GRENADE);
  assert.ok(!sim.ants.ants.includes(ant));
  assert.ok(sim.drainEvents().some(e => e.type === 'antsKilled'));
});

test('se le formiche uccidono l\'ultimo della squadra di turno nessuno vince e il livello si ripete', () => {
  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  sim.drainEvents();
  const active = sim.activeBeetle;
  // Il compagno è già morto, a quello di turno resta poca vita
  sim.beetles.filter(b => b.team_id === active.team_id && b !== active).forEach(b => b.takeDamage(9999));
  active.health = 2;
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
  const sim = new GameSimulation({ seed: 777, level: 3 });
  sim.start();
  sim.drainEvents();
  const active = sim.activeBeetle;
  active.health = 2;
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
    while (sim.phase !== 'gameOver' && sim.tick < 60 * 120) {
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
