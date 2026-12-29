import { GameScene, CREDIT_TEXT, HOW_TO_PLAY_KEY } from './GameScene.js';
import { HowToPlayDirector, HOW_TO_PLAY_SEED, CHAPTERS } from '../sim/HowToPlayScript.js';
import { SoundManager } from '../managers/SoundManager.js';
import { isTouchDevice, enterFullscreenOnTouch } from '../input/TouchControls.js';
import { ComputerPlayer, Difficulty } from '../sim/ComputerPlayer.js';
import { NO_INPUT } from '../sim/GameSimulation.js';
import { SOUND_CATEGORIES, mergeSoundLists } from '../managers/SoundStore.js';

/** Modalità della partita dimostrativa (nessuno alla tastiera, niente computer) */
const DEMO_MODE = 'dimostrazione';
const DEPTH = 240;
/** Volume dei suoni durante l'animazione (3/4 del volume pieno) */
export const HOW_TO_PLAY_VOLUME = 0.75;
/** Dopo la spiegazione gli scarabei giocano da soli per questi secondi, poi si ricomincia */
export const FREE_PLAY_SECONDS = 20;
/** Se allo scadere c'è un colpo in volo si aspetta che finisca, ma non oltre questi secondi in più */
const FREE_PLAY_GRACE_SECONDS = 6;
/** Tasti freccia: disegnati come frecce vere, più leggibili del carattere */
const ARROW_KEYS = { '←': 180, '→': 0, '↑': -90, '↓': 90 };
const KEY_CAP_H = 44;
/** Tasti un po' più piccoli e più in alto, per non coprire il testo della didascalia */
const KEY_CAPS_SCALE = 0.92;
const KEY_CAPS_LIFT = 12;

/**
 * Animazione "Come si gioca": una partita vera che si gioca da sola
 * (sim/HowToPlayScript.js) con le didascalie e i tasti da usare.
 * Alla fine gli scarabei giocano da soli per 20 secondi, senza didascalie (con l'IA del computer),
 * poi si ricomincia. Gira in loop, con i suoni del gioco a 3/4 del volume.
 *
 * I browser non lasciano suonare una pagina finché non la si tocca (clic o
 * tasto): fino ad allora l'animazione è muta e in basso a destra c'è
 * "Accendi i suoni", che accende l'audio senza uscire.
 *
 * È la schermata iniziale del gioco (clic o INVIO aprono il menu), ma si può
 * usare ovunque si aspetti, per esempio in una sala d'attesa:
 *
 *   // a schermo intero al posto della scena corrente
 *   this.scene.start('HowToPlayScene', { prompt: 'In attesa dell\'avversario…', exitOnInput: false });
 *   // sopra un'altra scena, da chiudere quando serve
 *   this.scene.launch('HowToPlayScene', { prompt: null, exitOnInput: false });
 *   this.scene.stop('HowToPlayScene');
 *
 * Opzioni (data):
 * - prompt: testo che lampeggia in alto (null = nessuno). Predefinito: "Clicca per giocare"
 * - exitOnInput: clic, INVIO o SPAZIO escono (predefinito true)
 * - exitTo: {key, data} scena da avviare all'uscita (predefinito: il menu di GameScene)
 * - sound: suoni accesi (predefinito true); volume: da 0 a 1 (predefinito 0,75)
 * - loop: ricomincia da capo alla fine (predefinito true); senza loop alla fine
 *   emette l'evento 'howtoplay-finished' sulla scena
 * All'uscita emette l'evento 'howtoplay-exit'.
 */
export class HowToPlayScene extends GameScene {
  constructor() {
    super({ key: HOW_TO_PLAY_KEY });
  }

  /**
   * Nessun caricamento: i suoni li ha già caricati GameScene, che parte per prima
   */
  preload() {}

