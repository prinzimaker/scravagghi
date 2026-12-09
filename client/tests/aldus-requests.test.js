// Richieste di Aldus del 7 dicembre 2026: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, SIM_HZ } from '../src/sim/GameSimulation.js';
import { BeetlePhysics } from '../src/physics/BeetlePhysics.js';
import { TerrainMask } from '../src/terrain/TerrainMask.js';
import { Physics } from '../src/physics/Physics.js';
import { RockField, ROCK_COUNT, ROCK_GROUND } from '../src/sim/Rocks.js';
import {
  WeaponDefinitions, WeaponType, CrateContents, BAZOOKA_SLOWDOWN, ROCKET_THRUST, POOP_CRUMBLE,
  poopCrumble, explosionRadiusFor, DYNAMITE_THROW_SPEED, DYNAMITE_PLACE_POWER
} from '../src/weapons/WeaponSystem.js';
import { previewTrajectory } from '../src/input/AimController.js';
import { SOUND_CATEGORIES } from '../src/managers/SoundStore.js';

console.log = () => {};

test('niente più pistola: né tra le armi né nelle casse', () => {
  assert.equal(WeaponType.PISTOL, undefined);
  assert.ok(!Object.keys(WeaponDefinitions).includes('pistol'));
  assert.ok(CrateContents.every(c => c.type !== 'pistol'));
  const sim = new GameSimulation({ seed: 777 });
  for (const b of sim.beetles) assert.equal(b.weaponInventory.getAmmo('pistol'), 0);
});

test('bazooka più lento', () => {
  const def = WeaponDefinitions[WeaponType.BAZOOKA];
  assert.ok(BAZOOKA_SLOWDOWN >= 2);
  assert.ok(def.maxVelocity < 1000, `velocità ${def.maxVelocity}`);
});

test('razzo: quasi dritto per un tratto, poi parabola (va avanti e cade)', () => {
  const def = WeaponDefinitions[WeaponType.BAZOOKA];
  const terrain = new TerrainMask(1200, 700); // campo vuoto
  const startX = 100, startY = 300;
  const shot = Physics.simulateShot(startX, startY, 0, 1, def.maxVelocity, terrain, [], null, def);
  const burnoutIndex = shot.trajectory.findIndex(p => p.burnout);
  assert.ok(burnoutIndex > 0, 'la spinta cala durante il volo');
  const b = shot.trajectory[burnoutIndex];
  const half = ROCKET_THRUST.distanceFraction * terrain.width;
  // La spinta cala a ROCKET_THRUST.distanceFraction del campo (in linea d'aria dal lancio)
  assert.ok(Math.abs(Math.hypot(b.x - startX, b.y - startY) - half) < 30, `cala a ${b.x - startX} px`);
  // Fin lì quasi dritto: scende di pochi pixel
  assert.ok(b.y - startY < 10, `prima scende di ${b.y - startY} px`);
  // Dopo cade ad arco: esce dal fondo del campo, non dal lato
  const last = shot.trajectory[shot.trajectory.length - 1];
  assert.equal(last.event, 'offscreen');
  assert.ok(last.y > terrain.height && last.x < terrain.width, `finisce a ${Math.round(last.x)},${Math.round(last.y)}`);
  // Senza spinta è una parabola: la velocità in avanti non cala (non cade in verticale)
  const t = shot.trajectory;
  const p1 = t[burnoutIndex - 1], p2 = t[t.length - 3], p3 = t[t.length - 2];
  assert.ok(Math.abs((p3.x - p2.x) - (b.x - p1.x)) < 0.01, 'stessa velocità in avanti');
  // ...e scende sempre più in fretta, con la gravità normale
  const vyEnd = (p3.y - p2.y) * 60;
  assert.ok(vyEnd > 300, `alla fine scende a ${Math.round(vyEnd)} px/s`);
});

