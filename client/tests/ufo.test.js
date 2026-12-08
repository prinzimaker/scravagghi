// Ufo dal livello 10: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { UFO_FROM_LEVEL, UFO_AIM_ERROR, UFO_RETURN_MIN_S, UFO_RETURN_MAX_S, ufoBombsPerTeam, ufoInLevel, ufoFirstDelaySeconds } from '../src/sim/Ufo.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { newSeries, levelResult } from '../src/sim/Series.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

/** Fa passare il tempo finché `done` è vero (o finisce la partita) */
function runUntil(sim, done, maxTicks = 60 * 60) {
  const events = [];
  for (let i = 0; i < maxTicks && sim.phase !== 'gameOver' && !done(); i++) {
    sim.step(NO_INPUT);
    events.push(...sim.drainEvents());
  }
  return events;
}

test('gli ufo ci sono solo dal livello 10', () => {
  assert.equal(UFO_FROM_LEVEL, 10);
  assert.equal(ufoInLevel(9), false);
  assert.equal(ufoInLevel(10), true);
  assert.equal(new GameSimulation({ seed: 777, level: 9 }).ufoActive, false);
  assert.equal(new GameSimulation({ seed: 777, level: 10 }).ufoActive, true);
});

test('candelotti per squadra: 1 ai livelli 10-11, 2 ai 12-13, poi uno in più a livello', () => {
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15, 16].map(ufoBombsPerTeam), [0, 1, 1, 2, 2, 3, 4, 5]);
});

test('primo passaggio dopo 90 s al livello 10, 5 s prima a ogni livello successivo', () => {
  assert.deepEqual([10, 11, 12, 14, 20].map(ufoFirstDelaySeconds), [90, 85, 80, 70, 40]);
  assert.equal(ufoFirstDelaySeconds(40), 20); // mai prima di 20 s
});

test('l\'ufo colpisce la squadra di turno, poi dopo 10-30 s torna per l\'altra; il tempo del turno resta fermo', () => {
  const sim = new GameSimulation({ seed: 777, level: 10, rocks: false });
  sim.ants = null; // senza formiche, che in 90 s di attesa mangerebbero tutti
  sim.start();
  sim.drainEvents();
  let events = runUntil(sim, () => sim.phase === 'ufo', 60 * 200);
  assert.equal(sim.phase, 'ufo');
  assert.ok(sim.tick >= 90 * 60 && sim.tick < 105 * 60, `arrivato al passo ${sim.tick}`);
  const first = events.find(e => e.type === 'ufoArrived');
  const active = sim.activeBeetle;
  assert.equal(first.team, active.team_id);
  assert.equal(first.targetId, active.id);
  assert.equal(first.bombs, 1);
  const aimedAt = active.position.x;
  const timeLeft = sim.turnTimeLeft;

  events = runUntil(sim, () => sim.phase !== 'ufo');
  const drops = events.filter(e => e.type === 'ufoDropped');
  assert.equal(drops.length, 1);
  assert.ok(Math.abs(drops[0].x - aimedAt) <= UFO_AIM_ERROR + 0.1);
  const left = events.find(e => e.type === 'ufoLeft');
  assert.ok(left);
  if (active.isAlive()) {
    assert.ok(events.some(e => e.type === 'turnResumed'));
    assert.equal(sim.turnTimeLeft, timeLeft);
  }
  // Nessuno prende punti per i botti dell'ufo
  assert.ok(sim.beetles.every(b => b.score <= 0));

  // Torna dopo 10-30 s per l'altra squadra
  const endTick = sim.tick;
  events = runUntil(sim, () => sim.phase === 'ufo', 60 * 60);
  const second = events.find(e => e.type === 'ufoArrived');
  assert.ok(second, 'l\'ufo non è tornato');
  assert.equal(second.team, 1 - first.team);
  assert.ok(sim.tick - endTick >= UFO_RETURN_MIN_S * 60, `tornato dopo ${(sim.tick - endTick) / 60} s`);
  assert.ok(sim.tick - endTick <= (UFO_RETURN_MAX_S + 15) * 60, `tornato dopo ${(sim.tick - endTick) / 60} s`);

  // Poi il ciclo ricomincia dopo il tempo iniziale
  runUntil(sim, () => sim.phase !== 'ufo');
  assert.equal(sim.ufoTeam, null);
  if (sim.phase !== 'gameOver') assert.equal(sim.nextUfoTick, sim.tick + 90 * 60);
});

