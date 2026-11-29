// Registrazione e riproduzione delle partite: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT } from '../src/sim/GameSimulation.js';
import { ReplayRecorder, runReplay, validateReplay, encodeInput, decodeInput } from '../src/sim/Replay.js';
import { DeterministicRandom } from '../src/utils/DeterministicRandom.js';
import { WeaponType } from '../src/weapons/WeaponSystem.js';

console.log = () => {};

const WEAPONS = [WeaponType.POOP_BALL, WeaponType.PISTOL, WeaponType.GRENADE, WeaponType.DYNAMITE, WeaponType.BAZOOKA];

/**
 * Una partita "giocata" da un giocatore finto: cammina, a volte salta,
 * sceglie un'arma e spara con angolo e potenza casuali (ma ripetibili)
 */
function playRecordedGame(seed, maxTicks = 40000) {
  const sim = new GameSimulation({ seed });
  const recorder = new ReplayRecorder(sim);
  const bot = new DeterministicRandom(seed * 31 + 7);
  sim.start();

  let input = { ...NO_INPUT };
  let plan = null;
  while (sim.phase !== 'gameOver' && sim.tick < maxTicks) {
    if (sim.phase === 'aiming' && !plan) {
      plan = {
        walkTicks: bot.nextInt(0, 60),
        dir: bot.nextInt(0, 2) === 0 ? 'left' : 'right',
        jump: bot.nextInt(0, 4) === 0,
        weapon: WEAPONS[bot.nextInt(0, WEAPONS.length)],
        angle: bot.nextInt(10, 170),
        power: bot.nextInt(30, 100) / 100,
        wait: bot.nextInt(0, 30)
      };
    }
    input = { ...NO_INPUT };
    if (plan && sim.phase === 'aiming') {
      if (plan.walkTicks > 0) {
        input[plan.dir] = true;
        plan.walkTicks--;
      } else if (plan.jump) {
        sim.queueAction({ type: 'jump' });
        plan.jump = false;
      } else if (plan.wait > 0) {
        plan.wait--;
      } else if (!sim.isJumping) {
        sim.queueAction({ type: 'selectWeapon', weapon: plan.weapon });
        sim.queueAction({ type: 'shoot', weapon: plan.weapon, angle: plan.angle, power: plan.power });
        plan = null;
      }
    } else if (sim.phase === 'escaping') {
      input.left = true; // scappa
    } else {
      plan = null;
    }
    const actions = sim.step(input);
    recorder.record(sim.tick, input, actions);
    sim.drainEvents();
  }
  // qualche passo dopo la fine, come quando si guarda la classifica
  for (let i = 0; i < 30; i++) {
    const actions = sim.step(NO_INPUT);
    recorder.record(sim.tick, NO_INPUT, actions);
  }
  return { sim, replay: recorder.toJSON() };
}

test('codifica degli input', () => {
  for (let bits = 0; bits < 8; bits++) {
    assert.equal(encodeInput(decodeInput(bits)), bits);
  }
});

test('una partita intera si rigioca identica dal registro (anche dopo JSON)', () => {
  for (const seed of [777, 4242, 99]) {
    const { sim, replay } = playRecordedGame(seed);
    assert.equal(sim.phase, 'gameOver', `seed ${seed}: la partita finta deve finire`);

    const json = JSON.parse(JSON.stringify(replay));
    assert.equal(validateReplay(json), null);
    const result = runReplay(json);
    assert.ok(result.ok, JSON.stringify(result.mismatches.slice(0, 3)));
    assert.equal(result.sim.hash(), sim.hash());
    assert.equal(result.sim.winnerTeam, sim.winnerTeam);
    assert.ok(Object.keys(replay.checkpoints).length > 5);
  }
});

test('un registro alterato viene riconosciuto', () => {
  const { replay } = playRecordedGame(777);
  const tampered = JSON.parse(JSON.stringify(replay));
  // Tutti i colpi con un angolo diverso (uno solo potrebbe finire comunque fuori schermo)
  for (const frame of tampered.frames) {
    (frame[2] || []).forEach(a => { if (a.type === 'shoot') a.angle += 15; });
  }
  const result = runReplay(tampered);
  assert.ok(!result.ok);
  assert.ok(result.mismatches.length > 0);
});

test('registri non validi', () => {
  assert.ok(validateReplay(null));
  assert.ok(validateReplay({ format: 'altro' }));
  assert.ok(validateReplay({ format: 'scravagghi-replay', version: 99, seed: 1, frames: [] }));
});

test('il registro è compatto', () => {
  const { replay } = playRecordedGame(4242);
  const size = JSON.stringify(replay).length;
  // solo i passi in cui cambia qualcosa: pochi KB per una partita intera
  assert.ok(size < 50000, `${size} byte`);
});
