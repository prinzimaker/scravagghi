// Rocce di marmo, frane e schiacciamento: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { Beetle } from '../src/sim/Beetle.js';
import { WeaponDefinitions, WeaponType } from '../src/weapons/WeaponSystem.js';
import {
  BEETLE_VOLUME, ROCK_GROUND, RockField, fallCrushPercent, placeMarbleRocks, rockCrushPercent
} from '../src/sim/Rocks.js';

console.log = () => {};

const MARBLE = TerrainMask.MARBLE;

function countMarble(t) {
  let n = 0;
  for (let i = 0; i < t.data.length; i++) if (t.data[i] === MARBLE) n++;
  return n;
}

/** Terreno piatto: terra da groundY in giù */
function flat(w, h, groundY) {
  const t = new TerrainMask(w, h);
  for (let y = groundY; y < h; y++) for (let x = 0; x < w; x++) t.data[y * w + x] = 1;
  return t;
}

/** Disco di marmo (dentro la terra o nel vuoto) */
function marbleDisc(t, cx, cy, r) {
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { t.data[y * t.width + x] = MARBLE; n++; }
    }
  }
  return n;
}

/** Discesa: il terreno scende di 1 px ogni `run` px andando a destra */
function slope(w, h, run, startY) {
  const t = new TerrainMask(w, h);
  for (let x = 0; x < w; x++) {
    const g = Math.min(h - 5, startY + Math.floor(x / run));
    for (let y = g; y < h; y++) t.data[y * w + x] = 1;
  }
  return t;
}

test('rocce: sempre le stesse per lo stesso seed, diverse per seed diversi', () => {
  const a = new GameSimulation({ seed: 777 });
  const b = new GameSimulation({ seed: 777 });
  const c = new GameSimulation({ seed: 778 });
  assert.deepEqual(a.terrain.data, b.terrain.data);
  assert.notDeepEqual(a.marbleRocks, c.marbleRocks);
  assert.ok(a.marbleRocks.length >= 1, 'almeno una roccia');
  assert.equal(countMarble(a.terrain), a.marbleRocks.reduce((s, r) => s + r.pixels, 0));
});

test('rocce: si possono togliere (per prove)', () => {
  const sim = new GameSimulation({ seed: 777, rocks: false });
  assert.equal(countMarble(sim.terrain), 0);
});

test('rocce: solo dentro la terra, mai nel cielo né sott acqua', () => {
  for (const seed of [1, 42, 289, 777, 4242]) {
    const sim = new GameSimulation({ seed });
    const t = sim.terrain;
    for (let i = 0; i < t.data.length; i++) {
      if (t.data[i] !== MARBLE) continue;
      const x = i % t.width;
      const y = (i - x) / t.width;
      assert.ok(y >= t.getGroundY(x), `seed ${seed}: marmo sopra la superficie in ${x},${y}`);
      assert.ok(y < sim.waterLevel, `seed ${seed}: marmo sott'acqua`);
    }
  }
});

test('marmo: resiste alle esplosioni più della terra', () => {
  const t = flat(200, 200, 0);
  // Metà destra marmo
  for (let y = 0; y < 200; y++) for (let x = 100; x < 200; x++) t.data[y * 200 + x] = MARBLE;
  t.excavate(100, 100, 40, 5);
  // A 25 px dal centro: la terra è sparita, il marmo no
  assert.equal(t.isSolid(75, 100), false);
  assert.equal(t.isMarble(125, 100), true);
  // Vicino al centro anche il marmo si sbriciola
  assert.equal(t.isSolid(105, 100), false);
});

test('frana: terra e marmo cadono insieme e restano quello che erano', () => {
  const t = flat(100, 200, 150);
  for (let y = 50; y < 60; y++) for (let x = 40; x < 60; x++) t.data[y * 100 + x] = x < 50 ? 1 : MARBLE;
  const { falls } = t.settleFloating(null);
  assert.equal(falls.length, 1);
  assert.equal(falls[0].marble, 100);
  assert.equal(t.isMarble(55, 145), true);
  assert.equal(t.isMarble(45, 145), false);
  assert.equal(t.isSolid(45, 145), true);
});

