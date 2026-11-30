import { GameScene, CREDIT_TEXT, HOW_TO_PLAY_KEY } from './GameScene.js';
import { HowToPlayDirector, HOW_TO_PLAY_SEED, CHAPTERS } from '../sim/HowToPlayScript.js';

/** Modalità della partita dimostrativa (nessuno alla tastiera, niente computer) */
const DEMO_MODE = 'dimostrazione';
const DEPTH = 240;

/**
 * Animazione "Come si gioca": una partita vera che si gioca da sola
 * (sim/HowToPlayScript.js) con le didascalie e i tasti da usare.
 * Gira in loop, senza suoni.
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
 * - loop: ricomincia da capo alla fine (predefinito true); senza loop alla fine
 *   emette l'evento 'howtoplay-finished' sulla scena
 * All'uscita emette l'evento 'howtoplay-exit'.
 */
export class HowToPlayScene extends GameScene {
  constructor() {
    super({ key: HOW_TO_PLAY_KEY });
  }

  /**
   * Nessun caricamento: i suoni li carica GameScene e la dimostrazione è muta
   */
  preload() {}

  create(data = {}) {
    this.options = {
      prompt: data.prompt === undefined ? 'Clicca per giocare' : data.prompt,
      exitOnInput: data.exitOnInput !== false,
      exitTo: data.exitTo || { key: 'GameScene', data: { showMenu: true } },
      loop: data.loop !== false
    };

    this.soundManager = null; // muta
    super.create({ mode: DEMO_MODE, seed: HOW_TO_PLAY_SEED });

    // La tastiera non gioca: niente "carica replay" e niente fine partita
    this.input.keyboard.off('keydown-L');
    // La legenda dei tasti in alto la sostituiscono le didascalie
    if (this.instructionsText) this.instructionsText.setVisible(false);

    this.director = new HowToPlayDirector(this.sim);
    this.inputSource = () => this.director.step();
    this.shownChapter = -1;
    this.finished = false;
    this.exiting = false;

    this.createOverlay();
    this.bindExit();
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
      if (this.options.exitOnInput) {
        overlay.add(this.add.text(cx, 132, 'oppure premi INVIO', {
          fontSize: '15px', fill: '#ffffff', stroke: '#000000', strokeThickness: 3
        }).setOrigin(0.5));
      }
    }

    // Riquadro della didascalia, in basso
    const panelW = 780;
    const panelH = 104;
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
    this.keysRow = this.add.container(panelW / 2 - 20, -panelH / 2 + 38);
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
      const w = label.length > 2 ? 18 + label.length * 10 : 38;
      x -= w;
      const g = this.add.graphics();
      const text = this.add.text(x + w / 2, 0, label, {
        fontSize: '15px', fontStyle: 'bold', fill: '#1a1a2e'
      }).setOrigin(0.5);
      const cap = { label, g, text, x, w, lit: null };
      this.keysRow.add([g, text]);
      this.keyCaps.push(cap);
      x -= 8;
    });
    this.titleLabel.setWordWrapWidth(780 - 40 + x - 10);
  }

  drawKeyCap(cap, lit) {
    if (cap.lit === lit) return;
    cap.lit = lit;
    const { g, x, w } = cap;
    const h = 32;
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
    cap.text.setY(dy);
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
    if (this.exiting) return;
    this.exiting = true;
    this.events.emit('howtoplay-exit');
    const { key, data } = this.options.exitTo;
    this.scene.start(key, data);
  }

  // ------------------------------------------------------------------
  // Fotogramma
  // ------------------------------------------------------------------

  update(time, delta) {
    super.update(time, delta);
    if (!this.director) return;
    const ui = this.director.ui;

    if (ui.chapterIndex >= 0 && ui.chapterIndex !== this.shownChapter) this.showChapter(ui.chapterIndex);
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

    if (this.director.done && !this.finished) {
      this.finished = true;
      if (this.options.loop) {
        this.cameras.main.fadeOut(400, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.restart(this.options));
      } else {
        this.events.emit('howtoplay-finished');
      }
    }
  }
}