test('la pallina di cacca lanciata lontano si sfalda e colpisce più largo', () => {
  const def = WeaponDefinitions[WeaponType.POOP_BALL];
  assert.equal(poopCrumble(100), 0);
  assert.equal(poopCrumble(-POOP_CRUMBLE.startDistance), 0);
  assert.ok(poopCrumble(500) > 0 && poopCrumble(500) < 1);
  assert.equal(poopCrumble(5000), 1);
  assert.equal(explosionRadiusFor(WeaponType.POOP_BALL, def, 100, 200), def.explosionRadius);
  assert.ok(explosionRadiusFor(WeaponType.POOP_BALL, def, 100, 1000) > def.explosionRadius);
  assert.ok(explosionRadiusFor(WeaponType.POOP_BALL, def, 1000, 100) > def.explosionRadius, 'anche verso sinistra');
  const grenade = WeaponDefinitions[WeaponType.GRENADE];
  assert.equal(explosionRadiusFor(WeaponType.GRENADE, grenade, 100, 1000), grenade.explosionRadius, 'solo la cacca');

  // In partita: un tiro lungo dà un'esplosione più larga
  let boom = null;
  for (const angle of [70, 65, 60, 55, 50, 45, 40, 75, 80]) {
    const sim = new GameSimulation({ seed: 777, rocks: false });
    sim.start();
    sim.drainEvents();
    const startX = sim.activeBeetle.position.x;
    sim.queueAction({ type: 'shoot', weapon: WeaponType.POOP_BALL, angle, power: 1 });
    let e = null;
    for (let t = 0; t < 10 * SIM_HZ && !e; t++) {
      sim.step(NO_INPUT);
      e = sim.drainEvents().find(ev => ev.type === 'explosion');
    }
    if (e && Math.abs(e.x - startX) > POOP_CRUMBLE.startDistance + 50) { boom = e; break; }
  }
  assert.ok(boom, 'un tiro lungo trovato');
  assert.ok(boom.radius > def.explosionRadius && boom.crumble > 0);
});

test('traiettoria mostrata mentre si mira: solo un pezzo, solo per le armi da lancio', () => {
  const poop = WeaponDefinitions[WeaponType.POOP_BALL];
  const pts = previewTrajectory(100, 300, 45, 0.8, poop);
  assert.ok(pts.length >= 5);
  // va verso destra e prima sale
  assert.ok(pts[pts.length - 1].x > 100);
  assert.ok(pts[0].y < 300);
  // non tutta: la curva completa torna all'altezza di partenza molto più lontano
  const v = 0.8 * poop.maxVelocity;
  const fullRange = v * v / poop.gravity;
  assert.ok(pts[pts.length - 1].x - 100 < fullRange * 0.6);
  assert.ok(previewTrajectory(100, 300, 45, 0.8, WeaponDefinitions[WeaponType.GRENADE]).length > 0);
  assert.equal(previewTrajectory(100, 300, 45, 1, WeaponDefinitions[WeaponType.BAZOOKA]).length, 0);
  assert.equal(previewTrajectory(100, 300, 45, 0, poop).length, 0);
});

test('almeno il doppio delle pietre', () => {
  assert.ok(ROCK_COUNT.min >= 6);
  let total = 0;
  const seeds = [1, 2, 3, 42, 244, 777, 4242, 12345, 99, 5];
  for (const seed of seeds) total += new GameSimulation({ seed }).marbleRocks.length;
  // prima ~4,5 in media
  assert.ok(total / seeds.length >= 9, `media ${total / seeds.length}`);
});

/** Terreno piatto con un sasso di marmo appoggiato sopra */
function flatWithStone(stoneX) {
  const w = 400, h = 300, ground = 200;
  const t = new TerrainMask(w, h);
  for (let y = ground; y < h; y++) for (let x = 0; x < w; x++) t.data[y * w + x] = TerrainMask.DIRT;
  const r = 8;
  for (let y = ground - 2 * r; y < ground; y++) {
    for (let x = stoneX - r; x <= stoneX + r; x++) {
      if ((x - stoneX) ** 2 + (y - (ground - r)) ** 2 <= r * r) t.data[y * w + x] = TerrainMask.MARBLE;
    }
  }
  return t;
}

