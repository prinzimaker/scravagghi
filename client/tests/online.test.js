// Partita online in lockstep tra due "browser" finti: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { LockstepSession } from '../src/net/LockstepSession.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

const WEAPONS = [WeaponType.POOP_BALL, WeaponType.PISTOL, WeaponType.GRENADE, WeaponType.DYNAMITE, WeaponType.BAZOOKA];

/**
 * Un giocatore finto: nei suoi turni cammina, a volte salta, poi spara.
 * Tasti e azioni passano dalla sessione, come nel gioco vero.
 */
function makeBot(seed) {
  const rng = new DeterministicRandom(seed);
  let plan = null;
  return (sim, session) => {
    const input = { ...NO_INPUT };
    if (!session.isLocalTurn(sim)) {
      // Tasti premuti fuori turno: non devono contare
      input.left = rng.nextInt(0, 2) === 0;
      if (rng.nextInt(0, 50) === 0) session.queueLocalAction({ type: 'jump' });
      return input;
    }
    if (sim.phase === 'aiming' && !plan) {
      plan = {
        walk: rng.nextInt(0, 50), dir: rng.nextBool() ? 'left' : 'right', jump: rng.nextInt(0, 3) === 0,
        weapon: WEAPONS[rng.nextInt(0, WEAPONS.length)], angle: rng.nextFloat(10, 170), power: rng.nextFloat(0.3, 1)
      };
    }
    if (plan && sim.phase === 'aiming') {
      if (plan.walk > 0) {
        input[plan.dir] = true;
        plan.walk--;
      } else if (plan.jump) {
        session.queueLocalAction({ type: 'jump' });
        plan.jump = false;
      } else if (!sim.isJumping) {
        session.queueLocalAction({ type: 'selectWeapon', weapon: plan.weapon });
        session.queueLocalAction({ type: 'shoot', weapon: plan.weapon, angle: plan.angle, power: plan.power });
        plan = null;
      }
    } else if (sim.phase === 'escaping') {
      input.right = true;
    } else {
      plan = null;
    }
    return input;
  };
}

/**
 * Due browser con rete lenta e irregolare: ogni messaggio arriva dopo
 * 0-delayMax "fotogrammi", ma sempre in ordine (come WebSocket)
 */
function playOnline(seed, { delayMax = 8, maxFrames = 60000 } = {}) {
  const net = new DeterministicRandom(seed + 99);
  const queues = [[], []]; // messaggi in viaggio verso il giocatore i
  let frame = 0;
  const lastArrival = [0, 0];
  const sendTo = (to) => (msg) => {
    const arrival = Math.max(lastArrival[to], frame + net.nextInt(0, delayMax + 1));
    lastArrival[to] = arrival;
    queues[to].push({ arrival, msg: JSON.parse(JSON.stringify(msg)) });
  };
  const players = [0, 1].map(team => ({
    sim: new GameSimulation({ seed }),
    session: new LockstepSession({ send: sendTo(1 - team), localTeam: team }),
    bot: makeBot(seed * 7 + team),
    waited: 0
  }));
  players.forEach(p => { p.sim.start(); p.sim.drainEvents(); });

  for (frame = 0; frame < maxFrames; frame++) {
    players.forEach((p, i) => {
      while (queues[i].length && queues[i][0].arrival <= frame) p.session.receive(queues[i].shift().msg);
      // Un passo per fotogramma, di più se si è rimasti indietro
      let steps = 1 + Math.max(0, p.session.backlog(p.sim) - 6);
      while (steps-- > 0 && p.sim.phase !== 'gameOver') {
        if (!p.session.canStep(p.sim)) { p.waited++; break; }
        const local = p.bot(p.sim, p.session);
        p.sim.step(p.session.inputFor(p.sim, local));
        p.sim.drainEvents();
        p.session.afterStep(p.sim);
      }
      p.session.flush();
    });
    if (players.every(p => p.sim.phase === 'gameOver')) break;
  }
  return players;
}

test('due browser con rete lenta giocano la stessa identica partita', () => {
  for (const seed of [11, 4242]) {
    const [a, b] = playOnline(seed);
    assert.equal(a.sim.phase, 'gameOver', `seed ${seed}: la partita deve finire`);
    assert.equal(b.sim.phase, 'gameOver');
    assert.equal(a.sim.hash(), b.sim.hash(), `seed ${seed}: stato finale diverso`);
    assert.equal(a.sim.winnerTeam, b.sim.winnerTeam);
    assert.equal(a.session.desync, null);
    assert.equal(b.session.desync, null);
    // Tutti e due hanno dovuto aspettare l'altro nei turni avversari
    assert.ok(a.waited > 0 && b.waited > 0);
  }
});

test('i controlli delle impronte si accorgono di una partita diversa', () => {
  const sent = [];
  const sim = new GameSimulation({ seed: 5 });
  sim.start();
  const session = new LockstepSession({ send: m => sent.push(m), localTeam: 0 });
  while (sim.tick < 300) {
    sim.step(session.inputFor(sim, NO_INPUT));
    session.afterStep(sim);
  }
  const mine = sent.find(m => m.t === 'hash');
  assert.ok(mine);
  session.receive({ t: 'hash', tick: mine.tick, h: 'deadbeef' });
  assert.deepEqual(session.desync, { tick: 300, mine: mine.h, theirs: 'deadbeef' });
});

test('chi guarda non avanza senza i passi dell\'avversario', () => {
  const sim = new GameSimulation({ seed: 5 });
  sim.start();
  const session = new LockstepSession({ send: () => {}, localTeam: 1 });
  assert.equal(session.isLocalTurn(sim), false);
  assert.equal(session.canStep(sim), false);
  session.receive({ t: 'in', upTo: 2, f: [[1, 2, null]] });
  assert.equal(session.canStep(sim), true);
  // I tasti locali non contano: vale l'input ricevuto
  const local = { left: true, right: false, pauseTimer: false };
  assert.deepEqual(session.inputFor(sim, local), { left: false, right: true, pauseTimer: false });
  sim.step({ left: false, right: true, pauseTimer: false });
  assert.equal(session.canStep(sim), true);
  assert.deepEqual(session.inputFor(sim, local), { left: false, right: true, pauseTimer: false });
  sim.step({ left: false, right: true, pauseTimer: false });
  assert.equal(session.canStep(sim), false);
});
