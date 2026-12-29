// Serie di livelli con punteggio che continua: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation } from '../src/sim/GameSimulation.js';
import { ReplayRecorder } from '../src/sim/Replay.js';
import {
  newSeries, normalizeSeries, levelResult, advanceSeries, levelsWon, seriesLeader, seriesWinner, withPlayers, START_LIVES,
  nextLevelSeed, teamScores, signed
} from '../src/sim/Series.js';

import { LifeCrateContent } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

/** Simulazione finta con punti decisi da noi */
function fakeSim(seed, points, winnerTeam) {
  const sim = new GameSimulation({ seed });
  sim.beetles.forEach((b, i) => { b.score = points[i]; });
  sim.winnerTeam = winnerTeam;
  return sim;
}

test('i punti delle squadre si sommano da un livello all\'altro, anche negativi', () => {
  let series = newSeries();
  assert.deepEqual(series.totals, [0, 0]);

  // Livello 1: Verde 120 + (-30), Rosso -10 + -5
  const sim1 = fakeSim(11, [120, -30, -10, -5], 0);
  const team = sim1.beetles.map(b => b.team_id);
  const expected1 = [0, 0];
  [120, -30, -10, -5].forEach((p, i) => { expected1[team[i]] += p; });
  assert.deepEqual(teamScores(sim1), expected1);

  const r1 = levelResult(series, sim1);
  assert.equal(r1.level, 1);
  assert.deepEqual(r1.totals, expected1);
  series = advanceSeries(series, r1);
  assert.equal(series.level, 2);
  assert.deepEqual(series.totals, expected1);

  // Livello 2: tutti negativi, il totale scende sotto zero
  const sim2 = fakeSim(22, [-200, -40, -1, -2], 1);
  const r2 = levelResult(series, sim2);
  const expected2 = [...expected1];
  [-200, -40, -1, -2].forEach((p, i) => { expected2[team[i]] += p; });
  assert.deepEqual(r2.totals, expected2);
  assert.ok(r2.totals[0] < 0 || r2.totals[1] < 0);

  // Punti del singolo scarafaggio nella serie
  const first = sim2.beetles[0];
  assert.equal(r2.players.find(p => p.id === first.id).total, 120 - 200);

  series = advanceSeries(series, r2);
  assert.equal(series.level, 3);
  assert.equal(series.history.length, 2);
  assert.deepEqual(levelsWon(series.history), [1, 1]);
  assert.equal(seriesLeader(series.totals), series.totals[0] > series.totals[1] ? 0 : 1);
});

test('advanceSeries non modifica la serie di partenza (serve per "rivedi")', () => {
  const series = newSeries();
  const before = JSON.stringify(series);
  advanceSeries(series, levelResult(series, fakeSim(5, [10, 0, 0, 0], 0)));
  assert.equal(JSON.stringify(series), before);
});

test('pareggio della serie', () => {
  assert.equal(seriesLeader([50, 50]), -1);
  assert.equal(seriesLeader([-5, -10]), 0);
});

test('campo del livello successivo: diverso, valido e ripetibile', () => {
  const a = nextLevelSeed(12345, 2);
  assert.equal(a, nextLevelSeed(12345, 2));
  assert.notEqual(a, 12345);
  assert.notEqual(a, nextLevelSeed(12345, 3));
  assert.ok(Number.isInteger(a) && a >= 1 && a <= 999999999);
  // anche con i seed grandi (Date.now())
  const b = nextLevelSeed(Date.now(), 7);
  assert.ok(Number.isInteger(b) && b >= 1);
});

test('normalizeSeries ripulisce dati sbagliati', () => {
  assert.deepEqual(normalizeSeries(null), newSeries());
  assert.deepEqual(normalizeSeries({ level: 0 }), newSeries());
  const s = normalizeSeries({ level: 3, totals: [10, 'x'], playerTotals: { 1: 5, 2: 'no' }, history: [] });
  assert.equal(s.level, 3);
  assert.deepEqual(s.totals, [0, 0]);
  assert.deepEqual(s.playerTotals, { 1: 5 });
});

