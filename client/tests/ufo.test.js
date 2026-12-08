// Ufo dal livello 10: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, TURN_TIME_MS } from '../src/sim/GameSimulation.js';
import { UFO_FROM_LEVEL, UFO_AIM_ERROR, UFO_RETURN_MIN_S, UFO_RETURN_MAX_S, UFO_BOMBS_PER_PASS, ufoInLevel, ufoFirstDelaySeconds } from '../src/sim/Ufo.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { newSeries, levelResult } from '../src/sim/Series.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';
import { ComputerPlayer } from '../src/sim/ComputerPlayer.js';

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

/** Partita al livello `level` senza formiche né rocce, già cominciata */
function quietSim(level = 10, seed = 777) {
  const sim = new GameSimulation({ seed, level, rocks: false });
  sim.ants = null; // senza formiche, che nell'attesa morderebbero
  sim.start();
  sim.drainEvents();
  return sim;
}

/** Riempie di terra sopra lo scarafaggio, lasciandogli una grotta */
function mountainOver(sim, beetle) {
  const tx = Math.round(beetle.position.x);
  const ty = Math.round(beetle.position.y);
  for (let x = tx - 120; x <= tx + 120; x++) {
    const ground = sim.terrain.getGroundY(x);
    for (let y = ty - 150; y < ground; y++) {
      const inCave = Math.abs(x - tx) <= 30 && y > ty - 60;
      if (!inCave) sim.terrain.setPixel(x, y, true);
    }
  }
  return { tx, ty };
}

test('un solo candelotto a ogni passaggio, a qualunque livello', () => {
  assert.equal(UFO_BOMBS_PER_PASS, 1);
  for (const level of [10, 14, 25]) {
    const sim = quietSim(level);
    sim.turnTimeLeft = Infinity;
    sim.startUfoRaid();
    const events = runUntil(sim, () => !sim.ufo);
    assert.equal(events.filter(e => e.type === 'ufoDropped').length, 1, `livello ${level}`);
    assert.equal(events.filter(e => e.type === 'explosion').length, 1, `livello ${level}`);
  }
});

test('primo passaggio dopo 90 s al livello 10, 5 s prima a ogni livello successivo', () => {
  assert.deepEqual([10, 11, 12, 14, 20].map(ufoFirstDelaySeconds), [90, 85, 80, 70, 40]);
  assert.equal(ufoFirstDelaySeconds(40), 20); // mai prima di 20 s
});

test('l\'ufo colpisce la squadra di turno, il gioco continua, il candelotto esplode dopo 5 s; poi dopo 10-30 s torna per l\'altra squadra', () => {
  const sim = quietSim(10);
  let events = runUntil(sim, () => !!sim.ufo, 60 * 200);
  assert.ok(sim.ufo);
  assert.ok(sim.tick >= 90 * 60 && sim.tick < 105 * 60, `arrivato al passo ${sim.tick}`);
  const first = events.find(e => e.type === 'ufoArrived');
  assert.equal(first.team, sim.activeBeetle.team_id);
  assert.equal(first.targetId, sim.activeBeetle.id);

  // Mentre l'ufo passa si gioca: il tempo scorre
  assert.equal(sim.phase, 'aiming');
  const timeLeft = sim.turnTimeLeft;
  events = runUntil(sim, () => !sim.ufo);
  assert.ok(sim.turnTimeLeft !== timeLeft || events.some(e => e.type === 'turnStarted'));
  const drop = events.find(e => e.type === 'ufoDropped');
  const boom = events.find(e => e.type === 'explosion');
  assert.ok(drop && boom);
  assert.equal(boom.tick - drop.tick, 5 * 60); // la miccia dura 5 s, come la dinamite
  assert.ok(Math.abs(boom.x - drop.x) < 0.01);  // cade in verticale
  // Nessuno prende punti per il botto dell'ufo
  assert.ok(sim.beetles.every(b => b.score <= 0));

  // Torna dopo 10-30 s per l'altra squadra
  const endTick = sim.tick;
  events = runUntil(sim, () => !!sim.ufo, 60 * 60);
  const second = events.find(e => e.type === 'ufoArrived');
  assert.ok(second, 'l\'ufo non è tornato');
  assert.equal(second.team, 1 - first.team);
  assert.ok(sim.tick - endTick >= UFO_RETURN_MIN_S * 60, `tornato dopo ${(sim.tick - endTick) / 60} s`);
  assert.ok(sim.tick - endTick <= (UFO_RETURN_MAX_S + 15) * 60, `tornato dopo ${(sim.tick - endTick) / 60} s`);

  // Poi il ciclo ricomincia dopo il tempo iniziale
  runUntil(sim, () => !sim.ufo);
  assert.equal(sim.ufoTeam, null);
  if (sim.phase !== 'gameOver') assert.equal(sim.nextUfoTick, sim.tick + 90 * 60);
});

test('lo scarafaggio fa in tempo a scappare dal candelotto', () => {
  const sim = quietSim(10);
  sim.turnTimeLeft = Infinity;
  const beetle = sim.activeBeetle;
  const health = beetle.health;
  sim.startUfoRaid();
  runUntil(sim, () => !!(sim.ufo && sim.ufo.bomb));
  const bombX = sim.ufo.bomb.x;
  const away = bombX < sim.width / 2 ? { ...NO_INPUT, right: true } : { ...NO_INPUT, left: true };
  for (let i = 0; i < 60 * 8 && sim.ufo; i++) {
    sim.step(away);
    sim.drainEvents();
  }
  assert.ok(Math.abs(beetle.position.x - bombX) > 100, `x=${beetle.position.x}, candelotto a ${bombX}`);
  assert.equal(beetle.health, health);
});

