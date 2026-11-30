import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weatherForSeed, RAIN_CHANCE } from '../src/sim/Weather.js';

test('il tempo dipende solo dal seed (replay e online vedono la stessa pioggia)', () => {
  for (const seed of [1, 42, 289, 777, 4242, 123456789, 1764500000000]) {
    assert.deepEqual(weatherForSeed(seed), weatherForSeed(seed));
  }
});

test('piove in circa una partita su quattro', () => {
  let rainy = 0;
  const n = 4000;
  for (let seed = 1; seed <= n; seed++) if (weatherForSeed(seed * 7919 + 13).rainy) rainy++;
  assert.ok(Math.abs(rainy / n - RAIN_CHANCE) < 0.03, `piovose ${rainy}/${n}`);
});

test('pioggia: intensità, vento e lampi in limiti sensati', () => {
  for (let seed = 1; seed < 2000; seed++) {
    const w = weatherForSeed(seed);
    if (!w.rainy) {
      assert.equal(w.intensity, 0);
      continue;
    }
    assert.ok(w.intensity >= 0.5 && w.intensity <= 1);
    assert.ok(Math.abs(w.wind) <= 0.3);
    assert.ok(w.lightningEveryMs >= 8000 && w.lightningEveryMs <= 16000);
  }
});

test('?meteo forza il tempo nelle prove locali', () => {
  assert.equal(weatherForSeed(1, 'pioggia').rainy, true);
  assert.equal(weatherForSeed(1, 'sereno').rainy, false);
});

// --- Terreno bagnato: rimbalzi più morbidi ---
import { bounceSurface, WET_BOUNCE } from '../src/sim/Weather.js';
import { Physics } from '../src/physics/Physics.js';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { WeaponDefinitions, WeaponType } from '../src/weapons/WeaponSystem.js';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';

function flatGround() {
  const terrain = new TerrainMask(1200, 600);
  for (let x = 0; x < 1200; x++) for (let y = 400; y < 600; y++) terrain.setPixel(x, y, true);
  return terrain;
}

function grenadeShot(surface) {
  return Physics.simulateShot(100, 300, 45, 0.7, 0, flatGround(), [], null,
    WeaponDefinitions[WeaponType.GRENADE], surface);
}

test('col sereno non cambia nulla, con la pioggia la superficie è bagnata', () => {
  assert.equal(bounceSurface(weatherForSeed(1, 'sereno')), null);
  assert.equal(bounceSurface(weatherForSeed(1, 'pioggia')), WET_BOUNCE);
  assert.equal(new GameSimulation({ seed: 42 }).surface, WET_BOUNCE); // ?seed=42 piove
  assert.equal(new GameSimulation({ seed: 4242 }).surface, null);
});

test('sul terreno bagnato la bomba rimbalza più bassa e si ferma prima', () => {
  const dry = grenadeShot(null);
  const wet = grenadeShot(WET_BOUNCE);
  const firstBounce = r => r.trajectory.findIndex(p => p.event === 'bounce');
  const peakAfter = r => {
    const i = firstBounce(r);
    return Math.min(...r.trajectory.slice(i + 1, i + 60).map(p => p.y));
  };
  // Stesso volo fino al primo rimbalzo
  assert.equal(firstBounce(dry), firstBounce(wet));
  // Dopo, sul bagnato sale di meno (y più grande = più in basso) e va meno lontano
  assert.ok(peakAfter(wet) > peakAfter(dry) + 5, `${peakAfter(wet)} vs ${peakAfter(dry)}`);
  const end = r => r.trajectory[r.trajectory.length - 1].x;
  assert.ok(end(wet) < end(dry), `${end(wet)} vs ${end(dry)}`);
});

test('il registro ricorda il tempo forzato con ?meteo e si rigioca uguale', () => {
  const sim = new GameSimulation({ seed: 4242, meteo: 'pioggia' });
  const recorder = new ReplayRecorder(sim);
  sim.start();
  for (let i = 0; i < 120; i++) { const input = { ...NO_INPUT, right: i < 30 }; const actions = sim.step(input); recorder.record(sim.tick, input, actions); }
  const json = JSON.parse(JSON.stringify(recorder.toJSON()));
  assert.equal(json.meteo, 'pioggia');
  const result = runReplay(json);
  assert.ok(result.ok);
  assert.equal(result.sim.surface, WET_BOUNCE);
});
