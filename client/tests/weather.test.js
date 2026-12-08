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
      if (!w.snowy) assert.equal(w.intensity, 0);
      assert.equal(w.lightningEveryMs, 0); // niente lampi con la neve
      continue;
    }
    assert.equal(w.snowy, false);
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

// --- Neve: la bomba a mano scivola ---
import { SNOW_SURFACE, SNOW_CHANCE, SnowCover, gameSurface, SNOW_MIN_DEPTH } from '../src/sim/Weather.js';

test('nevica in circa una partita serena su cinque, e le partite piovose restano quelle di prima', () => {
  let snowy = 0;
  let clear = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const w = weatherForSeed(seed * 7919 + 13);
    assert.ok(!(w.rainy && w.snowy));
    if (w.snowy) snowy++;
    if (!w.rainy) clear++;
  }
  assert.ok(Math.abs(snowy / clear - SNOW_CHANCE) < 0.03, `neve ${snowy}/${clear}`);
  // ?seed=42 piove ancora, ?seed=8 nevica
  assert.equal(weatherForSeed(42).rainy, true);
  assert.equal(weatherForSeed(8).snowy, true);
});

test('?meteo=neve forza la neve, e la superficie diventa innevata', () => {
  const w = weatherForSeed(4242, 'neve');
  assert.equal(w.snowy, true);
  assert.equal(w.rainy, false);
  assert.ok(w.intensity >= 0.5 && w.intensity <= 1);
  assert.equal(bounceSurface(w), SNOW_SURFACE);
  for (const sim of [new GameSimulation({ seed: 4242, meteo: 'neve' }), new GameSimulation({ seed: 8 })]) {
    assert.equal(sim.surface.slide, SNOW_SURFACE.slide);
    assert.equal(sim.surface.cover, sim.snowCover);
  }
  assert.equal(new GameSimulation({ seed: 4242 }).snowCover, null);
});

test('sulla neve la bomba smette presto di rimbalzare, scivola più lontano e poi si ferma', () => {
  for (const power of [0.3, 0.5, 0.7]) {
    const shot = surface => Physics.simulateShot(100, 300, 45, power, 0, flatGround(), [], null,
      WeaponDefinitions[WeaponType.GRENADE], surface);
    const dry = shot(null);
    const snow = shot(SNOW_SURFACE);
    const end = r => r.trajectory[r.trajectory.length - 1];
    const count = (r, ev) => r.trajectory.filter(p => p.event === ev).length;
    assert.ok(count(snow, 'bounce') < count(dry, 'bounce'), 'meno rimbalzi');
    assert.ok(count(snow, 'slide') > 20, 'scivola');
    assert.ok(end(snow).x > end(dry).x + 20, `più lontano: ${end(snow).x} vs ${end(dry).x}`);
    assert.equal(end(snow).event, 'stopped');
    // Scivola appoggiata sulla neve (sopra il terreno, che comincia a y=400)
    snow.trajectory.filter(p => p.event === 'slide').forEach(p => assert.ok(p.y >= 396 && p.y < 400, `y ${p.y}`));
    // Si ferma prima che finisca la miccia (5 s)
    assert.ok(end(snow).t < 5, `tempo ${end(snow).t}`);
  }
});

test('sulla neve la bomba scivola giù per una discesa anche se appoggiata piano', () => {
  // Pendio: alto a sinistra, basso a destra (scende di 1 px ogni 3)
  const terrain = new TerrainMask(1200, 600);
  for (let x = 0; x < 1200; x++) for (let y = 300 + Math.floor(x / 3); y < 600; y++) terrain.setPixel(x, y, true);
  const grenade = WeaponDefinitions[WeaponType.GRENADE];
  // Lasciata cadere da poco sopra il terreno
  const snow = Physics.simulateShot(200, 360, -90, 0.05, 0, terrain, [], null, grenade, SNOW_SURFACE);
  const dry = Physics.simulateShot(200, 360, -90, 0.05, 0, terrain, [], null, grenade, null);
  const end = r => r.trajectory[r.trajectory.length - 1];
  assert.ok(end(snow).x > end(dry).x + 100, `scivola in discesa: ${end(snow).x} vs ${end(dry).x}`);
});

