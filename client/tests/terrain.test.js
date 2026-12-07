// Test di terreno, crateri e gittata: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { GameSimulation } from '../src/sim/GameSimulation.js';
import { Beetle } from '../src/sim/Beetle.js';
import { Physics } from '../src/physics/Physics.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponDefinitions, WeaponType, RANGE_MULTIPLIER } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

function solidBlock(w = 300, h = 300) {
  const t = new TerrainMask(w, h);
  t.data.fill(1);
  return t;
}

/** Distanza del bordo del buco dal centro, lungo 16 direzioni */
function rimDistances(t, cx, cy, max) {
  const out = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    let d = 0;
    while (d < max && !t.isSolid(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d))) d++;
    out.push(d);
  }
  return out;
}

test('cratere: stesso seme, stesso buco', () => {
  const a = solidBlock();
  const b = solidBlock();
  a.excavate(150, 150, 50, 1234);
  b.excavate(150, 150, 50, 1234);
  assert.deepEqual(a.data, b.data);
});

test('cratere: semi diversi, buchi diversi', () => {
  const a = solidBlock();
  const b = solidBlock();
  a.excavate(150, 150, 50, 1);
  b.excavate(150, 150, 50, 2);
  assert.notDeepEqual(a.data, b.data);
});

test('cratere: bordo frastagliato, non un cerchio', () => {
  const t = solidBlock();
  const bounds = t.excavate(150, 150, 50, 99);
  const d = rimDistances(t, 150, 150, 100);
  const min = Math.min(...d);
  const max = Math.max(...d);
  assert.ok(max - min >= 8, `raggio da ${min} a ${max}: troppo regolare`);
  assert.ok(min >= 50 * 0.7, 'mai molto più piccolo del raggio nominale');
  assert.ok(max <= bounds.maxRadius, 'mai oltre maxRadius');
  assert.ok(bounds.maxRadius >= 50 * TerrainMask.CRATER_MAX_FACTOR);
});

test('cratere: area simile a quella del cerchio nominale', () => {
  const t = solidBlock();
  const { removed } = t.excavate(150, 150, 50, 7);
  const circle = Math.PI * 50 * 50;
  assert.ok(removed > circle * 0.75 && removed < circle * 1.45, `${removed} vs ${Math.round(circle)}`);
});

test('cratere: nessun granello di terra isolato', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const t = solidBlock();
    t.excavate(150, 150, 60, seed);
    for (let y = 60; y < 240; y++) {
      for (let x = 60; x < 240; x++) {
        if (!t.isSolid(x, y)) continue;
        const n = t.isSolid(x - 1, y) + t.isSolid(x + 1, y) + t.isSolid(x, y - 1) + t.isSolid(x, y + 1);
        assert.ok(n >= 2, `pixel isolato in ${x},${y} (seme ${seed})`);
      }
    }
  }
});

test('esplosione in partita: cratere deterministico e area ridisegnata abbastanza larga', () => {
  const run = () => {
    const sim = new GameSimulation({ seed: 777 });
    sim.start();
    sim.drainEvents();
    const x = 600;
    const y = sim.terrain.getGroundY(x);
    sim.explode(x, y, WeaponDefinitions[WeaponType.GRENADE], WeaponType.GRENADE);
    return { sim, events: sim.drainEvents() };
  };
  const a = run();
  const b = run();
  assert.equal(a.sim.snapshot().terrainHash, b.sim.snapshot().terrainHash);
  const changed = a.events.find(e => e.type === 'terrainChanged');
  assert.ok(changed.radius >= 60 * TerrainMask.CRATER_MAX_FACTOR);
});

test('terreno: colline e valli, sempre sopra l\'acqua', () => {
  for (const seed of [1, 777, 4242]) {
    const sim = new GameSimulation({ seed, rocks: false });
    const ys = [];
    for (let x = 0; x < sim.width; x++) ys.push(sim.terrain.getGroundY(x));
    const range = Math.max(...ys) - Math.min(...ys);
    let roughness = 0;
    for (let x = 1; x < ys.length; x++) roughness += Math.abs(ys[x] - ys[x - 1]);
    assert.ok(range >= 120, `seed ${seed}: dislivello ${range}`);
    assert.ok(roughness >= 400, `seed ${seed}: saliscendi ${roughness}`);
    assert.ok(Math.max(...ys) < sim.waterLevel, `seed ${seed}: terra sopra l'acqua`);
  }
});

test('terreno: niente bitorzoli appuntiti (curve dolci)', () => {
  for (const seed of [1, 42, 244, 777, 4242, 12345]) {
    const sim = new GameSimulation({ seed, rocks: false });
    const ys = [];
    for (let x = 0; x < sim.width; x++) ys.push(sim.terrain.getGroundY(x));
    // Curvatura su 8 px: una punta (cima o buca a V) la fa salire molto
    let sharp = 0;
    for (let x = 4; x < ys.length - 4; x++) {
      if (Math.abs(ys[x + 4] + ys[x - 4] - 2 * ys[x]) > 6) sharp++;
    }
    assert.ok(sharp <= 5, `seed ${seed}: ${sharp} colonne con punte`);
  }
});

test('scarafaggi più piccoli', () => {
  assert.equal(Beetle.WIDTH, 28);
  assert.equal(Beetle.HEIGHT, 17);
});