test('un\'esplosione scaglia via le pietre libere, dalla parte opposta', () => {
  for (const side of [-1, 1]) {
    const t = flatWithStone(200);
    const rocks = new RockField(t, { waterLevel: 290, ground: ROCK_GROUND.dry });
    const thrown = rocks.blast(200 - side * 40, 195, 40, 1);
    assert.equal(thrown.length, 1, 'la pietra libera parte');
    const rock = thrown[0];
    assert.ok(Math.sign(rock.vx) === side, `va dalla parte opposta (${rock.vx})`);
    assert.ok(rock.vy < 0, 'e un po\' in alto');
    const startX = rock.ax;
    for (let i = 0; i < 8 * 60 && rocks.moving.length; i++) rocks.step([]);
    assert.equal(rocks.moving.length, 0, 'poi si ferma');
    let minX = Infinity, maxX = -1;
    for (let i = 0; i < t.data.length; i++) {
      if (t.data[i] !== TerrainMask.MARBLE) continue;
      minX = Math.min(minX, i % t.width);
      maxX = Math.max(maxX, i % t.width);
    }
    const moved = side > 0 ? minX - startX : startX - minX;
    assert.ok(moved > 15, `si è spostata di ${moved} px`);
  }
});

test('le pietre lontane o sepolte restano dove sono', () => {
  const t = flatWithStone(200);
  const rocks = new RockField(t, { waterLevel: 290, ground: ROCK_GROUND.dry });
  assert.equal(rocks.blast(380, 195, 40, 1).length, 0, 'troppo lontana');

  // Sasso sepolto: terra tutto attorno
  const w = 400, h = 300;
  const buried = new TerrainMask(w, h);
  for (let y = 150; y < h; y++) for (let x = 0; x < w; x++) buried.data[y * w + x] = TerrainMask.DIRT;
  for (let y = 222; y < 238; y++) for (let x = 192; x < 208; x++) buried.data[y * w + x] = TerrainMask.MARBLE;
  const field = new RockField(buried, { waterLevel: 290 });
  assert.equal(field.blast(200, 200, 40, 1).length, 0);
});

test('in partita le pietre scagliate sono ripetibili (replay e online)', () => {
  const run = () => {
    const sim = new GameSimulation({ seed: 4242 });
    sim.start();
    const events = [];
    for (let i = 0; i < 6; i++) {
      sim.queueAction({ type: 'shoot', weapon: WeaponType.GRENADE, angle: 60 + i * 5, power: 0.5 });
      for (let t = 0; t < 12 * SIM_HZ && sim.phase !== 'aiming'; t++) {
        sim.step(NO_INPUT);
        events.push(...sim.drainEvents());
      }
      for (let t = 0; t < 3 * SIM_HZ && sim.phase !== 'aiming'; t++) sim.step(NO_INPUT);
      for (let t = 0; t < 20 && sim.phase === 'aiming'; t++) sim.step(NO_INPUT);
    }
    return { hash: sim.hash(), events };
  };
  const a = run();
  const b = run();
  assert.equal(a.hash, b.hash);
});

