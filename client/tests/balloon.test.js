// Palloncino con dinamite (richiesta di Aldus): `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, SIM_HZ, TURN_TIME_MS } from '../src/sim/GameSimulation.js';
import { BALLOON_ARM_TICKS, BALLOON_RADIUS, BALLOON_ROPE, BALLOON_LIFE_S } from '../src/sim/Balloon.js';
import { WeaponType, WeaponDefinitions } from '../src/weapons/WeaponSystem.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { LockstepSession } from '../src/net/LockstepSession.js';

console.log = () => {};
const SEEDS = [1, 8, 31, 42, 244, 777, 4242];
const RELEASE = { type: 'shoot', weapon: WeaponType.BALLOON, angle: 90, power: 1 };

function released(seed, options = {}) {
  const sim = new GameSimulation({ seed, rocks: false, allWeapons: true, ...options });
  sim.start();
  sim.queueAction({ ...RELEASE });
  sim.step(NO_INPUT);
  return sim;
}

function run(sim, done, onStep = () => {}) {
  const events = sim.drainEvents();
  for (let i = 0; i < 60 * SIM_HZ && !done(events); i++) {
    onStep(sim);
    sim.step(NO_INPUT);
    events.push(...sim.drainEvents());
  }
  assert.ok(done(events), 'non è finito in 60 s');
  return events;
}
const has = (type) => (events) => events.some(e => e.type === type);

test('vola da solo verso i nemici senza entrare nel terreno e in 5 s arriva sopra il nemico più vicino', () => {
  for (const seed of SEEDS) {
    const sim = released(seed);
    const enemies = sim.beetles.filter(b => b.team_id === 1);
    assert.equal(sim.activeBeetle.weaponInventory.getAmmo(WeaponType.BALLOON), WeaponDefinitions.balloon.startingAmmo - 1);
    const over = new Set();
    const events = run(sim, has('turnEnded'), () => {
      const b = sim.balloon;
      if (!b) return;
      assert.equal(sim.turnTimeLeft, TURN_TIME_MS, 'il tempo del turno è fermo');
      if (b.x > BALLOON_RADIUS && b.x < sim.width - BALLOON_RADIUS) {
        assert.ok(!sim.terrain.isSolid(Math.round(b.x), Math.round(b.y)), `seed ${seed}: palloncino nel terreno`);
        if (b.age > 30) assert.ok(!sim.terrain.isSolid(Math.round(b.x), Math.round(b.y + BALLOON_ROPE)), `seed ${seed}: bomba nel terreno`);
      }
      for (const e of enemies) if (Math.abs(b.x - e.position.x) < 4) over.add(e.id);
    });
    assert.ok(over.size >= 1, `seed ${seed}: passa sopra almeno un nemico`);
    // Nessuno spara: dopo 5 s dal lancio scoppia da solo e la bomba cade
    const pop = events.find(e => e.type === 'balloonPopped');
    const boom = events.find(e => e.type === 'explosion');
    assert.ok(pop && boom, `seed ${seed}`);
    assert.equal(boom.x, pop.x);
    assert.ok(boom.y > pop.y + 30, `seed ${seed}: la bomba è caduta`);
    assert.ok(Math.abs(pop.tick - (events[0] ? events[0].tick : 1) - BALLOON_LIFE_S * SIM_HZ) <= 2, `seed ${seed}: ${pop.tick}`);
    assert.ok(!has('rifleShot')(events) && !has('timeout')(events));
    assert.equal(sim.balloon, null);
  }
});

test('la fucilata prende sempre il palloncino: la bomba cade in verticale ed esplode appena tocca', () => {
  for (const seed of SEEDS) {
    const sim = released(seed);
    const enemy = sim.beetles.find(b => b.team_id === 1 && Math.abs(b.position.x - sim.beetles[0].position.x) < 1000);
    const events = run(sim, has('turnEnded'), () => {
      if (sim.balloon && sim.balloon.x >= enemy.position.x) sim.queueAction({ type: 'shootBalloon' });
    });
    const shot = events.find(e => e.type === 'rifleShot');
    const pop = events.find(e => e.type === 'balloonPopped');
    const boom = events.find(e => e.type === 'explosion');
    assert.equal(events.filter(e => e.type === 'rifleShot').length, 1);
    assert.deepEqual([shot.x, shot.y, shot.tick], [pop.x, pop.y, pop.tick]);
    assert.equal(boom.x, pop.x);
    assert.ok(boom.y > pop.y);
    assert.equal(boom.weaponType, WeaponType.BALLOON);
    // Esplode appena tocca: è caduta senza miccia (meno di 2 s di caduta)
    assert.ok(boom.tick > shot.tick && boom.tick - shot.tick < 2 * SIM_HZ, `seed ${seed}: ${boom.tick - shot.tick} passi`);
    assert.ok(boom.hits.some(h => h.beetleId === enemy.id && h.damage >= 30), `seed ${seed}: colpito`);
    assert.ok(sim.beetles[0].score > 0);
  }
});