test('il candelotto cade in verticale: una montagna sopra lo scarafaggio lo protegge', () => {
  const sim = quietSim(10);
  sim.turnTimeLeft = Infinity;
  const target = sim.activeBeetle;
  const { ty } = mountainOver(sim, target);
  const health = target.health;
  sim.startUfoRaid();
  const events = runUntil(sim, () => !sim.ufo);
  const booms = events.filter(e => e.type === 'explosion');
  assert.equal(booms.length, 1);
  assert.ok(booms[0].y <= ty - 140, `esploso a y=${booms[0].y}, scarafaggio a y=${ty}`);
  assert.equal(target.health, health);
});

test('se l\'ufo uccide lo scarafaggio di turno tocca subito al compagno di squadra', () => {
  const sim = quietSim(10);
  sim.turnTimeLeft = Infinity;
  const victim = sim.activeBeetle;
  const mate = sim.beetles.find(b => b.team_id === victim.team_id && b !== victim);
  victim.health = 1;
  sim.startUfoRaid();
  const events = runUntil(sim, () => !victim.isAlive() || !sim.ufo);
  assert.ok(victim.isDead());
  const started = events.filter(e => e.type === 'turnStarted');
  assert.equal(started.length, 1);
  assert.equal(started[0].beetleId, mate.id);
  assert.equal(sim.activeBeetle, mate);
  assert.equal(sim.teamId, victim.team_id);
  assert.equal(sim.phase, 'aiming');
  assert.ok(sim.turnTimeLeft >= TURN_TIME_MS - 20);
  // e nessuno ha preso i 500 punti dell'uccisione
  assert.ok(sim.beetles.every(b => b.score <= 0));
});

test('se l\'ufo uccide l\'ultimo scarafaggio di una squadra nessuno vince e il livello si ripete', () => {
  const sim = quietSim(14);
  sim.turnTimeLeft = Infinity;
  // Resta solo uno scarafaggio per squadra, con poca vita
  const survivors = [sim.activeBeetle, sim.nextBeetleOf(1)];
  for (const b of sim.beetles) {
    if (!survivors.includes(b)) b.takeDamage(9999);
  }
  for (const b of survivors) b.health = 1;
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

/** Fa passare l'ufo contro la squadra che non sta giocando */
function raidOnOtherTeam(sim) {
  sim.turnTimeLeft = Infinity;
  const playing = sim.activeBeetle;
  sim.ufoTeam = 1 - playing.team_id;
  const target = sim.nextBeetleOf(sim.ufoTeam);
  sim.startUfoRaid();
  return { playing, target };
}

test('se il candelotto cade su uno che non sta giocando, il turno si ferma e lui può scappare', () => {
  const sim = quietSim(10);
  const { playing, target } = raidOnOtherTeam(sim);
  const health = target.health;
  let events = runUntil(sim, () => !!sim.ufoDodge);
  const started = events.find(e => e.type === 'ufoDodgeStarted');
  assert.ok(started);
  assert.equal(started.beetleId, target.id);
  assert.equal(sim.activeBeetle, target);
  assert.equal(sim.teamId, target.team_id);
  assert.equal(sim.phase, 'escaping');
  assert.ok(sim.canMove());

  // Scappa dalla parte opposta al candelotto
  const bombX = sim.ufo.bomb.x;
  const startX = target.position.x;
  const away = bombX < target.position.x ? { ...NO_INPUT, right: true } : { ...NO_INPUT, left: true };
  events = [];
  for (let i = 0; i < 60 * 10 && sim.ufoDodge; i++) {
    sim.step(away);
    events.push(...sim.drainEvents());
  }
  assert.ok(Math.abs(target.position.x - startX) > 60, `si è mosso di ${target.position.x - startX} px`);
  assert.equal(target.health, health);
  // Poi riprende il turno sospeso
  const resumed = events.find(e => e.type === 'turnResumed');
  assert.ok(resumed);
  assert.equal(resumed.beetleId, playing.id);
  assert.equal(sim.activeBeetle, playing);
  assert.equal(sim.teamId, playing.team_id);
  assert.equal(sim.phase, 'aiming');
  assert.equal(sim.turnTimeLeft, Infinity); // il tempo era fermo
});

test('mentre uno scappa dal candelotto chi stava giocando non può sparare', () => {
  const sim = quietSim(10);
  raidOnOtherTeam(sim);
  runUntil(sim, () => !!sim.ufoDodge);
  sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: 45, power: 0.5 });
  sim.step(NO_INPUT);
  const events = sim.drainEvents();
  assert.ok(!events.some(e => e.type === 'shot'));
});

test('il computer scappa da solo dal candelotto dell\'ufo', () => {
  const sim = quietSim(10);
  const computer = new ComputerPlayer({ teamId: 1, difficulty: 'facile' });
  assert.equal(sim.activeBeetle.team_id, 0);
  const { target } = raidOnOtherTeam(sim);
  assert.equal(target.team_id, 1);
  const health = target.health;
  runUntil(sim, () => !!sim.ufoDodge);
  const startX = target.position.x;
  for (let i = 0; i < 60 * 10 && sim.ufoDodge; i++) {
    const input = computer.controls(sim) ? computer.nextInput(sim) : NO_INPUT;
    sim.step(input);
    sim.drainEvents();
  }
  assert.ok(Math.abs(target.position.x - startX) > 60, `si è mosso di ${target.position.x - startX} px`);
  assert.equal(target.health, health);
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
