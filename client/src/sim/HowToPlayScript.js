import { NO_INPUT, TURN_TIME_MS, TIMEOUT_PENALTY } from './GameSimulation.js';
import { findBestShot } from './ComputerPlayer.js';
import { WeaponDefinitions, WeaponType } from '../weapons/WeaponSystem.js';

/**
 * Animazione "Come si gioca": una partita dimostrativa che si gioca da sola,
 * con una didascalia per ogni cosa che mostra (squadre, tempo, camminare,
 * saltare, mirare, lanciare, scegliere l'arma, le armi, le casse).
 *
 * Il regista non tocca lo stato della partita: come il computer
 * (ComputerPlayer), a ogni passo restituisce un input di movimento e accoda
 * azioni nella simulazione. In più descrive in `ui` cosa mostrare:
 * didascalia, tasti "premuti", mirino e barra delle armi.
 *
 * Niente Phaser: si prova anche con `npm test` (tests/howtoplay.test.js).
 * La grafica è in scenes/HowToPlayScene.js.
 */

/** Campo della dimostrazione: scelto perché ogni colpo vada a segno e si raccolga una cassa */
export const HOW_TO_PLAY_SEED = 11; // era 244: col bazooka a gittata -25% il razzo non arrivava più

/** Le didascalie, nell'ordine in cui compaiono */
export const CHAPTERS = [
  {
    id: 'squadre',
    title: 'Due squadre di scarabei stercorari',
    text: 'Team Verde contro Team Rosso: si gioca un turno a testa. Vince la squadra che resta in vita.'
  },
  {
    id: 'tempo',
    // Valori presi dalle regole (GameSimulation), così il testo resta giusto se cambiano
    title: `${TURN_TIME_MS / 1000} secondi per turno`,
    text: `Il tempo scorre in alto a sinistra. Se finisce, lo scarabeo perde il ${Math.round(TIMEOUT_PENALTY * 100)}% della vita.`
  },
  {
    id: 'cammina',
    title: 'Camminare',
    keys: ['←', '→'],
    text: 'Le frecce spostano lo scarabeo a sinistra e a destra. Ogni passo costa 1 punto.'
  },
  {
    id: 'salta',
    title: 'Saltare',
    keys: ['C'],
    text: 'C fa saltare lo scarabeo in avanti, per superare buche e gradini. Ogni salto costa 5 punti.'
  },
  {
    id: 'mira',
    title: 'Mirare',
    keys: ['↑', '↓'],
    text: 'Le frecce su e giù alzano e abbassano la freccia di mira.'
  },
  {
    id: 'lancia',
    title: 'Caricare e lanciare',
    keys: ['SPAZIO'],
    text: 'Tieni premuto SPAZIO: la barra della potenza si riempie. Rilascia per lanciare la pallina di cacca.'
  },
  {
    id: 'armi',
    title: "Scegliere l'arma",
    keys: ['INVIO', '←', '→'],
    text: 'INVIO apre le armi, le frecce le scorrono, INVIO conferma. Sotto ogni arma ci sono le munizioni.'
  },
  {
    id: 'bomba',
    title: 'Bomba a mano',
    keys: ['SPAZIO', '←', '→'],
    text: 'Rimbalza ed esplode dopo 5 secondi: intanto lo scarabeo può scappare. Se piove, la terra bagnata la fa rimbalzare meno.'
  },
  {
    id: 'dinamite',
    title: 'Candelotto di dinamite',
    keys: ['SPAZIO', '←', '→'],
    text: 'SPAZIO appena toccato lo posa ai piedi; caricando lo lanci, ma poco lontano. Esplode dopo 5 secondi e scopre le casse nascoste.'
  },
  {
    id: 'bazooka',
    title: 'Bazooka',
    keys: ['SPAZIO'],
    text: 'Il bazooka ha il grilletto: il razzo parte subito, sempre a piena potenza. Va quasi dritto, poi la spinta finisce e cade ad arco.'
  },
  {
    id: 'casse',
    title: 'Casse',
    keys: ['←', '→'],
    text: 'Passa sopra una cassa per prenderla: dentro ci sono armi in più, un kit medico o, se sei fortunato, una vita.'
  },
  {
    id: 'grappolo',
    title: 'Bomba a grappolo',
    keys: ['SPAZIO'],
    text: 'Si apre in aria mentre scende e fa piovere 10 bombette.'
  },
  {
    id: 'suoni',
    title: 'I suoni li scegli tu',
    keys: ['5'],
    text: 'Nel menu, voce 5 "Esclamazioni": ogni giocatore può ascoltare, aggiungere, sostituire o togliere i suoni del gioco.'
  },
  {
    id: 'fine',
    title: 'Tocca a te!',
    text: 'Due giocatori sullo stesso PC oppure contro il computer: facile, medio o difficile.'
  }
];