test('con la neve la partita resta deterministica e il registro la rigioca uguale', () => {
  const run = () => {
    const sim = new GameSimulation({ seed: 4242, meteo: 'neve' });
    const recorder = new ReplayRecorder(sim);
    sim.start();
    sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: 50, power: 0.6 });
    const events = [];
    for (let i = 0; i < 900; i++) {
      const actions = sim.step(NO_INPUT);
      recorder.record(sim.tick, NO_INPUT, actions);
      events.push(...sim.drainEvents());
    }
    return { sim, recorder, events };
  };
  const a = run();
  assert.ok(a.events.some(e => e.type === 'explosion'), 'la bomba esplode');
  assert.ok(a.events.some(e => e.type === 'turnEnded'), 'il turno passa');
  const json = JSON.parse(JSON.stringify(a.recorder.toJSON()));
  assert.equal(json.meteo, 'neve');
  const result = runReplay(json);
  assert.ok(result.ok, result.error);
  assert.equal(result.sim.surface.slide, SNOW_SURFACE.slide);
  assert.equal(result.sim.hash(), a.sim.hash());
});

// --- Neve solo dove c'è ancora: nei crateri la terra è bagnata ---

function snowyFlat() {
  const terrain = flatGround();
  const cover = new SnowCover(terrain, 4242);
  return { terrain, cover, surface: gameSurface(weatherForSeed(1, 'neve'), cover) };
}

test('la neve copre lo strato in alto; sotto, nel marmo e dopo uno scavo no', () => {
  const { terrain, cover } = snowyFlat();
  for (let x = 0; x < 1200; x += 37) {
    assert.equal(cover.top[x], 400);
    assert.ok(cover.depth[x] >= SNOW_MIN_DEPTH && cover.depth[x] <= SNOW_MIN_DEPTH + 6);
    assert.equal(cover.isSnow(x, 400), true);
    assert.equal(cover.isSnow(x, 399), false);
    assert.equal(cover.isSnow(x, 400 + cover.depth[x]), false);
  }
  // Uno scavo toglie la neve: la terra che resta sotto non è innevata
  for (let x = 500; x < 600; x++) for (let y = 400; y < 440; y++) terrain.setPixel(x, y, false);
  assert.equal(cover.isSnow(550, 440), false);
  assert.equal(cover.isSnow(450, 400), true);
  // Sempre uguale con lo stesso seed
  assert.deepEqual(new SnowCover(flatGround(), 4242).depth, cover.depth);
});

test('sulla terra scoperta di un cratere la bomba rimbalza e si ferma come sul bagnato', () => {
  const grenade = WeaponDefinitions[WeaponType.GRENADE];
  const end = r => r.trajectory[r.trajectory.length - 1];
  const count = (r, ev) => r.trajectory.filter(p => p.event === ev).length;
  // Tutta la neve tolta (scavo di 20 px su tutto il campo): uguale al bagnato
  const { terrain, surface } = snowyFlat();
  for (let x = 0; x < 1200; x++) for (let y = 400; y < 420; y++) terrain.setPixel(x, y, false);
  const bare = Physics.simulateShot(100, 300, 45, 0.5, 0, terrain, [], null, grenade, surface);
  const lower = flatGround();
  for (let x = 0; x < 1200; x++) for (let y = 400; y < 420; y++) lower.setPixel(x, y, false);
  const wet = Physics.simulateShot(100, 300, 45, 0.5, 0, lower, [], null, grenade, WET_BOUNCE);
  assert.equal(count(bare, 'slide'), 0);
  assert.deepEqual(bare.trajectory, wet.trajectory);
  // Con la neve intatta invece scivola e va più lontano
  const { terrain: t2, surface: s2 } = snowyFlat();
  const snow = Physics.simulateShot(100, 300, 45, 0.5, 0, t2, [], null, grenade, s2);
  assert.ok(count(snow, 'slide') > 20);
  assert.ok(end(snow).x > end(bare).x + 50, `${end(snow).x} vs ${end(bare).x}`);
});

test('se scivolando arriva su un tratto senza neve si ferma presto', () => {
  const grenade = WeaponDefinitions[WeaponType.GRENADE];
  const end = r => r.trajectory[r.trajectory.length - 1];
  const { terrain, cover, surface } = snowyFlat();
  const free = Physics.simulateShot(100, 300, 45, 0.5, 0, terrain, [], null, grenade, surface);
  const firstSlide = free.trajectory.find(p => p.event === 'slide');
  const gapFrom = Math.round(firstSlide.x) + 40;
  // Toglie solo la neve (lo strato) da gapFrom in poi: il terreno resta in piano
  for (let x = gapFrom; x < 1200; x++) cover.depth[x] = 0;
  const stopped = Physics.simulateShot(100, 300, 45, 0.5, 0, terrain, [], null, grenade, surface);
  assert.ok(end(stopped).x < end(free).x - 50, `${end(stopped).x} vs ${end(free).x}`);
  assert.ok(end(stopped).x > gapFrom - 5, 'sulla neve scivola ancora');
  assert.equal(end(stopped).event, 'stopped');
});
