// Avversario controllato dal computer: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSimulation, NO_INPUT, TURN_TIME_MS, SIM_HZ } from '../src/sim/GameSimulation.js';
import { ReplayRecorder, runReplay } from '../src/sim/Replay.js';
import { ComputerPlayer, Difficulty, DIFFICULTY_SETTINGS, findBestShot } from '../src/sim/ComputerPlayer.js';

console.log = () => {};

/**
 * Partita computer contro computer, registrata come una partita normale
 */
function playComputerGame(seed, difficulty, maxTicks) {
  const sim = new GameSimulation({ seed });
  const recorder = new ReplayRecorder(sim);
  const players = [0, 1].map(teamId => new ComputerPlayer({ teamId, difficulty }));
  sim.start();
  const events = [...sim.drainEvents()];
  while (sim.phase !== 'gameOver' && sim.tick < maxTicks) {
    const input = players[sim.teamId].nextInput(sim);
    const actions = sim.step(input);
    recorder.record(sim.tick, input, actions);
    events.push(...sim.drainEvents());
  }
  return { sim, events, replay: recorder.toJSON() };
}

test('computer contro computer: stessa partita due volte', () => {
  const a = playComputerGame(777, Difficulty.MEDIUM, 6000);
  const b = playComputerGame(777, Difficulty.MEDIUM, 6000);
  assert.equal(a.sim.hash(), b.sim.hash());
  assert.deepEqual(a.replay.frames, b.replay.frames);
});

test('la partita contro il computer si rivede dal registro, senza IA', () => {
  for (const difficulty of Object.values(Difficulty)) {
    const { sim, replay } = playComputerGame(4242, difficulty, 5000);
    const result = runReplay(JSON.parse(JSON.stringify(replay)));
    assert.ok(result.ok, `${difficulty}: ${JSON.stringify(result.mismatches)}`);
    assert.equal(result.sim.hash(), sim.hash(), difficulty);
  }
});

test('il computer spara prima che scada il tempo e usa solo le sue armi', () => {
  for (const difficulty of Object.values(Difficulty)) {
    const { events } = playComputerGame(1, difficulty, 8000);
    const shots = events.filter(e => e.type === 'shot');
    assert.ok(shots.length >= 4, `${difficulty}: ha sparato`);
    assert.equal(events.filter(e => e.type === 'timeout').length, 0, `${difficulty}: nessun tempo scaduto`);
    const allowed = DIFFICULTY_SETTINGS[difficulty].weapons;
    shots.forEach(s => assert.ok(allowed.includes(s.weaponType), `${difficulty}: ${s.weaponType}`));
    shots.forEach(s => assert.ok(s.angle >= 5 && s.angle <= 175, 'angolo come il mirino umano'));
  }
});

test('a difficile il computer colpisce gli avversari', () => {
  let enemyDamage = 0;
  for (const seed of [777, 4242, 12345]) {
    const { events, sim } = playComputerGame(seed, Difficulty.HARD, 3000);
    let shooterTeam = null;
    for (const e of events) {
      if (e.type === 'shot') shooterTeam = sim.getBeetle(e.beetleId).team_id;
      if (e.type !== 'explosion') continue;
      for (const hit of e.hits) {
        if (sim.getBeetle(hit.beetleId).team_id !== shooterTeam) enemyDamage += hit.damage;
      }
    }
  }
  assert.ok(enemyDamage > 100, `danni inflitti: ${enemyDamage}`);
});

test('il computer non gioca nel turno dell\'altra squadra', () => {
  const sim = new GameSimulation({ seed: 777 });
  sim.start();
  assert.equal(sim.teamId, 0);
  const computer = new ComputerPlayer({ teamId: 1, difficulty: Difficulty.HARD });
  assert.equal(computer.controls(sim), false);
  for (let i = 0; i < 120; i++) {
    assert.deepEqual(computer.nextInput(sim), NO_INPUT);
    assert.equal(sim.actionQueue.length, 0);
    sim.step(NO_INPUT);
  }
});

test('il colpo scelto non danneggia la propria squadra', () => {
  for (const seed of [777, 4242, 1, 99]) {
    const sim = new GameSimulation({ seed });
    sim.start();
    const best = findBestShot(sim, sim.teamId, DIFFICULTY_SETTINGS[Difficulty.HARD].weapons);
    assert.ok(best.score >= 0, `seed ${seed}: punteggio ${best.score}`);
  }
});

test('pensa meno del tempo di un turno', () => {
  for (const settings of Object.values(DIFFICULTY_SETTINGS)) {
    // al massimo 3 tratti di cammino da 50 passi, poi la mira
    assert.ok(settings.thinkTicks + 3 * 50 < TURN_TIME_MS / 1000 * SIM_HZ);
  }
});