const PAUSED = Object.freeze({ left: false, right: false, pauseTimer: true });
const TIMER_RUNNING = NO_INPUT;
const WEAPON_ORDER = Object.keys(WeaponDefinitions); // stesso ordine della barra delle armi
const AIM_STEP = 1;          // gradi per passo (60°/s, come il mirino vero)
const CHARGE_TICKS = 120;    // 2 s per arrivare al 100%, come il mirino vero
const SELECT_STEP_TICKS = 22;
const MAX_TURN_WAIT = 15 * 60;
const MIN_CHAPTER_TICKS = 240; // ogni didascalia resta almeno 4 s, per avere il tempo di leggerla

export class HowToPlayDirector {
  /**
   * @param {import('./GameSimulation.js').GameSimulation} sim - già avviata (start())
   */
  constructor(sim) {
    this.sim = sim;
    this.done = false;
    /**
     * Cosa mostrare:
     * - chapter: didascalia corrente (da CHAPTERS), chapterIndex
     * - pressed: tasti "premuti" in questo momento
     * - aim: {angle, power} del mirino
     * - selector: {index} se la barra delle armi è aperta, altrimenti null
     */
    this.ui = { chapter: null, chapterIndex: -1, pressed: [], aim: null, selector: null };
    this.log = []; // capitoli mostrati (per i test)
    this.script = this.run();
  }

  /**
   * Input del prossimo passo (può accodare azioni nella simulazione)
   */
  step() {
    if (this.done) return PAUSED;
    const next = this.script.next();
    if (next.done) {
      this.done = true;
      this.ui.pressed = [];
      return PAUSED;
    }
    return next.value;
  }

  // ------------------------------------------------------------------
  // Il copione
  // ------------------------------------------------------------------

