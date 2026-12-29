import { GameSimulation, NO_INPUT } from './GameSimulation.js';
import { normalizeSeries } from './Series.js';

/**
 * Registrazione e riproduzione di una partita.
 *
 * Una partita è definita interamente da: seed, dimensioni del campo e,
 * per ogni passo, input di movimento e azioni. Il registro salva solo i passi
 * in cui qualcosa cambia, più alcune impronte di controllo dello stato:
 * rigiocandolo, la simulazione deve passare per le stesse impronte.
 *
 * Formato (JSON):
 * {
 *   format: 'scravagghi-replay', version: 3,
 *   seed, width, height, level (livello della serie: dal 3 ci sono le formiche, dal 10 gli ufo),
 *   meteo, scenario (facoltativi: solo se forzati con ?meteo / ?scenario nelle prove locali),
 *   frames: [[tick, inputBits | null, actions | null], ...],
 *   checkpoints: { "<tick>": "<hash>" },
 *   endTick, finalHash,
 *   series: { level, lives, totals, playerTotals, ammo, history }   (facoltativo, vedi Series.js;
 *            ammo serve per rigiocare: sono i colpi con cui comincia il livello)
 * }
 * inputBits: 1 = sinistra, 2 = destra, 4 = timer in pausa.
 */
export const REPLAY_FORMAT = 'scravagghi-replay';
// 2: bomba a grappolo, bomba a mano che si accende prima del lancio (le partite
// registrate con la versione 1 non si rigiocherebbero identiche)
// 3: tempo scaduto toglie il 5% della vita (prima il 25%)
// 4: quando piove la bomba a mano rimbalza più morbida (terreno bagnato)
// 5: rocce di marmo nel terreno, frane e massi che schiacciano gli scarafaggi
// 8: formiche dai livelli avanzati (il registro salva il livello: campo level)
// 9: le formiche entrano dopo un ritardo (120 s al livello 3, 5 s in meno per livello)
// 10: ufo dal livello 10
// 11: le formiche mordono solo lo scarafaggio di turno
// 12: le formiche camminano lungo il contorno del terreno (pareti, a testa in giù)
// 13: formiche: morso 1%, una sola entrata (quante dipende dal livello), 250 punti a formica uccisa
// 14: neve (una parte delle partite serene): la bomba a mano scivola sul terreno
// 15: ufo: un solo candelotto con miccia di 5 s, il gioco continua; se uccide chi gioca tocca al compagno
// 16: neve: la bomba scivola solo dove c'è ancora la neve; nei crateri la terra è bagnata
// 17: scenario isole col mare in tempesta (dal seed); chi annega dopo un botto dà 500 punti a chi ha sparato
// 18: bazooka: oltre metà campo la spinta del razzo cala e cade ad arco
// 19: bazooka: gittata -25% (la spinta cala a 3/8 del campo, caduta più ripida)
// 20: bazooka: dopo la spinta parabola con gravità normale (niente frenata), razzo più lento (626 px/s)
// 21: bazooka: gittata +20% (la spinta dura fino a 0,37 del campo)
// 22: dinamite: si può lanciare vicino (potenza >= 0,1), sotto si posa ai piedi come prima
// 23: le formiche non mordono tra un turno e l'altro (solo durante il turno)
// 24: le formiche non mordono più lo scarafaggio di turno dopo che ha sparato
// 25: ufo: chi è preso di mira (anche se non è il suo turno) può scappare dal candelotto
// 26: le armi raccolte dalle casse si sommano sempre (prima il tetto maxAmmo le bloccava)
// 27: palloncino con dinamite (arma nuova, anche nelle casse; azione shootBalloon)
// 28: in alcune casse c'è una vita
// 29: palloncino più veloce, vola al massimo 5 s dal lancio e poi scoppia da solo; appesa c'è una piccola bomba che esplode appena tocca
// 30: la bomba del palloncino fa lo stesso danno della bomba a mano
// 31: forza mentale (arma nuova, anche nelle casse; azione mindRelease)
// 32: le armi non si ricaricano tra i livelli; razzi dal livello 3, palloncini dal 5, forza mentale dal 7
export const REPLAY_VERSION = 32;
const CHECKPOINT_EVERY = 300; // passi (5 s di gioco)

export function encodeInput(input) {
  return (input.left ? 1 : 0) | (input.right ? 2 : 0) | (input.pauseTimer ? 4 : 0);
}

export function decodeInput(bits) {
  return { left: !!(bits & 1), right: !!(bits & 2), pauseTimer: !!(bits & 4) };
}

/**
 * Registra una partita mentre si gioca
 */
