import { TerrainMask } from '../terrain/TerrainMask.js';
import { weatherForSeed, gameSurface, SnowCover } from './Weather.js';
import { scenarioForSeed, normalizeScenario, islandLayout, carveIslands, stormForSeed } from './Scenario.js';
import { BeetlePhysics } from '../physics/BeetlePhysics.js';
import { Physics } from '../physics/Physics.js';
import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { Noise } from '../utils/Noise.js';
import { WeaponDefinitions, WeaponType, explosionRadiusFor, poopCrumble } from '../weapons/WeaponSystem.js';
import { Beetle } from './Beetle.js';
import { CrateField } from './CrateField.js';
import { snapshotGameState, hashGameState } from './GameState.js';
import { placeMarbleRocks, RockField, rockGround, fallCrushPercent } from './Rocks.js';
import { AntColony, antsInLevel, antsPerSideForLevel, antsDelaySeconds, ANT_BITE_PERCENT, ANT_KILL_POINTS } from './Ants.js';
import { ufoInLevel, ufoSeed, ufoFirstDelaySeconds, stepUfoBomb, UFO_RETURN_MIN_S, UFO_RETURN_MAX_S, UFO_SPEED, UFO_Y, UFO_AIM_ERROR, UFO_HALF_WIDTH } from './Ufo.js';
import { balloonDirection, stepBalloon, BALLOON_ROPE, BALLOON_ARM_TICKS, BALLOON_LIFE_S } from './Balloon.js';
import { MIND_RANGE, mindExpired, mindHeight, mindTargets, raiseRock } from './MindForce.js';
import { clusterSeed, findClusterBurst, liftOutOfTerrain, spawnBomblets, stepBomblet } from './Cluster.js';

/**
 * Simulazione completa di una partita, senza Phaser e senza tempo reale.
 *
 * - Avanza solo con step(input): un passo = 1/60 s di gioco.
 * - Le azioni (salto, colpo, scelta arma) si accodano con queueAction()
 *   e vengono applicate all'inizio del passo successivo.
 * - Tutto ciò che succede viene emesso come evento ({type, ...}): la scena
 *   Phaser li legge con drainEvents() per disegnare effetti e suonare.
 *
 * Stesso seed + stessa sequenza di input e azioni per passo = stessa partita,
 * su qualunque computer e a qualunque FPS. È la base di multiplayer e replay.
 */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export const TURN_TIME_MS = 10000;
/** Vita (frazione della massima) persa quando scade il tempo del turno */
export const TIMEOUT_PENALTY = 0.05;
/** Ogni quanto suona il tic tac del tempo del turno (ms) */
export const CLOCK_BEAT_MS = 500;
const POOP_CHARGE_TICKS = 42;      // la pallina di cacca "cresce" prima del lancio (~0,7 s)
export const BOMB_PREP_TICKS = 24;        // la bomba a mano si accende prima del lancio (~0,4 s)
const EXPLOSION_SETTLE_TICKS = 30; // pausa dopo un'esplosione prima di aspettare le cadute
const MAX_SETTLE_TICKS = 5 * SIM_HZ;
const NEXT_TURN_TICKS = 60;
const GAME_OVER_TICKS = 90;

const TEAM_SETUP = [
  { names: ['Aldus', 'Ale'], startX: 150 },        // Verde: i giocatori umani
  { names: ['Giuseppe', 'Giovanna'], startX: 950 } // Rossa: il computer (o il secondo giocatore)
];

/** Ammorbidimento del profilo del terreno (vedi generateTerrain) */
export const TERRAIN_SMOOTHING = Object.freeze({ radius: 6, passes: 2 });

/**
 * Fasi in cui le formiche possono mordere lo scarafaggio di turno: solo mentre
 * prende la mira. Una volta che ha sparato (o posato la dinamite) non lo mordono più.
 */
const ANT_BITE_PHASES = new Set(['aiming']);

export const NO_INPUT = Object.freeze({ left: false, right: false, pauseTimer: false });

export class GameSimulation {
  /**
   * @param {object} options
   * @param {number} options.seed
   * @param {number} [options.width=1200]
   * @param {number} [options.height=600]
   * @param {string} [options.meteo] - 'pioggia', 'neve' o 'sereno' per forzare il tempo
   *   (solo prove locali; finisce nel registro della partita)
   * @param {boolean} [options.rocks=true] - rocce di marmo nel terreno
   * @param {number} [options.level=1] - livello della serie: dai livelli avanzati
   *   entrano le formiche (vedi Ants.js), dal 10 passano gli ufo (vedi Ufo.js)
   * @param {string} [options.scenario] - 'isole' o 'campo' per forzare lo scenario
   *   (solo prove locali; finisce nel registro della partita). Senza: dal seed.
   * @param {object} [options.ammo] - colpi rimasti dal livello precedente,
   *   { idScarafaggio: { arma: colpi } } (vedi Series.js). Chi manca ha i colpi iniziali.
   * @param {boolean} [options.allWeapons=false] - tutte le armi a qualunque livello
   *   (demo "Come si gioca" e test); di norma alcune arrivano più avanti (WEAPON_FROM_LEVEL)
   */
  constructor({ seed, width = 1200, height = 600, meteo = null, rocks = true, level = 1, scenario = null, ammo = null, allWeapons = false }) {
    this.seed = seed;
    this.level = Number.isInteger(level) && level >= 1 ? level : 1;
    this.weaponLevel = allWeapons ? Infinity : this.level;
    // Scenario (vedi Scenario.js): il campo di sempre o due isole col mare in tempesta
    this.scenarioOverride = normalizeScenario(scenario);
    this.scenario = scenarioForSeed(seed, this.scenarioOverride);
    this.islands = this.scenario === 'isole' ? islandLayout(seed, width, height) : null;
    // Il tempo dipende dal seed: con la pioggia i rimbalzi sono più morbidi.
    // Sulle isole c'è sempre la tempesta (pioggia forte), qualunque sia ?meteo.
    this.meteo = meteo === 'pioggia' || meteo === 'neve' || meteo === 'sereno' ? meteo : null;
    this.weather = this.islands ? stormForSeed(seed) : weatherForSeed(seed, this.meteo);
    this.width = width;
    this.height = height;
    this.waterLevel = this.islands ? this.islands.waterLevel : height - 40;

    this.events = [];
    this.tasks = [];
    this.actionQueue = [];
    this.projectiles = [];
    this.nextEntityId = 1;
    this.balloon = null; // palloncino in volo (vedi Balloon.js)
    this.mind = null; // rocce sollevate con la forza mentale: { beetleId, ticks, height, rocks }

    this.tick = 0;
    this.turn = 1;
    this.teamId = 0;
    this.teamElement = [1, 1];
    this.turnSeed = seed;
    this.phase = 'waiting';
    this.turnTimeLeft = TURN_TIME_MS;
    this.timerPaused = false;
    this.isTurnTransitioning = false;
    this.isJumping = false;
    this.walkSpeed = 0;
    this.activeBeetle = null;
    this.winnerTeam = null;
    // Le formiche hanno ucciso l'ultimo scarafaggio della squadra di turno:
    // nessuno vince e il livello si ripete
    this.antsWon = false;
    // Un ufo ha ucciso l'ultimo scarafaggio di una squadra: come per le formiche
    this.ufoWon = false;

    this.terrain = GameSimulation.generateTerrain(seed, width, height, this.islands);
    // Rocce di marmo sepolte; con la pioggia i massi scivolano sul fango
    this.marbleRocks = rocks ? placeMarbleRocks(this.terrain, seed, this.waterLevel) : [];
    this.rocks = new RockField(this.terrain, { waterLevel: this.waterLevel, ground: rockGround(this.weather) });
    // Con la neve: dove c'è ancora la neve la bomba a mano scivola, sulla terra
    // scoperta dalle esplosioni si comporta come sul bagnato
    this.snowCover = this.weather.snowy ? new SnowCover(this.terrain, seed) : null;
    this.surface = gameSurface(this.weather, this.snowCover);
    this.physics = new BeetlePhysics(this.terrain, this.waterLevel);
    this.crates = new CrateField(this.terrain, this.physics, seed, (type, data) => this.emit(type, data),
      this.islands ? this.waterLevel : null, this.weaponLevel);
    this.beetles = this.createBeetles();
    for (const beetle of this.beetles) {
      if (ammo && ammo[beetle.id]) beetle.weaponInventory.restoreAmmo(ammo[beetle.id]);
    }
    this.ants = antsInLevel(this.level)
      ? new AntColony({ terrain: this.terrain, width, waterLevel: this.waterLevel, sea: !!this.islands })
      : null;
    // Le formiche arrivano dopo un po' di gioco (120 s al livello 3, poi sempre prima)
    this.antsStartTick = this.ants ? antsDelaySeconds(this.level) * SIM_HZ : Infinity;
    this.antsWave = 0; // entrate di formiche fatte finora
    this.antsTurn = 0; // turno dell'ultima entrata

    // Ufo (vedi Ufo.js): il primo passaggio dopo ufoFirstDelaySeconds(level)
    // secondi di gioco, contro la squadra di turno; dopo 10-30 s (dal seed)
    // torna per l'altra squadra; poi il ciclo ricomincia
    this.ufoActive = ufoInLevel(this.level);
    this.ufoRng = this.ufoActive ? new DeterministicRandom(ufoSeed(seed)) : null;
    this.nextUfoTick = this.ufoActive ? ufoFirstDelaySeconds(this.level) * SIM_HZ : Infinity;
    this.ufoTeam = null;  // squadra del prossimo passaggio (null: quella di turno)
    this.ufoPasses = 0;   // passaggi fatti in questo livello
    this.ufo = null;      // il passaggio in corso: { x, y, dir, team, flying, bomb, ... }
    this.ufoLastTeam = null;
    this.outsiderBlast = false; // true mentre esplode il candelotto dell'ufo
    // Lo scarafaggio preso di mira scappa mentre non è il suo turno:
    // { active, teamId, turnTimeLeft } del turno sospeso
    this.ufoDodge = null;
  }