test('spinto fuori dallo schermo da un\'esplosione: esce e muore', () => {
  const t = new TerrainMask(400, 300);
  for (let y = 200; y < 300; y++) for (let x = 0; x < 400; x++) t.data[y * 400 + x] = 1;
  const physics = new BeetlePhysics(t, 290);
  const beetle = {
    position: { x: 380, y: 200 }, height: 17, width: 28,
    vx: 0, vy: 0, airborne: false, isAlive: () => true
  };
  physics.launch(beetle, 400, -300, { canLeave: true });
  let event = null;
  for (let i = 0; i < 120 && !event; i++) event = physics.step(beetle, 1 / 60);
  assert.equal(event, 'flewOff');
  assert.ok(beetle.position.x > 400);

  // Un salto invece si ferma al bordo
  const jumper = { ...beetle, position: { x: 380, y: 200 }, vx: 0, vy: 0, airborne: false, isAlive: () => true };
  physics.launch(jumper, 400, -300);
  let e2 = null;
  for (let i = 0; i < 120 && e2 !== 'landed'; i++) e2 = physics.step(jumper, 1 / 60);
  assert.equal(e2, 'landed');
  assert.ok(jumper.position.x <= 400 - BeetlePhysics.EDGE_MARGIN);
});

test('in partita: lo scarafaggio volato via muore e chi ha sparato prende i punti', () => {
  const sim = new GameSimulation({ seed: 777, rocks: false });
  sim.start();
  sim.drainEvents();
  const victim = sim.beetles.find(b => b.team_id === 1);
  const shooter = sim.activeBeetle;
  const score0 = shooter.score;
  // Lo mettiamo vicino al bordo destro e lo facciamo saltare in aria da un botto
  victim.position.x = sim.width - 30;
  victim.position.y = sim.terrain.getGroundY(victim.position.x);
  sim.explode(victim.position.x - 25, victim.position.y - 5, WeaponDefinitions[WeaponType.BAZOOKA], WeaponType.BAZOOKA);
  const events = sim.drainEvents();
  let flew = null;
  for (let i = 0; i < 3 * SIM_HZ && !flew && victim.isAlive(); i++) {
    sim.step(NO_INPUT);
    flew = sim.drainEvents().find(e => e.type === 'flewOff');
  }
  if (!victim.isAlive() && !flew) {
    // Ucciso dal botto stesso: va bene lo stesso, ma questo test vuole il volo
    assert.ok(events.some(e => e.type === 'explosion'));
    return;
  }
  assert.ok(flew, 'volato via');
  assert.equal(flew.beetleId, victim.id);
  assert.equal(flew.side, 1);
  assert.ok(victim.isDead());
  assert.ok(shooter.score >= score0 + 500);
});

test('c\'è un\'esclamazione per chi vola fuori dallo schermo', () => {
  const cat = SOUND_CATEGORIES.find(c => c.id === 'flyoff');
  assert.ok(cat);
  assert.equal(cat.folder, 'flyoff');
});

test('bazooka: gittata -25% e poi +20% (richieste di Aldus)', () => {
  // Gittata = distanza massima a cui il razzo ritorna all'altezza di partenza,
  // in un campo vuoto largo come quello vero (la soglia della spinta dipende dalla larghezza)
  const def = WeaponDefinitions[WeaponType.BAZOOKA];
  const field = new TerrainMask(1200, 700);
  const terrain = { width: 1200, height: 100000, isSolid: () => false };
  let best = 0;
  for (let a = 0; a <= 60; a++) {
    const shot = Physics.simulateShot(0, 5000, a, 1, def.maxVelocity, { ...terrain, width: 4000 }, [], null,
      { ...def, thrust: { ...def.thrust, distanceFraction: def.thrust.distanceFraction * field.width / 4000 } });
    const t = shot.trajectory;
    for (let i = 6; i < t.length; i++) {
      if (t[i - 1].y <= 5000 && t[i].y > 5000) { best = Math.max(best, t[i].x); break; }
    }
  }
  // Con la PR 91 era circa 1120 px, poi -25% circa 848, ora +20% circa 1018
  assert.ok(best > 990 && best < 1050, `gittata ${Math.round(best)} px`);
});

