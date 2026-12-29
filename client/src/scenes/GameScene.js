import { TerrainRenderer } from '../terrain/TerrainRenderer.js';
import { renderGardenBackground } from '../terrain/BackgroundRenderer.js';
import { WeatherView } from '../views/WeatherView.js';
import { SeaView } from '../views/SeaView.js';
import { AimController } from '../input/AimController.js';
import { TouchControls, enterFullscreenOnTouch } from '../input/TouchControls.js';
import { DeterministicRandom } from '../utils/DeterministicRandom.js';
import { SoundManager } from '../managers/SoundManager.js';
import { WeaponSelector, WeaponDefinitions, WeaponType, poopCrumble } from '../weapons/WeaponSystem.js';
import { GameSimulation, SIM_DT, SIM_HZ } from '../sim/GameSimulation.js';
import { BeetleView } from '../views/BeetleView.js';
import { CrateView } from '../views/CrateView.js';
import { AntView } from '../views/AntView.js';
import { MindForceView } from '../views/MindForce.js';
import { createBalloon, createSmallBomb, RifleView } from '../views/Balloon.js';
import { UfoView } from '../views/UfoView.js';
import { ReplayRecorder, ReplayPlayer, validateReplay } from '../sim/Replay.js';
import { ComputerPlayer, Difficulty, DIFFICULTY_SETTINGS } from '../sim/ComputerPlayer.js';
import { SoundPanel } from '../ui/SoundPanel.js';
import { createDungBall, DUNG_BALL_RADIUS } from '../views/DungBall.js';
import { OnlinePanel } from '../ui/OnlinePanel.js';
import { LockstepSession, CATCH_UP_SLACK } from '../net/LockstepSession.js';
import { roomCodeFromUrl } from '../net/OnlineConnection.js';
import {
  newSeries, normalizeSeries, levelResult, advanceSeries, levelsWon, seriesLeader, seriesWinner, withPlayers, nextLevelSeed, teamScores, signed
} from '../sim/Series.js';

const MAX_TICKS_PER_FRAME = 15;
/** Crediti mostrati nella schermata iniziale e nel menu (testo esatto voluto dall'autore) */
export const CREDIT_TEXT = 'Scravagghi is a open source game by Aldo Prinzi';

// Modalità di gioco: due giocatori sullo stesso PC, oppure contro il computer
export const GameMode = {
  TWO_PLAYERS: 'due',
  ONLINE: 'online', // contro un giocatore su un altro computer (vedi net/LockstepSession.js)
  ...Difficulty // 'facile' | 'medio' | 'difficile' = contro il computer
};
const COMPUTER_TEAM = 1;
/** Pannello del turno: al centro, sotto il titolo (x si calcola in updateUI) */
const HUD_TURN = Object.freeze({ x: 500, y: 60, gap: 10 });
/** Riga "Livello · Punti": in alto a sinistra, più in alto del turno */
const HUD_SERIES_Y = 12; // il computer gioca con il Team Rosso
/** Chiave della scena con l'animazione "Come si gioca" (scenes/HowToPlayScene.js) */
export const HOW_TO_PLAY_KEY = 'HowToPlayScene';
/** Online: ogni quanto si manda all'avversario dove si sta mirando (ms) */
const AIM_SEND_EVERY_MS = 120;
/** Online: dopo quanto si avvisa che si aspetta l'avversario (ms) */
const WAITING_NOTICE_MS = 1500;
/** Il link con ?stanza= apre il pannello online una volta sola */
let inviteLinkUsed = false;

/**
 * Scena principale: disegna la partita e raccoglie l'input.
 *
 * Le regole e la fisica stanno in sim/GameSimulation.js, che non conosce
 * Phaser. Questa scena:
 * - a ogni fotogramma fa avanzare la simulazione dei passi fissi necessari,
 *   passandole lo stato dei tasti;
 * - traduce i tasti in azioni (salto, colpo, scelta arma) per la simulazione;
 * - legge gli eventi della simulazione per effetti, suoni e interfaccia.
 *
 * Contro il computer, nei turni del Team Rosso l'input arriva da
 * sim/ComputerPlayer.js invece che dalla tastiera.
 *
 * Online, nei turni dell'avversario l'input arriva dalla rete
 * (net/LockstepSession.js): i due browser giocano la stessa simulazione.
 */
export class GameScene extends Phaser.Scene {
  /**
   * @param {object} [config] - configurazione della scena (le sottoclassi, come
   *   HowToPlayScene, passano la loro chiave)
   */
  constructor(config = { key: 'GameScene' }) {
    super(config);
  }

  /**
   * Carica gli asset (audio manifest e file)
   */
  preload() {
    console.log('📦 Loading assets...');

    // Inizializza sound manager
    this.soundManager = new SoundManager(this);

    // Fase 1: Carica il manifest JSON
    this.soundManager.preload();

    // Fase 2: Quando il JSON è caricato, carica i file audio
    this.load.once('filecomplete-json-sounds-manifest', () => {
      console.log('📋 Manifest loaded, loading audio files...');
      this.soundManager.loadSoundFiles();

      // Avvia il caricamento dei file audio
      this.load.start();
    });
  }