  create(data = {}) {
    this.options = {
      prompt: data.prompt === undefined ? (isTouchDevice() ? 'Tocca per giocare' : 'Clicca per giocare') : data.prompt,
      exitOnInput: data.exitOnInput !== false,
      exitTo: data.exitTo || { key: 'GameScene', data: { showMenu: true } },
      loop: data.loop !== false,
      sound: data.sound !== false,
      volume: Number.isFinite(data.volume) ? data.volume : HOW_TO_PLAY_VOLUME
    };

    // Suoni del gioco, più piano (GameScene.create li prepara con soundManager.create())
    this.soundManager = this.options.sound ? new SoundManager(this) : null;
    if (this.soundManager) this.soundManager.masterVolume = Math.max(0, Math.min(1, this.options.volume));
    this.audioButtonPressed = false;
    // il copione è fatto col sereno, sul campo di sempre
    super.create({ mode: DEMO_MODE, seed: HOW_TO_PLAY_SEED, weather: 'sereno', scenario: 'campo', allWeapons: true });

    // La tastiera non gioca: niente "carica replay" e niente fine partita
    this.input.keyboard.off('keydown-L');
    // La legenda dei tasti in alto la sostituiscono le didascalie
    if (this.instructionsText) this.instructionsText.setVisible(false);
    if (this.seriesText) this.seriesText.setVisible(false); // la demo non ha livelli

    this.director = new HowToPlayDirector(this.sim);
    this.inputSource = () => this.director.step();
    this.shownChapter = -1;
    this.freePlay = null;
    this.finished = false;
    this.exiting = false;

    this.createOverlay();
    this.createSoundPanelPreview();
    this.createAudioButton();
    this.bindExit();
  }

  /**
   * Il browser tiene l'audio spento finché non si tocca la pagina: niente suoni
   * fino ad allora (altrimenti partirebbero tutti insieme allo sblocco)
   */
  audioLocked() {
    return !!(this.sound && this.sound.locked);
  }

  /**
   * "Accendi i suoni": il clic sblocca l'audio (lo fa Phaser a
   * ogni clic o tasto sulla pagina) ma non esce dall'animazione
   */
  createAudioButton() {
    this.audioButton = null;
    if (!this.soundManager || !this.audioLocked()) return;
    // Testo corto: non deve coprire la riga dei crediti
    const button = this.add.text(this.gameWidth - 12, this.gameHeight - 12, '🔈 Accendi i suoni', {
      fontSize: '16px', fill: '#ffffff', fontStyle: 'bold', backgroundColor: '#1a1a2ecc',
      padding: { x: 10, y: 6 }
    }).setOrigin(1, 1).setDepth(DEPTH + 1);
    button.setInteractive({ useHandCursor: true });
    button.on('pointerover', () => button.setColor('#ffd700'));
    button.on('pointerout', () => button.setColor('#ffffff'));
    button.on('pointerdown', () => { this.audioButtonPressed = true; });
    this.audioButton = button;
  }

  /** Nessuno gioca alla tastiera: il mirino si muove da solo */
  isHumanTurn() {
    return false;
  }

  /** La dimostrazione ricomincia invece di mostrare la classifica */
  showGameOver() {}

  // ------------------------------------------------------------------
  // Didascalie
  // ------------------------------------------------------------------

  createOverlay() {
    const cx = this.gameWidth / 2;
    const overlay = this.add.container(0, 0).setDepth(DEPTH);

    if (this.options.prompt) {
      const prompt = this.add.text(cx, 100, this.options.prompt, {
        fontSize: '30px', fill: '#ffffff', fontStyle: 'bold', stroke: '#3d1a00', strokeThickness: 6
      }).setOrigin(0.5);
      overlay.add(prompt);
      this.tweens.add({
        targets: prompt, alpha: { from: 1, to: 0.45 }, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
      });
      if (this.options.exitOnInput && !isTouchDevice()) {
        overlay.add(this.add.text(cx, 132, 'oppure premi INVIO', {
          fontSize: '15px', fill: '#ffffff', stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5));
      }
    }

    // Riquadro della didascalia, in basso
    const panelW = 780;
    const panelH = 110;
    const panelY = this.gameHeight - 50 - panelH / 2;
    this.panelY = panelY;
    this.panelRaised = false;
    this.panel = this.add.container(cx, panelY);
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2e, 0.88);
    bg.fillRoundedRect(-panelW / 2, -panelH / 2, panelW, panelH, 12);
    bg.lineStyle(3, 0xffd700, 1);
    bg.strokeRoundedRect(-panelW / 2, -panelH / 2, panelW, panelH, 12);
    this.panel.add(bg);

    const left = -panelW / 2 + 20;
    this.stepLabel = this.add.text(left, -panelH / 2 + 10, '', {
      fontSize: '12px', fill: '#ffd700', fontStyle: 'bold'
    });
    this.titleLabel = this.add.text(left, -panelH / 2 + 26, '', {
      fontSize: '24px', fill: '#ffffff', fontStyle: 'bold'
    });
    this.textLabel = this.add.text(left, -panelH / 2 + 58, '', {
      fontSize: '15px', fill: '#dddddd', wordWrap: { width: panelW - 40 }
    });
    this.keysRow = this.add.container(panelW / 2 - 20, -panelH / 2 + 40 - KEY_CAPS_LIFT).setScale(KEY_CAPS_SCALE);
    this.panel.add([this.stepLabel, this.titleLabel, this.textLabel, this.keysRow]);
    overlay.add(this.panel);

    const credit = this.createCreditText();
    overlay.add(credit);
    this.overlay = overlay;
    this.keyCaps = [];
  }