export class ReplayRecorder {
  /**
   * @param {GameSimulation} sim - appena creata (prima di start())
   */
  constructor(sim) {
    this.sim = sim;
    this.seed = sim.seed;
    this.meteo = sim.meteo;
    this.scenario = sim.scenarioOverride;
    this.level = sim.level;
    this.width = sim.width;
    this.height = sim.height;
    this.frames = [];
    this.checkpoints = {};
    this.lastBits = 0;
    this.series = null; // serie di livelli (Series.js): la imposta la scena
  }

  /**
   * Da chiamare dopo ogni sim.step(input), con le azioni che step ha applicato
   */
  record(tick, input, actions) {
    const bits = encodeInput(input);
    const inputChanged = bits !== this.lastBits;
    const hasActions = actions && actions.length > 0;
    if (inputChanged || hasActions) {
      this.frames.push([
        tick,
        inputChanged ? bits : null,
        hasActions ? actions.map(a => ({ ...a })) : null
      ]);
      this.lastBits = bits;
    }
    if (tick % CHECKPOINT_EVERY === 0) {
      this.checkpoints[tick] = this.sim.hash();
    }
  }

  /**
   * Il registro completo, pronto per JSON
   */
  toJSON() {
    return {
      format: REPLAY_FORMAT,
      version: REPLAY_VERSION,
      seed: this.seed,
      level: this.level,
      ...(this.meteo ? { meteo: this.meteo } : {}),
      ...(this.scenario ? { scenario: this.scenario } : {}),
      // Livello della serie e punti delle squadre prima di questo livello, e i colpi con cui si comincia
      ...(this.series ? { series: this.series } : {}),
      width: this.width,
      height: this.height,
      frames: this.frames,
      checkpoints: { ...this.checkpoints },
      endTick: this.sim.tick,
      finalHash: this.sim.hash()
    };
  }
}

/**
 * Controlla che un oggetto sia un registro leggibile
 */
export function validateReplay(replay) {
  if (!replay || replay.format !== REPLAY_FORMAT) return 'Non è un registro di Scravagghi';
  if (replay.version !== REPLAY_VERSION) return `Versione del registro non supportata: ${replay.version}`;
  if (!Number.isFinite(replay.seed) || !Array.isArray(replay.frames)) return 'Registro incompleto';
  return null;
}

/**
 * Fornisce input e azioni di un registro, passo per passo
 */
export class ReplayPlayer {
  constructor(replay) {
    const error = validateReplay(replay);
    if (error) throw new Error(error);
    this.replay = replay;
    this.frameIndex = 0;
    this.input = { ...NO_INPUT };
    this.mismatches = [];
  }

  /**
   * Nuova simulazione con lo stesso seed e lo stesso campo
   */
  createSimulation() {
    const { seed, width, height, meteo, scenario } = this.replay;
    const level = Number.isInteger(this.replay.level) ? this.replay.level
      : (this.replay.series && this.replay.series.level) || 1;
    const { ammo } = normalizeSeries(this.replay.series);
    return new GameSimulation({ seed, width, height, meteo, level, scenario, ammo });
  }

  /**
   * Input del passo `tick`; accoda nella simulazione le azioni di quel passo
   */
  inputFor(tick, sim) {
    const frames = this.replay.frames;
    while (this.frameIndex < frames.length && frames[this.frameIndex][0] === tick) {
      const [, bits, actions] = frames[this.frameIndex];
      if (bits !== null) this.input = decodeInput(bits);
      if (actions) actions.forEach(action => sim.queueAction({ ...action }));
      this.frameIndex++;
    }
    return this.input;
  }

  /**
   * Da chiamare dopo ogni passo: confronta l'impronta con quella registrata
   */
  check(tick, sim) {
    const expected = this.replay.checkpoints[tick];
    if (expected !== undefined) {
      const actual = sim.hash();
      if (actual !== expected) this.mismatches.push({ tick, expected, actual });
    }
    if (tick === this.replay.endTick && this.replay.finalHash) {
      const actual = sim.hash();
      if (actual !== this.replay.finalHash) {
        this.mismatches.push({ tick, expected: this.replay.finalHash, actual, final: true });
      }
    }
  }

  isFinished(tick) {
    return tick >= this.replay.endTick;
  }
}

/**
 * Rigioca un registro dall'inizio alla fine, senza grafica.
 * @returns {{ sim: GameSimulation, ok: boolean, mismatches: Array }}
 */
export function runReplay(replay) {
  const player = new ReplayPlayer(replay);
  const sim = player.createSimulation();
  sim.start();
  sim.drainEvents();
  while (!player.isFinished(sim.tick)) {
    const tick = sim.tick + 1;
    sim.step(player.inputFor(tick, sim));
    sim.drainEvents();
    player.check(tick, sim);
  }
  return { sim, ok: player.mismatches.length === 0, mismatches: player.mismatches };
}
