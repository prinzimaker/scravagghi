// Scenario isole col mare in tempesta: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioForSeed, ISLANDS_CHANCE, islandLayout, SEA_DEPTH } from '../src/sim/Scenario.js';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { HOW_TO_PLAY_SEED } from '../src/sim/HowToPlayScript.js';

const ISLAND_SEED = 31; // ?seed=31: si gioca sulle isole

/** Colonne dove il terreno non arriva sopra il mare (lì c'è solo acqua) */
function seaColumns(sim) {
  const cols = [];
  for (let x = 0; x < sim.width; x++) if (sim.terrain.getGroundY(x) >= sim.waterLevel) cols.push(x);
  return cols;
}

test('lo scenario dipende solo dal seed; isole in circa una partita su sette', () => {
  let islands = 0;
  const n = 4000;
  for (let seed = 1; seed <= n; seed++) {
    const s = scenarioForSeed(seed * 7919 + 13);
    assert.equal(s, scenarioForSeed(seed * 7919 + 13));
    if (s === 'isole') islands++;
  }
  assert.ok(Math.abs(islands / n - ISLANDS_CHANCE) < 0.03, `isole ${islands}/${n}`);
  assert.equal(scenarioForSeed(ISLAND_SEED), 'isole');
  // I seed usati nei test e nelle prove restano sul campo di sempre
  for (const seed of [1, 8, 42, 244, 289, 777, 4242, HOW_TO_PLAY_SEED]) assert.equal(scenarioForSeed(seed), 'campo', seed);
  assert.equal(scenarioForSeed(777, 'isole'), 'isole');
  assert.equal(scenarioForSeed(ISLAND_SEED, 'campo'), 'campo');
});

test('due isole e in mezzo un tratto di mare unico, troppo largo per un salto', () => {
  for (let seed = 1; seed < 400; seed++) {
    if (scenarioForSeed(seed) !== 'isole') continue;
    const sim = new GameSimulation({ seed });
    assert.equal(sim.waterLevel, sim.height - SEA_DEPTH);
    const cols = seaColumns(sim);
    const first = cols[0];
    const last = cols[cols.length - 1];
    assert.equal(cols.length, last - first + 1, `seed ${seed}: il mare è un tratto solo`);
    assert.ok(cols.length >= 200 && cols.length <= 400, `seed ${seed}: mare largo ${cols.length}`);
    // In mezzo al mare non c'è terra fino al fondo
    const mid = Math.round((first + last) / 2);
    assert.equal(sim.terrain.getGroundY(mid), sim.height);
    // Le squadre partono sulle loro isole, sopra il mare
    for (const b of sim.beetles) {
      assert.ok(b.team_id === 0 ? b.position.x < first : b.position.x > last, `seed ${seed}: ${b.name}`);
      assert.ok(b.position.y < sim.waterLevel - 20);
    }
    // Niente casse sott'acqua
    for (const c of sim.crates.crates) assert.ok(c.y < sim.waterLevel, `seed ${seed}: cassa in acqua`);
  }
});

test('sulle isole c\'è sempre la tempesta (pioggia forte e lampi)', () => {
  const sim = new GameSimulation({ seed: 777, scenario: 'isole', meteo: 'neve' });
  assert.equal(sim.weather.rainy, true);
  assert.equal(sim.weather.stormy, true);
  assert.ok(sim.weather.intensity >= 0.85);
  assert.ok(sim.weather.lightningEveryMs <= 9000);
  assert.ok(sim.islands);
  const field = new GameSimulation({ seed: 777 });
  assert.equal(field.islands, null);
  assert.equal(field.waterLevel, field.height - 40);
});

test('chi cammina verso il mare ci cade e annega', () => {
  const sim = new GameSimulation({ seed: ISLAND_SEED });
  sim.start();
  for (let i = 0; i < 300; i++) sim.step(NO_INPUT); // tutti appoggiati
  const beetle = sim.activeBeetle;
  assert.equal(beetle.team_id, 0);
  const edge = seaColumns(sim)[0];
  // Lo portiamo sulla spiaggia e lo facciamo camminare verso il mare
  beetle.position.x = edge - 20;
  beetle.position.y = sim.terrain.getGroundY(edge - 20);
  const events = [];
  for (let i = 0; i < 600 && beetle.isAlive(); i++) {
    sim.step({ ...NO_INPUT, right: true, pauseTimer: true });
    events.push(...sim.drainEvents());
  }
  assert.ok(!beetle.isAlive(), 'annegato');
  const drowned = events.find(e => e.type === 'drowned');
  assert.ok(drowned);
  assert.equal(drowned.beetleId, beetle.id);
  assert.equal(drowned.y, sim.waterLevel);
});

test('le armi passano sopra il mare: un colpo arriva sull\'altra isola', () => {
  const sim = new GameSimulation({ seed: ISLAND_SEED });
  sim.start();
  for (let i = 0; i < 300; i++) sim.step(NO_INPUT);
  const before = sim.beetles.filter(b => b.team_id === 1).map(b => b.health);
  sim.queueAction({ type: 'shoot', weapon: 'grenade', angle: 45, power: 1 });
  const events = [];
  for (let i = 0; i < 900; i++) { sim.step(NO_INPUT); events.push(...sim.drainEvents()); }
  const boom = events.find(e => e.type === 'explosion');
  assert.ok(boom, 'esplosione');
  assert.ok(boom.x > seaColumns(sim).at(-1), `esplosa in x=${Math.round(boom.x)}, oltre il mare`);
  assert.ok(before.length === 2);
});

test('le formiche che cadono in mare annegano', () => {
  const sim = new GameSimulation({ seed: ISLAND_SEED, level: 3 });
  const [ant] = sim.ants.spawn(1);
  const x = Math.round((seaColumns(sim)[0] + seaColumns(sim).at(-1)) / 2);
  ant.x = x;
  ant.y = sim.waterLevel - 30;
  for (let i = 0; i < 120; i++) sim.ants.step(null);
  assert.ok(!sim.ants.ants.includes(ant));
});

test('registro: lo scenario forzato si salva e la partita si rigioca uguale', () => {
  const sim = new GameSimulation({ seed: 777, scenario: 'isole' });
  const recorder = new ReplayRecorder(sim);
  sim.start();
  for (let i = 0; i < 700; i++) {
    const input = { ...NO_INPUT, right: i > 100 && i < 160 };
    if (i === 200) sim.queueAction({ type: 'shoot', weapon: 'grenade', angle: 60, power: 0.8 });
    const actions = sim.step(input);
    recorder.record(sim.tick, input, actions);
    sim.drainEvents();
  }
  const replay = JSON.parse(JSON.stringify(recorder.toJSON()));
  assert.equal(replay.scenario, 'isole');
  const result = runReplay(replay);
  assert.equal(result.ok, true, JSON.stringify(result.mismatches));
  assert.ok(result.sim.islands);
});

test('layout delle isole dal seed', () => {
  const a = islandLayout(ISLAND_SEED, 1200, 600);
  assert.deepEqual(a, islandLayout(ISLAND_SEED, 1200, 600));
  assert.ok(a.leftCoast > 250 + 40 && a.rightCoast < 950 - 40);
});