  /**
   * Tasti del capitolo, allineati a destra nel riquadro; quelli "premuti" si illuminano
   */
  buildKeyCaps(keys) {
    this.keysRow.removeAll(true);
    this.keyCaps = [];
    let x = 0;
    [...keys].reverse().forEach(label => {
      const arrow = label in ARROW_KEYS;
      const w = arrow ? 54 : (label.length > 2 ? 24 + label.length * 12 : KEY_CAP_H);
      x -= w;
      const g = this.add.graphics();
      // Le frecce si disegnano (drawKeyCap): il carattere sarebbe troppo piccolo
      const text = this.add.text(x + w / 2, 0, arrow ? '' : label, {
        fontSize: '20px', fontStyle: 'bold', fill: '#1a1a2e'
      }).setOrigin(0.5);
      const cap = { label, g, text, x, w, lit: null };
      this.keysRow.add([g, text]);
      this.keyCaps.push(cap);
      x -= 10;
    });
    this.titleLabel.setWordWrapWidth(780 - 40 + x * KEY_CAPS_SCALE - 10);
  }

  drawKeyCap(cap, lit) {
    if (cap.lit === lit) return;
    cap.lit = lit;
    const { g, x, w } = cap;
    const h = KEY_CAP_H;
    const dy = lit ? 2 : 0;
    g.clear();
    if (!lit) {
      g.fillStyle(0x000000, 0.6);
      g.fillRoundedRect(x, -h / 2 + 3, w, h, 6);
    }
    g.fillStyle(lit ? 0xffffff : 0xffd700, 1);
    g.fillRoundedRect(x, -h / 2 + dy, w, h, 6);
    g.lineStyle(2, 0x3d1a00, 1);
    g.strokeRoundedRect(x, -h / 2 + dy, w, h, 6);
    if (cap.label in ARROW_KEYS) this.drawArrow(g, x + w / 2, dy, ARROW_KEYS[cap.label]);
    cap.text.setY(dy);
  }

  /** Freccia grande (asta e punta) centrata in (cx, cy), girata di `deg` gradi */
  drawArrow(g, cx, cy, deg) {
    const rad = deg * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const pt = (px, py) => ({ x: cx + px * cos - py * sin, y: cy + px * sin + py * cos });
    // Verso destra: asta da -14 a 2, punta da 2 a 15
    const shaft = [pt(-14, -4), pt(3, -4), pt(3, 4), pt(-14, 4)];
    const head = [pt(15, 0), pt(1, -12), pt(1, 12)];
    g.fillStyle(0x1a1a2e, 1);
    g.fillPoints(shaft, true);
    g.fillPoints(head, true);
  }

  showChapter(index) {
    const chapter = CHAPTERS[index];
    this.shownChapter = index;
    this.stepLabel.setText(`COME SI GIOCA · ${index + 1}/${CHAPTERS.length}`);
    this.titleLabel.setText(chapter.title);
    this.textLabel.setText(chapter.text);
    this.buildKeyCaps(chapter.keys || []);
    this.panel.setAlpha(0);
    this.tweens.add({ targets: this.panel, alpha: 1, duration: 250 });
  }

  // ------------------------------------------------------------------
  // Schermata dei suoni ("Esclamazioni", voce 5 del menu)
  // ------------------------------------------------------------------