/** Blocco di `rows` righe di terra largo come lo scarafaggio, che gli cade addosso */
function dropOnBeetle(rows, material = 1) {
  const t = flat(200, 300, 200);
  const beetle = new Beetle('p0', 'Prova', 0, 1, 100, 200);
  const left = 100 - Beetle.WIDTH / 2;
  for (let y = 20; y < 20 + rows; y++) {
    for (let x = left; x < left + Beetle.WIDTH; x++) t.data[y * 200 + x] = material;
  }
  const { falls } = t.settleFloating(null);
  assert.equal(falls.length, 1);
  return fallCrushPercent(falls[0], beetle, t);
}

test('schiacciamento: terra pari a uno scarafaggio = 50%, il doppio = morto', () => {
  assert.equal(BEETLE_VOLUME, 28 * 17);
  assert.equal(dropOnBeetle(Beetle.HEIGHT).percent, 50);
  assert.equal(dropOnBeetle(Beetle.HEIGHT * 2).percent, 100);
  assert.equal(dropOnBeetle(Beetle.HEIGHT * 3).percent, 100);
  // Circa un volume e mezzo (26 righe su 17) = 76%
  assert.equal(dropOnBeetle(26).percent, 76);
});

test('schiacciamento: meno di un volume di terra non fa niente', () => {
  assert.equal(dropOnBeetle(Beetle.HEIGHT - 1).percent, 0);
  assert.equal(dropOnBeetle(4).percent, 0);
});

test('schiacciamento: marmo pari a uno scarafaggio = 100%, metà = 50%', () => {
  assert.equal(dropOnBeetle(Beetle.HEIGHT, MARBLE).percent, 100);
  assert.equal(dropOnBeetle(Math.round(Beetle.HEIGHT / 2), MARBLE).percent, 53); // 9 righe su 17
  assert.equal(rockCrushPercent(BEETLE_VOLUME), 100);
  assert.equal(rockCrushPercent(BEETLE_VOLUME / 2), 50);
});

test('schiacciamento: la frana accanto allo scarafaggio non lo tocca', () => {
  const t = flat(200, 300, 200);
  const beetle = new Beetle('p0', 'Prova', 0, 1, 30, 200);
  for (let y = 20; y < 80; y++) for (let x = 120; x < 160; x++) t.data[y * 200 + x] = 1;
  const { falls } = t.settleFloating(null);
  assert.equal(fallCrushPercent(falls[0], beetle, t).percent, 0);
});

function runRocks(field, beetles = [], max = 600) {
  const crushes = [];
  const landed = [];
  for (let i = 0; i < max && field.moving.length; i++) {
    const out = field.step(beetles);
    crushes.push(...out.crushes);
    landed.push(...out.landed);
  }
  return { crushes, landed };
}

test('masso: scoperto su una discesa rotola giù e torna terreno', () => {
  const t = slope(400, 300, 1, 60); // 45°
  // Roccia appoggiata sulla discesa (sotto c'è terra, a destra in basso vuoto)
  const cx = 60;
  const cy = 60 + cx - 9;
  for (let y = cy - 8; y <= cy + 8; y++) for (let x = cx - 8; x <= cx + 8; x++) t.data[y * 400 + x] = 0;
  const pixels = marbleDisc(t, cx, cy, 8);
  const field = new RockField(t, { waterLevel: 290 });
  const lifted = field.wake({ minX: cx - 10, minY: cy - 10, maxX: cx + 10, maxY: cy + 10 });
  assert.equal(lifted.length, 1, 'la roccia si stacca');
  assert.equal(countMarble(t), 0, 'mentre rotola non è nel terreno');

  const { landed } = runRocks(field);
  assert.equal(landed.length, 1);
  assert.equal(countMarble(t), pixels, 'nessun pixel perso');
  const endX = landed[0].minX;
  assert.ok(endX > cx + 40, `è rotolata a destra (arrivata a x=${endX})`);
});

test('masso: incastrato nella terra non si muove', () => {
  const t = flat(200, 200, 50);
  marbleDisc(t, 100, 120, 10);
  const field = new RockField(t, { waterLevel: 190 });
  assert.equal(field.wake({ minX: 0, minY: 0, maxX: 200, maxY: 200 }).length, 0);
  assert.equal(field.moving.length, 0);
});

