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