  /**
   * Terreno procedurale: colline e valli tondeggianti, qualche gradino
   * dolce e piccole ondulazioni. Sempre sopra l'acqua.
   *
   * Prima (PR #52) era molto impervio: creste a punta, dirupi quasi
   * verticali e sassi appuntiti. Su richiesta di Aldus ora le cime sono
   * tonde, i dirupi sono pendii e alla fine il profilo viene ammorbidito
   * (TERRAIN_SMOOTHING), così non restano bitorzoli appuntiti.
   *
   * @param {object|null} [islands] - islandLayout (Scenario.js): due isole col
   *   mare in mezzo; le colline restano sopra il mare
   */
  static generateTerrain(seed, width, height, islands = null) {
    const terrain = new TerrainMask(width, height);
    const rng = new DeterministicRandom(seed);
    const noise = new Noise(seed + 7);
    const numHills = rng.nextInt(5, 9);
    const hills = [];

    for (let i = 0; i < numHills; i++) {
      hills.push({
        x: rng.nextFloat(0, width),
        height: rng.nextFloat(60, 180),
        width: rng.nextFloat(110, 240),
        // >= 1 = cima tonda (sotto 1 la cima diventa a punta)
        sharpness: rng.nextFloat(1.0, 1.7)
      });
    }

    // Qualche gradino: un pendio più ripido in una zona della mappa
    const cliffs = [];
    const numCliffs = rng.nextInt(1, 4);
    for (let i = 0; i < numCliffs; i++) {
      cliffs.push({
        x: rng.nextFloat(width * 0.1, width * 0.9),
        drop: rng.nextFloat(20, 45) * (rng.nextBool() ? 1 : -1),
        softness: rng.nextFloat(14, 28)
      });
    }

    const minGround = height * 0.22;
    const maxGround = height - 70;
    const profile = new Float64Array(width);

    for (let x = 0; x < width; x++) {
      let groundY = height * 0.72;

      for (const hill of hills) {
        const dist = Math.abs(x - hill.x);
        if (dist < hill.width) {
          // Campana da 1 (centro) a 0 (bordo)
          const bell = (1 + Math.cos((dist / hill.width) * Math.PI)) / 2;
          groundY -= hill.height * Math.pow(bell, hill.sharpness);
        }
      }

      for (const cliff of cliffs) {
        const k = (x - cliff.x) / cliff.softness;
        groundY += cliff.drop * (k / (1 + Math.abs(k)) + 1) / 2;
      }

      // Ondulazioni larghe
      groundY -= (noise.fbm1(x / 200, 3) - 0.5) * 110;
      // Gobbe tonde (prima creste a punta)
      const n = 2 * noise.fbm1(x / 70 + 31.7, 3) - 1;
      groundY -= (1 - n * n) * 30;
      // Piccole irregolarità, morbide
      groundY -= (noise.fbm1(x / 26, 2) - 0.5) * 7;

      // Limiti prima di ammorbidire: così anche i bordi dei limiti sono tondi
      profile[x] = Math.max(minGround, Math.min(maxGround, groundY));
    }

    if (islands) carveIslands(profile, islands, height);
    const smooth = GameSimulation.smoothProfile(profile, TERRAIN_SMOOTHING.radius, TERRAIN_SMOOTHING.passes);

    for (let x = 0; x < width; x++) {
      const groundY = smooth[x];
      for (let y = Math.floor(groundY); y < height; y++) {
        terrain.setPixel(x, y, true);
      }
    }
    return terrain;
  }

