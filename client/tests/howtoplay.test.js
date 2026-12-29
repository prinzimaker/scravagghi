// Animazione "Come si gioca": `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, TIMEOUT_PENALTY, TURN_TIME_MS, NO_INPUT } from '../src/sim/GameSimulation.js';
import { ComputerPlayer, Difficulty } from '../src/sim/ComputerPlayer.js';
import { HowToPlayDirector, HOW_TO_PLAY_SEED, CHAPTERS } from '../src/sim/HowToPlayScript.js';

console.log = () => {};

/**
 * La dimostrazione dall'inizio alla fine, senza grafica
 */
function playDemo(seed = HOW_TO_PLAY_SEED) {
  // Come HowToPlayScene: il copione è fatto col sereno
  const sim = new GameSimulation({ seed, meteo: 'sereno', allWeapons: true });
  sim.start();
  const director = new HowToPlayDirector(sim);
  const events = [];
  const chapterAt = [];
  while (!director.done && sim.tick < 60 * 150) {
    sim.step(director.step());
    for (const e of sim.drainEvents()) {
      events.push(e);
      chapterAt.push(director.ui.chapter.id);
    }
  }
  return { sim, director, events, chapterAt };
}

test('la dimostrazione mostra tutte le didascalie, in ordine, e finisce', () => {
  const { sim, director } = playDemo();
  assert.ok(director.done, 'la dimostrazione deve finire');
  assert.deepEqual(director.log, CHAPTERS.map(c => c.id));
  assert.ok(sim.tick < 60 * 100, `dura troppo: ${sim.tick} passi`);
  assert.notEqual(sim.phase, 'gameOver');
});

test('ogni didascalia resta almeno 4 secondi', () => {
  const director = new HowToPlayDirector(new GameSimulation({ seed: HOW_TO_PLAY_SEED, allWeapons: true, meteo: 'sereno' }));
  director.sim.start();
  let last = null;
  let since = 0;
  const durations = [];
  while (!director.done) {
    director.sim.step(director.step());
    director.sim.drainEvents();
    if (director.ui.chapter.id !== last) {
      if (last) durations.push([last, director.sim.tick - since]);
      last = director.ui.chapter.id;
      since = director.sim.tick;
    }
  }
  assert.equal(durations.length, CHAPTERS.length - 1);
  for (const [id, ticks] of durations) assert.ok(ticks >= 240, `${id}: ${ticks} passi`);
});

test('i colpi vanno a segno e lo scarabeo raccoglie una cassa', () => {
  const { sim, events, chapterAt } = playDemo();
  const enemyHit = (chapter, shooterTeam) => events.some((e, i) => e.type === 'explosion' && chapterAt[i] === chapter &&
    e.hits.some(h => sim.getBeetle(h.beetleId).team_id !== shooterTeam));
  assert.ok(enemyHit('lancia', 0), 'la pallina di cacca colpisce il Team Rosso');
  assert.ok(enemyHit('bazooka', 1), 'il bazooka colpisce il Team Verde');
  assert.ok(enemyHit('grappolo', 0), 'la bomba a grappolo colpisce il Team Rosso');
  assert.ok(events.some((e, i) => e.type === 'crateCollected' && chapterAt[i] === 'casse'));
  assert.ok(!events.some(e => e.type === 'drowned' || e.type === 'timeout' || e.type === 'flewOff'));
  assert.ok(events.some(e => e.type === 'weaponSelected' && e.weapon === 'grenade'));
});

test('stessa dimostrazione ogni volta', () => {
  const a = playDemo();
  const b = playDemo();
  assert.equal(a.sim.hash(), b.sim.hash());
  assert.equal(a.sim.tick, b.sim.tick);
});

test('la didascalia del tempo usa i valori delle regole', () => {
  const tempo = CHAPTERS.find(c => c.id === 'tempo');
  assert.ok(tempo.text.includes(`${Math.round(TIMEOUT_PENALTY * 100)}% della vita`), tempo.text);
  assert.ok(tempo.title.startsWith(`${TURN_TIME_MS / 1000} secondi`), tempo.title);
});

test('dopo la spiegazione le squadre giocano da sole (come nel finale della scena)', () => {
  const { sim } = playDemo();
  const computers = [0, 1].map(teamId => new ComputerPlayer({ teamId, difficulty: Difficulty.MEDIUM }));
  const startTurn = sim.turn;
  let shots = 0;
  // 25 s di partita libera: almeno un colpo sparato e il turno che passa
  for (let i = 0; i < 60 * 25 && sim.phase !== 'gameOver'; i++) {
    const computer = computers.find(c => c.controls(sim));
    sim.step(computer ? computer.nextInput(sim) : NO_INPUT);
    shots += sim.drainEvents().filter(e => e.type === 'explosion').length;
  }
  assert.ok(shots > 0, 'nessun colpo nella partita libera');
  assert.ok(sim.turn > startTurn || sim.phase === 'gameOver', 'il turno non passa mai');
});