  /**
   * @param {object} [data]
   * @param {object} [data.replay] - registro da rivedere invece di una partita nuova
   * @param {string} [data.mode] - modalità (GameMode); senza, si mostra la schermata iniziale
   * @param {boolean} [data.showMenu] - senza modalità: apre subito il menu (tasto M)
   * @param {number} [data.seed] - campo di gioco da usare (altrimenti ?seed=N o uno nuovo)
   * @param {object} [data.online] - partita online: { connection, localTeam, seed, code }
   * @param {object} [data.series] - serie di livelli in corso (sim/Series.js): livello e punti
   * @param {boolean} [data.allWeapons] - tutte le armi anche al livello 1 (demo "Come si gioca")
   */
  create(data = {}) {
    console.log('🎮 GameScene created');

    if (this.soundManager) {
      this.soundManager.create();
      this.events.once('shutdown', () => this.soundManager.destroy());
    }
    this.soundPanel = null;

    this.gameWidth = 1200;
    this.gameHeight = 600;

    // La partita vera e propria: nuova (e registrata) oppure rivista da un registro
    this.replayPlayer = null;
    this.recorder = null;
    this.replayLabel = null;
    this.replayEnded = false;
    this.online = null;
    this.lockstep = null;
    this.onlinePanel = null;

    // Serie di livelli: il punteggio delle squadre continua da un livello all'altro.
    // Un registro caricato da file porta con sé il suo livello.
    // Il livello serve già alla simulazione: dal livello 3 entrano le formiche.
    this.series = normalizeSeries(data.series || (data.replay && data.replay.series) || this.seriesFromUrl(data));
    // Anche i colpi rimasti dal livello precedente: le armi non si ricaricano
    const { level, ammo } = this.series;
    if (data.replay) {
      this.replayPlayer = new ReplayPlayer(data.replay);
      this.sim = this.replayPlayer.createSimulation();
      this.gameSeed = data.replay.seed;
    } else if (data.online) {
      // Online: la mappa la sceglie chi ha creato la stanza
      this.gameSeed = data.online.seed;
      this.sim = new GameSimulation({ seed: this.gameSeed, width: this.gameWidth, height: this.gameHeight, level, ammo });
      this.recorder = new ReplayRecorder(this.sim);
      this.setupOnline(data.online);
    } else {
      // ?seed=123 nell'URL ripete la stessa mappa (utile per i test)
      const seedParam = Number(new URLSearchParams(window.location.search).get('seed'));
      if (Number.isFinite(data.seed) && data.seed > 0) this.gameSeed = data.seed;
      else this.gameSeed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Date.now();
      this.sim = new GameSimulation({
        seed: this.gameSeed, width: this.gameWidth, height: this.gameHeight, meteo: this.weatherOverride(data), level,
        scenario: this.scenarioOverride(data), ammo, allWeapons: !!data.allWeapons
      });
      this.recorder = new ReplayRecorder(this.sim);
    }
    this.simAccumulator = 0;

    this.levelResult = null;
    this.endScreen = null;
    this.endStatusText = null;
    this.leavingLevel = false;
    if (this.recorder) this.recorder.series = normalizeSeries(this.series);

    // Modalità: dal menu, da una partita precedente (R) o da ?cpu=facile|medio|difficile
    this.mode = data.online ? GameMode.ONLINE : (data.mode === GameMode.ONLINE ? null : data.mode) || GameScene.modeFromUrl();
    this.computer = null;
    this.menu = null;
    this.titleScreen = null;

    // Grafica
    // Il tempo lo decide la simulazione (seed, o ?meteo nelle prove locali)
    this.weather = this.sim.weather;
    this.renderWormsBackground();
    this.terrainRenderer = new TerrainRenderer(this, this.sim.terrain, this.gameSeed, 'terrain', this.weather, this.sim.snowCover,
      this.sim.islands ? this.sim.waterLevel : null);
    this.weatherView = new WeatherView(this, this.weather, {
      width: this.gameWidth, height: this.gameHeight, waterLevel: this.sim.waterLevel,
      seed: this.gameSeed, terrain: this.sim.terrain,
      onThunder: (distance) => { if (this.soundManager) this.soundManager.onThunder(distance); }
    });
    // Isole: il mare in tempesta con le onde (solo grafica, vedi sim/Scenario.js)
    this.seaView = this.sim.islands ? new SeaView(this, {
      width: this.gameWidth, height: this.gameHeight, waterLevel: this.sim.waterLevel,
      seed: this.gameSeed, terrain: this.sim.terrain, intensity: this.weather.intensity, wind: this.weather.wind
    }) : null;
    this.beetleViews = new Map(this.sim.beetles.map(b => [b.id, new BeetleView(this, b)]));
    this.crateView = new CrateView(this);
    this.antView = this.sim.ants ? new AntView(this) : null;
    this.lastAntOuch = -Infinity;
    this.antsWarned = false;
    this.ufoView = this.sim.ufoActive ? new UfoView(this) : null;
    this.ufoWarned = false;
    this.projectileSprites = new Map();
    this.rifleView = new RifleView(this);
    this.mindView = new MindForceView(this);
    this.mindHeld = false; // SPAZIO (o il dito) tenuto premuto con la forza mentale
    this.balloonMessage = null;
    this.escapeMessage = null;

    // Tasti
    this.keys = {
      left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
      up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      down: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
      space: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      enter: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER),
      esc: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC),
      jump: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.C)
    };

    // Rimuovi i vecchi listener (necessario dopo scene.restart())
    Object.values(this.keys).forEach(key => {
      key.removeAllListeners('down');
      key.removeAllListeners('up');
    });

    // INVIO: selettore armi
    this.keys.enter.on('down', () => {
      if (!this.isHumanTurn()) return;
      if (this.sim.phase === 'aiming' && !this.isSelectingWeapon && this.sim.activeBeetle) {
        this.openWeaponSelector();
      }
    });

    // SPAZIO col palloncino in volo: fucilata (mira automatica).
    // La pressione che lascia andare il palloncino la gestisce AimController.
    this.keys.space.on('down', () => this.shootBalloon());
    // SPAZIO lasciato con la forza mentale: le rocce cadono
    this.keys.space.on('up', () => this.releaseMind());

    // C: salto
    this.keys.jump.on('down', () => {
      if (!this.isHumanTurn()) return;
      if (this.sim.canMove() && !this.isSelectingWeapon) {
        this.sendAction({ type: 'jump' });
      }
    });

    // Telefono / tablet: gesti col dito (diventano gli stessi input della tastiera)
    this.touchControls = new TouchControls(this);
    this.touchControls.create();

    this.aimController = new AimController(this);
    this.aimController.create();
    this.aimController.setKeys(this.keys);

    this.weaponSelector = new WeaponSelector(this);
    this.weaponSelector.create();
    this.weaponSelector.setKeys(this.keys);
    this.isSelectingWeapon = false;

    this.events.off('shot-fired', this.handleShot, this);
    this.events.on('shot-fired', this.handleShot, this);

    this.createUI();

    // Tasti della schermata finale: via quelli di una partita precedente
    ['keydown-R', 'keydown-P', 'keydown-S', 'keydown-L', 'keydown-M', 'keydown-N', 'keydown-Q', 'keydown-ENTER', 'keydown']
      .forEach(evt => this.input.keyboard.off(evt));

    // L: carica una registrazione salvata
    this.input.keyboard.on('keydown-L', () => {
      if (!this.lockstep) this.loadReplayFile();
    });

    if (this.replayPlayer) {
      this.replayLabel = this.add.text(this.gameWidth / 2, 110, '▶ REPLAY', {
        fontSize: '20px',
        fill: '#ffffff',
        fontStyle: 'bold',
        backgroundColor: '#aa0000cc',
        padding: { x: 12, y: 4 }
      });
      this.replayLabel.setOrigin(0.5);
      this.replayLabel.setDepth(150);
    }

    // ESC nel menu: torna alla schermata iniziale
    this.input.keyboard.off('keydown-ESC');
    this.input.keyboard.on('keydown-ESC', () => {
      if (this.menu && !this.onlinePanel && !this.soundPanel) this.showTitleScreen();
    });

    if (this.replayPlayer || this.mode) {
      this.startMatch();
    } else if (data.showMenu) {
      this.showModeMenu();
    } else if (roomCodeFromUrl() && !inviteLinkUsed) {
      // Link di invito (?stanza=ABCD): entra subito nella stanza
      inviteLinkUsed = true;
      this.showModeMenu();
      this.openOnlinePanel(roomCodeFromUrl());
    } else {
      this.showTitleScreen();
    }
    this.updateDebugInfo();
  }

  /**
   * ?cpu=facile|medio|difficile nell'URL: salta il menu (utile per i test)
   */
  /**
   * Prove locali: ?livello=N fa partire la serie dal livello N
   * (es. ?livello=3 per vedere subito le formiche). Non vale online né nella demo.
   */
  seriesFromUrl(data) {
    const series = newSeries();
    if (data.online || this.scene.key !== 'GameScene' || typeof window === 'undefined') return series;
    const level = Number(new URLSearchParams(window.location.search).get('livello'));
    if (Number.isInteger(level) && level > 1 && level < 1000) series.level = level;
    return series;
  }

  static modeFromUrl() {
    const cpu = new URLSearchParams(window.location.search).get('cpu');
    return cpu && DIFFICULTY_SETTINGS[cpu] ? cpu : null;
  }

  /**
   * Avvia la partita nella modalità scelta
   */
  startMatch() {
    this.closeMenus();
    this.setHudVisible(true);
    if (!this.replayPlayer) {
      // Le vite le hanno i giocatori, non il computer
      this.series = withPlayers(this.series, DIFFICULTY_SETTINGS[this.mode] ? COMPUTER_TEAM : null);
      if (this.recorder) this.recorder.series = normalizeSeries(this.series);
    }
    // In un replay gli input del computer sono già nel registro: niente IA
    if (!this.replayPlayer && DIFFICULTY_SETTINGS[this.mode]) {
      // Il computer impara: nei livelli successivi della serie parte già più bravo
      this.computer = new ComputerPlayer({ teamId: COMPUTER_TEAM, difficulty: this.mode, level: this.series.level });
    }
    this.sim.start();
    this.processSimEvents();
  }

  /**
   * Siamo nella schermata iniziale o nel menu? (la partita è ferma)
   */
  inMenus() {
    return !!(this.menu || this.titleScreen);
  }

  /**
   * Chiude schermata iniziale e menu, con i loro tasti
   */
  closeMenus() {
    if (this.menu) {
      this.menu.destroy(true);
      this.menu = null;
    }
    if (this.titleScreen) {
      this.titleScreen.destroy(true);
      this.titleScreen = null;
    }
    this.input.keyboard.off('keydown');
    this.input.off('pointerup', this.openMenuFromTitle, this);
  }

  /**
   * Mostra o nasconde le scritte della partita (turno, timer, arma, mirino)
   */
  setHudVisible(visible) {
    [this.turnText, this.timerText, this.seriesText, this.instructionsText, this.currentPlayerText, this.currentWeaponText]
      .forEach(el => { if (el) el.setVisible(visible); });
    if (this.aimController && !visible) this.aimController.setVisible(false);
  }

  /**
   * Schermata iniziale: l'animazione "Come si gioca" (HowToPlayScene) con
   * l'invito a cliccare. Clic (o INVIO / SPAZIO) apre il menu.
   * Se quella scena non c'è, resta la schermata fissa qui sotto.
   */
  showTitleScreen() {
    if (this.scene.key !== HOW_TO_PLAY_KEY && this.scene.get(HOW_TO_PLAY_KEY)) {
      this.scene.start(HOW_TO_PLAY_KEY);
      return;
    }
    this.showStaticTitleScreen();
  }

  /**
   * Schermata iniziale fissa: il campo di gioco già disegnato (mappa,
   * scarafaggi, titolo) e un invito a cliccare
   */
  showStaticTitleScreen() {
    this.closeMenus();
    this.setHudVisible(false);

    const cx = this.gameWidth / 2;
    const cy = this.gameHeight / 2;
    const screen = this.add.container(0, 0);
    screen.setDepth(260);

    const prompt = this.add.text(cx, cy - 20, this.isTouch() ? 'Tocca per giocare' : 'Clicca per giocare', {
      fontSize: '34px',
      fill: '#ffffff',
      fontStyle: 'bold',
      stroke: '#3d1a00',
      strokeThickness: 6
    }).setOrigin(0.5);
    screen.add(prompt);
    this.tweens.add({
      targets: prompt,
      alpha: { from: 1, to: 0.45 },
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    if (!this.isTouch()) screen.add(this.add.text(cx, cy + 22, 'oppure premi INVIO', {
      fontSize: '16px', fill: '#ffffff', stroke: '#000000', strokeThickness: 3
    }).setOrigin(0.5));

    screen.add(this.createCreditText());

    this.titleScreen = screen;
    // Sul rilascio del clic: il menu che si apre non riceve lo stesso clic
    this.input.on('pointerup', this.openMenuFromTitle, this);
    this.input.keyboard.on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') this.openMenuFromTitle();
    });
  }

  /**
   * Scritta dei crediti, in basso al centro (schermata iniziale e menu)
   */
  createCreditText() {
    return this.add.text(this.gameWidth / 2, this.gameHeight - 22, CREDIT_TEXT, {
      fontSize: '18px',
      fill: '#ffd700',
      fontStyle: 'bold',
      stroke: '#000000',
      strokeThickness: 4
    }).setOrigin(0.5);
  }

  openMenuFromTitle() {
    if (this.titleScreen) {
      enterFullscreenOnTouch(this);
      this.showModeMenu();
    }
  }

  /**
   * Menu iniziale: due giocatori o contro il computer (con difficoltà).
   * ESC torna alla schermata iniziale.
   */
  showModeMenu() {
    this.closeMenus();
    this.setHudVisible(false);
    const cx = this.gameWidth / 2;
    const cy = this.gameHeight / 2;
    const menu = this.add.container(0, 0);
    menu.setDepth(260);

    menu.add(this.add.rectangle(cx, cy, this.gameWidth, this.gameHeight, 0x000000, 0.7));
    menu.add(this.add.rectangle(cx, cy + 10, 520, 380, 0x1a1a2e, 0.95).setStrokeStyle(3, 0xffd700));
    menu.add(this.add.text(cx, cy - 135, 'Come vuoi giocare?', {
      fontSize: '30px', fill: '#ffd700', fontStyle: 'bold'
    }).setOrigin(0.5));

    const options = [
      { key: '1', mode: GameMode.TWO_PLAYERS, text: '1  Due giocatori (stesso PC)' },
      { key: '2', mode: GameMode.EASY, text: '2  Contro il computer: facile' },
      { key: '3', mode: GameMode.MEDIUM, text: '3  Contro il computer: medio' },
      { key: '4', mode: GameMode.HARD, text: '4  Contro il computer: difficile' },
      { key: '5', panel: true, text: '5  Esclamazioni (gestisci i suoni)', color: '#9fd7ff' },
      { key: '6', online: true, text: '6  Gioca online (contro un amico)', color: '#ffe680' }
    ];
    const choose = (option) => {
      if (this.onlinePanel || this.soundPanel) return;
      if (option.panel) this.openSoundPanel();
      else if (option.online) this.openOnlinePanel();
      else this.chooseMode(option.mode);
    };
    options.forEach((option, i) => {
      const color = option.color || '#ffffff';
      const label = this.add.text(cx - 200, cy - 88 + i * 38, option.text, {
        fontSize: '22px', fill: color, fontStyle: 'bold'
      });
      label.setInteractive({ useHandCursor: true });
      label.on('pointerover', () => label.setColor('#ffd700'));
      label.on('pointerout', () => label.setColor(color));
      label.on('pointerdown', () => choose(option));
      menu.add(label);
    });
    menu.add(this.add.text(cx, cy + 152, 'Contro il computer giochi tu con il Team Verde', {
      fontSize: '14px', fill: '#aaaaaa'
    }).setOrigin(0.5));
    menu.add(this.add.text(cx, cy + 174, 'ESC torna alla schermata iniziale', {
      fontSize: '13px', fill: '#888888'
    }).setOrigin(0.5));

    menu.add(this.createCreditText());

    this.menu = menu;
    this.input.keyboard.on('keydown', (event) => {
      const option = options.find(o => o.key === event.key);
      if (option) choose(option);
    });
  }

  /**
   * Pannello "Esclamazioni" (pagina HTML sopra il gioco): finché è aperto
   * la tastiera del gioco è spenta; alla chiusura si ricaricano i suoni.
   */
  openSoundPanel() {
    if (this.soundPanel) return;
    this.input.keyboard.enabled = false;
    this.soundPanel = new SoundPanel({
      manifest: this.cache.json.get('sounds-manifest'),
      audioContext: this.sound && this.sound.context,
      onClose: (changed) => {
        this.soundPanel = null;
        this.input.keyboard.enabled = true;
        if (changed && this.soundManager) this.soundManager.reloadLibrary();
      }
    });
    this.soundPanel.open();
  }

  chooseMode(mode) {
    if (!this.menu) return;
    this.mode = mode;
    this.startMatch();
  }

  // ===================================================================
  // Partita online
  // ===================================================================

  /**
   * Pannello "Gioca online": crea una stanza o entra con un codice
   * @param {string} [joinCode] - codice dal link di invito
   */
  openOnlinePanel(joinCode) {
    if (this.onlinePanel) return;
    this.input.keyboard.enabled = false;
    this.onlinePanel = new OnlinePanel({
      joinCode,
      onStart: (online) => {
        this.onlinePanel = null;
        this.input.keyboard.enabled = true;
        // Il link di invito non serve più (ricaricando la pagina non si rientra)
        if (roomCodeFromUrl() && window.history && window.history.replaceState) {
          const url = new URL(window.location.href);
          url.searchParams.delete('stanza');
          window.history.replaceState(null, '', url.toString());
        }
        this.scene.restart({ online });
      },
      onClose: () => {
        this.onlinePanel = null;
        this.input.keyboard.enabled = true;
      }
    });
    this.onlinePanel.open();
  }

  /**
   * Prepara la partita online: sessione lockstep e messaggi dell'avversario
   */
  setupOnline(online) {
    this.online = online;
    this.lockstep = new LockstepSession({
      send: (m) => online.connection.send(m), localTeam: online.localTeam, game: online.seed
    });
    this.onlineEnded = false;
    // A fine livello si va avanti quando lo vogliono tutti e due
    this.nextLevel = { local: false, remote: false };
    this.opponentQuit = false;
    this.waitingSince = null;
    this.waitingText = null;
    this.lastAimSent = { at: 0, angle: null, power: null };
    this.desyncShown = false;

    const unsubscribe = online.connection.onMessage(message => this.onOnlineMessage(message));
    this.events.once('shutdown', unsubscribe);
  }

  onOnlineMessage(message) {
    if (this.lockstep.receive(message)) return;
    switch (message.t) {
      case 'peerLeft':
        this.endOnline('L\'avversario ha lasciato la partita');
        break;
      case 'disconnected':
        this.endOnline('Collegamento con il server perso');
        break;
      case 'next':
        // L'avversario vuole passare al livello successivo
        this.nextLevel.remote = true;
        if (this.levelResult && !this.nextLevel.local) this.setEndStatus(`L'avversario vuole andare avanti: ${this.isTouch() ? 'tocca Prossimo livello' : 'premi INVIO'}`);
        this.tryNextLevel();
        break;
      case 'quit':
        // L'avversario ha smesso: fine della serie (appena finito anche qui il livello)
        this.opponentQuit = true;
        if (this.levelResult) this.showSeriesEnd('L\'avversario ha smesso');
        break;
      case 'start':
        // Livello successivo, campo scelto da chi ha creato la stanza
        if (Number.isFinite(message.seed)) this.restartOnline(message.seed);
        break;
      default:
        break;
    }
  }

  /**
   * L'avversario se n'è andato: la partita si ferma, M torna al menu
   */
  endOnline(reason) {
    if (this.onlineEnded) return;
    // L'avversario ha smesso ed è uscito: il livello qui finisce con i passi già arrivati
    if (this.opponentQuit) {
      this.online.connection.close();
      return;
    }
    this.onlineEnded = true;
    this.online.connection.close();
    this.hideWaitingNotice();
    if (this.aimController) this.aimController.stopAiming();
    if (this.sim.phase === 'gameOver') {
      // A fine livello non si può più andare avanti: riepilogo della serie
      if (this.levelResult) this.showSeriesEnd(reason);
      else this.showMessage(reason);
      return;
    }
    const text = this.add.text(this.gameWidth / 2, this.gameHeight / 2, `${reason}\n\nM torna al menu`, {
      fontSize: '26px', fill: '#ffffff', align: 'center', backgroundColor: '#000000dd', padding: { x: 24, y: 16 }
    });
    text.setOrigin(0.5);
    text.setDepth(300);
    // Sul telefono si tocca la scritta
    text.setInteractive();
    text.once('pointerup', () => this.scene.restart({ mode: null, showMenu: true }));
    this.input.keyboard.off('keydown-M');
    this.input.keyboard.once('keydown-M', () => this.scene.restart({ mode: null, showMenu: true }));
  }

  /**
   * Fine livello online: INVIO chiede di andare avanti, si va quando lo vogliono tutti e due
   */
  requestNextLevel() {
    if (this.onlineEnded || this.opponentQuit || this.nextLevel.local) return;
    this.nextLevel.local = true;
    this.lockstep.flush();
    this.online.connection.send({ t: 'next', level: this.series.level });
    this.setEndStatus(this.nextLevel.remote ? 'Si va avanti!' : 'Aspetto che anche l\'avversario voglia andare avanti…');
    this.tryNextLevel();
  }

  tryNextLevel() {
    if (!this.nextLevel.local || !this.nextLevel.remote) return;
    if (this.online.localTeam !== 0) return; // il nuovo campo lo sceglie chi ha creato la stanza
    // Hanno vinto le formiche: si rigioca lo stesso campo
    const result = this.levelResult || levelResult(this.series, this.sim);
    if (result.outOfLives !== -1) return; // vite finite: la serie è finita
    const seed = result.repeat ? this.sim.seed : 1 + Math.floor(Math.random() * 999999999);
    this.online.connection.send({ t: 'start', seed });
    this.restartOnline(seed);
  }

  /**
   * Nuovo livello online: i punti continuano (calcolati uguali nei due browser)
   */
  restartOnline(seed) {
    if (this.leavingLevel) return;
    const result = this.levelResult || levelResult(this.series, this.sim);
    this.leavingLevel = true;
    this.scene.restart({ online: { ...this.online, seed }, series: advanceSeries(this.series, result) });
  }

  /**
   * Online, Q a fine livello: si smette, l'avversario vede il riepilogo della serie
   */
  quitOnlineSeries() {
    if (this.onlineEnded) return;
    this.lockstep.flush();
    this.online.connection.send({ t: 'quit' });
    this.onlineEnded = true;
    this.hideWaitingNotice();
    this.showSeriesEnd('Hai smesso');
    // Chiude dopo un attimo: l'avversario deve ricevere "quit" prima di "uscito"
    this.time.delayedCall(1500, () => this.online.connection.close());
  }

  /**
   * Avviso "aspetto l'avversario" se i suoi passi tardano ad arrivare
   */
  updateWaitingNotice(waiting, time) {
    if (!waiting || this.onlineEnded) {
      this.waitingSince = null;
      this.hideWaitingNotice();
      return;
    }
    if (this.waitingSince === null) this.waitingSince = time;
    if (time - this.waitingSince > WAITING_NOTICE_MS && !this.waitingText) {
      this.waitingText = this.add.text(this.gameWidth / 2, 140, '⏳ Aspetto l\'avversario…', {
        fontSize: '20px', fill: '#ffffff', backgroundColor: '#000000aa', padding: { x: 12, y: 6 }
      });
      this.waitingText.setOrigin(0.5);
      this.waitingText.setDepth(150);
    }
  }

  hideWaitingNotice() {
    if (this.waitingText) this.waitingText.destroy();
    this.waitingText = null;
  }

  /**
   * Online: manda il nostro mirino all'avversario, mostra il suo
   */
  updateOnlineAim(time) {
    const aim = this.aimController;
    if (!aim || !aim.isAiming || this.sim.phase !== 'aiming') return;
    if (this.isHumanTurn()) {
      const changed = aim.angle !== this.lastAimSent.angle || aim.power !== this.lastAimSent.power;
      if (changed && time - this.lastAimSent.at >= AIM_SEND_EVERY_MS) {
        this.lockstep.sendAim(aim.angle, aim.power);
        this.lastAimSent = { at: time, angle: aim.angle, power: aim.power };
      }
    } else if (aim.locked && this.lockstep.remoteAim) {
      aim.angle = this.lockstep.remoteAim.angle;
      aim.power = this.lockstep.remoteAim.power;
      aim.updateGraphics();
    }
  }

  /**
   * Il turno è di una persona alla tastiera? (no durante replay e turni del computer)
   */
  isHumanTurn() {
    if (this.replayPlayer || this.inMenus()) return false;
    if (this.lockstep) return !this.onlineEnded && this.lockstep.isLocalTurn(this.sim);
    return !(this.computer && this.computer.controls(this.sim));
  }

  /**
   * Nome della squadra per l'interfaccia
   */
  teamLabel(teamId) {
    const name = teamId === 0 ? 'Verde' : 'Rosso';
    if (this.lockstep) return teamId === this.lockstep.localTeam ? `${name} (tu)` : `${name} (avversario)`;
    return DIFFICULTY_SETTINGS[this.mode] && teamId === COMPUTER_TEAM ? `${name} (computer)` : name;
  }

  // Comodità (e compatibilità con i test): lo stato sta nella simulazione
  get players() { return this.sim ? this.sim.beetles : []; }
  get activePlayer() { return this.sim ? this.sim.activeBeetle : null; }
  get gamePhase() { return this.sim ? this.sim.phase : null; }
  get currentTeamId() { return this.sim ? this.sim.teamId : null; }
  get currentTurn() { return this.sim ? this.sim.turn : null; }
  get turnTimeLeft() { return this.sim ? this.sim.turnTimeLeft : 0; }
  get terrain() { return this.sim ? this.sim.terrain : null; }

  /**
   * Manda un'azione alla simulazione (applicata al prossimo passo)
   */
  sendAction(action) {
    if (this.lockstep) this.lockstep.queueLocalAction(action);
    else this.sim.queueAction(action);
  }

  /**
   * Il mirino ha sparato: diventa un'azione per la simulazione
   */
  handleShot(shotData) {
    if (!this.isHumanTurn()) return;
    this.mindHeld = shotData.weaponType === WeaponType.MIND_FORCE;
    this.sendAction({
      type: 'shoot',
      weapon: shotData.weaponType || WeaponType.POOP_BALL,
      angle: shotData.angle,
      power: shotData.power
    });
  }

  /** Lasciato SPAZIO (o sollevato il dito): le rocce sollevate cadono */
  releaseMind() {
    if (!this.mindHeld) return;
    this.mindHeld = false;
    this.sendAction({ type: 'mindRelease' });
  }

  /** Il giocatore può sparare al palloncino adesso? */
  canShootBalloon() {
    return this.sim.canShootBalloon() && this.isHumanTurn() && !this.inputSource;
  }

  shootBalloon() {
    if (this.canShootBalloon()) this.sendAction({ type: 'shootBalloon' });
  }

  /**
   * Input di movimento per il prossimo passo
   */
  readInput() {
    const cursors = this.aimController && this.aimController.cursors;
    const blocked = this.isSelectingWeapon;
    const walk = this.touchControls ? this.touchControls.walkDir : 0;
    return {
      left: !blocked && (!!(cursors && cursors.left.isDown) || walk < 0),
      right: !blocked && (!!(cursors && cursors.right.isDown) || walk > 0),
      // Il timer del turno si ferma mentre si carica il colpo o si sceglie l'arma
      pauseTimer: !!((this.aimController && this.aimController.isCharging) || this.isSelectingWeapon)
    };
  }

  /**
   * Effetti, suoni e interfaccia per gli eventi della simulazione
   */
  processSimEvents() {
    const events = this.sim.drainEvents();
    let deathSound = false;
    let flyOffSound = false;

    for (const event of events) {
      const view = event.beetleId ? this.beetleViews.get(event.beetleId) : null;

      switch (event.type) {
        case 'turnStarted':
        case 'turnResumed': { // anche quando il turno riprende dopo la fuga dal candelotto dell'ufo
          const beetle = this.sim.activeBeetle;
          this.beetleViews.forEach(v => v.updateSprite());
          if (this.touchControls) this.touchControls.reset();
          if (this.lockstep) this.lockstep.remoteAim = null;
          this.mindHeld = false;
          this.resumeAiming();
          console.log(`🎯 Turno ${event.turn} - ${beetle.name}`);
          break;
        }
        case 'shot':
          // Il mirino del giocatore si chiude da solo; quello del computer qui
          if (this.aimController.isAiming) this.aimController.stopAiming();
          // La dinamite si accende sul posto
          if (event.placed && this.soundManager) {
            this.soundManager.onBombPrep();
          }
          break;
        case 'bombPreparing':
          if (this.soundManager) this.soundManager.onBombPrep();
          break;
        case 'weaponSelected':
          this.aimController.setWeapon(event.weapon, WeaponDefinitions[event.weapon]);
          break;
        case 'poopCharging':
          this.showPoopCreation(event);
          if (this.soundManager) this.soundManager.onPoopPrep();
          break;
        case 'projectileAdded':
          this.addProjectileSprite(event);
          if (event.kind === 'flying') this.playThrowSound(event.weaponType);
          // Il palloncino parte: si accende la miccia del candelotto
          else if (event.kind === 'balloon' && this.soundManager) this.soundManager.onBombPrep();
          break;
        case 'clockTick':
          if (this.soundManager) this.soundManager.onClockTick(event.tock, event.urgency);
          break;
        case 'bounced':
          if (this.soundManager) this.soundManager.onBombBounce(event.strength);
          break;
        case 'rifleShot':
          this.rifleView.showShot(event);
          if (this.soundManager) this.soundManager.onRifleShot();
          break;
        case 'balloonPopped':
          this.rifleView.showPop(event);
          if (this.soundManager) this.soundManager.onBalloonPop();
          break;
        case 'mindNoRocks':
          // Il colpo non è partito: si continua a mirare
          this.mindHeld = false;
          if (this.isHumanTurn()) this.resumeAiming();
          this.showMessage('🧠 Nessuna roccia vicino agli avversari: scegli un\'altra arma');
          break;
        case 'dirtMoved':
          this.terrainRenderer.onDirtMoved(event);
          break;
        case 'rocketBurnout':
          this.dimRocketFlame(event.id);
          break;
        case 'clusterBurst':
          if (this.soundManager) this.soundManager.onClusterOpen();
          this.showClusterBurst(event);
          break;
        case 'clusterFinished':
          // Nessuna bombetta ha preso qualcuno: un solo suono di frustrazione
          if (!event.anyHit && this.soundManager) this.soundManager.onOffTarget();
          break;
        case 'splash':
          this.showSplash(event);
          break;
        case 'projectileRemoved':
          this.removeProjectileSprite(event.id);
          break;
        case 'jumped':
          if (view) view.setAction('jump');
          if (this.soundManager) this.soundManager.onJump();
          break;
        case 'jumpEnded':
          if (view) view.setAction(null);
          break;
        case 'terrainChanged':
          this.terrainRenderer.onExcavate(event.x, event.y, event.radius);
          break;
        case 'terrainFell':
          this.terrainRenderer.onTerrainFell(event);
          break;
        case 'rockLifted':
          this.terrainRenderer.onRockLifted(event);
          break;
        case 'rockLanded':
          this.terrainRenderer.onRockLanded(event);
          break;
        case 'rockSank':
          this.terrainRenderer.onRockSank(event);
          this.showSplash(event);
          break;
        case 'rockBump':
          // Il masso sbatte: colpo sordo, più piano se lento
          if (this.soundManager) this.soundManager.onBombBounce(event.strength);
          break;
        case 'crushed':
          this.showCrush(event);
          break;
        case 'antBite':
          this.showAntBite(event);
          break;
        case 'antsEntered':
          this.showAntsEntered(event);
          break;
        case 'antsKilled':
          this.showAntsKilled(event);
          break;
        case 'ufoArrived':
          this.showUfoArrived(event);
          break;
        case 'ufoDodgeStarted': {
          // Il candelotto è caduto vicino a uno che non sta giocando: ora scappa lui
          if (this.aimController.isAiming) this.aimController.stopAiming();
          if (this.touchControls) this.touchControls.reset();
          this.beetleViews.forEach(v => v.updateSprite());
          const dodger = this.sim.getBeetle(event.beetleId);
          this.showMessage(`🧨 Candelotto vicino a ${dodger.name}: scappa! Il turno riprende dopo il botto`);
          break;
        }
        case 'ufoDodgeEnded':
          this.beetleViews.forEach(v => v.updateSprite());
          break;
        case 'ufoDropped':
          // Il candelotto cade con la miccia accesa
          if (this.soundManager) this.soundManager.onBombPrep();
          break;
        case 'crateRevealed':
          this.crateView.onRevealed(event);
          break;
        case 'crateFell':
          this.crateView.onFell(event);
          break;
        case 'crateCollected': {
          const beetle = this.sim.getBeetle(event.beetleId);
          this.crateView.onCollected(event, beetle.position, this.series.lives[event.team] !== null);
          break;
        }
        case 'explosion':
          this.showExplosion(event);
          break;
        case 'shotMissed':
          if (this.soundManager) this.soundManager.onOffTarget();
          break;
        case 'timeout':
          this.showTimeout(event);
          break;
        case 'drowned':
          deathSound = true;
          this.showDrowning(event);
          // Nel mare delle isole: il tuffo
          if (this.seaView) {
            this.seaView.splash(event.x);
            if (this.soundManager) this.soundManager.onSplash();
          }
          break;
        case 'flewOff':
          flyOffSound = true;
          this.showFlyOff(event);
          break;
        case 'turnEnded':
          this.aimController.stopAiming();
          break;
        case 'gameOver':
          this.aimController.stopAiming();
          this.showGameOver(event.winnerTeam);
          break;
        default:
          break;
      }
    }

    // Un solo suono anche se ne annegano (o volano via) più di uno
    if (flyOffSound && this.soundManager) {
      this.soundManager.onFlyOff();
    } else if (deathSound && this.soundManager) {
      this.soundManager.onDeath();
    }
  }

  /**
   * Mostra il mirino dello scarafaggio di turno, con la sua arma
   */
  resumeAiming() {
    const beetle = this.sim.activeBeetle;
    if (!this.replayPlayer) {
      this.aimController.startAiming(beetle.position.x, beetle.position.y - beetle.height, beetle.team_id === 1);
      // Nel turno del computer il mirino si vede ma la tastiera non spara
      this.aimController.locked = !this.isHumanTurn();
    }
    const inventory = beetle.weaponInventory;
    this.aimController.setWeapon(inventory.getCurrentWeapon(), inventory.getCurrentWeaponDef());
  }

  /**
   * Suono del lancio: pallina o bomba (pistola, bazooka e dinamite no)
   */
  playThrowSound(weaponType) {
    if (!this.soundManager) return;
    const weaponDef = WeaponDefinitions[weaponType];
    if (weaponType === WeaponType.POOP_BALL) this.soundManager.onPoopThrow();
    else if (weaponType === WeaponType.BAZOOKA) this.soundManager.onBazookaFire();
    else if (weaponDef && weaponDef.bombPrep) this.soundManager.onBombThrow();
  }

  /**
   * Sprite di un proiettile (o di una dinamite posata)
   */
  addProjectileSprite({ id, weaponType, kind, x, y }) {
    const weaponDef = WeaponDefinitions[weaponType];
    let sprite;

    if (kind === 'balloon') {
      // PALLONCINO con il candelotto appeso
      sprite = createBalloon(this, x, y);
    } else if (kind === 'balloonBomb') {
      // PICCOLA BOMBA DEL PALLONCINO: cade e scoppia appena tocca
      sprite = createSmallBomb(this, x, y);
    } else if (kind === 'ufoBomb') {
      // CANDELOTTO DELL'UFO: cade dal cielo girando
      sprite = this.add.text(x, y, '🧨', { fontSize: '22px' });
      sprite.setOrigin(0.5);
    } else if (kind === 'bomblet') {
      // BOMBETTA: pallina nera con una scintilla
      sprite = this.add.graphics();
      sprite.fillStyle(0x111111, 1);
      sprite.fillCircle(0, 0, 3.5);
      sprite.fillStyle(0x555555, 1);
      sprite.fillCircle(-1, -1, 1.2);
      sprite.fillStyle(0xffaa00, 1);
      sprite.fillCircle(2.5, -3, 1.3);
      sprite.setPosition(x, y);
    } else if (weaponType === WeaponType.CLUSTER_BOMB) {
      // BOMBA A GRAPPOLO: sfera scura con fascia rossa e miccia accesa
      sprite = this.add.graphics();
      sprite.fillStyle(0x1b1b1b, 1);
      sprite.fillCircle(0, 0, 7);
      sprite.fillStyle(0xcc2222, 1);
      sprite.fillRect(-7, -1.5, 14, 3);
      sprite.fillStyle(0x666666, 1);
      sprite.fillCircle(-2.5, -2.5, 2);
      sprite.lineStyle(1.5, 0x8b5a2b, 1);
      sprite.lineBetween(3, -6, 5, -10);
      sprite.fillStyle(0xffdd33, 1);
      sprite.fillCircle(5, -10.5, 1.8);
      sprite.setPosition(x, y);
    } else if (weaponType === WeaponType.POOP_BALL) {
      // PALLINA DI STERCO: disegnata, rotola in aria mentre vola
      sprite = createDungBall(this, x, y);
    } else if (weaponType === WeaponType.BAZOOKA) {
      // BAZOOKA: razzo con fiamma
      sprite = this.add.container(x, y);
      const rocketBody = this.add.graphics();
      rocketBody.fillStyle(0x666666, 1);
      rocketBody.fillRect(-10, -3, 20, 6);
      rocketBody.fillStyle(0xff0000, 1);
      rocketBody.fillTriangle(10, -4, 10, 4, 16, 0);
      rocketBody.fillStyle(0x444444, 1);
      rocketBody.fillTriangle(-10, -3, -10, -7, -6, -3);
      rocketBody.fillTriangle(-10, 3, -10, 7, -6, 3);
      sprite.add(rocketBody);

      const flame = this.add.graphics();
      flame.fillStyle(0xff6600, 0.8);
      flame.fillTriangle(-10, -2, -10, 2, -18, 0);
      flame.fillStyle(0xffff00, 0.6);
      flame.fillTriangle(-10, -1, -10, 1, -14, 0);
      sprite.add(flame);
      this.tweens.add({
        targets: flame,
        scaleX: { from: 0.8, to: 1.2 },
        scaleY: { from: 0.8, to: 1.2 },
        alpha: { from: 0.6, to: 1 },
        duration: 50,
        yoyo: true,
        repeat: -1
      });
    } else {
      // Il candelotto è grande sia posato sia lanciato
      const big = kind === 'placed' || weaponType === WeaponType.DYNAMITE;
      sprite = this.add.text(x, y, weaponDef.icon, { fontSize: big ? '24px' : '16px' });
      sprite.setOrigin(0.5);
    }
    sprite.setDepth(kind === 'placed' || kind === 'balloon' || weaponType === WeaponType.DYNAMITE ? 15 : 5);

    let flame = null;
    if (weaponType === WeaponType.BAZOOKA && sprite.list) flame = sprite.list[1] || null;

    let countdownText = null;
    if ((weaponDef.delayedExplosion && kind !== 'bomblet') || kind === 'balloon') {
      countdownText = this.add.text(x, y - 25, '', { fontSize: '16px', fill: '#ff0000', fontStyle: 'bold' });
      countdownText.setOrigin(0.5);
      countdownText.setDepth(15);
    }

    this.projectileSprites.set(id, { sprite, flame, countdownText, weaponType, startX: x, lastX: x, lastY: y, spin: 0, crumbs: 0 });
  }

  /**
   * Razzo: la spinta cala, la fiamma diventa piccola e fioca
   */
  dimRocketFlame(id) {
    const entry = this.projectileSprites.get(id);
    if (!entry || !entry.flame) return;
    const flame = entry.flame;
    this.tweens.killTweensOf(flame);
    this.tweens.add({
      targets: flame,
      scaleX: { from: 0.35, to: 0.55 },
      scaleY: { from: 0.5, to: 0.7 },
      alpha: { from: 0.3, to: 0.55 },
      duration: 70,
      yoyo: true,
      repeat: -1
    });
  }

  removeProjectileSprite(id) {
    const entry = this.projectileSprites.get(id);
    if (!entry) return;
    entry.sprite.destroy();
    if (entry.countdownText) entry.countdownText.destroy();
    this.projectileSprites.delete(id);
  }

  /**
   * Allinea gli sprite dei proiettili allo stato della simulazione
   */
  updateProjectileSprites() {
    for (const p of this.sim.projectiles) {
      const entry = this.projectileSprites.get(p.id);
      if (!entry) continue;
      const placed = p.kind === 'placed';
      const dropped = p.kind === 'ufoBomb' || p.kind === 'balloonBomb';
      const drawY = placed ? p.y - 20 : p.kind === 'ufoBomb' ? p.y - 10 : p.kind === 'balloonBomb' ? p.y - 7 : p.y;
      entry.sprite.setPosition(p.x, drawY);
      if (p.weaponType === WeaponType.BAZOOKA || dropped) {
        entry.sprite.setRotation(p.rotation);
      } else if (p.kind === 'balloon') {
        entry.sprite.setRotation(Math.sin(p.age / 22) * 0.12); // dondola (solo disegno)
      } else if (p.weaponType === WeaponType.POOP_BALL) {
        // Rotola: gira di (strada fatta / raggio), nel verso del moto orizzontale
        const dx = p.x - entry.lastX;
        const dist = Math.hypot(dx, p.y - entry.lastY);
        entry.spin += (dx >= 0 ? 1 : -1) * dist / DUNG_BALL_RADIUS;
        entry.sprite.setRotation(entry.spin);
        // Lanciata lontano si sfalda: perde briciole e arriva più larga
        const crumble = poopCrumble(p.x - entry.startX);
        if (crumble > 0) {
          entry.sprite.setScale(1 + 0.35 * crumble);
          entry.crumbs += dist * crumble;
          while (entry.crumbs >= 14) {
            entry.crumbs -= 14;
            this.dropPoopCrumb(p.x, p.y);
          }
        }
      }
      entry.lastX = p.x;
      entry.lastY = p.y;
      if (entry.countdownText && p.countdown !== null) {
        entry.countdownText.setText(`${p.countdown}`);
        entry.countdownText.setPosition(p.x, p.kind === 'balloon' ? drawY - 30 : drawY - 25);
      }
    }
  }

  /**
   * Una briciola che si stacca dalla pallina di cacca sfaldata e cade
   */
  dropPoopCrumb(x, y) {
    const crumb = this.add.circle(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6,
      1 + Math.random() * 1.6, Math.random() < 0.5 ? 0x5b3a1e : 0x7a5230, 1);
    crumb.setDepth(5);
    this.tweens.add({
      targets: crumb,
      y: crumb.y + 30 + Math.random() * 30,
      x: crumb.x + (Math.random() - 0.5) * 16,
      alpha: 0,
      duration: 600 + Math.random() * 400,
      ease: 'Quad.easeIn',
      onComplete: () => crumb.destroy()
    });
  }

  /**
   * La pallina di cacca "cresce" mentre lo scarafaggio si sforza
   */
  showPoopCreation({ beetleId, ticks }) {
    const beetle = this.sim.getBeetle(beetleId);
    const view = this.beetleViews.get(beetleId);
    const duration = ticks / SIM_HZ * 1000;

    const poopBall = createDungBall(this, beetle.position.x, beetle.position.y - 5);
    poopBall.setDepth(15);
    poopBall.setScale(0.3);
    poopBall.setAlpha(0);
    if (view) view.setAction('strain');

    this.tweens.add({ targets: poopBall, alpha: 1, duration: Math.min(200, duration) });
    this.tweens.add({
      targets: poopBall,
      scale: 1.2,
      duration: duration * 0.85,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: poopBall,
          scale: 1,
          duration: duration * 0.15,
          onComplete: () => {
            poopBall.destroy();
            if (view) view.setAction(null);
          }
        });
      }
    });
  }

  /**
   * Esplosione: grafica, numeri dei danni, suono
   */
  /**
   * La bomba a grappolo si apre in aria: lampo e fumo
   */
  showClusterBurst({ x, y }) {
    const flash = this.add.circle(x, y, 14, 0xffee88, 0.9);
    flash.setDepth(6);
    this.tweens.add({ targets: flash, scale: 2.2, alpha: 0, duration: 300, onComplete: () => flash.destroy() });
    const smoke = this.add.circle(x, y, 10, 0x888888, 0.5);
    smoke.setDepth(5);
    this.tweens.add({ targets: smoke, scale: 3, alpha: 0, y: y - 15, duration: 900, onComplete: () => smoke.destroy() });
  }

  /**
   * Una bombetta cade in acqua
   */
  showSplash({ x, y }) {
    if (this.seaView) this.seaView.splash(x, 0.6);
    const splash = this.add.circle(x, y, 4, 0xbbe4ff, 0.8);
    splash.setDepth(6);
    this.tweens.add({ targets: splash, scaleX: 3, scaleY: 1.5, alpha: 0, duration: 400, onComplete: () => splash.destroy() });
  }

  showExplosion({ x, y, radius, hits, bomblet, weaponType, crumble = 0 }) {
    if (this.soundManager) this.soundManager.onExplosion(weaponType, bomblet);
    if (crumble > 0) {
      // Pallina sfaldata: schizzi di cacca su tutta la superficie colpita
      const count = Math.round(8 + 14 * crumble);
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = radius * (0.3 + Math.random() * 0.8);
        const blob = this.add.circle(x, y, 1.5 + Math.random() * 2.5, i % 2 ? 0x5b3a1e : 0x7a5230, 1);
        blob.setDepth(5);
        this.tweens.add({
          targets: blob,
          x: x + Math.cos(a) * d,
          y: y + Math.sin(a) * d * 0.6,
          alpha: 0,
          duration: 700,
          ease: 'Quad.easeOut',
          onComplete: () => blob.destroy()
        });
      }
    }
    const explosion = this.add.circle(x, y, radius, 0xff6600, 0.7);
    explosion.setDepth(1);
    this.tweens.add({
      targets: explosion,
      alpha: 0,
      scale: 1.5,
      duration: 500,
      onComplete: () => explosion.destroy()
    });

    if (hits.length === 0) {
      // Per le bombette il suono "a vuoto" è uno solo, alla fine (clusterFinished)
      if (this.soundManager && !bomblet) this.soundManager.onOffTarget();
      return;
    }

    let anyDeath = false;
    let maxIntensity = null;

    for (const hit of hits) {
      const beetle = this.sim.getBeetle(hit.beetleId);
      const view = this.beetleViews.get(hit.beetleId);
      if (view) view.updateSprite();

      if (hit.killed) {
        anyDeath = true;
        if (view) view.fadeOut(this);
      } else if (this.soundManager) {
        const intensity = this.soundManager.calculateIntensity(hit.damage, beetle.maxHealth);
        if (!maxIntensity || this.getIntensityPriority(intensity) > this.getIntensityPriority(maxIntensity)) {
          maxIntensity = intensity;
        }
      }

      const hpLostPercent = Math.round((hit.damage / beetle.maxHealth) * 100);
      const damageText = this.add.text(
        beetle.position.x,
        beetle.position.y - 30,
        hit.killed ? '💀 KILLED!' : `-${hpLostPercent}%`,
        {
          fontSize: '24px',
          fill: hit.killed ? '#ffffff' : '#ff4444',
          fontStyle: 'bold',
          stroke: '#000000',
          strokeThickness: 3
        }
      );
      damageText.setOrigin(0.5);
      damageText.setDepth(20);
      this.tweens.add({
        targets: damageText,
        y: beetle.position.y - 100,
        alpha: 0,
        duration: 2000,
        ease: 'Quad.easeOut',
        onComplete: () => damageText.destroy()
      });
    }

    // UN SOLO suono per esplosione
    if (this.soundManager) {
      if (anyDeath) this.soundManager.onDeath();
      else if (maxIntensity) this.soundManager.onDamage(maxIntensity);
    }
  }

  /**
   * Terra o marmo caduti addosso a uno scarafaggio
   */
  showCrush({ beetleId, percent, material, killed }) {
    const beetle = this.sim.getBeetle(beetleId);
    const view = this.beetleViews.get(beetleId);
    if (view) view.updateSprite();
    if (killed && view) view.fadeOut(this);
    if (this.soundManager) {
      // Colpito da una roccia: il suo colpo, poi la voce
      if (material === 'marmo') this.soundManager.onRockHit();
      if (killed) this.soundManager.onDeath();
      else this.soundManager.onDamage(this.soundManager.calculateIntensity(
        Math.ceil(beetle.maxHealth * percent / 100), beetle.maxHealth));
    }

    const what = material === 'marmo' ? '🪨 Schiacciato!' : '🟫 Sepolto!';
    const text = this.add.text(
      beetle.position.x,
      beetle.position.y - 30,
      killed ? `💀 ${what}` : `-${percent}% ${what}`,
      {
        fontSize: '18px',
        fill: killed ? '#ffffff' : '#ff4444',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3
      }
    );
    text.setOrigin(0.5);
    text.setDepth(20);
    this.tweens.add({
      targets: text,
      y: beetle.position.y - 100,
      alpha: 0,
      duration: 2400,
      ease: 'Quad.easeOut',
      onComplete: () => text.destroy()
    });
  }

  /**
   * Morso di formica: -3%, "ahi!" e rumore di morso
   */
  showAntBite({ beetleId, percent, killed }) {
    const beetle = this.sim.getBeetle(beetleId);
    const view = this.beetleViews.get(beetleId);
    if (view) view.updateSprite();
    if (killed && view) view.fadeOut(this);

    // Con tante formiche i morsi sono tanti: grido e scritta al massimo ogni 0,4 s
    const now = this.sim.tick;
    if (!killed && now - this.lastAntOuch < 24) return;
    this.lastAntOuch = now;
    if (this.soundManager) {
      this.soundManager.onAntBite();
      if (killed) this.soundManager.onDeath();
    }

    const text = this.add.text(beetle.position.x, beetle.position.y - 30, killed ? '💀 Mangiato dalle formiche!' : `-${percent}% 🐜`, {
      fontSize: killed ? '18px' : '15px',
      fill: killed ? '#ffffff' : '#ff6644',
      fontStyle: 'bold',
      stroke: '#000000',
      strokeThickness: 3
    });
    text.setOrigin(0.5);
    text.setDepth(20);
    this.tweens.add({
      targets: text,
      y: beetle.position.y - (killed ? 100 : 70),
      alpha: 0,
      duration: killed ? 2400 : 1200,
      ease: 'Quad.easeOut',
      onComplete: () => text.destroy()
    });
  }

  /**
   * Arrivano le formiche: avviso al primo turno in cui entrano
   */
  showAntsEntered() {
    if (this.antsWarned) return;
    this.antsWarned = true;
    this.showMessage('🐜 Arrivano le formiche! Vanno verso chi è di turno e mordono');
  }

  /**
   * Passa un ufo: la prima volta spiega cosa fa, poi solo l'avviso
   */
  showUfoArrived({ team, targetId }) {
    const target = targetId ? this.sim.getBeetle(targetId) : null;
    const who = target ? `${target.name} (${this.teamLabel(team)})` : `il Team ${this.teamLabel(team)}`;
    if (!this.ufoWarned) {
      this.ufoWarned = true;
      this.showMessage(`🛸 Arriva un ufo! Sgancia un candelotto su ${who}: scappa o riparati sotto una montagna`);
    } else {
      this.showMessage(`🛸 Torna l'ufo! Ora tocca a ${who}`);
    }
  }

  /**
   * Formiche uccise da un colpo: i punti a chi ha sparato
   */
  showAntsKilled({ x, y, count, points }) {
    if (!points) return;
    const text = this.add.text(x, y - 20, `🐜 x${count}  +${points}`, {
      fontSize: '16px', fill: '#ffe680', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3
    });
    text.setOrigin(0.5);
    text.setDepth(20);
    this.tweens.add({
      targets: text, y: y - 80, alpha: 0, duration: 1800, ease: 'Quad.easeOut',
      onComplete: () => text.destroy()
    });
  }

  showTimeout({ beetleId, penalty }) {
    const beetle = this.sim.getBeetle(beetleId);
    if (this.soundManager) {
      this.soundManager.onTimeUp();
      this.soundManager.onTimeout();
    }

    const text = this.add.text(
      beetle.position.x,
      beetle.position.y - 60,
      `⏱️ -${penalty} HP (Timeout!)`,
      { fontSize: '18px', fill: '#ffaa00', fontStyle: 'bold' }
    );
    text.setOrigin(0.5);
    this.tweens.add({
      targets: text,
      y: beetle.position.y - 100,
      alpha: 0,
      duration: 1500,
      onComplete: () => text.destroy()
    });

    const view = this.beetleViews.get(beetleId);
    if (view && beetle.isDead()) view.fadeOut(this);
  }

  /**
   * Scarafaggio spinto fuori dallo schermo: continua a volare via e sparisce
   */
  showFlyOff({ beetleId, vx, vy, side }) {
    const beetle = this.sim.getBeetle(beetleId);
    const view = this.beetleViews.get(beetleId);
    if (view && view.container) {
      view.setAction(null);
      view.hasFadedOut = true;
      const others = [view.hpBar, view.hpBarBg, view.nameText].filter(Boolean);
      if (others.length) this.tweens.add({ targets: others, alpha: 0, duration: 300 });
      const dir = side < 0 ? -1 : 1;
      const speed = Math.max(250, Math.abs(vx));
      this.tweens.add({
        targets: view.container,
        x: view.container.x + dir * speed * 0.8,
        y: view.container.y + Math.min(vy, 0) * 0.4 - 40,
        rotation: dir * Math.PI * 3,
        alpha: 0,
        duration: 800,
        ease: 'Quad.easeOut'
      });
    }

    // Scritta attaccata al bordo da cui è volato via (sempre tutta dentro lo schermo)
    const edgeX = side < 0 ? 12 : this.gameWidth - 12;
    const y = Math.max(60, Math.min(this.sim.waterLevel - 40, beetle.position.y - 30));
    const text = this.add.text(edgeX, y, `${beetle.name} 💀 VOLATO VIA!`, {
      fontSize: '20px', fill: '#ff0000', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3
    });
    text.setOrigin(side < 0 ? 0 : 1, 0.5);
    text.setDepth(20);
    this.tweens.add({
      targets: text,
      y: y - 50,
      alpha: 0,
      duration: 2200,
      onComplete: () => text.destroy()
    });
  }

  showDrowning({ beetleId }) {
    const beetle = this.sim.getBeetle(beetleId);
    const view = this.beetleViews.get(beetleId);
    if (view) {
      view.setAction(null);
      view.updateSprite();
      view.fadeOut(this);
    }

    const text = this.add.text(
      beetle.position.x,
      this.sim.waterLevel - 10,
      `${beetle.name} 💀 ANNEGATO!`,
      { fontSize: '20px', fill: '#ff0000', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3 }
    );
    text.setOrigin(0.5);
    text.setDepth(20);
    this.tweens.add({
      targets: text,
      y: this.sim.waterLevel - 60,
      alpha: 0,
      duration: 2000,
      onComplete: () => text.destroy()
    });
  }

  /**
   * Renderizza lo sfondo stile Worms classico (1995)
   * - Cielo sfumato blu
   * - Nuvole animate
   * - Acqua in fondo
   */
  renderWormsBackground() {
    // Cielo, colline, siepe, erba gigante, soffioni e acqua (una sola texture)
    const waterLevel = this.sim.waterLevel;
    const bgGraphics = renderGardenBackground(this, this.gameWidth, this.gameHeight, waterLevel, this.gameSeed, 'background', this.weather,
      !!this.sim.islands);

    // === NUVOLE ===
    this.clouds = [];
    const rng = new DeterministicRandom(this.gameSeed + 500);

    // Crea 5-8 nuvole (con la pioggia: di più, più grandi, grigie e più veloci;
    // con la neve: di più, bianche e lente)
    const rainy = this.weather && this.weather.rainy;
    const snowy = this.weather && this.weather.snowy;
    const numClouds = rainy || snowy ? rng.nextInt(7, 10) : rng.nextInt(5, 8);
    for (let i = 0; i < numClouds; i++) {
      const cloudX = rng.nextFloat(0, this.gameWidth);
      const cloudY = rainy ? rng.nextFloat(30, 120) : rng.nextFloat(30, 150);
      const cloudScale = rainy ? rng.nextFloat(1.0, 1.5) : rng.nextFloat(0.6, 1.2);
      const cloudSpeed = rng.nextFloat(5, 15) * (rainy ? 1.8 : 1); // pixel al secondo

      const cloud = this.createCloud(cloudX, cloudY, cloudScale, rainy);
      this.clouds.push({ sprite: cloud, speed: cloudSpeed, baseY: cloudY });
    }

    this.backgroundGraphics = bgGraphics;
    if (rainy || snowy) return; // niente sole quando piove o nevica

    // === SOLE (opzionale, stile Worms) ===
    const sunX = this.gameWidth - 80;
    const sunY = 60;

    // Alone del sole
    const sunGlow = this.add.graphics();
    sunGlow.setDepth(-9);
    sunGlow.fillStyle(0xffff80, 0.3);
    sunGlow.fillCircle(sunX, sunY, 50);
    sunGlow.fillStyle(0xffff00, 0.4);
    sunGlow.fillCircle(sunX, sunY, 35);

    // Sole
    const sun = this.add.graphics();
    sun.setDepth(-8);
    sun.fillStyle(0xffee00, 1);
    sun.fillCircle(sunX, sunY, 25);
    sun.fillStyle(0xffff80, 1);
    sun.fillCircle(sunX - 5, sunY - 5, 10);
  }

  /**
   * Prove locali: ?meteo=pioggia, ?meteo=neve o ?meteo=sereno forza il tempo (anche i
   * rimbalzi). Mai online; nei replay vale quello scritto nel registro.
   */
  /**
   * Prove locali: ?scenario=isole (due isole col mare in tempesta) o
   * ?scenario=campo forza lo scenario. Mai online; nei replay vale quello
   * scritto nel registro.
   */
  scenarioOverride(data = {}) {
    if (data.online || data.replay) return null;
    if (data.scenario) return data.scenario;
    const param = new URLSearchParams(window.location.search).get('scenario');
    return param === 'isole' || param === 'campo' ? param : null;
  }

  weatherOverride(data = {}) {
    if (data.online || data.replay) return null;
    if (data.weather) return data.weather;
    const param = new URLSearchParams(window.location.search).get('meteo');
    return param === 'pioggia' || param === 'neve' || param === 'sereno' ? param : null;
  }

  /**
   * Crea una singola nuvola (stile Worms pixelato)
   */
  createCloud(x, y, scale, stormy = false) {
    const cloud = this.add.graphics();
    cloud.setDepth(-5);
    cloud.setPosition(x, y);
    cloud.setScale(scale);

    // Nuvola fatta di cerchi sovrapposti (stile cartoon); grigia se piove
    cloud.fillStyle(stormy ? 0x6b7482 : 0xffffff, stormy ? 0.95 : 0.9);

    // Forma base della nuvola
    cloud.fillCircle(0, 0, 20);
    cloud.fillCircle(-25, 5, 15);
    cloud.fillCircle(25, 5, 18);
    cloud.fillCircle(-15, -10, 12);
    cloud.fillCircle(15, -8, 14);
    cloud.fillCircle(35, 10, 12);
    cloud.fillCircle(-35, 8, 10);

    // Ombra sotto la nuvola
    cloud.fillStyle(stormy ? 0x3f4652 : 0xcccccc, stormy ? 0.8 : 0.5);
    cloud.fillEllipse(0, 15, 70, 10);

    return cloud;
  }

  /**
   * Crea UI del gioco
   */
  createUI() {
    // TITOLO PRINCIPALE in cima - stile retro game
    const titleY = 32;
    const titleX = this.gameWidth / 2;

    // Layer 1: Ombra profonda (nero)
    const titleShadow2 = this.add.text(titleX + 4, titleY + 4, 'scravagghi', {
      fontSize: '48px',
      fontFamily: 'Georgia, serif',
      fill: '#000000',
      fontStyle: 'bold italic'
    });
    titleShadow2.setOrigin(0.5);
    titleShadow2.setDepth(98);
    titleShadow2.setAlpha(0.6);

    // Layer 2: Ombra (marrone scuro)
    const titleShadow = this.add.text(titleX + 2, titleY + 2, 'scravagghi', {
      fontSize: '48px',
      fontFamily: 'Georgia, serif',
      fill: '#4a2800',
      fontStyle: 'bold italic'
    });
    titleShadow.setOrigin(0.5);
    titleShadow.setDepth(99);

    // Layer 3: Bordo esterno (marrone)
    const titleOutline = this.add.text(titleX, titleY, 'scravagghi', {
      fontSize: '48px',
      fontFamily: 'Georgia, serif',
      fill: '#996600',
      fontStyle: 'bold italic',
      stroke: '#3d1a00',
      strokeThickness: 6
    });
    titleOutline.setOrigin(0.5);
    titleOutline.setDepth(100);

    // Layer 4: Testo principale (gradiente dorato simulato)
    this.titleText = this.add.text(titleX, titleY, 'scravagghi', {
      fontSize: '48px',
      fontFamily: 'Georgia, serif',
      fill: '#ffd700',
      fontStyle: 'bold italic',
      stroke: '#cc8800',
      strokeThickness: 2
    });
    this.titleText.setOrigin(0.5);
    this.titleText.setDepth(101);

    // Layer 5: Highlight superiore (giallo chiaro)
    const titleHighlight = this.add.text(titleX, titleY - 1, 'scravagghi', {
      fontSize: '48px',
      fontFamily: 'Georgia, serif',
      fill: '#ffee88',
      fontStyle: 'bold italic'
    });
    titleHighlight.setOrigin(0.5);
    titleHighlight.setDepth(102);
    titleHighlight.setAlpha(0.4);

    // Effetto brillantezza animato
    this.tweens.add({
      targets: titleHighlight,
      alpha: { from: 0.2, to: 0.5 },
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    // Pannello turno: al centro, appena sotto il titolo (richiesta di Aldus);
    // turno e timer si ricentrano in updateUI quando cambia la larghezza
    this.turnText = this.add.text(HUD_TURN.x, HUD_TURN.y, 'Turno 1 - Team Verde', {
      fontSize: '18px',
      fill: '#fff',
      fontStyle: 'bold',
      backgroundColor: '#000000aa',
      padding: { x: 8, y: 4 }
    });

    // Timer turno (accanto al turno)
    this.timerText = this.add.text(HUD_TURN.x, HUD_TURN.y, '10s', {
      fontSize: '18px',
      fill: '#ffff00',
      fontStyle: 'bold',
      backgroundColor: '#000000aa',
      padding: { x: 8, y: 4 }
    });

    // Livello e punti delle squadre (totale della serie, compreso questo livello):
    // in alto a sinistra, più in alto del turno e sopra il pannello della mira
    this.seriesText = this.add.text(20, HUD_SERIES_Y, '', {
      fontSize: '14px',
      fill: '#ffffff',
      fontStyle: 'bold',
      backgroundColor: '#000000aa',
      padding: { x: 8, y: 3 }
    });

    // Legenda comandi (in alto a destra, piccola)
    this.instructionsText = this.add.text(this.gameWidth - 10, 90,
      this.isTouch()
        ? 'Dito di lato: muovi | Tocco veloce: salta | Pulsante Armi | Dito in su: mira, sollevalo per sparare (torna giù per annullare)'
        : '↑↓ Angolo | ←→ Muovi | C Salta | SPAZIO Spara | ENTER Armi | L Carica replay', {
      fontSize: '10px',
      fill: '#888888',
      backgroundColor: '#000000aa',
      padding: { x: 4, y: 2 }
    });
    this.instructionsText.setOrigin(1, 0);

    // Info giocatore corrente e arma (in alto a destra)
    this.currentPlayerText = this.add.text(this.gameWidth - 10, 60, 'Giocatore: ---', {
      fontSize: '14px',
      fill: '#ffffff',
      fontStyle: 'bold',
      backgroundColor: '#000000aa',
      padding: { x: 8, y: 4 }
    });
    this.currentPlayerText.setOrigin(1, 0);

    this.currentWeaponText = this.add.text(this.gameWidth - 10, 10, '💩 Pallina di Cacca', {
      fontSize: '16px',
      fill: '#ffff00',
      fontStyle: 'bold',
      backgroundColor: '#000000aa',
      padding: { x: 8, y: 4 }
    });
    this.currentWeaponText.setOrigin(1, 0);
  }

  /**
   * Mostra messaggio di fuga
   */
  showEscapeMessage(text) {
    if (this.escapeMessage) {
      this.escapeMessage.destroy();
    }

    this.escapeMessage = this.add.text(
      this.gameWidth / 2,
      80,
      text,
      {
        fontSize: '24px',
        fill: '#ff0000',
        fontStyle: 'bold',
        backgroundColor: '#000000cc',
        padding: { x: 20, y: 10 }
      }
    );
    this.escapeMessage.setOrigin(0.5);
    this.escapeMessage.setDepth(50);

    // Animazione lampeggiante
    this.tweens.add({
      targets: this.escapeMessage,
      alpha: 0.5,
      duration: 300,
      yoyo: true,
      repeat: -1
    });
  }

  /**
   * Palloncino in volo: dice al giocatore come sparare (in basso, per non
   * coprire il palloncino)
   */
  updateBalloonMessage() {
    const show = this.canShootBalloon();
    if (show && !this.balloonMessage) {
      this.balloonMessage = this.add.text(this.gameWidth / 2, this.gameHeight - 36,
        this.isTouch() ? '🎈 Tocca lo schermo per sparare al palloncino!' : '🎈 SPAZIO: spara al palloncino!', {
          fontSize: '24px', fill: '#ffff66', fontStyle: 'bold', backgroundColor: '#000000cc', padding: { x: 20, y: 10 }
        }).setOrigin(0.5).setDepth(50);
    } else if (!show && this.balloonMessage) {
      this.balloonMessage.destroy();
      this.balloonMessage = null;
    }
  }

  /**
   * Nasconde messaggio di fuga
   */
  hideEscapeMessage() {
    if (this.escapeMessage) {
      this.escapeMessage.destroy();
      this.escapeMessage = null;
    }
  }

  /**
   * Priorità di un'intensità di danno (per scegliere un solo suono)
   */
  getIntensityPriority(intensity) {
    // Assegna priorità numerica alle intensità del danno
    const priorities = { low: 1, med: 2, hig: 3 };
    return priorities[intensity] || 0;
  }

  /**
   * Fine del livello: riepilogo con i punti del livello e quelli totali della serie
   * @param {number} winnerTeam - 0, 1 o -1 (pareggio)
   * @param {string} [title] - al posto del vincitore (registrazione finita a metà)
   */
  showGameOver(winnerTeam, title = null) {
    this.levelResult = levelResult(this.series, this.sim);
    // Online l'avversario ha già smesso: si va dritti al riepilogo della serie
    if (this.lockstep && this.opponentQuit) {
      this.showSeriesEnd('L\'avversario ha smesso');
      return;
    }
    this.showLevelSummary(this.levelResult, title);
  }

  /**
   * Toglie la schermata di fine livello / fine serie
   */
  clearEndScreen() {
    if (this.endScreen) this.endScreen.destroy(true);
    this.endScreen = null;
    this.endStatusText = null;
  }

  /**
   * Crea il contenitore della schermata finale con lo sfondo scuro
   */
  createEndScreen() {
    this.clearEndScreen();
    this.endScreen = this.add.container(0, 0);
    this.endScreen.setDepth(200);
    this.endScreen.add(this.add.rectangle(
      this.gameWidth / 2, this.gameHeight / 2, this.gameWidth, this.gameHeight, 0x000000, 0.85
    ));
    return this.endScreen;
  }

  /**
   * Testo nella schermata finale
   */
  endText(x, y, text, style = {}, originX = 0.5) {
    const label = this.add.text(x, y, text, { fontSize: '20px', fill: '#ffffff', fontStyle: 'bold', ...style });
    label.setOrigin(originX, 0.5);
    this.endScreen.add(label);
    return label;
  }

  /**
   * Barra dei comandi in fondo alla schermata finale
   */
  endCommands(text) {
    if (this.isTouch()) return this.endButtons(text);
    const bar = this.endText(this.gameWidth / 2, this.gameHeight - 45, text, {
      fontSize: '19px', fontStyle: 'normal', backgroundColor: '#333333', padding: { x: 18, y: 10 }
    });
    return bar;
  }

  /**
   * Sul telefono i comandi della schermata finale diventano pulsanti da toccare:
   * 'INVIO prossimo livello  ·  P rivedi' → [Prossimo livello] [Rivedi]
   * Ogni pulsante fa quello che fa il suo tasto (vedi bindEndKeys).
   */
  endButtons(text) {
    const parts = text.split('·').map(t => t.trim()).filter(Boolean).map(part => {
      const space = part.indexOf(' ');
      const key = part.slice(0, space).toUpperCase();
      const label = part.slice(space + 1);
      return { key: key === 'INVIO' ? 'ENTER' : key, label: label.charAt(0).toUpperCase() + label.slice(1) };
    });
    const gap = 14;
    const buttons = parts.map(({ key, label }) => {
      const button = this.add.text(0, this.gameHeight - 45, label, {
        fontSize: '22px', fill: '#ffffff', fontStyle: 'bold', backgroundColor: '#3a3a5a', padding: { x: 16, y: 12 }
      }).setOrigin(0, 0.5);
      button.setInteractive();
      button.on('pointerup', () => {
        if (this.leavingLevel) return;
        if (key === 'L') { this.loadReplayFile(); return; }
        const action = this.endBindings && this.endBindings[key];
        if (action) action();
      });
      this.endScreen.add(button);
      return button;
    });
    const total = buttons.reduce((w, b) => w + b.width, 0) + gap * (buttons.length - 1);
    let x = (this.gameWidth - total) / 2;
    buttons.forEach(b => { b.x = x; x += b.width + gap; });
    return buttons[0];
  }

  /**
   * Si gioca col dito? (telefono o tablet, vedi TouchControls)
   */
  isTouch() {
    return !!(this.touchControls && this.touchControls.enabled);
  }

  /**
   * Tasti della schermata finale: toglie quelli vecchi e mette i nuovi
   * @param {object} bindings - { R: fn, N: fn, ... }
   */
  bindEndKeys(bindings) {
    this.endBindings = bindings;
    const keyboard = this.input.keyboard;
    ['R', 'P', 'S', 'M', 'N', 'Q', 'ENTER'].forEach(key => keyboard.off(`keydown-${key}`));
    this.leavingLevel = false;
    Object.entries(bindings).forEach(([key, action]) => {
      keyboard.on(`keydown-${key}`, () => {
        if (this.leavingLevel) return;
        action();
      });
    });
  }

  /**
   * Registro del livello appena giocato (o di quello che si sta rivedendo)
   */
  currentReplay() {
    return this.replayPlayer ? this.replayPlayer.replay : this.recorder.toJSON();
  }

  /**
   * Riepilogo di fine livello e scelte: avanti, rivedi, salva, smetti
   */
  showLevelSummary(result, title = null) {
    this.createEndScreen();
    const cx = this.gameWidth / 2;
    const teamColor = (team) => (team === 0 ? '#44ff44' : '#ff4444');
    const winnerLine = title || (result.repeat
      ? (this.sim.ufoWon
        ? 'Ha vinto l\'ufo: nessuno vince, il livello si ripete'
        : !this.sim.antsWon ? 'Livello pari: nessuno vince, il livello si ripete'
        : 'Hanno vinto le formiche: nessuno vince, il livello si ripete')
      : result.winnerTeam === 0 || result.winnerTeam === 1
        ? `Il Team ${this.teamLabel(result.winnerTeam)} vince il livello!`
        : 'Livello pari!');

    this.endText(cx, 48, `🏁 Livello ${result.level} finito`, {
      fontSize: '36px', fill: '#ffd700', stroke: '#000000', strokeThickness: 4
    });
    this.endText(cx, 92, winnerLine, {
      fontSize: '24px', fill: result.winnerTeam === 0 || result.winnerTeam === 1 ? teamColor(result.winnerTeam) : '#ffff00'
    });

    // Tabella: giocatore | punti del livello | punti totali della serie
    const colName = 300;
    const colLevel = 720;
    const colTotal = 880;
    const header = { fontSize: '15px', fill: '#aaaaaa' };
    this.endText(colName, 140, 'Giocatore', header, 0);
    this.endText(colLevel, 140, 'Questo livello', header);
    this.endText(colTotal, 140, 'Totale', header);

    let y = 172;
    [...result.players].sort((a, b) => b.score - a.score).forEach(player => {
      const style = { fontSize: '20px', fill: teamColor(player.team) };
      const badge = player.team === 0 ? '🟢' : '🔴';
      this.endText(colName, y, `${badge} ${player.name}${player.alive ? '' : ' 💀'}`, style, 0);
      this.endText(colLevel, y, signed(player.score), style);
      this.endText(colTotal, y, signed(player.total), style);
      y += 32;
    });

    // Squadre: punti del livello, totale (anche negativo) e livelli vinti
    const history = [...this.series.history, { winnerTeam: result.winnerTeam }];
    const won = levelsWon(history);
    const line = this.add.rectangle(cx + 30, y - 6, 700, 2, 0x666666);
    this.endScreen.add(line);
    y += 18;
    [0, 1].forEach(team => {
      const style = { fontSize: '22px', fill: teamColor(team) };
      this.endText(colName, y, `Team ${this.teamLabel(team)}`, style, 0);
      this.endText(colLevel, y, signed(result.teamScores[team]), style);
      this.endText(colTotal, y, signed(result.totals[team]), style);
      this.endText(colTotal + 80, y, `livelli vinti: ${won[team]}`, { fontSize: '15px', fill: '#cccccc' }, 0);
      y += 36;
    });

    // Chi è in testa nella serie
    const leader = seriesLeader(result.totals);
    const gap = Math.abs(result.totals[0] - result.totals[1]);
    this.endText(cx, y + 18, leader === -1
      ? 'Le squadre sono pari'
      : `In testa: Team ${this.teamLabel(leader)} con ${gap.toLocaleString('it-IT')} punti di vantaggio`,
    { fontSize: '18px', fill: leader === -1 ? '#ffff00' : teamColor(leader), fontStyle: 'normal' });
    if (!title) this.endText(cx, y + 50, this.livesSummary(result), { fontSize: '20px', fill: '#ff8fa3' });

    // Riga per i messaggi (online: "aspetto l'avversario")
    this.endStatusText = this.endText(cx, this.gameHeight - 95, '', { fontSize: '17px', fill: '#ffe680', fontStyle: 'normal' });

    const replay = this.currentReplay();
    const save = () => this.downloadReplay(replay);

    if (!title && result.outOfLives !== -1) {
      // Vite finite: resta solo il riepilogo della serie
      const end = () => this.showSeriesEnd();
      this.endCommands(`INVIO riepilogo finale${this.lockstep ? '' : '  ·  P rivedi'}  ·  S salva registrazione`);
      this.bindEndKeys({
        ENTER: end,
        N: end,
        S: save,
        ...(this.lockstep ? {} : { P: () => this.leaveLevel({ replay, mode: this.mode, series: this.series }) })
      });
      return;
    }

    if (this.lockstep) {
      // Online: si va avanti quando lo vogliono tutti e due
      this.endCommands(`INVIO ${result.repeat ? 'rigioca il livello' : 'prossimo livello'}  ·  S salva registrazione  ·  Q smetti`);
      const next = () => this.requestNextLevel();
      this.bindEndKeys({ ENTER: next, N: next, S: save, Q: () => this.quitOnlineSeries() });
      if (this.nextLevel && this.nextLevel.remote) this.setEndStatus(`L'avversario vuole andare avanti: ${this.isTouch() ? 'tocca Prossimo livello' : 'premi INVIO'}`);
      return;
    }

    if (title) {
      // Registrazione finita a metà livello: non si può andare avanti
      this.endCommands('P rivedi  ·  S salva  ·  R nuova partita  ·  M menu  ·  L carica');
      this.bindEndKeys({
        P: () => this.leaveLevel({ replay, mode: this.mode, series: this.series }),
        S: save,
        R: () => this.leaveLevel({ replay: null, mode: this.mode || GameMode.TWO_PLAYERS }),
        M: () => this.leaveLevel({ replay: null, mode: null, showMenu: true })
      });
      return;
    }

    this.endCommands(`INVIO ${result.advance ? 'prossimo livello' : 'rigioca il livello'}  ·  P rivedi  ·  S salva registrazione  ·  Q smetti`);
    const next = () => this.goToNextLevel();
    this.bindEndKeys({
      ENTER: next,
      N: next,
      P: () => this.leaveLevel({ replay, mode: this.mode, series: this.series }),
      S: save,
      Q: () => this.showSeriesEnd()
    });
  }

  /**
   * Vite rimaste a fine livello, e cosa è cambiato
   */
  livesSummary(result) {
    const { lives, outOfLives } = result;
    if (lives.includes(null)) {
      const left = lives.find(n => n !== null);
      if (outOfLives !== -1) return '💔 Hai perso l\'ultima vita';
      const lost = !result.repeat && !result.advance;
      return `${lost ? '💔 Hai perso una vita  ·  ' : ''}❤️ Vite rimaste: ${left}`;
    }
    const text = `❤️ Vite: Verde ${lives[0]}  ·  Rosso ${lives[1]}`;
    return outOfLives === -1 ? text : `${text}  ·  il Team ${this.teamLabel(outOfLives)} ha finito le vite`;
  }

  /**
   * Riga dei messaggi nella schermata di fine livello
   */
  setEndStatus(text) {
    if (this.endStatusText) this.endStatusText.setText(text);
  }

  /**
   * Lascia questo livello (una volta sola, anche se si premono due tasti insieme)
   */
  leaveLevel(data) {
    if (this.leavingLevel) return;
    this.leavingLevel = true;
    this.scene.restart(data);
  }

  /**
   * Dopo un livello (stesso PC o contro il computer): il successivo se si è vinto, altrimenti
   * lo stesso livello. Campo nuovo, punti che continuano
   */
  goToNextLevel() {
    const result = this.levelResult || levelResult(this.series, this.sim);
    const series = advanceSeries(this.series, result);
    this.leaveLevel({
      replay: null,
      // Un registro caricato da file non dice contro chi si giocava: si continua in due
      mode: this.mode || GameMode.TWO_PLAYERS,
      series,
      // Non ha vinto nessuno: stesso livello, stesso campo
      seed: result.repeat ? this.sim.seed : nextLevelSeed(this.sim.seed, series.level)
    });
  }

  /**
   * Fine della serie: chi ha vinto e i punti di ogni livello
   * @param {string} [note] - riga in più (es. "L'avversario ha smesso")
   */
  showSeriesEnd(note = null) {
    const result = this.levelResult || levelResult(this.series, this.sim);
    const series = advanceSeries(this.series, result);
    this.createEndScreen();
    const cx = this.gameWidth / 2;
    const teamColor = (team) => (team === 0 ? '#44ff44' : '#ff4444');
    const leader = seriesWinner(series);
    const gameOver = result.outOfLives !== -1;
    // Contro il computer, vite finite: conta fin dove si è arrivati
    const heading = gameOver && series.lives.includes(null)
      ? `💀 Vite finite! Sei arrivato al livello ${series.level}`
      : leader === -1 ? '🤝 Fine della serie: pareggio!' : `🏆 Fine della serie: vince il Team ${this.teamLabel(leader)}!`;
    const notes = [gameOver && !series.lives.includes(null) ? `il Team ${this.teamLabel(result.outOfLives)} ha finito le vite` : null, note].filter(Boolean);
    const played = series.history.length;

    this.endText(cx, 48, heading, {
      fontSize: '30px', fill: leader === -1 ? '#ffff00' : teamColor(leader), stroke: '#000000', strokeThickness: 4
    });
    this.endText(cx, 90, `${played} ${played === 1 ? 'partita giocata' : 'partite giocate'}${notes.map(n => `  ·  ${n}`).join('')}`, {
      fontSize: '18px', fill: '#cccccc', fontStyle: 'normal'
    });

    // Tabella dei livelli: gli ultimi che entrano nello schermo
    const colLevel = 380;
    const colGreen = 560;
    const colRed = 720;
    const colWinner = 880;
    const header = { fontSize: '15px', fill: '#aaaaaa' };
    this.endText(colLevel, 132, 'Livello', header);
    this.endText(colGreen, 132, 'Verde', header);
    this.endText(colRed, 132, 'Rosso', header);
    this.endText(colWinner, 132, 'Vince', header);

    const MAX_ROWS = 8;
    const rows = series.history.slice(-MAX_ROWS);
    let y = 160;
    if (series.history.length > MAX_ROWS) {
      this.endText(cx, y, `… ${series.history.length - MAX_ROWS} partite prima`, { fontSize: '14px', fill: '#888888', fontStyle: 'normal' });
      y += 24;
    }
    rows.forEach(h => {
      const style = { fontSize: '18px', fontStyle: 'normal' };
      this.endText(colLevel, y, String(h.level), { ...style, fill: '#ffffff' });
      this.endText(colGreen, y, signed(h.teamScores[0]), { ...style, fill: teamColor(0) });
      this.endText(colRed, y, signed(h.teamScores[1]), { ...style, fill: teamColor(1) });
      this.endText(colWinner, y, h.winnerTeam === 0 ? '🟢' : h.winnerTeam === 1 ? '🔴' : '=', { ...style, fill: '#ffffff' });
      y += 28;
    });

    const won = levelsWon(series.history);
    this.endScreen.add(this.add.rectangle(cx + 30, y - 4, 620, 2, 0x666666));
    y += 22;
    this.endText(colLevel, y, 'Totale', { fontSize: '22px', fill: '#ffd700' });
    this.endText(colGreen, y, signed(series.totals[0]), { fontSize: '22px', fill: teamColor(0) });
    this.endText(colRed, y, signed(series.totals[1]), { fontSize: '22px', fill: teamColor(1) });
    y += 32;
    this.endText(cx, y, `Livelli vinti: Verde ${won[0]}  ·  Rosso ${won[1]}`, { fontSize: '16px', fill: '#cccccc', fontStyle: 'normal' });

    if (this.lockstep) {
      this.endCommands('M torna al menu');
      this.bindEndKeys({
        M: () => {
          this.online.connection.close();
          this.leaveLevel({ replay: null, mode: null, showMenu: true });
        }
      });
      return;
    }
    this.endCommands('R nuova serie  ·  M menu  ·  L carica una registrazione');
    this.bindEndKeys({
      R: () => this.leaveLevel({ replay: null, mode: this.mode || GameMode.TWO_PLAYERS }),
      M: () => this.leaveLevel({ replay: null, mode: null, showMenu: true })
    });
  }

  /**
   * Salva il registro della partita come file JSON
   */
  downloadReplay(replay) {
    const blob = new Blob([JSON.stringify(replay)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `scravagghi-replay-${replay.seed}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * Chiede un file di registrazione e lo fa rivedere
   */
  loadReplayFile() {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.onchange = () => {
      const file = picker.files && picker.files[0];
      if (!file) return;
      file.text().then(text => {
        let replay = null;
        try {
          replay = JSON.parse(text);
        } catch (e) {
          replay = null;
        }
        const error = replay ? validateReplay(replay) : 'Il file non è un JSON valido';
        if (error) {
          this.showMessage(`⚠️ ${error}`);
          return;
        }
        this.scene.restart({ replay, mode: this.mode });
      });
    };
    picker.click();
  }

  /**
   * Messaggio temporaneo al centro dello schermo
   */
  showMessage(text) {
    const message = this.add.text(this.gameWidth / 2, this.gameHeight / 2, text, {
      fontSize: '22px',
      fill: '#ffffff',
      backgroundColor: '#000000cc',
      padding: { x: 16, y: 8 }
    });
    message.setOrigin(0.5);
    message.setDepth(300);
    this.tweens.add({ targets: message, alpha: 0, delay: 2500, duration: 500, onComplete: () => message.destroy() });
  }

  /**
   * Fine di un replay: dice se la partita rivista è identica a quella registrata
   */
  finishReplay() {
    this.replayEnded = true;
    const mismatches = this.replayPlayer.mismatches;
    if (this.replayLabel) {
      this.replayLabel.setDepth(250);
      this.replayLabel.setY(this.gameHeight - 110);
      this.replayLabel.setText(mismatches.length === 0
        ? '▶ REPLAY finito: identico alla partita ✓'
        : `▶ REPLAY finito: ${mismatches.length} differenze ✗`);
    }
    if (this.sim.phase !== 'gameOver') {
      // Registrazione salvata a partita in corso: offre comunque i comandi
      this.showGameOver(-1, 'Fine della registrazione');
    }
  }

  /**
   * Aggiorna UI
   */
  updateUI() {
    const sim = this.sim;
    this.turnText.setText(`Turno ${sim.turn} - Team ${this.teamLabel(sim.teamId)}`);
    this.timerText.setText(`${Math.ceil(sim.turnTimeLeft / 1000)}s`);
    // Turno e timer centrati insieme sotto il titolo
    const turnWidth = this.turnText.width + HUD_TURN.gap + this.timerText.width;
    this.turnText.setX(Math.round((this.gameWidth - turnWidth) / 2));
    this.timerText.setX(this.turnText.x + this.turnText.width + HUD_TURN.gap);

    const seconds = Math.ceil(sim.turnTimeLeft / 1000);
    this.timerText.setText(`${seconds}s`);
    this.timerText.setColor(seconds <= 3 ? '#ff0000' : '#ffff00');

    if (this.seriesText) {
      const level = teamScores(sim);
      const total = [this.series.totals[0] + level[0], this.series.totals[1] + level[1]];
      // Vite, comprese quelle appena trovate nelle casse di questo livello
      const lives = this.series.lives.map((n, team) => (n === null ? null : n + sim.crates.livesFound[team]));
      const livesText = lives.includes(null)
        ? `❤️ Vite ${lives.find(n => n !== null)}`
        : `❤️ Vite: Verde ${lives[0]}, Rosso ${lives[1]}`;
      this.seriesText.setText(`Livello ${this.series.level}  ·  Punti: Verde ${signed(total[0])}  ·  Rosso ${signed(total[1])}\n${livesText}`);
    }

    const beetle = sim.activeBeetle;
    if (beetle && this.currentPlayerText) {
      this.currentPlayerText.setText(`Giocatore: ${beetle.name}`);
      this.currentPlayerText.setColor(beetle.team_id === 0 ? '#44ff44' : '#ff4444');
    }

    if (beetle && this.currentWeaponText) {
      const inventory = beetle.weaponInventory;
      const weaponDef = inventory.getCurrentWeaponDef();
      const ammo = inventory.getAmmo(inventory.getCurrentWeapon());
      this.currentWeaponText.setText(`${weaponDef.icon} ${weaponDef.name} (${ammo === Infinity ? '∞' : ammo})`);
    }
  }

  /**
   * Apre il selettore armi (la scelta diventa un'azione per la simulazione)
   */
  openWeaponSelector() {
    if (this.isSelectingWeapon || !this.sim.activeBeetle) return;

    this.isSelectingWeapon = true;
    this.weaponSelector.show(this.sim.activeBeetle.weaponInventory, (weaponType) => {
      this.isSelectingWeapon = false;
      if (weaponType) {
        this.sendAction({ type: 'selectWeapon', weapon: weaponType });
      }
    });
  }

  /**
   * Aggiorna info debug
   */
  updateDebugInfo() {
    const fpsElement = document.getElementById('fps');
    const modeElement = document.getElementById('mode');
    const angleElement = document.getElementById('angle');
    const powerElement = document.getElementById('power');

    if (fpsElement) {
      fpsElement.textContent = `FPS: ${Math.round(this.game.loop.actualFps)}`;
    }
    if (modeElement) {
      modeElement.textContent = `Mode: ${this.sim.phase}`;
    }
    if (angleElement && this.aimController) {
      angleElement.textContent = `Angle: ${Math.round(this.aimController.angle)}°`;
    }
    if (powerElement && this.aimController) {
      powerElement.textContent = `Power: ${Math.round(this.aimController.power * 100)}%`;
    }
  }

  /**
   * Pendenza del terreno sotto uno scarabeo (radianti), 0 se è in aria
   * o se sotto le zampe il terreno è irregolare
   */
  getSlopeAngle(beetle) {
    if (beetle.airborne) return 0;
    const span = 8;
    const x = beetle.position.x;
    const y = beetle.position.y;
    const physics = this.sim.physics;
    const left = physics.surfaceBelow(x - span, y - 12);
    const right = physics.surfaceBelow(x + span, y - 12);
    if (Math.abs(left - y) > 16 || Math.abs(right - y) > 16) return 0;
    const angle = Math.atan2(right - left, span * 2);
    return Math.max(-0.6, Math.min(0.6, angle));
  }

  update(time, delta) {
    // Nuvole
    if (this.clouds && this.clouds.length > 0) {
      const deltaSeconds = delta / 1000;
      this.clouds.forEach(cloudData => {
        cloudData.sprite.x += cloudData.speed * deltaSeconds;
        if (cloudData.sprite.x > this.gameWidth + 100) {
          cloudData.sprite.x = -100;
        }
        cloudData.sprite.y = cloudData.baseY + Math.sin(time * 0.001 + cloudData.baseY) * 2;
      });
    }

    // Pioggia e lampi (solo grafica: non tocca la simulazione)
    if (this.weatherView) this.weatherView.update(delta);
    if (this.seaView) this.seaView.update(delta);

    if (this.aimController && !this.isSelectingWeapon && !this.aimController.locked) {
      this.aimController.update(delta);
    }
    if (this.touchControls) this.touchControls.update();

    // Simulazione a passi fissi: quanti passi servono per il tempo trascorso
    this.simAccumulator += Math.min(delta, 250) / 1000;
    let ticks = 0;
    // Online, chi guarda e resta indietro recupera qualche passo in più
    let catchUp = this.lockstep && !this.lockstep.isLocalTurn(this.sim)
      ? Math.max(0, this.lockstep.backlog(this.sim) - CATCH_UP_SLACK) : 0;
    while ((this.simAccumulator >= SIM_DT || catchUp > 0) && ticks < MAX_TICKS_PER_FRAME &&
           !this.replayEnded && !this.inMenus()) {
      const tick = this.sim.tick + 1;
      let input;
      if (this.lockstep) {
        if (this.onlineEnded || !this.lockstep.canStep(this.sim)) {
          // I passi dell'avversario non sono ancora arrivati: si aspetta
          this.simAccumulator = Math.min(this.simAccumulator, SIM_DT);
          break;
        }
        input = this.lockstep.inputFor(this.sim, this.readInput());
      } else if (this.replayPlayer) input = this.replayPlayer.inputFor(tick, this.sim);
      else if (this.inputSource) input = this.inputSource(tick);
      else if (this.computer && this.computer.controls(this.sim)) input = this.computer.nextInput(this.sim);
      else input = this.readInput();

      const actions = this.sim.step(input);
      if (this.recorder) this.recorder.record(this.sim.tick, input, actions);
      if (this.lockstep) this.lockstep.afterStep(this.sim);
      this.processSimEvents();

      if (this.replayPlayer) {
        this.replayPlayer.check(this.sim.tick, this.sim);
        if (this.replayPlayer.isFinished(this.sim.tick)) this.finishReplay();
      }
      if (this.simAccumulator >= SIM_DT) this.simAccumulator -= SIM_DT;
      else catchUp--;
      ticks++;
    }
    if (ticks === MAX_TICKS_PER_FRAME) this.simAccumulator = 0;

    if (this.lockstep) {
      this.lockstep.flush(time);
      const waiting = !this.inMenus() && this.sim.phase !== 'gameOver' && !this.lockstep.canStep(this.sim);
      this.updateWaitingNotice(waiting, time);
      this.updateOnlineAim(time);
      if (this.lockstep.desync && !this.desyncShown) {
        this.desyncShown = true;
        console.warn('⚠️ Partita online fuori sincrono', this.lockstep.desync);
        this.showMessage('⚠️ Le due partite non coincidono più');
      }
    }

    // Disegno
    this.beetleViews.forEach(view => {
      if (view.isAlive()) view.animate(delta, this.getSlopeAngle(view.beetle));
    });
    this.updateProjectileSprites();
    this.terrainRenderer.updateRocks(this.sim.rocks.moving);
    if (this.antView) this.antView.draw(this.sim.ants.ants, delta);
    if (this.ufoView) this.ufoView.draw(this.sim.ufo, delta);
    this.rifleView.draw(this.sim, delta);
    this.mindView.draw(this.sim, this.aimController, delta);

    // Passi: il suono si ripete mentre lo scarafaggio di turno cammina
    if (this.soundManager) {
      const walker = this.sim.activeBeetle;
      this.soundManager.setRain(!!this.weather && this.weather.rainy, this.weather ? this.weather.intensity : 0);
      this.soundManager.setSea(!!this.sim.islands);
      this.soundManager.setUfo(!!this.sim.ufo && this.sim.ufo.flying && !this.inMenus());
      this.soundManager.setMindLift(!!this.sim.mind && !this.inMenus());
      this.soundManager.setWalking(!!walker && this.sim.canMove() && this.sim.walkSpeed !== 0 &&
        !walker.airborne && !this.sim.isJumping && !this.inMenus());
    }

    const beetle = this.sim.activeBeetle;
    if (beetle && this.sim.phase === 'aiming') {
      this.aimController.shooterX = beetle.position.x;
      this.aimController.shooterY = beetle.position.y - beetle.height;

      // Il computer "prende la mira": il mirino si muove verso il suo colpo
      if (this.aimController.locked && this.aimController.isAiming && this.computer) {
        const preview = this.computer.aimPreview();
        if (preview) {
          this.aimController.angle = preview.angle;
          this.aimController.power = preview.power;
        }
        this.aimController.updateGraphics();
      }
    }

    this.updateBalloonMessage();

    if (this.sim.phase === 'escaping' && this.isHumanTurn()) {
      if (!this.escapeMessage) {
        this.showEscapeMessage(this.isTouch() ? 'SCAPPA! Trascina il dito per muoverti' : 'SCAPPA! ← → per muoverti');
      }
    } else if (this.escapeMessage) {
      this.hideEscapeMessage();
    }

    if (this.sim.phase !== 'gameOver') {
      this.updateUI();
    }
    this.updateDebugInfo();
  }
}