  /**
   * Copia disegnata del pannello "Esclamazioni" (ui/SoundPanel.js, che è HTML
   * e non si può mostrare dentro l'animazione), con le categorie e i file veri.
   * Un riquadro giallo passa da un pulsante all'altro.
   */
  createSoundPanelPreview() {
    const W = 660;
    const H = 330;
    const cx = this.gameWidth / 2;
    const top = this.panelY - 55 - 4 - H; // poco sopra la didascalia, sotto "Clicca per giocare"
    const box = this.add.container(cx - W / 2, top).setDepth(DEPTH).setVisible(false);
    const left = 18;
    const font = (size, color, bold = false) => ({ fontFamily: 'Arial, sans-serif', fontSize: `${size}px`, fill: color, fontStyle: bold ? 'bold' : 'normal' });

    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.45);
    bg.fillRoundedRect(6, 8, W, H, 10);
    bg.fillStyle(0x1a1a2e, 1);
    bg.fillRoundedRect(0, 0, W, H, 10);
    bg.lineStyle(3, 0xffd700, 1);
    bg.strokeRoundedRect(0, 0, W, H, 10);
    box.add(bg);
    box.add(this.add.text(left, 12, '🔊 Esclamazioni', font(22, '#ffd700', true)));
    box.add(this.add.text(left, 42, 'Aggiungi, sostituisci o togli i suoni del gioco (.wav, .mp3, .ogg). Restano salvati in questo browser.',
      { ...font(12, '#bbbbbb'), wordWrap: { width: W - 2 * left } }));

    const buttons = [];
    const button = (x, y, label, fill) => {
      const t = this.add.text(x + 8, y + 4, label, font(12, '#ffffff'));
      const w = Math.ceil(t.width) + 16;
      const g = this.add.graphics();
      g.fillStyle(fill, 1);
      g.fillRoundedRect(x, y, w, 22, 4);
      g.lineStyle(1, 0x666666, 1);
      g.strokeRoundedRect(x, y, w, 22, 4);
      box.add([g, t]);
      buttons.push({ x, y, w });
      return x + w + 6;
    };

    // Due categorie vere, con i loro file (al massimo 2)
    let manifest = null;
    try { manifest = this.cache.json.get('sounds-manifest'); } catch (e) { manifest = null; }
    const lists = manifest ? mergeSoundLists(manifest) : {};
    let y = 76;
    for (const id of ['byte-hig', 'jump']) {
      const category = SOUND_CATEGORIES.find(c => c.id === id);
      if (!category) continue;
      const line = this.add.graphics();
      line.lineStyle(1, 0x333333, 1);
      line.lineBetween(left, y, W - left, y);
      box.add(line);
      box.add(this.add.text(left, y + 8, category.label, font(14, '#ffe680', true)));
      y += 32;
      const entries = (lists[id] || []).slice(0, 2);
      const names = entries.length ? entries.map(e => e.name) : ['(suono)'];
      for (const name of names) {
        box.add(this.add.text(left, y + 4, name, font(13, '#ffffff')));
        const tag = this.add.text(left + 210, y + 5, 'originale', { ...font(11, '#cccccc'), backgroundColor: '#333333', padding: { x: 6, y: 1 } });
        box.add(tag);
        let x = left + 290;
        x = button(x, y, '▶ Ascolta', 0x333333);
        x = button(x, y, 'Sostituisci', 0x333333);
        button(x, y, 'Togli', 0x5a2727);
        y += 26;
      }
      button(left, y + 2, '+ Aggiungi suoni', 0x2d5a27);
      y += 34;
    }
    const footerY = H - 36;
    const line = this.add.graphics();
    line.lineStyle(1, 0x333333, 1);
    line.lineBetween(0, footerY - 8, W, footerY - 8);
    box.add(line);
    button(left, footerY, 'Ripristina suoni originali', 0x5a2727);
    const closeLabel = 'Chiudi (ESC)';
    const probe = this.add.text(0, 0, closeLabel, font(12, '#ffffff'));
    const closeW = Math.ceil(probe.width) + 16;
    probe.destroy();
    button(W - left - closeW, footerY, closeLabel, 0x333333);

