// Serie di livelli con punteggio che continua: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation } from '../src/sim/GameSimulation.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import {
  newSeries, normalizeSeries, levelResult, advanceSeries, levelsWon, seriesLeader, seriesWinner, withPlayers, START_LIVES,
  nextLevelSeed, teamScores, signed
} from '../src/sim/Series.js';

import { LifeCrateContent, WeaponDefinitions } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

/** Simulazione finta con punti decisi da noi */
function fakeSim(seed, points, winnerTeam, level = 1) {
  const sim = new GameSimulation({ seed, level });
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

const ammoOf = (sim, id) => sim.beetles.find(b => b.id === id).weaponInventory.limitedAmmo();

test('le armi dei giocatori non si ricaricano al livello successivo, né dopo un livello perso', () => {
  for (const winner of [0, 1]) {
    const series = withPlayers({ ...newSeries(), level: 7 }, 1);
    const sim = fakeSim(11, [0, 0, 0, 0], winner, 7);
    const full = ammoOf(sim, 'p0');
    const [p0, p1, p2] = sim.beetles.map(b => b.weaponInventory);
    for (let i = 0; i < 3; i++) p0.useAmmo('grenade');
    p0.addAmmo('bazooka', 4);
    p1.useAmmo('dynamite');
    sim.beetles[1].health = 0; // anche chi muore tiene i suoi colpi
    p2.useAmmo('bazooka');

    const next = advanceSeries(series, levelResult(series, sim));
    const sim2 = new GameSimulation({ seed: 12, level: next.level, ammo: next.ammo });
    assert.deepEqual(ammoOf(sim2, 'p0'), { ...full, grenade: 0, bazooka: full.bazooka + 4 });
    assert.deepEqual(ammoOf(sim2, 'p1'), { ...full, dynamite: full.dynamite - 1 });
    assert.equal(sim2.beetles[0].weaponInventory.canUse('grenade'), false);
    assert.equal(sim2.beetles[0].weaponInventory.getAmmo('poop_ball'), Infinity);
    // Il computer (Team Rosso) riparte coi colpi iniziali
    assert.deepEqual(ammoOf(sim2, 'p2'), full);
  }
});

test('in due i colpi restano a tutte e due le squadre; un livello ripetuto riparte dai colpi di prima', () => {
  const sim = fakeSim(11, [0, 0, 0, 0], 0, 7);
  sim.beetles.forEach(b => b.weaponInventory.useAmmo('bazooka'));
  const start = { ...newSeries(), level: 7 };
  const next = advanceSeries(start, levelResult(start, sim));
  const sim2 = new GameSimulation({ seed: 12, level: next.level, ammo: next.ammo });
  sim2.beetles.forEach((b, i) => assert.deepEqual(ammoOf(sim2, b.id), ammoOf(sim, sim.beetles[i].id)));

  sim2.beetles[0].weaponInventory.useAmmo('bazooka');
  sim2.winnerTeam = -1;
  assert.deepEqual(advanceSeries(next, levelResult(next, sim2)), next);
});

test('la registrazione di un livello riparte dai colpi rimasti (anche dopo il salvataggio in JSON)', () => {
  const start = fakeSim(11, [0, 0, 0, 0], 0, 7);
  start.beetles.forEach(b => b.weaponInventory.useAmmo('grenade'));
  const series = advanceSeries(newSeries(), levelResult(newSeries(), start));
  const sim = new GameSimulation({ seed: 12, level: series.level, ammo: series.ammo });
  const recorder = new ReplayRecorder(sim);
  recorder.series = normalizeSeries(series);
  sim.start();
  for (let tick = 1; tick <= 400; tick++) {
    const input = { left: false, right: tick < 60, pauseTimer: false };
    recorder.record(tick, input, sim.step(input));
  }
  const saved = JSON.parse(JSON.stringify(recorder.toJSON()));
  assert.equal(runReplay(saved).ok, true);
  delete saved.series.ammo; // controprova: senza i colpi la partita non torna
  assert.equal(runReplay(saved).ok, false);
});

test('razzi dal livello 3, palloncini dal 5, forza mentale dal 7: arrivano coi colpi iniziali, poi non si ricaricano', () => {
  const from = { bazooka: 3, balloon: 5, mind_force: 7 };
  let series = newSeries();
  for (let level = 1; level <= 8; level++) {
    assert.equal(series.level, level);
    const sim = new GameSimulation({ seed: level, level, ammo: series.ammo });
    for (const { weaponInventory: inv } of sim.beetles) {
      for (const [type, first] of Object.entries(from)) {
        const initial = WeaponDefinitions[type].startingAmmo;
        assert.equal(inv.getAmmo(type), level < first ? 0 : level === first ? initial : initial - 1, `${type} al livello ${level}`);
        assert.equal(inv.selectWeapon(type), level >= first);
        if (level === first) inv.useAmmo(type);
      }
      assert.ok(inv.canUse('grenade') && inv.canUse('dynamite') && inv.canUse('cluster_bomb'));
    }
    sim.winnerTeam = 0;
    series = { ...advanceSeries(series, levelResult(series, sim)), lives: [3, 3] };
  }
});

test('le casse non contengono armi che arrivano a un livello più avanti', () => {
  const found = (level) => {
    const types = new Set();
    for (let seed = 1; seed <= 150; seed++) {
      new GameSimulation({ seed, level }).crates.crates.forEach(c => { if (c.content.type) types.add(c.content.type); });
    }
    return [...types].sort();
  };
  const base = ['cluster_bomb', 'dynamite', 'grenade'];
  assert.deepEqual(found(2), base);
  assert.deepEqual(found(3), ['bazooka', ...base]);
  assert.deepEqual(found(5), ['balloon', 'bazooka', ...base]);
  assert.deepEqual(found(7), ['balloon', 'bazooka', ...base, 'mind_force']);
});
