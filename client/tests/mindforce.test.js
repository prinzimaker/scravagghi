// Forza mentale (richiesta di Aldus): `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, SIM_HZ, TURN_TIME_MS } from '../src/sim/GameSimulation.js';
import { MIND_RANGE, MIND_MAX_HEIGHT, MIND_MAX_SECONDS } from '../src/sim/MindForce.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { LockstepSession } from '../src/net/LockstepSession.js';

console.log = () => {};
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const PRESS = { type: 'shoot', weapon: WeaponType.MIND_FORCE, angle: 90, power: 1 };
const RELEASE = { type: 'mindRelease' };
const MAX_TICKS = MIND_MAX_SECONDS * SIM_HZ;

function pressed(seed, options = {}) {
  const sim = new GameSimulation({ seed, allWeapons: true, ...options });
  sim.start();
  sim.queueAction({ ...PRESS });
  sim.step(NO_INPUT);
  return sim;
}
const count = (sim, value) => sim.terrain.data.reduce((n, v) => n + (v === value ? 1 : 0), 0);
const held = (sim) => sim.rocks.moving.reduce((n, r) => n + r.count, 0);

function finish(sim) {
  const events = sim.drainEvents();
  for (let i = 0; i < 30 * SIM_HZ && !events.some(e => e.type === 'turnEnded'); i++) {
    sim.step(NO_INPUT);
    events.push(...sim.drainEvents());
  }
  assert.ok(events.some(e => e.type === 'turnEnded'), 'il turno non finisce');
  return events;
}

test('solleva solo le rocce entro 200 px dagli avversari vivi, e quelle ci sono quasi sempre', () => {
  let withRocks = 0;
  for (const seed of SEEDS) {
    const sim = new GameSimulation({ seed, allWeapons: true });
    sim.start();
    const enemies = sim.beetles.filter(b => b.team_id === 1);
    const near = (r, list) => list.some(b => Math.hypot(b.position.x - r.x, b.position.y - b.height / 2 - r.y) <= MIND_RANGE);
    const found = sim.mindRocks(sim.activeBeetle);
    const all = sim.rocks.findNear([{ x: 600, y: 300 }], 2000);
    assert.equal(found.length, all.filter(r => near(r, enemies)).length, `seed ${seed}`);
    if (found.length) withRocks++;
    enemies[0].takeDamage(9999);
    assert.equal(sim.mindRocks(sim.activeBeetle).length, all.filter(r => near(r, [enemies[1]])).length);
  }
  assert.ok(withRocks >= SEEDS.length * 0.9, `${withRocks}/${SEEDS.length}`);
});

test('più si tiene premuto più salgono: 100 px a metà, 200 px in 3 secondi, poi cadono da sole', () => {
  for (const seed of SEEDS) {
    const sim = pressed(seed);
    if (!sim.mind) continue;
    const { rocks } = sim.mind;
    const marble = count(sim, TerrainMask.MARBLE) + held(sim);
    const dirt = count(sim, TerrainMask.DIRT);
    while (sim.mind && sim.mind.ticks < MAX_TICKS / 2) sim.step(NO_INPUT);
    assert.equal(sim.mind.height, MIND_MAX_HEIGHT / 2);
    assert.ok(rocks.some(r => r.startY - r.ay === MIND_MAX_HEIGHT / 2), `seed ${seed}`);
    while (sim.mind && sim.mind.ticks < MAX_TICKS - 1) sim.step(NO_INPUT);
    assert.ok(sim.mind, 'ancora su');
    assert.equal(sim.turnTimeLeft, TURN_TIME_MS, 'il tempo del turno è fermo');
    // La terra attraversata si richiude sotto: non ne sparisce
    assert.equal(count(sim, TerrainMask.DIRT), dirt, `seed ${seed}: terra`);
    assert.equal(count(sim, TerrainMask.MARBLE) + held(sim), marble, `seed ${seed}: marmo`);
    sim.drainEvents();
    sim.step(NO_INPUT);
    assert.equal(sim.mind, null, 'a 3 secondi cadono');
    const released = sim.drainEvents().find(e => e.type === 'mindReleased');
    assert.equal(released.height, MIND_MAX_HEIGHT);
    assert.ok(rocks.every(r => r.startY - r.ay <= MIND_MAX_HEIGHT));
    finish(sim);
  }
});

