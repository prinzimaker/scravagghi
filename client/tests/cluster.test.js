// Bomba a grappolo: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, SIM_HZ } from '../src/sim/GameSimulation.js';
import { WeaponType, WeaponDefinitions } from '../src/weapons/WeaponSystem.js';
import { findBestShot, predictImpacts } from '../src/sim/ComputerPlayer.js';
import { findClusterBurst, spawnBomblets, BURST_HEIGHT } from '../src/sim/Cluster.js';
import { Physics } from '../src/physics/Physics.js';

console.log = () => {};
const CLUSTER = WeaponDefinitions[WeaponType.CLUSTER_BOMB];

/** Lancia una bomba a grappolo e fa girare la partita fino al turno dopo */
function throwCluster(seed, angle, power) {
  const sim = new GameSimulation({ seed });
  sim.start();
  sim.drainEvents();
  const shooter = sim.activeBeetle;
  const before = new Map(sim.beetles.map(b => [b.id, b.health]));
  sim.queueAction({ type: 'shoot', weapon: WeaponType.CLUSTER_BOMB, angle, power });
  const events = [];
  for (let t = 0; t < 15 * SIM_HZ && !events.some(e => e.type === 'turnStarted'); t++) {
    sim.step(NO_INPUT);
    events.push(...sim.drainEvents());
  }
  return { sim, events, shooter, before };
}

test('si apre in aria e lascia cadere 10 bombette', () => {
  const { events, shooter } = throwCluster(777, 60, 0.7);
  const burst = events.find(e => e.type === 'clusterBurst');
  assert.ok(burst, 'la bomba si è aperta');
  const bomblets = events.filter(e => e.type === 'projectileAdded' && e.kind === 'bomblet');
  assert.equal(bomblets.length, CLUSTER.cluster.count);
  // Esplosioni + bombette in acqua o fuori schermo = 10, poi il turno passa
  const exploded = events.filter(e => e.type === 'explosion' && e.bomblet).length;
  const removed = events.filter(e => e.type === 'projectileRemoved' && bomblets.some(b => b.id === e.id)).length;
  assert.equal(removed, 10);
  assert.ok(exploded > 0 && exploded <= 10);
  assert.ok(events.some(e => e.type === 'clusterFinished'));
  assert.ok(events.some(e => e.type === 'turnStarted'));
  assert.equal(shooter.weaponInventory.getAmmo(WeaponType.CLUSTER_BOMB), CLUSTER.startingAmmo - 1);
});

test('ogni bombetta che prende uno scarafaggio toglie il 15% della vita', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  const target = sim.beetles[2];
  const { x, y } = target.position;
  const hits = sim.explode(x + 10, y - 5, CLUSTER, WeaponType.CLUSTER_BOMB, { salt: 1, bomblet: true });
  const hit = hits.find(h => h.beetleId === target.id);
  assert.equal(hit.damage, Math.ceil(target.maxHealth * 0.15));
  assert.equal(target.health, target.maxHealth - 15);
  // Anche al bordo del raggio: niente calo con la distanza
  assert.equal(Physics.damagePercentAt(CLUSTER.explosionRadius - 1, CLUSTER.explosionRadius, CLUSTER), 15);
});

test('bomba a grappolo deterministica: stessa partita, stessi crateri e danni', () => {
  for (const seed of [777, 4242, 1]) {
    const a = throwCluster(seed, 55, 0.8);
    const b = throwCluster(seed, 55, 0.8);
    assert.equal(a.sim.hash(), b.sim.hash(), `seed ${seed}`);
    assert.deepEqual(
      a.events.filter(e => e.type === 'explosion').map(e => [e.x, e.y, e.hits]),
      b.events.filter(e => e.type === 'explosion').map(e => [e.x, e.y, e.hits])
    );
  }
});

test('si apre mentre scende, vicino al terreno', () => {
  const sim = new GameSimulation({ seed: 4242 });
  const beetle = sim.beetles[0];
  const result = Physics.simulateShot(beetle.position.x, beetle.position.y - beetle.height, 70, 0.8,
    CLUSTER.maxVelocity, sim.terrain, [], null, CLUSTER);
  const burst = findClusterBurst(result, CLUSTER.cluster.burstMinTicks, sim.terrain);
  assert.ok(burst && !burst.onImpact);
  assert.ok(burst.vy > 0, 'sta scendendo');
  const ground = sim.terrain.getGroundY(Math.floor(burst.x));
  assert.ok(ground - burst.y <= BURST_HEIGHT + 3 && ground > burst.y);
  // Le bombette partono a ventaglio
  const bomblets = spawnBomblets(burst, 123, 10);
  assert.equal(bomblets.length, 10);
  assert.ok(bomblets[0].vx < bomblets[9].vx);
});

test('il computer sa usare la bomba a grappolo e la sua previsione è giusta', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  sim.drainEvents();
  const best = findBestShot(sim, sim.teamId, [WeaponType.CLUSTER_BOMB]);
  assert.equal(best.weapon, WeaponType.CLUSTER_BOMB);
  assert.ok(best.score > 15, `colpo utile (${best.score})`);

  // La prima bombetta che esplode cade dove il computer aveva previsto
  const predicted = predictImpacts(sim, sim.activeBeetle, best.weapon, best.angle, best.power);
  sim.queueAction({ type: 'shoot', weapon: best.weapon, angle: best.angle, power: best.power });
  const explosions = [];
  let finished = null;
  for (let t = 0; t < 10 * SIM_HZ && !finished; t++) {
    sim.step(NO_INPUT);
    const events = sim.drainEvents();
    explosions.push(...events.filter(e => e.type === 'explosion'));
    finished = events.find(e => e.type === 'clusterFinished');
  }
  const first = explosions[0];
  assert.ok(first);
  assert.ok(predicted.some(p => Math.abs(p.x - first.x) < 0.01 && Math.abs(p.y - first.y) < 0.01));
  assert.ok(explosions.some(e => e.hits.length > 0), 'ha preso qualcuno');
});
