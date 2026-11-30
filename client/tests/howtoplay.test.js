// Animazione "Come si gioca": `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation } from '../src/sim/GameSimulation.js';
import { HowToPlayDirector, HOW_TO_PLAY_SEED, CHAPTERS } from '../src/sim/HowToPlayScript.js';

console.log = () => {};

/**
 * La dimostrazione dall'inizio alla fine, senza grafica
 */
function playDemo(seed = HOW_TO_PLAY_SEED) {
  const sim = new GameSimulation({ seed });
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
  const director = new HowToPlayDirector(new GameSimulation({ seed: HOW_TO_PLAY_SEED }));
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
  assert.ok(!events.some(e => e.type === 'drowned' || e.type === 'timeout'));
  assert.ok(events.some(e => e.type === 'weaponSelected' && e.weapon === 'grenade'));
});

test('stessa dimostrazione ogni volta', () => {
  const a = playDemo();
  const b = playDemo();
  assert.equal(a.sim.hash(), b.sim.hash());
  assert.equal(a.sim.tick, b.sim.tick);
});