  /**
   * Media mobile del profilo (ripetuta `passes` volte): arrotonda le punte.
   * Ai bordi usa il valore del bordo.
   */
  static smoothProfile(profile, radius, passes) {
    let src = Float64Array.from(profile);
    const n = src.length;
    for (let pass = 0; pass < passes; pass++) {
      const dst = new Float64Array(n);
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          sum += src[Math.max(0, Math.min(n - 1, x + k))];
        }
        dst[x] = sum / (2 * radius + 1);
      }
      src = dst;
    }
    return src;
  }

  createBeetles() {
    const beetles = [];
    TEAM_SETUP.forEach((team, teamId) => {
      team.names.forEach((name, i) => {
        const x = team.startX + i * 100;
        const y = this.terrain.getGroundY(x);
        beetles.push(new Beetle(`p${beetles.length}`, name, teamId, i + 1, x, y, this.weaponLevel));
      });
    });
    return beetles;
  }

  // ===================================================================
  // Interfaccia pubblica
  // ===================================================================

  /**
   * Avvia la partita (primo turno)
   */
  start() {
    this.startTurn();
  }

  /**
   * Accoda un'azione, applicata all'inizio del prossimo passo.
   * Azioni: {type:'jump'}, {type:'shoot', weapon, angle, power},
   * {type:'selectWeapon', weapon}, {type:'shootBalloon'}, {type:'mindRelease'}
   */
  queueAction(action) {
    this.actionQueue.push(action);
  }

  /**
   * Un passo di simulazione (1/60 s)
   * @param {{left:boolean, right:boolean, pauseTimer:boolean}} input
   * @returns {Array} azioni applicate in questo passo (per il registro dei replay)
   */
  step(input = NO_INPUT) {
    this.tick++;

    const actions = this.actionQueue;
    this.actionQueue = [];
    actions.forEach(action => this.applyAction(action));

    // È ora dell'ufo: arriva appena lo scarafaggio di turno sta mirando
    if (this.ufoActive && !this.ufo && this.phase === 'aiming' && this.activeBeetle &&
        this.tick >= this.nextUfoTick) {
      this.startUfoRaid();
    }

    this.updateWalking(input);
    this.updateTurnTimer(input);

    // I compiti possono aggiungerne altri: si eseguono quelli presenti a inizio passo
    const tasks = this.tasks;
    this.tasks = [];
    const keep = tasks.filter(task => !task());
    this.tasks = this.phase === 'gameOver' ? [] : keep.concat(this.tasks);

    this.updateRocks();
    this.updateBeetlePhysics();
    this.updateAnts();
    return actions;
  }

  /**
   * Restituisce e svuota gli eventi accumulati
   */
  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  /**
   * Fotografia dello stato (dati semplici)
   */
  snapshot() {
    return snapshotGameState(this);
  }

  /**
   * Impronta dello stato: stessa partita = stessa impronta
   */
  hash() {
    return hashGameState(this.snapshot());
  }

  getBeetle(id) {
    return this.beetles.find(b => b.id === id) || null;
  }

  /**
   * Lo scarafaggio di turno può muoversi o saltare
   */
  canMove() {
    return (this.phase === 'aiming' || this.phase === 'escaping') && !!this.activeBeetle;
  }

  // ===================================================================
  // Interni
  // ===================================================================

  emit(type, data = {}) {
    this.events.push({ type, tick: this.tick, ...data });
  }

  addTask(task) {
    this.tasks.push(task);
  }

  afterTicks(n, fn) {
    let left = n;
    this.addTask(() => {
      left--;
      if (left > 0) return false;
      fn();
      return true;
    });
  }

  applyAction(action) {
    switch (action.type) {
      case 'jump':
        this.performJump();
        break;
      case 'shoot':
        this.shoot(action);
        break;
      case 'shootBalloon':
        this.shootBalloon();
        break;
      case 'mindRelease':
        this.releaseMind();
        break;
      case 'selectWeapon':
        if (this.phase === 'aiming' && this.activeBeetle &&
            this.activeBeetle.weaponInventory.selectWeapon(action.weapon)) {
          this.emit('weaponSelected', { beetleId: this.activeBeetle.id, weapon: action.weapon });
        }
        break;
      default:
        break;
    }
  }

  // --- Turni ----------------------------------------------------------

  startTurn() {
    if (this.isJumping) this.finishJump();
    this.isJumping = false;
    this.walkSpeed = 0;

    this.phase = 'aiming';
    this.turnTimeLeft = TURN_TIME_MS;
    this.timerPaused = false;

    const rng = new DeterministicRandom(this.turnSeed);
    this.turnSeed = rng.nextInt(1, 999999999);

    if (!this.beetles.some(b => b.team_id === this.teamId && b.isAlive())) {
      this.endGame();
      return;
    }
    this.beginTurn();
  }

  /**
   * Lo scarafaggio che deve giocare per la squadra `team`, saltando i morti
   */
  nextBeetleOf(team) {
    const teamBeetles = this.beetles.filter(b => b.team_id === team);
    if (teamBeetles.length === 0) return null;
    const maxElement = Math.max(...teamBeetles.map(b => b.team_element));
    let element = this.teamElement[team];
    for (let attempts = 0; attempts < maxElement; attempts++) {
      const candidate = teamBeetles.find(b => b.team_element === element);
      if (candidate && candidate.isAlive()) return candidate;
      element = element >= maxElement ? 1 : element + 1;
    }
    return null;
  }

  /**
   * Il turno vero e proprio: tocca allo scarafaggio della squadra di turno
   */
  beginTurn() {
    const selected = this.nextBeetleOf(this.teamId);
    if (!selected) {
      this.endGame();
      return;
    }

    this.beetles.forEach(b => { b.isActive = false; });
    selected.isActive = true;
    this.activeBeetle = selected;
    this.isTurnTransitioning = false;

    this.emit('turnStarted', { beetleId: selected.id, turn: this.turn, team: this.teamId });
  }

  /**
   * Entrata delle formiche dai bordi, una volta sola quando scade il ritardo
   * (anche a metà turno): poi restano quelle
   */
  antsEnter() {
    this.antsWave++;
    this.antsTurn = this.turn;
    const added = this.ants.spawn(antsPerSideForLevel(this.level));
    if (added.length > 0) this.emit('antsEntered', { count: added.length, turn: this.turn, wave: this.antsWave });
  }

  endTurn() {
    if (this.isTurnTransitioning) return;
    this.isTurnTransitioning = true;
    this.phase = 'animating';

    const alive = [0, 1].map(t => this.beetles.filter(b => b.team_id === t && b.isAlive()).length);
    this.emit('turnEnded', {});

    if (alive[0] === 0 || alive[1] === 0) {
      this.afterTicks(GAME_OVER_TICKS, () => this.endGame());
      return;
    }

    // Il prossimo scarafaggio della squadra che ha appena giocato
    const justPlayed = this.teamId;
    const maxElement = Math.max(...this.beetles.filter(b => b.team_id === justPlayed).map(b => b.team_element));
    this.teamElement[justPlayed] = this.teamElement[justPlayed] >= maxElement ? 1 : this.teamElement[justPlayed] + 1;

    this.teamId = justPlayed === 0 ? 1 : 0;
    if (this.teamId === 0) this.turn++;

    // Il turno dopo parte quando i massi si sono fermati
    this.afterTicks(NEXT_TURN_TICKS, () => this.whenSettled(() => this.startTurn(), { beetles: false }));
  }

  endGame() {
    if (this.phase === 'gameOver') return;
    this.phase = 'gameOver';
    this.tasks = [];
    this.projectiles = [];
    this.balloon = null;
    if (this.mind) this.mind.rocks.forEach(rock => this.rocks.drop(rock));
    this.mind = null;

    const alive = [0, 1].map(t => this.beetles.filter(b => b.team_id === t && b.isAlive()).length);
    const outsiders = this.antsWon || this.ufoWon;
    this.winnerTeam = outsiders ? -1 : alive[0] > alive[1] ? 0 : alive[1] > alive[0] ? 1 : -1;
    this.emit('gameOver', { winnerTeam: this.winnerTeam, antsWon: this.antsWon, ufoWon: this.ufoWon });
  }

  updateTurnTimer(input) {
    if (this.phase !== 'aiming' || !this.activeBeetle) return;

    this.timerPaused = !!input.pauseTimer;
    if (this.timerPaused) return;

    const before = this.turnTimeLeft;
    this.turnTimeLeft = Math.max(0, this.turnTimeLeft - SIM_DT * 1000);
    // Tic tac ogni mezzo secondo, sempre più forte man mano che il tempo finisce
    const beat = Math.ceil(this.turnTimeLeft / CLOCK_BEAT_MS);
    if (beat < Math.ceil(before / CLOCK_BEAT_MS) && this.turnTimeLeft > 0) {
      this.emit('clockTick', {
        tock: beat % 2 === 0,
        urgency: Math.round((1 - this.turnTimeLeft / TURN_TIME_MS) * 100) / 100
      });
    }
    if (this.turnTimeLeft === 0) {
      // Tempo scaduto: penalità del 5% della vita massima
      const beetle = this.activeBeetle;
      const penalty = Math.ceil(beetle.maxHealth * TIMEOUT_PENALTY);
      beetle.takeDamage(penalty);
      this.emit('timeout', { beetleId: beetle.id, penalty });
      this.endTurn();
    }
  }

  // --- Movimento ------------------------------------------------------

  updateWalking(input) {
    if (!this.canMove()) return;
    const beetle = this.activeBeetle;

    // Più veloce durante la fuga
    const moveSpeed = this.phase === 'escaping' ? 150 : 80;
    let targetSpeed = 0;
    if (input.left) targetSpeed = -moveSpeed;
    else if (input.right) targetSpeed = moveSpeed;

    if (targetSpeed !== 0 && !this.isJumping && !beetle.airborne) {
      beetle.facing = Math.sign(targetSpeed);
    }

    // Accelera e frena in ~0,15 s
    if (targetSpeed !== 0 && Math.sign(targetSpeed) !== Math.sign(this.walkSpeed)) {
      this.walkSpeed = 0;
    }
    this.walkSpeed += (targetSpeed - this.walkSpeed) * Math.min(1, SIM_DT * 14);
    if (targetSpeed === 0 && Math.abs(this.walkSpeed) < 5) this.walkSpeed = 0;
    const dx = this.walkSpeed * SIM_DT;

    if (dx === 0 || this.isJumping) return;
    if (!this.physics.tryWalk(beetle, dx)) {
      this.walkSpeed = 0; // contro un ostacolo
      return;
    }
    beetle.addScore(-1);
    this.crates.checkCollection(beetle);
  }

  performJump() {
    const beetle = this.activeBeetle;
    if (!this.canMove() || this.isJumping || beetle.airborne) return;

    this.isJumping = true;
    beetle.addScore(-5);

    // ~30 px di altezza e ~50 px in avanti
    const jumpHeight = 30;
    const vy = -Math.sqrt(2 * BeetlePhysics.GRAVITY * jumpHeight);
    const flightTime = 2 * -vy / BeetlePhysics.GRAVITY;
    const vx = beetle.facing * 50 / flightTime;
    this.physics.launch(beetle, vx, vy);
    this.emit('jumped', { beetleId: beetle.id });
  }

  finishJump() {
    this.isJumping = false;
    if (this.activeBeetle) {
      this.emit('jumpEnded', { beetleId: this.activeBeetle.id });
      this.crates.checkCollection(this.activeBeetle);
    }
  }

  updateBeetlePhysics() {
    for (const beetle of this.beetles) {
      if (!beetle.isAlive()) continue;

      const event = this.physics.step(beetle, SIM_DT);
      if (event === 'landed') {
        beetle.blastedByUfo = false;
        this.emit('landed', { beetleId: beetle.id });
        if (beetle === this.activeBeetle) {
          if (this.isJumping) this.finishJump();
          else this.crates.checkCollection(beetle);
        }
      } else if (event === 'drowned') {
        this.drown(beetle);
      } else if (event === 'flewOff') {
        this.flyOff(beetle);
      }
    }
  }

  /**
   * Caduto in acqua (sulle isole: nel mare in tempesta): annega e muore.
   * Come per chi vola fuori schermo, conta come un'uccisione per chi ha
   * sparato (se è dell'altra squadra).
   */
  drown(beetle) {
    beetle.takeDamage(9999);
    beetle.airborne = false;
    beetle.blasted = false;
    beetle.vx = 0;
    beetle.vy = 0;

    const attacker = beetle.blastedByUfo ? null : this.scoringBeetle();
    if (attacker && attacker !== beetle && attacker.team_id !== beetle.team_id) attacker.addScore(500);

    this.emit('drowned', { beetleId: beetle.id, x: beetle.position.x, y: this.waterLevel });

    if (beetle.blastedByUfo) {
      this.ufoKilled(beetle);
      return;
    }
    if (beetle === this.activeBeetle) {
      if (this.isJumping) this.finishJump();
      if (this.phase === 'aiming') this.endTurn();
    }
  }

  /**
   * Spinto oltre il bordo dello schermo da un'esplosione (o da un masso):
   * è perso. Conta come un'uccisione per chi ha sparato.
   */
  flyOff(beetle) {
    const vx = beetle.vx;
    const vy = beetle.vy;
    beetle.takeDamage(9999);
    beetle.airborne = false;
    beetle.blasted = false;
    beetle.vx = 0;
    beetle.vy = 0;

    const attacker = beetle.blastedByUfo ? null : this.scoringBeetle();
    if (attacker && attacker !== beetle && attacker.team_id !== beetle.team_id) attacker.addScore(500);

    this.emit('flewOff', {
      beetleId: beetle.id, x: beetle.position.x, y: beetle.position.y,
      vx, vy, side: beetle.position.x < this.width / 2 ? -1 : 1
    });

    if (beetle.blastedByUfo) {
      this.ufoKilled(beetle);
      return;
    }
    if (beetle === this.activeBeetle) {
      if (this.isJumping) this.finishJump();
      if (this.phase === 'aiming') this.endTurn();
    }
  }

  /**
   * Aspetta che nessuno scarafaggio stia più cadendo o volando e che nessun
   * masso stia rotolando (max 5 s)
   * @param {Function} fn
   * @param {{beetles?: boolean}} [options] - beetles:false aspetta solo i massi
   */
  whenSettled(fn, { beetles = true } = {}) {
    let waited = 0;
    const check = () => {
      const busy = (beetles && this.physics.anyAirborne(this.beetles)) || this.rocks.moving.length > 0;
      if (!busy || waited >= MAX_SETTLE_TICKS) {
        fn();
        return true;
      }
      waited++;
      return false;
    };
    if (!check()) this.addTask(check);
  }

  // --- Armi -----------------------------------------------------------

  shoot({ weapon, angle, power }) {
    const beetle = this.activeBeetle;
    if (this.phase !== 'aiming' || !beetle) return;

    const inventory = beetle.weaponInventory;
    const weaponType = WeaponDefinitions[weapon] && inventory.canUse(weapon) ? weapon : WeaponType.POOP_BALL;
    const weaponDef = WeaponDefinitions[weaponType];
    const shot = {
      weaponType,
      weaponDef,
      angle: Math.max(-180, Math.min(180, Number(angle) || 0)),
      power: Math.max(0, Math.min(1, Number(power) || 0))
    };

    // Forza mentale senza rocce vicino agli avversari: il colpo non si spreca
    const mindRocks = weaponType === WeaponType.MIND_FORCE ? this.mindRocks(beetle) : null;
    if (mindRocks && mindRocks.length === 0) {
      this.emit('mindNoRocks', { beetleId: beetle.id });
      return;
    }

    this.phase = 'shooting';
    inventory.useAmmo(weaponType);
    // Dinamite con SPAZIO appena toccato: si posa ai piedi invece di lanciarla
    const placed = weaponDef.placeBelowPower !== undefined && shot.power < weaponDef.placeBelowPower;
    this.emit('shot', { beetleId: beetle.id, weaponType, angle: shot.angle, power: shot.power, placed });

    if (weaponType === WeaponType.BALLOON) {
      this.releaseBalloon();
    } else if (mindRocks) {
      this.startMind(mindRocks);
    } else if (placed) {
      this.placeDynamite(shot);
    } else if (weaponType === WeaponType.POOP_BALL) {
      // La pallina "cresce" prima del lancio
      this.emit('poopCharging', { beetleId: beetle.id, ticks: POOP_CHARGE_TICKS });
      this.afterTicks(POOP_CHARGE_TICKS, () => this.fireProjectile(shot));
    } else if (weaponDef.bombPrep) {
      // La bomba si accende prima di essere lanciata
      this.emit('bombPreparing', { beetleId: beetle.id, weaponType, ticks: BOMB_PREP_TICKS });
      this.afterTicks(BOMB_PREP_TICKS, () => this.fireProjectile(shot));
    } else {
      this.fireProjectile(shot);
    }
  }

  /**
   * Rocce che `beetle` può sollevare adesso con la forza mentale
   */
  mindRocks(beetle) {
    return this.rocks.findNear(mindTargets(beetle, this.beetles), MIND_RANGE);
  }

  /**
   * Forza mentale: le rocce salgono finché il giocatore tiene premuto
   * (releaseMind), al massimo 3 s e 200 px (vedi MindForce.js)
   */
  startMind(found) {
    const mind = { beetleId: this.activeBeetle.id, ticks: 0, height: 0, rocks: found.map(f => this.rocks.hold(f)) };
    this.mind = mind;
    mind.rocks.forEach(rock => this.emitRockLifted(rock));
    this.emit('mindStarted', { beetleId: mind.beetleId, count: mind.rocks.length });

    this.addTask(() => {
      if (this.mind !== mind) return true; // già lasciate
      mind.ticks++;
      const height = mindHeight(mind.ticks);
      const moved = [];
      const areas = [];
      const blocked = []; // rocce ferme sotto altro marmo: fermano anche quelle sotto
      for (const rock of mind.rocks) {
        const before = moved.length;
        for (let i = mind.height; i < height; i++) {
          const under = blocked.some(b => rock.ax < b.ax + b.width && b.ax < rock.ax + rock.width &&
            rock.ay <= b.ay + b.height && rock.ay > b.ay);
          if (!under && raiseRock(this.rocks, rock, moved)) continue;
          blocked.push(rock);
          break;
        }
        if (moved.length > before) {
          areas.push({ minX: rock.ax, minY: rock.ay - 1, maxX: rock.ax + rock.width, maxY: rock.ay + rock.height + 3 });
        }
      }
      mind.height = height;
      if (moved.length > 0) this.emit('dirtMoved', { moved, areas });
      if (mindExpired(mind.ticks)) this.releaseMind();
      return this.mind !== mind;
    });
  }

  /**
   * Il giocatore lascia il tasto: le rocce cadono di botto. Il turno finisce
   * quando si sono fermate.
   */
  releaseMind() {
    if (!this.mind) return;
    const { rocks, height } = this.mind;
    this.mind = null;
    this.emit('mindReleased', { height, count: rocks.length });

    const shooter = this.activeBeetle;
    const enemyHealth = () => this.beetles
      .filter(b => b.team_id !== shooter.team_id).reduce((sum, b) => sum + b.health, 0);
    const before = enemyHealth();

    // La terra rimasta sospesa dove sono passate le rocce frana
    const crushes = rocks.flatMap(rock => this.settleTerrain({
      minX: rock.startX - 1, minY: rock.ay - 1,
      maxX: rock.startX + rock.width + 1, maxY: rock.startY + rock.height + 1
    }));
    for (const rock of rocks) {
      if (!this.rocks.drop(rock)) continue;
      this.emit('terrainChanged', {
        x: rock.ax + rock.width / 2, y: rock.ay + rock.height / 2, radius: Math.max(rock.width, rock.height) / 2 + 4
      });
    }
    for (const crush of crushes) this.crushBeetle(crush.beetle, crush.percent, crush.material);

    this.afterTicks(EXPLOSION_SETTLE_TICKS, () => this.whenSettled(() => {
      if (enemyHealth() === before) this.emit('shotMissed', {});
      this.endTurn();
    }));
  }

  /**
   * Lascia andare il palloncino: vola da solo verso i nemici finché il
   * giocatore non spara (shootBalloon) o finché non esce dallo schermo
   */
  releaseBalloon() {
    const beetle = this.activeBeetle;
    const weaponType = WeaponType.BALLOON;
    const balloon = {
      id: this.nextEntityId++, weaponType, kind: 'balloon',
      x: beetle.position.x, y: beetle.position.y - beetle.height - BALLOON_ROPE - 12,
      rotation: 0, countdown: BALLOON_LIFE_S,
      dir: balloonDirection(beetle, this.beetles), age: 0, stuck: 0
    };
    this.balloon = balloon;
    this.projectiles.push(balloon);
    this.emit('projectileAdded', { id: balloon.id, weaponType, kind: 'balloon', x: balloon.x, y: balloon.y });

    this.addTask(() => {
      if (this.balloon !== balloon) return true; // già scoppiato
      const outcome = stepBalloon(balloon, this);
      balloon.countdown = Math.max(1, Math.ceil(BALLOON_LIFE_S - balloon.age / SIM_HZ));
      if (!outcome) return false;
      if (outcome === 'stuck' || outcome === 'expired') {
        // Incastrato, o passati i 5 s: scoppia da solo e il candelotto cade
        this.popBalloon();
        return true;
      }
      this.balloon = null;
      this.removeProjectile(balloon);
      this.emit('shotMissed', {});
      this.endTurn();
      return true;
    });
  }

  /**
   * Si può sparare al palloncino? (è in volo e chi l'ha lasciato è vivo)
   */
  canShootBalloon() {
    return !!this.balloon && this.balloon.age >= BALLOON_ARM_TICKS &&
      this.phase === 'shooting' && !!this.activeBeetle && this.activeBeetle.isAlive();
  }

  /**
   * Fucilata: la mira è automatica, il colpo prende sempre il palloncino
   */
  shootBalloon() {
    if (!this.canShootBalloon()) return;
    const beetle = this.activeBeetle;
    this.emit('rifleShot', {
      beetleId: beetle.id, fromX: beetle.position.x, fromY: beetle.position.y - beetle.height,
      x: this.balloon.x, y: this.balloon.y
    });
    this.popBalloon();
  }

  /**
   * Il palloncino scoppia: la piccola bomba appesa cade in verticale ed
   * esplode appena tocca il terreno o uno scarafaggio (richiesta di Aldus)
   */
  popBalloon() {
    const { id, x, y } = this.balloon;
    this.removeProjectile(this.balloon);
    this.balloon = null;
    this.emit('balloonPopped', { id, x, y });

    const weaponType = WeaponType.BALLOON;
    const weaponDef = WeaponDefinitions[weaponType];
    const world = { terrain: this.terrain, beetles: this.beetles, waterLevel: this.waterLevel, height: this.height };
    const bomb = {
      id: this.nextEntityId++, weaponType, kind: 'balloonBomb',
      x: Math.max(4, Math.min(this.width - 4, x)), y: y + BALLOON_ROPE, vy: 0, rotation: 0, countdown: null
    };
    this.projectiles.push(bomb);
    this.emit('projectileAdded', { id: bomb.id, weaponType, kind: 'balloonBomb', x: bomb.x, y: bomb.y });

    this.addTask(() => {
      const outcome = stepUfoBomb(bomb, world);
      bomb.rotation += 0.15;
      if (!outcome) return false;
      this.removeProjectile(bomb);
      if (outcome.type === 'water') {
        this.emit('splash', { x: outcome.x, y: outcome.y });
        this.emit('shotMissed', {});
        this.endTurn();
        return true;
      }
      this.explode(outcome.x, outcome.y, weaponDef, weaponType);
      this.afterTicks(EXPLOSION_SETTLE_TICKS, () => this.whenSettled(() => this.endTurn()));
      return true;
    });
  }

  /**
   * Un passo di un candelotto che cade dal cielo (ufo o palloncino): si ferma
   * sul terreno, e se il terreno sotto sparisce ricomincia a cadere
   * @returns {null|'landed'|'water'}
   */
  stepDroppedBomb(bomb, world) {
    if (bomb.landed && !this.terrain.isSolid(Math.round(bomb.x), Math.round(bomb.y) + 1)) {
      bomb.landed = false;
      bomb.vy = 0;
    }
    if (bomb.landed) return null;
    const outcome = stepUfoBomb(bomb, world);
    bomb.rotation += 0.15;
    if (!outcome) return null;
    if (outcome.type === 'water') {
      this.removeProjectile(bomb);
      this.emit('splash', { x: outcome.x, y: outcome.y });
      return 'water';
    }
    bomb.landed = true;
    bomb.y = outcome.y - 1;
    bomb.rotation = 0;
    return 'landed';
  }

  placeDynamite({ weaponType, weaponDef }) {
    const beetle = this.activeBeetle;
    const x = beetle.position.x;
    const y = beetle.position.y;
    const delayTicks = Math.round(weaponDef.explosionDelay / 1000 * SIM_HZ);

    this.phase = 'escaping';
    const fuse = {
      id: this.nextEntityId++, weaponType, kind: 'placed',
      x, y, rotation: 0, countdown: Math.ceil(delayTicks / SIM_HZ)
    };
    this.projectiles.push(fuse);
    this.emit('projectileAdded', { id: fuse.id, weaponType, kind: 'placed', x, y });

    let tick = 0;
    this.addTask(() => {
      tick++;
      fuse.countdown = Math.max(1, Math.ceil((delayTicks - tick) / SIM_HZ));
      if (tick < delayTicks) return false;

      this.removeProjectile(fuse);
      this.explode(x, y, weaponDef, weaponType);
      this.endTurn();
      return true;
    });
  }

  fireProjectile(shot) {
    const { weaponType, weaponDef, angle, power } = shot;
    const beetle = this.activeBeetle;
    if (!beetle || this.phase === 'gameOver') return;
    if (weaponDef.cluster) {
      this.fireClusterBomb(shot);
      return;
    }

    const rng = new DeterministicRandom(this.turnSeed);
    const startX = beetle.position.x;
    const startY = beetle.position.y - beetle.height;

    const result = Physics.simulateShot(
      startX, startY, angle, power, weaponDef.maxVelocity,
      this.terrain, this.physicsTargets(), rng, weaponDef, this.surface
    );

    const isTimed = weaponDef.delayedExplosion && !weaponDef.explodeOnImpact;
    const delayTicks = isTimed ? Math.round(weaponDef.explosionDelay / 1000 * SIM_HZ) : 0;
    if (isTimed) this.phase = 'escaping';

    const projectile = {
      id: this.nextEntityId++, weaponType, kind: 'flying',
      x: startX, y: startY, rotation: 0,
      countdown: isTimed ? Math.ceil(delayTicks / SIM_HZ) : null
    };
    this.projectiles.push(projectile);
    this.emit('projectileAdded', { id: projectile.id, weaponType, kind: 'flying', x: startX, y: startY });

    // Un punto della traiettoria (calcolata a 1/60 s) per passo
    const trajectory = result.trajectory;
    const lastIndex = trajectory.length - 1;
    let tick = 0;

    this.addTask(() => {
      tick++;
      const pointIndex = Math.min(tick, lastIndex);
      const point = trajectory[pointIndex];
      const prevPoint = pointIndex > 0 ? trajectory[pointIndex - 1] : point;
      const finished = tick >= lastIndex;
      const restPoint = finished && result.impactPoint ? result.impactPoint : point;

      projectile.x = restPoint.x;
      projectile.y = restPoint.y;
      if (point.event === 'bounce' && pointIndex === tick) {
        // Rimbalzo: forza 0..1 (1 = colpo pieno), per il colpo più o meno forte
        const strength = Math.min(1, Math.round(point.impactSpeed / weaponDef.maxVelocity * 100) / 100);
        this.emit('bounced', {
          id: projectile.id, weaponType, x: point.x, y: point.y,
          bounce: point.bounceCount, strength
        });
      }
      if (point.burnout && pointIndex === tick) {
        // Razzo: la spinta cala, da qui cade ad arco (la fiamma si spegne)
        this.emit('rocketBurnout', { id: projectile.id, x: point.x, y: point.y });
      }
      if (point.x !== prevPoint.x || point.y !== prevPoint.y) {
        projectile.rotation = Math.atan2(point.y - prevPoint.y, point.x - prevPoint.x);
      }

      if (isTimed) {
        projectile.countdown = Math.max(1, Math.ceil((delayTicks - tick) / SIM_HZ));
        if (tick >= delayTicks && (!finished || result.impactPoint)) {
          // Miccia finita: esplode dove si trova
          this.removeProjectile(projectile);
          this.explode(restPoint.x, restPoint.y, weaponDef, weaponType);
          this.endTurn();
          return true;
        }
        // Granata ferma: aspetta la fine della miccia
        if (!finished || result.impactPoint) return false;
      }

      if (!finished) return false;

      this.removeProjectile(projectile);
      if (result.impactPoint) {
        // La pallina di cacca lanciata lontano arriva sfaldata e più larga
        const radius = explosionRadiusFor(weaponType, weaponDef, startX, result.impactPoint.x);
        const crumble = weaponType === WeaponType.POOP_BALL ? poopCrumble(result.impactPoint.x - startX) : 0;
        this.explode(result.impactPoint.x, result.impactPoint.y, weaponDef, weaponType, { radius, crumble });
        this.afterTicks(EXPLOSION_SETTLE_TICKS, () => this.whenSettled(() => this.endTurn()));
      } else {
        // Fuori dallo schermo
        this.emit('shotMissed', {});
        this.endTurn();
      }
      return true;
    });
  }

  /**
   * Bomba a grappolo: vola fino al punto più alto (o finché tocca qualcosa),
   * poi si apre e libera le bombette (vedi Cluster.js)
   */
  fireClusterBomb({ weaponType, weaponDef, angle, power }) {
    const beetle = this.activeBeetle;
    const startX = beetle.position.x;
    const startY = beetle.position.y - beetle.height;
    const result = Physics.simulateShot(
      startX, startY, angle, power, weaponDef.maxVelocity,
      this.terrain, this.physicsTargets(), null, weaponDef, this.surface
    );
    const burst = findClusterBurst(result, weaponDef.cluster.burstMinTicks, this.terrain);
    const trajectory = result.trajectory;
    const lastIndex = burst ? burst.index : trajectory.length - 1;

    const projectile = {
      id: this.nextEntityId++, weaponType, kind: 'flying',
      x: startX, y: startY, rotation: 0, countdown: null
    };
    this.projectiles.push(projectile);
    this.emit('projectileAdded', { id: projectile.id, weaponType, kind: 'flying', x: startX, y: startY });

    let tick = 0;
    this.addTask(() => {
      tick++;
      const point = trajectory[Math.min(tick, lastIndex)];
      projectile.x = point.x;
      projectile.y = point.y;
      if (tick < lastIndex) return false;

      this.removeProjectile(projectile);
      if (!burst) {
        this.emit('shotMissed', {});
        this.endTurn();
      } else {
        this.burstCluster(burst, weaponDef, weaponType);
      }
      return true;
    });
  }

  /**
   * La bomba si apre: le bombette cadono e ognuna esplode dove tocca
   */
  burstCluster(burst, weaponDef, weaponType) {
    const start = burst.onImpact ? liftOutOfTerrain(this.terrain, burst.x, burst.y) : burst;
    this.emit('clusterBurst', { x: start.x, y: start.y, weaponType });

    const world = {
      terrain: this.terrain, targets: null,
      waterLevel: this.waterLevel, width: this.width, height: this.height
    };
    const live = spawnBomblets({ ...burst, x: start.x, y: start.y }, clusterSeed(this.turnSeed), weaponDef.cluster.count)
      .map((state, index) => {
        const projectile = {
          id: this.nextEntityId++, weaponType, kind: 'bomblet',
          x: state.x, y: state.y, rotation: 0, countdown: null
        };
        this.projectiles.push(projectile);
        this.emit('projectileAdded', { id: projectile.id, weaponType, kind: 'bomblet', x: state.x, y: state.y });
        return { state, projectile, index };
      });

    let anyHit = false;
    let remaining = live;
    this.addTask(() => {
      world.targets = this.physicsTargets();
      remaining = remaining.filter(({ state, projectile, index }) => {
        const outcome = stepBomblet(state, world);
        projectile.x = state.x;
        projectile.y = state.y;
        projectile.rotation = Math.atan2(state.vy, state.vx);
        if (!outcome) return true;

        this.removeProjectile(projectile);
        if (outcome.type === 'impact') {
          const hits = this.explode(outcome.x, outcome.y, weaponDef, weaponType, { salt: index + 1, bomblet: true });
          if (hits.length > 0) anyHit = true;
          world.targets = this.physicsTargets(); // qualcuno può essere stato spinto o ucciso
        } else if (outcome.type === 'water') {
          this.emit('splash', { x: outcome.x, y: outcome.y });
        }
        return false;
      });
      if (remaining.length > 0) return false;

      this.emit('clusterFinished', { anyHit });
      this.afterTicks(EXPLOSION_SETTLE_TICKS, () => this.whenSettled(() => this.endTurn()));
      return true;
    });
  }

  removeProjectile(projectile) {
    this.projectiles = this.projectiles.filter(p => p !== projectile);
    this.emit('projectileRemoved', { id: projectile.id });
  }

  /**
   * Bersagli nel formato di Physics (che non conosce Beetle)
   */
  physicsTargets() {
    return this.beetles.map(b => ({
      x: b.position.x,
      y: b.position.y,
      width: b.width,
      height: b.height,
      isAlive: b.isAlive(),
      maxHp: b.maxHealth,
      hp: b.health,
      id: b.id,
      beetle: b,
      takeDamage: (dmg) => b.takeDamage(dmg)
    }));
  }

  /**
   * Esplosione: cratere, casse, danni, punti e spinta
   */
  explode(x, y, weaponDef, weaponType, { salt = 0, bomblet = false, radius = weaponDef.explosionRadius, crumble = 0 } = {}) {

    // Cratere frastagliato: il seme dipende da partita e passo (e, per più
    // esplosioni nello stesso passo, da `salt`), quindi è sempre lo stesso
    // a parità di input (replay identici)
    const crater = this.terrain.excavate(x, y, radius, this.seed + this.tick * 7919 + salt * 104729);
    this.emit('terrainChanged', { x, y, radius: crater.maxRadius });

    // La terra rimasta sospesa nel vuoto cade giù (vedi TerrainMask.settleFloating)
    // e le rocce di marmo scoperte si staccano e rotolano
    const crushes = this.settleTerrain(crater);

    const damages = Physics.applyExplosionDamage(x, y, radius, this.physicsTargets(), weaponDef);
    const attacker = this.scoringBeetle();
    const hits = [];

    for (const { beetle: target, damage, percent, knockbackMultiplier } of damages) {
      const beetle = target.beetle;
      const enemy = attacker && beetle.team_id !== attacker.team_id;
      // Chi viene sbalzato dall'ufo e poi annega o vola via: è colpa dell'ufo
      beetle.blastedByUfo = this.outsiderBlast;

      // Punti all'attaccante per i danni agli avversari, +500 per uccisione
      if (enemy) attacker.addScore(Math.round(percent * 100));
      if (beetle.isDead() && enemy) attacker.addScore(500);

      // Spinta proporzionale al danno e al moltiplicatore dell'arma
      if (beetle.isAlive()) {
        const dx = beetle.position.x - x;
        const dy = beetle.position.y - y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 0) {
          const force = (percent / 100) * 50 * (knockbackMultiplier || 1.0);
          const vx = (dx / dist) * force * 4;
          const vy = Math.min((dy / dist) * force * 4, 0) - force * 2;
          // Spinto così forte da uscire dallo schermo: è perso (vedi flyOff)
          this.physics.launch(beetle, vx, vy, { canLeave: true });
        }
      } else {
        beetle.airborne = false;
        beetle.vx = 0;
        beetle.vy = 0;
      }

      hits.push({ beetleId: beetle.id, damage, percent, killed: beetle.isDead() });
    }

    // Le pietre libere vicine vengono scagliate via dal botto
    this.blastRocks(x, y, radius, weaponDef);
    // e le formiche vicine muoiono
    if (this.ants) {
      const dead = this.ants.blast(x, y, radius);
      if (dead.length > 0) {
        // Punti a chi le ha uccise (anche con un colpo ai suoi; l'ufo non prende punti)
        const points = attacker ? ANT_KILL_POINTS * dead.length : 0;
        if (attacker) attacker.addScore(points);
        this.emit('antsKilled', { ids: dead.map(a => a.id), x, y, count: dead.length, points, beetleId: attacker ? attacker.id : null });
      }
    }

    this.emit('explosion', { x, y, radius, weaponType, hits, bomblet, crumble: Math.round(crumble * 100) / 100 });

    // Terra e marmo caduti addosso (dopo il botto: chi è già morto non conta)
    for (const crush of crushes) this.crushBeetle(crush.beetle, crush.percent, crush.material);
    return hits;
  }

  // --- Frane e rocce di marmo ------------------------------------------

  /**
   * Dopo un cambiamento del terreno in `region`: fa cadere la terra sospesa,
   * stacca le rocce di marmo che possono muoversi (e fa cadere quello che
   * stava appoggiato sopra di loro). Restituisce chi è stato schiacciato
   * dalle frane, senza ancora togliere la vita.
   */
  settleTerrain(region) {
    const crushes = [];
    let regions = [region];
    for (let round = 0; round < 6 && regions.length > 0; round++) {
      const next = [];
      for (const area of regions) {
        const { falls, dust } = this.terrain.settleFloating(area);
        if (falls.length || dust.length) this.emit('terrainFell', { falls, dust });
        for (const fall of falls) {
          for (const beetle of this.beetles) {
            if (!beetle.isAlive()) continue;
            const { percent, marble } = fallCrushPercent(fall, beetle, this.terrain);
            if (percent > 0) crushes.push({ beetle, percent, material: marble > 0 ? 'marmo' : 'terra' });
          }
        }

        // Le rocce toccate dal buco o dalla frana
        const touched = [area, ...falls.map(f => ({ minX: f.minX, minY: f.minY, maxX: f.maxX, maxY: f.maxY + f.dy }))];
        for (const zone of touched) {
          for (const rock of this.rocks.wake(zone)) {
            if (rock.crumbled) {
              // La terra che teneva la roccia si è sbriciolata
              const r = Math.max(rock.width, rock.height) / 2 + 4;
              this.emit('terrainChanged', { x: rock.ax + rock.width / 2, y: rock.ay + rock.height / 2, radius: r });
            }
            this.emitRockLifted(rock);
            // Quello che stava sopra la roccia ora è sospeso
            next.push({ minX: rock.ax - 1, minY: rock.ay - 1, maxX: rock.ax + rock.width + 1, maxY: rock.ay + rock.height + 1 });
          }
        }
      }
      regions = next;
    }
    this.crates.onTerrainChanged();

    // Uno scarafaggio schiacciato da più pezzi: si somma
    const total = new Map();
    for (const c of crushes) {
      const prev = total.get(c.beetle);
      total.set(c.beetle, prev
        ? { beetle: c.beetle, percent: Math.min(100, prev.percent + c.percent), material: prev.material === 'marmo' ? 'marmo' : c.material }
        : c);
    }
    return [...total.values()];
  }

  /** Una roccia si è staccata dal terreno: da ora la scena la disegna a parte */
  emitRockLifted(rock) {
    this.emit('rockLifted', {
      id: rock.id, pixels: rock.from, count: rock.count,
      minX: rock.ax, minY: rock.ay, width: rock.width, height: rock.height,
      cx: rock.cx, cy: rock.cy
    });
  }

  /**
   * Il botto scaglia via le pietre libere vicine (vedi RockField.blast)
   */
  blastRocks(x, y, radius, weaponDef) {
    const thrown = this.rocks.blast(x, y, radius, weaponDef.knockbackMultiplier || 1);
    for (const rock of thrown) {
      if (!rock.justLifted) continue;
      rock.justLifted = false;
      this.emitRockLifted(rock);
    }
    if (thrown.length > 0) this.emit('rocksThrown', { count: thrown.length });
  }

  /**
   * Massi di marmo che cadono e rotolano: un passo
   */
  updateRocks() {
    if (this.rocks.moving.length === 0) return;
    const { crushes, landed, sank, bumps } = this.rocks.step(this.beetles);

    for (const bump of bumps) this.emit('rockBump', bump);
    for (const { rock, beetle, percent } of crushes) {
      // Se sopravvive viene spinto via nella direzione del masso
      const push = { vx: Math.sign(rock.vx || 1) * 120, vy: -180 };
      this.crushBeetle(beetle, percent, 'marmo', push);
    }
    for (const rock of sank) {
      this.emit('rockSank', { id: rock.id, x: rock.ax + rock.cx, y: this.waterLevel });
    }
    for (const done of landed) {
      this.emit('rockLanded', {
        id: done.rock.id, from: done.from, to: done.to, quarter: done.quarter,
        minX: done.minX, minY: done.minY, maxX: done.maxX, maxY: done.maxY
      });
    }
    if (landed.length || sank.length) this.crates.onTerrainChanged();
  }

  // --- Ufo ------------------------------------------------------------

  /**
   * Chi prende i punti per danni e uccisioni: lo scarafaggio di turno,
   * ma non per il candelotto dell'ufo (i suoi botti non sono di nessuno)
   */
  scoringBeetle() {
    return this.outsiderBlast ? null : this.activeBeetle;
  }

  /**
   * Passa un ufo (vedi Ufo.js): attraversa il cielo e, quando è sopra lo
   * scarafaggio attivo della squadra (con un piccolo errore), sgancia un
   * candelotto. Il candelotto cade fino al terreno ed esplode dopo 5 s come
   * la dinamite normale. Il gioco intanto continua.
   */
  startUfoRaid() {
    // Contro chi: la squadra di turno, poi l'altra
    const team = this.ufoTeam === null ? this.activeBeetle.team_id : this.ufoTeam;
    const target = team === this.activeBeetle.team_id ? this.activeBeetle : this.nextBeetleOf(team);
    const rng = this.ufoRng;
    const dir = rng.nextBool() ? 1 : -1; // 1: entra da sinistra
    const error = Math.round(rng.nextFloat(-UFO_AIM_ERROR, UFO_AIM_ERROR) * 10) / 10;

    const ufo = {
      x: dir > 0 ? -UFO_HALF_WIDTH : this.width + UFO_HALF_WIDTH,
      y: UFO_Y, dir, team, error, flying: true, dropped: false, bomb: null,
      targetId: target ? target.id : null
    };
    this.ufo = ufo;
    this.emit('ufoArrived', { dir, team, bombs: 1, targetId: ufo.targetId });

    const weaponType = WeaponType.DYNAMITE;
    const weaponDef = WeaponDefinitions[weaponType];
    const fuseTicks = Math.round(weaponDef.explosionDelay / 1000 * SIM_HZ);
    const speed = UFO_SPEED / SIM_HZ;
    // Cade vicino agli scarafaggi senza fermarsi su di loro: si ferma sul terreno
    const world = { terrain: this.terrain, beetles: [], waterLevel: this.waterLevel, height: this.height };

    this.addTask(() => {
      if (this.phase === 'gameOver') return true;

      // L'ufo avanza e sgancia quando è sopra il bersaglio (che intanto può muoversi)
      if (ufo.flying) {
        ufo.x += dir * speed;
        const victim = ufo.targetId ? this.getBeetle(ufo.targetId) : null;
        if (!ufo.dropped && victim && victim.isAlive()) {
          const aimX = Math.max(4, Math.min(this.width - 4, victim.position.x + ufo.error));
          if (dir * (ufo.x - aimX) >= 0 && ufo.x > 2 && ufo.x < this.width - 2) {
            ufo.dropped = true;
            const bomb = {
              id: this.nextEntityId++, weaponType, kind: 'ufoBomb',
              x: Math.round(ufo.x * 10) / 10, y: ufo.y + 12, vy: 0, rotation: 0,
              countdown: Math.ceil(fuseTicks / SIM_HZ), fuse: -1, landed: false
            };
            ufo.bomb = bomb;
            this.projectiles.push(bomb);
            this.emit('projectileAdded', { id: bomb.id, weaponType, kind: 'ufoBomb', x: bomb.x, y: bomb.y });
            this.emit('ufoDropped', { id: bomb.id, x: bomb.x, team, targetId: victim.id });
          }
        }
        const gone = dir > 0 ? ufo.x > this.width + UFO_HALF_WIDTH : ufo.x < -UFO_HALF_WIDTH;
        if (gone) {
          ufo.flying = false;
          this.emit('ufoLeft', { team });
        }
      }

      // Il candelotto: cade, poi la miccia brucia per 5 s (se il terreno
      // sotto sparisce ricomincia a cadere)
      const bomb = ufo.bomb;
      if (bomb && !ufo.dodged) this.tryStartUfoDodge(ufo);
      if (bomb) {
        const outcome = this.stepDroppedBomb(bomb, world);
        if (outcome === 'water') ufo.bomb = null;
        else if (outcome === 'landed') this.emit('ufoBombLanded', { id: bomb.id, x: bomb.x, y: bomb.y });
        if (ufo.bomb) {
          bomb.fuse++;
          bomb.countdown = Math.max(1, Math.ceil((fuseTicks - bomb.fuse) / SIM_HZ));
          if (bomb.fuse >= fuseTicks) {
            this.removeProjectile(bomb);
            ufo.bomb = null;
            this.ufoExplode(bomb.x, bomb.y, weaponDef, weaponType);
            if (this.phase === 'gameOver') return true;
            if (this.ufoDodge) {
              this.afterTicks(EXPLOSION_SETTLE_TICKS, () => this.whenSettled(() => this.endUfoDodge()));
            }
          }
        }
      }

      if (ufo.flying || ufo.bomb) return false;
      this.finishUfoRaid();
      return true;
    });
  }

  /**
   * Il candelotto è caduto vicino a uno scarafaggio che non sta giocando:
   * il turno si sospende (tempo fermo) e lui può muoversi per scappare,
   * comandato da chi gioca con la sua squadra, finché il candelotto non
   * è esploso. Comincia solo mentre chi è di turno sta mirando (non durante
   * un colpo o un salto); altrimenti riprova al passo dopo.
   */
  tryStartUfoDodge(ufo) {
    const target = ufo.targetId ? this.getBeetle(ufo.targetId) : null;
    const active = this.activeBeetle;
    if (!target || !target.isAlive() || target === active) {
      ufo.dodged = true; // chi è di turno può già muoversi
      return;
    }
    if (this.phase !== 'aiming' || !active || this.isJumping || active.airborne || this.isTurnTransitioning) return;

    ufo.dodged = true;
    this.ufoDodge = { active, teamId: this.teamId, turnTimeLeft: this.turnTimeLeft, beetleId: target.id };
    this.walkSpeed = 0;
    this.teamId = target.team_id;
    this.activeBeetle = target;
    this.beetles.forEach(b => { b.isActive = b === target; });
    this.phase = 'escaping';
    this.emit('ufoDodgeStarted', { beetleId: target.id, team: target.team_id, pausedBeetleId: active.id });
  }

  /**
   * Il candelotto è esploso: riprende il turno sospeso, con il tempo che
   * aveva. Se chi stava giocando è morto, gioca il suo compagno di squadra.
   */
  endUfoDodge() {
    const dodge = this.ufoDodge;
    if (!dodge || this.phase === 'gameOver') return;
    this.ufoDodge = null;
    if (this.isJumping) this.finishJump();
    this.isJumping = false;
    this.walkSpeed = 0;
    this.teamId = dodge.teamId;
    this.activeBeetle = dodge.active;
    this.beetles.forEach(b => { b.isActive = b === dodge.active; });
    this.turnTimeLeft = dodge.turnTimeLeft;
    this.phase = 'aiming';
    this.emit('ufoDodgeEnded', { beetleId: dodge.beetleId });
    if (!dodge.active.isAlive()) {
      this.handOverToMate(dodge.active);
      return;
    }
    this.emit('turnResumed', { beetleId: dodge.active.id, turn: this.turn, team: this.teamId });
  }

  /**
   * Il botto del candelotto dell'ufo: nessuno prende punti
   */
  ufoExplode(x, y, weaponDef, weaponType) {
    this.outsiderBlast = true;
    const hits = this.explode(x, y, weaponDef, weaponType, { salt: 17 });
    this.outsiderBlast = false;
    for (const hit of hits) {
      const beetle = this.getBeetle(hit.beetleId);
      if (hit.killed) this.ufoKilled(beetle);
      if (this.phase === 'gameOver') return;
    }
  }

  /**
   * L'ufo ha ucciso `beetle`. Se era l'ultimo della squadra nessuno vince e
   * il livello si ripete. Se stava giocando, tocca subito al compagno di
   * squadra (con il tempo del turno pieno).
   */
  ufoKilled(beetle) {
    if (this.phase === 'gameOver') return;
    beetle.blastedByUfo = false;
    if (!this.beetles.some(b => b.team_id === beetle.team_id && b.isAlive())) {
      this.ufoWon = true;
      this.endGame();
      return;
    }
    if (beetle !== this.activeBeetle) return;
    if (this.isJumping) this.finishJump();
    this.isJumping = false;
    this.walkSpeed = 0;
    if (this.phase !== 'aiming') return; // aveva già tirato: il turno finisce come sempre
    this.handOverToMate(beetle);
  }

  /**
   * Lo scarafaggio di turno è morto per l'ufo prima di tirare: gioca subito
   * il compagno di squadra, con il tempo pieno
   */
  handOverToMate(beetle) {
    const mate = this.nextBeetleOf(beetle.team_id);
    if (!mate) {
      this.endTurn();
      return;
    }
    this.teamId = beetle.team_id;
    this.teamElement[beetle.team_id] = mate.team_element;
    this.turnTimeLeft = TURN_TIME_MS;
    this.timerPaused = false;
    this.phase = 'aiming';
    this.beginTurn();
  }

  /**
   * Finito il passaggio (candelotto esploso): quando torna l'ufo
   */
  finishUfoRaid() {
    this.ufoLastTeam = this.ufo.team;
    this.ufo = null;
    this.ufoPasses++;

    // Il prossimo passaggio: dopo 10-30 s per l'altra squadra,
    // poi di nuovo dopo il tempo iniziale per la squadra di turno
    const firstOfPair = this.ufoPasses % 2 === 1;
    const wait = firstOfPair
      ? this.ufoRng.nextInt(UFO_RETURN_MIN_S, UFO_RETURN_MAX_S + 1)
      : ufoFirstDelaySeconds(this.level);
    this.nextUfoTick = this.tick + wait * SIM_HZ;
    this.ufoTeam = firstOfPair ? 1 - this.ufoLastTeam : null;
  }

  // --- Formiche ------------------------------------------------------

  /**
   * Le formiche vanno verso lo scarafaggio di turno e mordono (vedi Ants.js)
   */
  updateAnts() {
    if (!this.ants || this.phase === 'gameOver') return;
    if (this.antsWave === 0 && this.tick >= this.antsStartTick && this.activeBeetle) this.antsEnter();
    if (this.ants.ants.length === 0) return;
    // Mentre uno scappa dal candelotto dell'ufo il turno è sospeso: non mordono
    const active = this.ufoDodge ? this.ufoDodge.active : this.activeBeetle;
    const target = active && active.isAlive() ? active : null;
    // Mordono SOLO lo scarafaggio di turno e solo prima che spari:
    // dopo il colpo, tra un turno e l'altro o mentre passa l'ufo non mordono
    const turnInProgress = !this.ufoDodge && !this.isTurnTransitioning && ANT_BITE_PHASES.has(this.phase);
    for (const { ant, beetle } of this.ants.step(target, turnInProgress)) {
      this.antBite(ant, beetle);
      if (this.phase === 'gameOver') return;
    }
  }

  /**
   * Morso di formica: -1% della vita massima (ANT_BITE_PERCENT). Nessuno prende punti.
   * Se muore l'ultimo scarafaggio della squadra di turno nessuno vince
   * e il livello si ripete.
   */
  antBite(ant, beetle) {
    if (!beetle.isAlive()) return;
    const damage = Math.ceil(beetle.maxHealth * ANT_BITE_PERCENT / 100);
    beetle.takeDamage(damage);
    const killed = beetle.isDead();
    this.emit('antBite', { antId: ant.id, beetleId: beetle.id, damage, percent: ANT_BITE_PERCENT, killed });
    if (!killed) return;

    beetle.airborne = false;
    beetle.vx = 0;
    beetle.vy = 0;

    const turnTeam = this.activeBeetle ? this.activeBeetle.team_id : this.teamId;
    const teamLeft = this.beetles.some(b => b.team_id === turnTeam && b.isAlive());
    if (beetle.team_id === turnTeam && !teamLeft) {
      this.antsWon = true;
      this.endGame();
      return;
    }
    if (beetle === this.activeBeetle) {
      if (this.isJumping) this.finishJump();
      if (this.phase === 'aiming') this.endTurn();
    }
  }

  /**
   * Terra o marmo addosso: toglie `percent` della vita massima
   */
  crushBeetle(beetle, percent, material, push = null) {
    if (!beetle.isAlive() || percent <= 0 || this.phase === 'gameOver') return;
    const damage = Math.ceil(beetle.maxHealth * percent / 100);
    beetle.takeDamage(damage);

    // Punti all'attaccante come per le esplosioni
    const attacker = this.scoringBeetle();
    const enemy = attacker && beetle.team_id !== attacker.team_id;
    if (enemy) attacker.addScore(percent);
    if (enemy && beetle.isDead()) attacker.addScore(500);

    if (beetle.isDead()) {
      beetle.airborne = false;
      beetle.vx = 0;
      beetle.vy = 0;
    } else if (push) {
      this.physics.launch(beetle, push.vx, push.vy, { canLeave: true });
    }
    this.emit('crushed', { beetleId: beetle.id, damage, percent, material, killed: beetle.isDead() });

    if (beetle.isDead() && this.outsiderBlast) {
      this.ufoKilled(beetle);
      return;
    }
    if (beetle.isDead() && beetle === this.activeBeetle && this.phase === 'aiming') this.endTurn();
  }
}