  *run() {
    // Turno 1 (Team Verde): squadre, tempo, camminare, saltare, mirare, lanciare
    this.resetAim();
    this.chapter('squadre');
    yield* this.wait(270);

    yield* this.nextChapter('tempo');
    yield* this.wait(150, TIMER_RUNNING);
    yield* this.wait(50);

    yield* this.nextChapter('cammina');
    yield* this.walk(1, 55);
    yield* this.wait(15);
    yield* this.walk(-1, 45);
    yield* this.wait(20);

    yield* this.nextChapter('salta');
    yield* this.wait(25);
    yield* this.jump();
    yield* this.wait(35);

    const poop = this.plan(WeaponType.POOP_BALL);
    yield* this.nextChapter('mira');
    yield* this.aimTo(this.elevated(this.ui.aim.angle, 25));
    yield* this.wait(10);
    yield* this.aimTo(poop.angle);
    yield* this.wait(25);

    yield* this.nextChapter('lancia');
    yield* this.wait(20);
    yield* this.chargeAndShoot(poop);
    if (!(yield* this.waitNextTurn())) return yield* this.finale();

    // Turno 2 (Team Rosso): scegliere l'arma, bomba a mano e fuga
    this.resetAim();
    yield* this.nextChapter('armi');
    yield* this.wait(40);
    yield* this.chooseWeapon(WeaponType.GRENADE);

    yield* this.nextChapter('bomba');
    const grenade = this.plan(WeaponType.GRENADE);
    yield* this.aimTo(grenade.angle);
    yield* this.wait(15);
    yield* this.chargeAndShoot(grenade);
    yield* this.escape(grenade.angle < 90 ? -1 : 1, 100);
    if (!(yield* this.waitNextTurn())) return yield* this.finale();

    // Turno 3 (Team Verde): dinamite vicino a una cassa nascosta
    this.resetAim();
    yield* this.nextChapter('dinamite');
    yield* this.wait(30);
    const hidden = this.nearestCrate(c => !c.revealed && !c.collected, 260);
    if (hidden) yield* this.walkTo(hidden.x, 300);
    yield* this.wait(15);
    yield* this.chooseWeapon(WeaponType.DYNAMITE);
    yield* this.pressSpace({ weapon: WeaponType.DYNAMITE, angle: this.ui.aim.angle, power: 0 });
    yield* this.escape(this.sim.activeBeetle.team_id === 1 ? 1 : -1, 150);
    if (!(yield* this.waitNextTurn())) return yield* this.finale();

    // Turno 4 (Team Rosso): bazooka
    this.resetAim();
    yield* this.nextChapter('bazooka');
    yield* this.wait(30);
    yield* this.chooseWeapon(WeaponType.BAZOOKA);
    const rocket = this.plan(WeaponType.BAZOOKA);
    yield* this.aimTo(rocket.angle);
    yield* this.wait(20);
    yield* this.pressSpace(rocket);
    if (!(yield* this.waitNextTurn())) return yield* this.finale();

    // Turno 5 (Team Verde): raccogliere una cassa, poi bomba a grappolo
    this.resetAim();
    const crate = this.nearestCrate(c => c.revealed && !c.collected, 320);
    if (crate) {
      yield* this.nextChapter('casse');
      yield* this.wait(30);
      yield* this.walkTo(crate.x, 360, () => crate.collected);
      yield* this.wait(60);
    }

    yield* this.nextChapter('grappolo');
    yield* this.wait(20);
    yield* this.chooseWeapon(WeaponType.CLUSTER_BOMB);
    const cluster = this.plan(WeaponType.CLUSTER_BOMB);
    yield* this.aimTo(cluster.angle);
    yield* this.wait(15);
    yield* this.chargeAndShoot(cluster);
    yield* this.waitNextTurn();

    return yield* this.finale();
  }

  *finale() {
    this.ui.selector = null;
    this.resetAim();
    // La schermata dei suoni (la disegna HowToPlayScene durante questa didascalia)
    yield* this.nextChapter('suoni');
    yield* this.wait(480);
    yield* this.nextChapter('fine');
    yield* this.wait(330);
  }

  // ------------------------------------------------------------------
  // Mosse
  // ------------------------------------------------------------------

  /** Passa alla didascalia `id` quando la precedente è rimasta abbastanza a lungo */
  *nextChapter(id) {
    const shown = this.sim.tick - this.chapterStart;
    if (shown < MIN_CHAPTER_TICKS) yield* this.wait(MIN_CHAPTER_TICKS - shown);
    this.chapter(id);
  }

  chapter(id) {
    this.chapterStart = this.sim.tick;
    const index = CHAPTERS.findIndex(c => c.id === id);
    this.ui.chapter = CHAPTERS[index];
    this.ui.chapterIndex = index;
    this.ui.pressed = [];
    this.log.push(id);
  }

  *wait(ticks, input = PAUSED) {
    this.ui.pressed = [];
    for (let i = 0; i < ticks; i++) yield input;
  }