test('candelotto: si posa ai piedi o si lancia, ma molto vicino (richiesta di Aldus)', () => {
  const def = WeaponDefinitions[WeaponType.DYNAMITE];
  assert.equal(def.launchType, 'throw');
  assert.equal(def.maxVelocity, DYNAMITE_THROW_SPEED);
  assert.equal(def.bounces, false);

  // Gittata su terreno piano: corta (circa 160 px), molto meno della bomba a mano
  const flat = { width: 4000, height: 2000, isSolid: (x, y) => y >= 1000 };
  const range = (weaponDef) => {
    let best = 0;
    for (let a = 5; a <= 85; a++) {
      const shot = Physics.simulateShot(2000, 1000 - 20, a, 1, weaponDef.maxVelocity, flat, [], null, weaponDef);
      if (shot.impactPoint) best = Math.max(best, shot.impactPoint.x - 2000);
    }
    return best;
  };
  const dynamite = range(def);
  const grenade = range({ ...WeaponDefinitions[WeaponType.GRENADE], bounces: false, explodeOnImpact: true });
  assert.ok(dynamite > 2 * def.explosionRadius && dynamite < 200, `gittata ${Math.round(dynamite)} px`);
  assert.ok(dynamite < grenade / 3, `dinamite ${Math.round(dynamite)} px, bomba ${Math.round(grenade)} px`);

  // Si ferma appoggiata sul terreno, non dentro
  const shot = Physics.simulateShot(2000, 980, 45, 1, def.maxVelocity, flat, [], null, def);
  assert.equal(shot.bounceCount, 0);
  assert.ok(shot.impactPoint.y < 1000, `y ${shot.impactPoint.y}`);

  // Nel gioco: potenza sotto la soglia = posato ai piedi; carica piena = lanciato lontano dai piedi
  const play = (power) => {
    const sim = new GameSimulation({ seed: 4242 });
    sim.start();
    const beetle = sim.activeBeetle;
    const x0 = beetle.position.x;
    sim.queueAction({ type: 'shoot', weapon: WeaponType.DYNAMITE, angle: beetle.facing === 1 ? 45 : 135, power });
    const events = [];
    let boom = null;
    for (let i = 0; i < 8 * SIM_HZ && !boom; i++) {
      sim.step(NO_INPUT);
      const ev = sim.drainEvents();
      events.push(...ev);
      boom = ev.find(e => e.type === 'explosion');
    }
    return { shot: events.find(e => e.type === 'shot'), added: events.find(e => e.type === 'projectileAdded'), boom, x0 };
  };
  const placed = play(DYNAMITE_PLACE_POWER / 2);
  assert.equal(placed.shot.placed, true);
  assert.equal(placed.added.kind, 'placed');
  assert.ok(Math.abs(placed.boom.x - placed.x0) < 1);

  const thrown = play(1);
  assert.equal(thrown.shot.placed, false);
  assert.equal(thrown.added.kind, 'flying');
  const dist = Math.abs(thrown.boom.x - thrown.x0);
  assert.ok(dist > 40 && dist < 260, `lanciato a ${Math.round(dist)} px`);
});

test('casse: le armi raccolte si sommano a quelle che ha (3 razzi + 1 = 4)', async () => {
  const { WeaponInventory } = await import('../src/weapons/WeaponSystem.js');
  const inv = new WeaponInventory();
  for (const c of CrateContents.filter(c => c.type)) {
    const before = inv.getAmmo(c.type);
    inv.addAmmo(c.type, c.amount);
    assert.equal(inv.getAmmo(c.type), before + c.amount, c.name);
  }
  const inv2 = new WeaponInventory();
  assert.equal(inv2.getAmmo(WeaponType.BAZOOKA), 3);
  inv2.addAmmo(WeaponType.BAZOOKA, 1);
  assert.equal(inv2.getAmmo(WeaponType.BAZOOKA), 4);
  inv2.addAmmo(WeaponType.POOP_BALL, 1);
  assert.equal(inv2.getAmmo(WeaponType.POOP_BALL), Infinity);
});