test('il fucile non spara appena lasciato il palloncino, né senza palloncino', () => {
  const sim = new GameSimulation({ seed: 777, allWeapons: true });
  sim.start();
  sim.queueAction({ type: 'shootBalloon' });
  sim.step(NO_INPUT);
  assert.equal(sim.phase, 'aiming');
  sim.queueAction({ ...RELEASE });
  sim.step(NO_INPUT);
  while (sim.balloon.age < BALLOON_ARM_TICKS) {
    sim.queueAction({ type: 'shootBalloon' });
    sim.step(NO_INPUT);
    assert.ok(sim.balloon);
  }
  sim.queueAction({ type: 'shootBalloon' });
  sim.step(NO_INPUT);
  assert.equal(sim.balloon, null);
  assert.equal(sim.phase, 'shooting');
});

test('la squadra Rossa lo manda a sinistra', () => {
  const sim = new GameSimulation({ seed: 777, allWeapons: true, rocks: false });
  sim.start();
  sim.queueAction({ ...RELEASE });
  run(sim, () => sim.phase === 'aiming' && sim.teamId === 1);
  sim.queueAction({ ...RELEASE });
  sim.step(NO_INPUT);
  assert.equal(sim.balloon.dir, -1);
});

test('incastrato sotto un tetto di terra: scoppia da solo e il turno finisce', () => {
  const sim = new GameSimulation({ seed: 777, allWeapons: true, rocks: false });
  sim.start();
  const { x, y } = sim.activeBeetle.position;
  for (let px = x - 90; px <= x + 90; px++) {
    for (let py = Math.round(y) - 150; py < y + 40; py++) {
      const cave = Math.abs(px - x) < 25 && py > y - 85 && py < y;
      if (!cave) sim.terrain.setPixel(px, py, true);
    }
  }
  sim.queueAction({ ...RELEASE });
  const events = run(sim, has('turnEnded'));
  assert.ok(has('balloonPopped')(events) && !has('rifleShot')(events) && has('explosion')(events));
});

test('isole: la bomba in mare non esplode', () => {
  const sim = released(31);
  const events = run(sim, has('turnEnded'), () => {
    if (sim.balloon && sim.terrain.getGroundY(Math.round(sim.balloon.x)) > sim.waterLevel) sim.queueAction({ type: 'shootBalloon' });
  });
  assert.ok(has('rifleShot')(events) && has('splash')(events) && !has('explosion')(events));
});

test('la bomba del palloncino fa lo stesso danno della bomba a mano', () => {
  const bomb = WeaponDefinitions[WeaponType.BALLOON];
  const grenade = WeaponDefinitions[WeaponType.GRENADE];
  for (const key of ['damage', 'explosionRadius', 'knockbackMultiplier']) assert.equal(bomb[key], grenade[key], key);
});

test('replay e partita online restano identici', () => {
  const sim = new GameSimulation({ seed: 777, level: 5 });
  const recorder = new ReplayRecorder(sim);
  // L'avversario riceve i passi dalla rete e li rigioca
  const other = new GameSimulation({ seed: 777, level: 5 });
  const link = [];
  const local = new LockstepSession({ send: m => link.push(JSON.parse(JSON.stringify(m))), localTeam: 0 });
  const remote = new LockstepSession({ send: () => {}, localTeam: 1 });
  sim.start();
  other.start();
  local.queueLocalAction({ ...RELEASE });
  while (sim.teamId === 0 && sim.tick < 1200) {
    if (sim.tick === 200) local.queueLocalAction({ type: 'shootBalloon' });
    const input = local.inputFor(sim, NO_INPUT);
    recorder.record(sim.tick + 1, input, sim.step(input));
    local.flush();
    link.splice(0).forEach(m => remote.receive(m));
    other.step(remote.inputFor(other, NO_INPUT));
  }
  assert.ok(sim.beetles[0].weaponInventory.getAmmo(WeaponType.BALLOON) === 1 && sim.drainEvents().some(e => e.type === 'rifleShot'));
  assert.equal(other.hash(), sim.hash());
  const { ok, mismatches } = runReplay(JSON.parse(JSON.stringify(recorder.toJSON())));
  assert.ok(ok, JSON.stringify(mismatches));
});