test('il registro di un livello porta con sé livello e punti di partenza', () => {
  const sim = new GameSimulation({ seed: 9 });
  const recorder = new ReplayRecorder(sim);
  const json1 = recorder.toJSON();
  assert.equal(json1.series, undefined);
  recorder.series = { level: 4, totals: [100, -20], playerTotals: {}, history: [] };
  const json = recorder.toJSON();
  assert.equal(json.series.level, 4);
  assert.deepEqual(json.series.totals, [100, -20]);
});

test('punti con il segno', () => {
  assert.equal(signed(5), '+5');
  assert.equal(signed(-5), '-5');
  assert.equal(signed(0), '0');
});

test('contro il computer: si va avanti solo vincendo, ogni sconfitta toglie una vita', () => {
  let series = withPlayers(newSeries(), 1);
  assert.deepEqual(series.lives, [START_LIVES, null]);

  const won = levelResult(series, fakeSim(11, [0, 0, 0, 0], 0));
  assert.equal(won.advance, true);
  series = advanceSeries(series, won);
  assert.equal(series.level, 2);
  assert.deepEqual(series.lives, [3, null]);

  for (const left of [2, 1, 0]) {
    const lost = levelResult(series, fakeSim(11, [0, 0, 0, 0], 1));
    assert.equal(lost.advance, false);
    assert.equal(lost.outOfLives, left === 0 ? 0 : -1);
    series = advanceSeries(series, lost);
    assert.equal(series.level, 2);
    assert.deepEqual(series.lives, [left, null]);
  }
  assert.equal(seriesWinner(series), 1);
});

test('in due: chi perde il livello perde una vita, chi le finisce perde la serie', () => {
  let series = newSeries();
  for (let i = 0; i < 3; i++) series = advanceSeries(series, levelResult(series, fakeSim(11, [0, 9000, 0, 9000], 0)));
  assert.equal(series.level, 4);
  assert.deepEqual(series.lives, [3, 0]);
  assert.equal(seriesWinner(series), 0);
});

test('le vite trovate si sommano, senza tetto; se nessuno vince non contano', () => {
  const series = withPlayers(newSeries(), 1);
  const sim = fakeSim(11, [0, 0, 0, 0], 0);
  sim.crates.livesFound = [2, 1];
  assert.deepEqual(levelResult(series, sim).lives, [5, null]);

  // Ultima vita, ma ne ha trovata una: perde e resta in gioco
  sim.winnerTeam = 1;
  sim.crates.livesFound = [1, 0];
  const saved = levelResult({ ...series, lives: [1, null] }, sim);
  assert.deepEqual(saved.lives, [1, null]);
  assert.equal(saved.outOfLives, -1);

  // Pari: si ripete, niente vita persa né guadagnata
  sim.winnerTeam = -1;
  const draw = levelResult(series, sim);
  assert.equal(draw.repeat, true);
  assert.deepEqual(advanceSeries(series, draw), series);
});

test('una cassa con la vita la dà alla squadra di chi la raccoglie', () => {
  const sim = new GameSimulation({ seed: 9 });
  sim.start();
  sim.drainEvents();
  const crate = sim.crates.crates[0];
  Object.assign(crate, { content: LifeCrateContent, revealed: true });
  const beetle = sim.beetles.find(b => b.team_id === 1);
  const before = sim.hash();
  beetle.position.x = crate.x;
  beetle.position.y = crate.y;
  const health = beetle.health;
  assert.ok(sim.crates.checkCollection(beetle));
  assert.deepEqual(sim.crates.livesFound, [0, 1]);
  assert.equal(beetle.health, health);
  assert.notEqual(sim.hash(), before);
});

test('le vite stanno in alcune casse, circa una su dieci', () => {
  let lives = 0;
  let total = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const { crates } = new GameSimulation({ seed }).crates;
    total += crates.length;
    lives += crates.filter(c => c.content.life).length;
  }
  assert.ok(lives / total > 0.06 && lives / total < 0.14, `${lives}/${total}`);
});