test('gittata +25% sul piano', () => {
  assert.equal(RANGE_MULTIPLIER, 1.25);
  const flat = new TerrainMask(4000, 600);
  for (let x = 0; x < 4000; x++) for (let y = 500; y < 600; y++) flat.setPixel(x, y, true);
  const def = WeaponDefinitions[WeaponType.POOP_BALL];
  const shot = (weaponDef) => Physics.simulateShot(100, 499, 45, 1, weaponDef.maxVelocity, flat, [], new DeterministicRandom(1), weaponDef);
  const now = shot(def).impactPoint.x - 100;
  const before = shot({ ...def, maxVelocity: 800 }).impactPoint.x - 100;
  const ratio = now / before;
  assert.ok(ratio > 1.2 && ratio < 1.3, `rapporto ${ratio.toFixed(3)}`);
});

// --- Terra sospesa che cade ------------------------------------------------

function ground(w = 300, h = 200, top = 150) {
  const t = new TerrainMask(w, h);
  for (let x = 0; x < w; x++) for (let y = top; y < h; y++) t.setPixel(x, y, true);
  return t;
}

function countSolid(t) {
  let n = 0;
  for (const v of t.data) n += v;
  return n;
}

test('un pezzo sospeso cade tutto intero fino a terra', () => {
  const t = ground();
  for (let x = 100; x < 120; x++) for (let y = 50; y < 60; y++) t.setPixel(x, y, true);
  const before = countSolid(t);
  const { falls } = t.settleFloating();
  assert.equal(falls.length, 1);
  assert.equal(falls[0].dy, 90);
  assert.equal(falls[0].pixels.length, 200);
  assert.equal(countSolid(t), before, 'nessun pixel perso');
  assert.equal(t.getGroundY(110), 140, 'appoggiato sul terreno');
  assert.equal(t.settleFloating().falls.length, 0, 'niente più da far cadere');
});

test('la terra attaccata di lato o sotto non cade', () => {
  const t = ground();
  // mensola attaccata a una parete che arriva al fondo
  for (let x = 200; x < 210; x++) for (let y = 60; y < 150; y++) t.setPixel(x, y, true);
  for (let x = 170; x < 200; x++) for (let y = 60; y < 66; y++) t.setPixel(x, y, true);
  const before = new Uint8Array(t.data);
  const { falls, dust } = t.settleFloating();
  assert.equal(falls.length + dust.length, 0);
  assert.deepEqual(t.data, before);
});

test('i pezzi impilati atterrano uno sull\'altro', () => {
  const t = ground();
  for (let x = 50; x < 70; x++) for (let y = 100; y < 110; y++) t.setPixel(x, y, true); // basso
  for (let x = 55; x < 65; x++) for (let y = 20; y < 30; y++) t.setPixel(x, y, true);   // alto
  t.settleFloating();
  assert.equal(t.getGroundY(52), 140);
  assert.equal(t.getGroundY(60), 130, 'il pezzo alto sta sopra quello basso');
});

test('le briciole sospese diventano polvere', () => {
  const t = ground();
  for (let x = 10; x < 13; x++) for (let y = 10; y < 13; y++) t.setPixel(x, y, true); // 9 px
  const { falls, dust } = t.settleFloating();
  assert.equal(falls.length, 0);
  assert.equal(dust.length, 1);
  assert.equal(t.isSolid(11, 11), false);
});

test('un\'esplosione che scava sotto un pilastro lo fa crollare', () => {
  const t = ground(300, 300, 250);
  // pilastro largo 16 px, alto 150, poggiato sul terreno
  for (let x = 142; x < 158; x++) for (let y = 100; y < 250; y++) t.setPixel(x, y, true);
  const crater = t.excavate(150, 235, 30, 5);
  const { falls } = t.settleFloating(crater);
  assert.ok(falls.length >= 1, 'il pilastro cade');
  // ricontrollo su tutta la mappa: nulla resta sospeso
  const again = t.settleFloating();
  assert.equal(again.falls.length + again.dust.length, 0);
});

test('in partita: dopo tante esplosioni nessun pezzo resta a mezz\'aria, ed è ripetibile', () => {
  const run = () => {
    const sim = new GameSimulation({ seed: 4242 });
    sim.start();
    const rng = new DeterministicRandom(99);
    const types = [WeaponType.GRENADE, WeaponType.BAZOOKA, WeaponType.POOP_BALL, WeaponType.DYNAMITE];
    let fell = 0;
    for (let i = 0; i < 60; i++) {
      const x = rng.nextInt(20, sim.width - 20);
      const y = sim.terrain.getGroundY(x) + rng.nextInt(0, 60);
      const type = types[i % types.length];
      sim.explode(x, y, WeaponDefinitions[type], type, { salt: i });
      fell += sim.drainEvents().filter(e => e.type === 'terrainFell').length;
    }
    return { sim, fell };
  };
  const a = run();
  const b = run();
  assert.equal(a.sim.snapshot().terrainHash, b.sim.snapshot().terrainHash);
  assert.equal(a.fell, b.fell);
  assert.ok(a.fell > 0, 'qualche pezzo è caduto');
  const left = a.sim.terrain.settleFloating(null, 1, Infinity);
  assert.equal(left.falls.length + left.dust.length, 0, 'nessun pezzo sospeso');
});