  resetAim() {
    const beetle = this.sim.activeBeetle;
    // Come il mirino vero all'inizio del turno (AimController.startAiming)
    this.ui.aim = { angle: beetle && beetle.team_id === 1 ? 135 : 45, power: 0.5 };
  }

  /** Angolo più alto (o più basso, con delta < 0) di `delta` gradi, dallo stesso lato */
  elevated(angle, delta) {
    return angle <= 90 ? Math.min(85, angle + delta) : Math.max(95, angle - delta);
  }

  *walk(dir, ticks) {
    for (let i = 0; i < ticks; i++) {
      if (!this.sim.canMove()) break;
      this.ui.pressed = [dir < 0 ? '←' : '→'];
      yield { left: dir < 0, right: dir > 0, pauseTimer: true };
    }
    this.ui.pressed = [];
  }

  /**
   * Cammina verso x (si ferma se arriva, se `stop()` è vero o se finisce il tempo)
   */
  *walkTo(x, maxTicks, stop = () => false) {
    for (let i = 0; i < maxTicks && !stop(); i++) {
      const beetle = this.sim.activeBeetle;
      if (!beetle || !this.sim.canMove()) break;
      const dx = x - beetle.position.x;
      if (Math.abs(dx) < 6) break;
      const dir = Math.sign(dx);
      this.ui.pressed = [dir < 0 ? '←' : '→'];
      yield { left: dir < 0, right: dir > 0, pauseTimer: true };
    }
    this.ui.pressed = [];
  }

  *jump() {
    this.sim.queueAction({ type: 'jump' });
    this.ui.pressed = ['C'];
    yield PAUSED;
    for (let i = 0; i < 90 && this.sim.isJumping; i++) {
      if (i > 10) this.ui.pressed = [];
      yield PAUSED;
    }
    this.ui.pressed = [];
  }

  /** Muove la freccia fino all'angolo, come con ↑ e ↓ */
  *aimTo(target) {
    const aim = this.ui.aim;
    while (Math.abs(aim.angle - target) > 0.01) {
      const before = aim.angle;
      aim.angle += Math.max(-AIM_STEP, Math.min(AIM_STEP, target - aim.angle));
      const height = (a) => (a <= 90 ? a : 180 - a);
      this.ui.pressed = [height(aim.angle) > height(before) ? '↑' : '↓'];
      yield PAUSED;
    }
    this.ui.pressed = [];
  }

  /** SPAZIO tenuto premuto fino alla potenza voluta, poi il lancio */
  *chargeAndShoot(shot) {
    const aim = this.ui.aim;
    aim.power = 0;
    const ticks = Math.max(1, Math.round(shot.power * CHARGE_TICKS));
    for (let i = 1; i <= ticks; i++) {
      aim.power = Math.min(shot.power, i / CHARGE_TICKS);
      this.ui.pressed = ['SPAZIO'];
      yield PAUSED;
    }
    aim.power = shot.power;
    yield* this.pressSpace(shot);
  }

  /** Il colpo parte (armi a grilletto e dinamite: basta premere SPAZIO) */
  *pressSpace(shot) {
    const weaponDef = WeaponDefinitions[shot.weapon];
    if (weaponDef.instantFire) this.ui.aim.power = 1;
    this.sim.queueAction({
      type: 'shoot',
      weapon: shot.weapon,
      angle: shot.angle,
      power: weaponDef.instantFire ? 1 : shot.power
    });
    this.ui.pressed = ['SPAZIO'];
    for (let i = 0; i < 12; i++) yield PAUSED;
    this.ui.pressed = [];
  }