test('al livello 12 i candelotti sono 2 per passaggio', () => {
  const sim = new GameSimulation({ seed: 777, level: 12, rocks: false });
  sim.ants = null;
  sim.start();
  const events = runUntil(sim, () => sim.phase === 'ufo', 60 * 200);
  assert.equal(events.find(e => e.type === 'ufoArrived').bombs, 2);
});

test('il candelotto cade in verticale: una montagna sopra lo scarafaggio lo protegge', () => {
  const sim = new GameSimulation({ seed: 777, level: 10, rocks: false });
  sim.start();
  sim.drainEvents();
  const target = sim.activeBeetle;
  const tx = Math.round(target.position.x);
  const ty = Math.round(target.position.y);
  // Montagna larga sopra lo scarafaggio, con una grotta dove sta lui
  for (let x = tx - 120; x <= tx + 120; x++) {
    const ground = sim.terrain.getGroundY(x);
    for (let y = ty - 150; y < ground; y++) {
      const inCave = Math.abs(x - tx) <= 30 && y > ty - 60;
      if (!inCave) sim.terrain.setPixel(x, y, true);
    }
  }
  const health = target.health;
  sim.startUfoRaid();
  const events = runUntil(sim, () => sim.phase === 'aiming');
  const booms = events.filter(e => e.type === 'explosion');
  assert.equal(booms.length, 1);
  const onMountain = booms[0];
  assert.ok(onMountain.y <= ty - 140, `esploso a y=${onMountain.y}, scarafaggio a y=${ty}`);
  assert.equal(target.health, health);
});

test('se l\'ufo uccide l\'ultimo scarafaggio di una squadra nessuno vince e il livello si ripete', () => {
  const sim = new GameSimulation({ seed: 777, level: 14, rocks: false });
  sim.start();
  sim.drainEvents();
  // Resta solo uno scarafaggio per squadra, con poca vita
  const survivors = [sim.activeBeetle, sim.nextBeetleOf(1)];
  for (const b of sim.beetles) {
    if (!survivors.includes(b)) b.takeDamage(9999);
  }
  for (const b of survivors) b.health = 5;
  sim.startUfoRaid();
  const events = runUntil(sim, () => false);
  const over = events.find(e => e.type === 'gameOver');
  assert.ok(over);
  assert.equal(over.ufoWon, true);
  assert.equal(over.winnerTeam, -1);
  const result = levelResult(newSeries(), sim);
  assert.equal(result.repeat, true);
  assert.deepEqual(result.totals, [0, 0]);
});

test('con gli ufo stessa partita = stessa impronta, e il replay si rigioca uguale', () => {
  const play = () => {
    const sim = new GameSimulation({ seed: 4242, level: 25 });
    const recorder = new ReplayRecorder(sim);
    const bot = new DeterministicRandom(7);
    sim.start();
    let input = { ...NO_INPUT };
    let raids = 0;
    while (sim.phase !== 'gameOver' && sim.tick < 60 * 90) {
      if (sim.phase === 'aiming' && bot.nextInt(0, 400) === 0) {
        sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: bot.nextInt(20, 160), power: bot.nextInt(30, 90) / 100 });
      }
      if (bot.nextInt(0, 50) === 0) input = { ...NO_INPUT, left: bot.nextBool(), right: bot.nextBool() };
      const actions = sim.step(input);
      recorder.record(sim.tick, input, actions);
      raids += sim.drainEvents().filter(e => e.type === 'ufoArrived').length;
    }
    return { sim, raids, replay: recorder.toJSON() };
  };
  const a = play();
  const b = play();
  assert.ok(a.raids > 0, 'nessun ufo nella partita di prova');
  assert.equal(a.sim.hash(), b.sim.hash());
  const replayed = runReplay(JSON.parse(JSON.stringify(a.replay)));
  assert.ok(replayed.ok, JSON.stringify(replayed.mismatches.slice(0, 3)));
  assert.equal(replayed.sim.hash(), a.sim.hash());
});

test('sotto il livello 10 la partita è uguale a prima (nessun ufo)', () => {
  const sim = new GameSimulation({ seed: 777, level: 9 });
  sim.start();
  const events = runUntil(sim, () => false, 60 * 120);
  assert.ok(!events.some(e => e.type.startsWith('ufo')));
  assert.equal(sim.snapshot().ufo, undefined);
});