test('lasciando il tasto cadono subito, tornano terreno e il turno finisce', () => {
  for (const seed of SEEDS) {
    const sim = pressed(seed);
    if (!sim.mind) continue;
    const { rocks } = sim.mind;
    for (let i = 0; i < 150; i++) sim.step(NO_INPUT);
    sim.queueAction({ ...RELEASE });
    sim.step(NO_INPUT);
    assert.equal(sim.mind, null);
    const top = rocks.map(r => r.ay);
    for (let i = 0; i < 12; i++) sim.step(NO_INPUT);
    assert.ok(rocks.some((r, i) => r.ay > top[i] + 5), `seed ${seed}: cadono`);
    const events = finish(sim);
    assert.ok(!events.some(e => e.type === 'timeout'));
    assert.equal(sim.rocks.moving.length, 0, `seed ${seed}`);
    assert.equal(sim.beetles[0].weaponInventory.getAmmo(WeaponType.MIND_FORCE), 1);
    for (const b of sim.beetles) {
      if (b.isAlive()) assert.ok(!sim.terrain.isSolid(Math.round(b.position.x), Math.round(b.position.y - b.height)), `seed ${seed}: ${b.name} sepolto`);
    }
  }
});

test('la roccia che cade addosso all\'avversario lo schiaccia e dà punti; mentre sale non fa male', () => {
  let tried = 0;
  for (const seed of SEEDS) {
    const sim = new GameSimulation({ seed, allWeapons: true });
    sim.start();
    const enemy = sim.beetles.find(b => b.team_id === 1);
    const rock = sim.mindRocks(sim.activeBeetle).find(r => r.x > 60 && r.x < 1140);
    if (!rock) continue;
    // L'avversario sta proprio sopra una roccia sepolta
    enemy.position.x = Math.round(rock.x);
    enemy.position.y = sim.terrain.getGroundY(enemy.position.x);
    sim.queueAction({ ...PRESS });
    sim.step(NO_INPUT);
    while (sim.mind && sim.mind.ticks < MAX_TICKS - 1) {
      sim.step(NO_INPUT);
      assert.ok(enemy.isDead() === false && enemy.health === enemy.maxHealth, `seed ${seed}: male in salita`);
    }
    const events = finish(sim);
    const hit = events.find(e => e.type === 'crushed' && e.beetleId === enemy.id && e.material === 'marmo');
    assert.ok(hit, `seed ${seed}: non schiacciato`);
    assert.ok(sim.beetles[0].score > 0);
    tried++;
  }
  assert.ok(tried > 30);
});

test('senza rocce vicino agli avversari il colpo non parte e non si spreca', () => {
  const sim = pressed(5, { rocks: false });
  assert.equal(sim.phase, 'aiming');
  assert.ok(sim.drainEvents().some(e => e.type === 'mindNoRocks'));
  assert.equal(sim.activeBeetle.weaponInventory.getAmmo(WeaponType.MIND_FORCE), 2);
  sim.queueAction({ ...RELEASE });
  sim.step(NO_INPUT);
  assert.equal(sim.phase, 'aiming');
});

test('replay e partita online restano identici', () => {
  const sim = new GameSimulation({ seed: 777, level: 7 });
  const recorder = new ReplayRecorder(sim);
  const other = new GameSimulation({ seed: 777, level: 7 });
  const link = [];
  const local = new LockstepSession({ send: m => link.push(JSON.parse(JSON.stringify(m))), localTeam: 0 });
  const remote = new LockstepSession({ send: () => {}, localTeam: 1 });
  sim.start();
  other.start();
  local.queueLocalAction({ ...PRESS });
  while (sim.teamId === 0 && sim.tick < 1500) {
    if (sim.tick === 130) local.queueLocalAction({ ...RELEASE });
    const input = local.inputFor(sim, NO_INPUT);
    recorder.record(sim.tick + 1, input, sim.step(input));
    local.flush();
    link.splice(0).forEach(m => remote.receive(m));
    other.step(remote.inputFor(other, NO_INPUT));
    assert.equal(other.hash(), sim.hash());
  }
  const released = sim.drainEvents().find(e => e.type === 'mindReleased');
  assert.ok(released.height > 100 && released.height < MIND_MAX_HEIGHT);
  const { ok, mismatches } = runReplay(JSON.parse(JSON.stringify(recorder.toJSON())));
  assert.ok(ok, JSON.stringify(mismatches));
});