  /** Barra delle armi: INVIO, frecce fino all'arma, INVIO */
  *chooseWeapon(weapon) {
    const inventory = this.sim.activeBeetle.weaponInventory;
    let index = WEAPON_ORDER.indexOf(inventory.getCurrentWeapon());
    const target = WEAPON_ORDER.indexOf(weapon);

    this.ui.pressed = ['INVIO'];
    this.ui.selector = { index };
    for (let i = 0; i < SELECT_STEP_TICKS + 10; i++) yield PAUSED;

    while (index !== target) {
      const dir = target > index ? 1 : -1;
      index += dir;
      this.ui.selector = { index };
      this.ui.pressed = [dir > 0 ? '→' : '←'];
      for (let i = 0; i < SELECT_STEP_TICKS; i++) {
        if (i === 8) this.ui.pressed = [];
        yield PAUSED;
      }
    }
    yield* this.wait(12);

    this.ui.pressed = ['INVIO'];
    this.sim.queueAction({ type: 'selectWeapon', weapon });
    yield PAUSED;
    this.ui.selector = null;
    for (let i = 0; i < 20; i++) {
      if (i === 8) this.ui.pressed = [];
      yield PAUSED;
    }
  }

  /** Dopo bomba o dinamite: scappa (se si può camminare) */
  *escape(dir, ticks) {
    // aspetta che il colpo sia partito e che si possa scappare
    for (let i = 0; i < 60 && this.sim.phase !== 'escaping'; i++) yield PAUSED;
    if (this.sim.phase !== 'escaping') return;
    // Prima la direzione voluta, poi l'altra, con tratti sempre più corti
    const dirs = dir === 0 ? [-1, 1] : [dir, -dir];
    for (const distance of [100, 60, 30]) {
      const safe = dirs.find(d => this.canWalk(d, distance));
      if (safe) {
        yield* this.walk(safe, ticks);
        return;
      }
    }
  }

  /**
   * Aspetta il turno successivo.
   * @returns {boolean} false se la partita è finita
   */
  *waitNextTurn() {
    const sim = this.sim;
    const key = `${sim.turn}:${sim.teamId}`;
    this.ui.pressed = [];
    for (let i = 0; i < MAX_TURN_WAIT; i++) {
      if (sim.phase === 'gameOver') return false;
      if (sim.phase === 'aiming' && `${sim.turn}:${sim.teamId}` !== key) return true;
      yield PAUSED;
    }
    return sim.phase !== 'gameOver';
  }

  // ------------------------------------------------------------------
  // Calcoli
  // ------------------------------------------------------------------

  /** Il colpo migliore con quell'arma (stessa ricerca del computer) */
  plan(weapon) {
    const best = findBestShot(this.sim, this.sim.teamId, [weapon], { angle: 1, power: 0.01 });
    return { weapon, angle: best.angle, power: best.power };
  }

  /** Cassa più vicina allo scarabeo di turno che rispetta `filter`, entro `range` px e raggiungibile */
  nearestCrate(filter, range) {
    const beetle = this.sim.activeBeetle;
    if (!beetle) return null;
    let best = null;
    for (const crate of this.sim.crates.crates) {
      if (!filter(crate)) continue;
      const dx = crate.x - beetle.position.x;
      if (Math.abs(dx) > range) continue;
      if (Math.abs(dx) > 6 && !this.canWalk(Math.sign(dx), Math.abs(dx))) continue;
      if (!best || Math.abs(dx) < Math.abs(best.x - beetle.position.x)) best = crate;
    }
    return best;
  }

  /** C'è terra (non acqua né un dirupo) nel tratto davanti? Come ComputerPlayer.safeWalkDirection */
  canWalk(dir, distance) {
    const sim = this.sim;
    const beetle = sim.activeBeetle;
    if (!beetle || dir === 0) return false;
    for (let dx = 10; dx <= distance; dx += 10) {
      const x = Math.round(beetle.position.x + dir * dx);
      if (x < 5 || x > sim.width - 5) return false;
      const ground = sim.physics.surfaceBelow(x, beetle.position.y - 30);
      if (ground >= sim.waterLevel - 5 || ground > beetle.position.y + 40) return false;
    }
    return true;
  }
}