test('masso: senza appoggio cade dritto e schiaccia lo scarafaggio sotto', () => {
  const t = flat(200, 300, 200);
  const pixels = marbleDisc(t, 100, 60, 13); // ~530 px: più di uno scarafaggio
  assert.ok(pixels >= BEETLE_VOLUME);
  const beetle = new Beetle('p0', 'Prova', 0, 1, 100, 200);
  const field = new RockField(t, { waterLevel: 290 });
  assert.equal(field.wake({ minX: 80, minY: 40, maxX: 120, maxY: 80 }).length, 1);
  const { crushes } = runRocks(field, [beetle]);
  assert.equal(crushes.length, 1);
  assert.equal(crushes[0].percent, 100);
});

test('fango: su una discesa dolce il masso scivola solo se piove', () => {
  const make = () => {
    const t = slope(500, 300, 3, 60); // 1 px giù ogni 3: circa 18°
    const cx = 60;
    const ground = 60 + Math.floor(cx / 3);
    const cy = ground - 9;
    for (let y = cy - 8; y <= cy + 8; y++) for (let x = cx - 8; x <= cx + 8; x++) t.data[y * 500 + x] = 0;
    marbleDisc(t, cx, cy, 8);
    return { t, region: { minX: cx - 10, minY: cy - 10, maxX: cx + 10, maxY: cy + 10 } };
  };
  const dry = make();
  const dryField = new RockField(dry.t, { waterLevel: 290, ground: ROCK_GROUND.dry });
  assert.equal(dryField.wake(dry.region).length, 0, 'asciutto: resta ferma');

  const wet = make();
  const wetField = new RockField(wet.t, { waterLevel: 290, ground: ROCK_GROUND.mud });
  assert.equal(wetField.wake(wet.region).length, 1, 'fango: scivola');
  const { landed } = runRocks(wetField);
  assert.ok(landed[0].minX > 70, 'è scivolata giù');
});

test('partita: esplosione vicino a una roccia, stesso risultato due volte', () => {
  const run = () => {
    const sim = new GameSimulation({ seed: 777 });
    sim.start();
    const rock = sim.marbleRocks[0];
    const def = WeaponDefinitions[WeaponType.BAZOOKA];
    // Scava sopra la roccia e di lato: resta scoperta
    sim.explode(rock.x - rock.radius - 10, rock.y, def, WeaponType.BAZOOKA);
    sim.explode(rock.x, rock.y - rock.radius - 10, def, WeaponType.BAZOOKA, { salt: 1 });
    const hashes = [];
    for (let i = 0; i < 400; i++) {
      sim.step(NO_INPUT);
      if (i % 50 === 0) hashes.push(sim.hash());
    }
    return { hashes, events: sim.drainEvents().map(e => e.type) };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.hashes, b.hashes);
  assert.deepEqual(a.events, b.events);
});

test('schiacciamento: la frana che si ferma su una sporgenza sopra la testa non conta', () => {
  const t = flat(200, 300, 200);
  const beetle = new Beetle('p0', 'Prova', 0, 1, 100, 200);
  // Sporgenza ancorata a destra, sopra la testa dello scarafaggio
  for (let y = 150; y < 160; y++) for (let x = 70; x < 200; x++) t.data[y * 200 + x] = 1;
  for (let y = 160; y < 200; y++) for (let x = 180; x < 200; x++) t.data[y * 200 + x] = 1;
  for (let y = 20; y < 80; y++) for (let x = 86; x < 114; x++) t.data[y * 200 + x] = 1;
  const { falls } = t.settleFloating(null);
  assert.equal(falls.length, 1);
  assert.equal(fallCrushPercent(falls[0], beetle, t).percent, 0);
});

test('un masso che vibra sul posto si ferma presto (mai più di 2 secondi)', async () => {
  const { ComputerPlayer } = await import('../src/sim/ComputerPlayer.js');
  const { JITTER_TICKS } = await import('../src/sim/Rocks.js');
  // Seed 8, computer contro computer: un masso restava incastrato a vibrare per 8 s
  const sim = new GameSimulation({ seed: 8 });
  const players = [0, 1].map(teamId => new ComputerPlayer({ teamId, difficulty: 'difficile' }));
  sim.start();
  let maxBox = 0;
  while (sim.phase !== 'gameOver' && sim.tick < 20000) {
    sim.step(players[sim.teamId].nextInput(sim));
    sim.drainEvents();
    for (const rock of sim.rocks.moving) maxBox = Math.max(maxBox, rock.boxTicks);
  }
  assert.ok(maxBox <= JITTER_TICKS, `ha vibrato ${maxBox} passi`);
  assert.ok(JITTER_TICKS <= 2 * 60);
});