    // Riquadro che "preme" a turno ▶ Ascolta e + Aggiungi suoni
    const focus = this.add.graphics();
    box.add(focus);
    const targets = buttons.filter((b, i) => i % 3 === 0 || b.w > 100).slice(0, 6);
    let step = 0;
    const moveFocus = () => {
      const b = targets[step++ % targets.length];
      if (!b) return;
      focus.clear();
      focus.lineStyle(3, 0xffd700, 1);
      focus.strokeRoundedRect(b.x - 3, b.y - 3, b.w + 6, 28, 6);
    };
    moveFocus();
    this.soundPreviewTimer = this.time.addEvent({ delay: 900, loop: true, callback: moveFocus, paused: true });
    this.soundPreview = box;
  }

  setSoundPanelPreviewVisible(visible) {
    if (!this.soundPreview || this.soundPreview.visible === visible) return;
    this.soundPreview.setVisible(visible);
    this.soundPreviewTimer.paused = !visible;
    if (visible) {
      this.soundPreview.setAlpha(0);
      this.tweens.add({ targets: this.soundPreview, alpha: 1, duration: 250 });
    }
  }

  // ------------------------------------------------------------------
  // Uscita
  // ------------------------------------------------------------------

  bindExit() {
    if (!this.options.exitOnInput) return;
    this.input.on('pointerup', this.exit, this);
    this.input.keyboard.on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') this.exit();
    });
  }

  exit() {
    // Il clic sul pulsante dei suoni non fa uscire
    if (this.audioButtonPressed) {
      this.audioButtonPressed = false;
      return;
    }
    if (this.exiting) return;
    this.exiting = true;
    enterFullscreenOnTouch(this); // sul telefono il gioco prende tutto lo schermo
    this.events.emit('howtoplay-exit');
    const { key, data } = this.options.exitTo;
    this.scene.start(key, data);
  }

  // ------------------------------------------------------------------
  // Fotogramma
  // ------------------------------------------------------------------

  update(time, delta) {
    if (this.soundManager) {
      const locked = this.audioLocked();
      this.soundManager.enabled = !locked;
      if (!locked && this.audioButton) {
        this.audioButton.destroy();
        this.audioButton = null;
      }
    }
    super.update(time, delta);
    if (!this.director) return;
    const ui = this.director.ui;

    if (ui.chapterIndex >= 0 && ui.chapterIndex !== this.shownChapter) this.showChapter(ui.chapterIndex);
    this.setSoundPanelPreviewVisible(!this.freePlay && !!ui.chapter && ui.chapter.id === 'suoni');
    this.keyCaps.forEach(cap => this.drawKeyCap(cap, ui.pressed.includes(cap.label)));

    // Mirino: angolo e potenza decisi dal copione
    const aim = this.aimController;
    if (aim.isAiming && ui.aim) {
      aim.angle = ui.aim.angle;
      aim.power = ui.aim.power;
      aim.updateGraphics();
    }

    // Barra delle armi
    const selector = this.weaponSelector;
    const beetle = this.sim.activeBeetle;
    if (ui.selector && beetle) {
      if (!selector.isVisible) selector.show(beetle.weaponInventory, () => {});
      if (selector.selectedIndex !== ui.selector.index) {
        selector.selectedIndex = ui.selector.index;
        selector.updateSelection();
      }
    } else if (selector.isVisible) {
      selector.hide();
    }
    // Con la barra delle armi aperta la didascalia sale, per non coprirla
    const raise = !!ui.selector;
    if (raise !== this.panelRaised) {
      this.panelRaised = raise;
      this.tweens.add({ targets: this.panel, y: this.panelY - (raise ? 105 : 0), duration: 200, ease: 'Sine.easeInOut' });
    }

    if (this.director.done && !this.freePlay && !this.finished) this.startFreePlay();
    if (this.freePlay && !this.finished) this.updateFreePlay(delta);
  }

  // ------------------------------------------------------------------
  // Finale: partita libera, poi si ricomincia
  // ------------------------------------------------------------------

  /** Finita la spiegazione, le due squadre giocano da sole con l'IA del computer */
  startFreePlay() {
    const computers = [0, 1].map(teamId => new ComputerPlayer({ teamId, difficulty: Difficulty.MEDIUM }));
    this.freePlay = { computers, elapsed: 0 };
    this.inputSource = () => {
      const computer = computers.find(c => c.controls(this.sim));
      return computer ? computer.nextInput(this.sim) : NO_INPUT;
    };
    this.director.ui.aim = null;
    // Nessuna didascalia mentre giocano da soli
    this.buildKeyCaps([]);
    this.tweens.killTweensOf(this.panel);
    this.panel.setVisible(false);
  }

  updateFreePlay(delta) {
    const play = this.freePlay;
    // Il mirino segue la "mira" del computer di turno (GameScene usa this.computer)
    this.computer = play.computers.find(c => c.controls(this.sim)) || null;
    play.elapsed += delta / 1000;
    const calm = this.sim.phase === 'aiming' || this.sim.phase === 'gameOver';
    if (play.elapsed >= FREE_PLAY_SECONDS && (calm || play.elapsed >= FREE_PLAY_SECONDS + FREE_PLAY_GRACE_SECONDS)) {
      this.finish();
    }
  }

  finish() {
    this.finished = true;
    if (this.options.loop) {
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once('camerafadeoutcomplete', () => this.scene.restart(this.options));
    } else {
      this.events.emit('howtoplay-finished');
    }
  }
}
