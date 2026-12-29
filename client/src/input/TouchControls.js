/**
 * Comandi touch per smartphone e tablet.
 *
 * Un dito sullo schermo (in qualunque punto, durante il proprio turno):
 * - trascina a destra / a sinistra → lo scarafaggio cammina da quella parte
 *   (come un joystick: conta dove sta il dito rispetto a dove l'hai appoggiato;
 *   torna al punto di partenza e si ferma)
 * - tocco veloce (meno di 0,2 s) → salto, anche da fermo; mentre cammini
 *   anche un tocco con un secondo dito
 * - pulsante fisso "Armi" in basso a destra → si apre la scelta dell'arma
 *   (poi tocca l'arma che vuoi, o tocca fuori per chiudere). Niente tocco
 *   lungo: il dito non sta mai fermo e diventerebbe mira o sparo per errore.
 * - il dito deve spostarsi di almeno 16 px prima che il gioco decida;
 *   poi la direzione del primo trascinamento sceglie (di lato = cammina,
 *   in su o in diagonale in su = mira) e resta quella finché non alzi il dito
 * - trascina verso l'alto → mira: il dito sposta il VERTICE della curva
 *   (il punto più alto del tiro), segnato da un cerchietto, con l'inizio
 *   della traiettoria a puntini. Più in alto e più lontano = tiro più forte.
 *   Riporta il dito dove l'hai appoggiato per annullare.
 * - sollevando il dito il colpo parte.
 * - palloncino con bomba: trascina in su e solleva per lasciarlo andare,
 *   poi un tocco qualsiasi spara al palloncino (mira automatica)
 * - forza mentale: trascina in su e tieni il dito sullo schermo, le rocce
 *   salgono; sollevando il dito cadono
 *
 * Il touch non tocca la simulazione direttamente: diventa lo stesso input
 * (sinistra/destra) e le stesse azioni (jump, shoot, selectWeapon) della
 * tastiera, quindi registrazioni, replay e partite online restano identici.
 */

/** Soglie dei gesti (in pixel del gioco, 1200x600, e millisecondi) */
export const TOUCH = Object.freeze({
  startMove: 16,     // spostamento oltre il quale un tocco diventa un trascinamento
  walkDeadzone: 12,  // vicino al punto di partenza lo scarafaggio sta fermo
  aimUp: 22,         // quanto salire perché il trascinamento diventi mira
  cancelAim: 14,     // dito riportato a meno di così dal punto di partenza = annulla
  tapMs: 200,        // tocco più breve di così = salto
  button: { radius: 40, margin: 22 } // pulsante delle armi, in basso a destra
});

/**
 * Il dispositivo ha uno schermo touch? ?touch=1 lo forza (anche col mouse,
 * per provare dal computer), ?touch=0 lo spegne.
 */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  const forced = new URLSearchParams(window.location.search).get('touch');
  if (forced === '1') return true;
  if (forced === '0') return false;
  return (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window ||
    (!!window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

/** ?touch=1: anche il mouse fa i gesti touch (prove dal computer) */
function mouseActsAsTouch() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('touch') === '1';
}

/**
 * Da dove vuoi il vertice del tiro (dx a destra, up verso l'alto, rispetto
 * allo scarafaggio) ad angolo e potenza.
 * - armi da lancio (arco): il vertice è il punto più alto della parabola
 * - bazooka: conta solo la direzione del trascinamento
 * - dinamite: arco anche lei, ma il lancio è corto (vertice basso e vicino)
 * @returns {{angle:number, power:number}} angolo in gradi, potenza 0..1
 */
export function apexToShot(dx, up, weaponDef, minAngle = 5, maxAngle = 175) {
  const clampAngle = (a) => Math.max(minAngle, Math.min(maxAngle, a));
  if (!weaponDef || weaponDef.launchType !== 'throw' || !(weaponDef.gravity > 0)) {
    const angle = clampAngle(Math.atan2(Math.max(0, up), dx) * 180 / Math.PI);
    return { angle, power: 1 };
  }
  const g = weaponDef.gravity;
  const h = Math.max(4, up);
  const vy = Math.sqrt(2 * g * h);     // velocità in su per salire di h
  const vx = dx * g / vy;              // per arrivare al vertice in orizzontale nello stesso tempo
  const v = Math.hypot(vx, vy);
  const angle = clampAngle(Math.atan2(vy, vx) * 180 / Math.PI);
  const power = Math.min(1, v / weaponDef.maxVelocity);
  return { angle, power };
}

/**
 * Vertice della parabola per angolo e potenza (solo armi da lancio)
 * @returns {{x:number, y:number}|null}
 */
export function shotApex(x, y, angle, power, weaponDef) {
  if (!weaponDef || weaponDef.launchType !== 'throw' || !(weaponDef.gravity > 0) || power <= 0) return null;
  const v = power * weaponDef.maxVelocity;
  const rad = angle * Math.PI / 180;
  const vx = Math.cos(rad) * v;
  const vy = Math.sin(rad) * v;
  const t = vy / weaponDef.gravity;
  return { x: x + vx * t, y: y - vy * vy / (2 * weaponDef.gravity) };
}

/**
 * Gesti touch nella partita (GameScene)
 */
export class TouchControls {
  constructor(scene) {
    this.scene = scene;
    this.enabled = isTouchDevice();
    this.allowMouse = mouseActsAsTouch();
    this.primary = null;   // il dito che muove / mira
    this.second = null;    // secondo dito (tocco = salto mentre cammini)
    this.walkDir = 0;      // -1 sinistra, 0 fermo, 1 destra
    this.ignoreNextUp = false;
    this.weaponButton = null;
  }

  create() {
    if (!this.enabled) return;
    this.createWeaponButton();
    const input = this.scene.input;
    // Due dita: una cammina, l'altra tocca per saltare
    if (input.manager.pointersTotal < 3) input.addPointer(1);
    input.on('pointerdown', this.onDown, this);
    input.on('pointermove', this.onMove, this);
    input.on('pointerup', this.onUp, this);
    input.on('pointerupoutside', this.onUp, this);
    this.scene.events.once('shutdown', this.destroy, this);
  }

  /**
   * Pulsante fisso delle armi (si vede solo quando si può scegliere)
   */
  createWeaponButton() {
    const s = this.scene;
    const { radius, margin } = TOUCH.button;
    const x = s.gameWidth - margin - radius;
    const y = s.gameHeight - margin - radius;
    const bg = s.add.circle(0, 0, radius, 0x000000, 0.55).setStrokeStyle(3, 0xffd700, 0.9);
    const icon = s.add.text(0, -6, '💩', { fontSize: '30px' }).setOrigin(0.5);
    const label = s.add.text(0, 24, 'Armi', { fontSize: '13px', fill: '#ffd700', fontStyle: 'bold' }).setOrigin(0.5);
    this.weaponButton = s.add.container(x, y, [bg, icon, label]).setDepth(90).setVisible(false);
    this.weaponButton.icon = icon;
  }

  /** Il punto (x, y) è sul pulsante delle armi? */
  onWeaponButton(x, y) {
    const b = this.weaponButton;
    return !!b && b.visible && Math.hypot(x - b.x, y - b.y) <= TOUCH.button.radius + 8;
  }

  /** Ogni fotogramma: il pulsante delle armi c'è solo quando serve */
  update() {
    if (!this.weaponButton) return;
    const show = this.canAim() && !(this.primary && this.primary.mode === 'aim');
    this.weaponButton.setVisible(show);
    const def = this.scene.aimController && this.scene.aimController.currentWeaponDef;
    if (show && def && this.weaponButton.icon.text !== def.icon) this.weaponButton.icon.setText(def.icon);
  }

  destroy() {
    if (this.weaponButton) { this.weaponButton.destroy(true); this.weaponButton = null; }
    const input = this.scene.input;
    input.off('pointerdown', this.onDown, this);
    input.off('pointermove', this.onMove, this);
    input.off('pointerup', this.onUp, this);
    input.off('pointerupoutside', this.onUp, this);
    this.reset();
  }

  /** Tutto fermo (fine turno, menu...) */
  reset() {
    if (this.primary && this.primary.mode === 'aim' && this.scene.aimController) {
      this.scene.aimController.cancelTouchAim();
    }
    this.primary = null;
    this.second = null;
    this.walkDir = 0;
  }

  // ------------------------------------------------------------------
  // Cosa si può fare adesso
  // ------------------------------------------------------------------

  isTouch(pointer) {
    return pointer.wasTouch || this.allowMouse;
  }

  canControl() {
    const s = this.scene;
    if (s.inputSource || s.replayPlayer || s.endScreen || s.soundPanel || s.onlinePanel) return false;
    if (!s.sim || s.sim.phase === 'gameOver') return false;
    return s.isHumanTurn();
  }

  canMove() {
    return this.canControl() && this.scene.sim.canMove() && !this.scene.isSelectingWeapon;
  }

  canAim() {
    const aim = this.scene.aimController;
    return this.canControl() && this.scene.sim.phase === 'aiming' && !this.scene.isSelectingWeapon &&
      !!aim && aim.isAiming && !aim.locked;
  }

  // ------------------------------------------------------------------
  // Dita
  // ------------------------------------------------------------------

  onDown(pointer) {
    if (!this.isTouch(pointer)) return;
    // Scelta dell'arma aperta: decide il rilascio
    if (this.scene.isSelectingWeapon) return;

    // Palloncino in volo: un tocco qualsiasi spara col fucile
    if (this.scene.canShootBalloon()) {
      this.scene.shootBalloon();
      return;
    }

    if (this.primary) {
      // Secondo dito mentre il primo cammina: è un salto (se è un tocco breve)
      if (!this.second && pointer.id !== this.primary.id) {
        this.second = { id: pointer.id, time: this.scene.time.now };
      }
      return;
    }
    if (!this.canControl()) return;

    // Pulsante delle armi: apre la scelta (il rilascio di questo dito non sceglie)
    if (this.onWeaponButton(pointer.x, pointer.y)) {
      if (this.canAim()) {
        this.ignoreNextUp = true;
        this.scene.openWeaponSelector();
      }
      return;
    }

    this.primary = {
      id: pointer.id,
      startX: pointer.x,
      startY: pointer.y,
      time: this.scene.time.now,
      mode: 'pending'
    };
  }

  onMove(pointer) {
    const p = this.primary;
    if (!p || pointer.id !== p.id || !pointer.isDown) return;
    const dx = pointer.x - p.startX;
    const dy = pointer.y - p.startY;

    if (p.mode === 'pending') {
      if (Math.hypot(dx, dy) < TOUCH.startMove) return;
      // Verso l'alto (più su che di lato) = mira; di lato = cammina
      if (-dy >= TOUCH.aimUp && -dy >= Math.abs(dx) * 0.6 && this.canAim()) {
        p.mode = 'aim';
        const aim = this.scene.aimController;
        if (aim.currentWeaponDef && aim.currentWeaponDef.holdToLift) {
          p.mode = 'hold';
          aim.fireTouch();
          return;
        }
      } else if (Math.abs(dx) >= TOUCH.startMove && (Math.abs(dx) > -dy || !this.canAim()) && this.canMove()) {
        // (quando non si può mirare, per esempio mentre si scappa dalla dinamite, si cammina e basta)
        p.mode = 'move';
      } else if (-dy < TOUCH.aimUp) {
        return; // ancora indeciso (per esempio dito in giù o appena su)
      } else {
        p.mode = 'none';
      }
    }

    if (p.mode === 'move') {
      if (!this.canMove()) { this.walkDir = 0; return; }
      this.walkDir = dx > TOUCH.walkDeadzone ? 1 : dx < -TOUCH.walkDeadzone ? -1 : 0;
    } else if (p.mode === 'aim') {
      if (!this.canAim()) { this.cancelAim(); return; }
      this.scene.aimController.setTouchAim(dx, -dy);
    }
  }

  onUp(pointer) {
    if (!this.isTouch(pointer)) return;

    // Scelta dell'arma: tocca un'arma per prenderla, fuori per chiudere
    if (this.scene.isSelectingWeapon) {
      if (this.primary && pointer.id === this.primary.id) this.reset();
      if (this.ignoreNextUp) { this.ignoreNextUp = false; return; }
      this.pickWeapon(pointer);
      return;
    }
    this.ignoreNextUp = false;

    // Secondo dito: tocco breve = salto
    if (this.second && pointer.id === this.second.id) {
      const quick = this.scene.time.now - this.second.time <= TOUCH.tapMs * 1.5; // secondo dito: un po' più di margine
      this.second = null;
      if (quick) this.jump();
      return;
    }

    const p = this.primary;
    if (!p || pointer.id !== p.id) return;
    const dx = pointer.x - p.startX;
    const dy = pointer.y - p.startY;
    const quick = this.scene.time.now - p.time <= TOUCH.tapMs;

    if (p.mode === 'pending' && quick && Math.hypot(dx, dy) < TOUCH.startMove) {
      this.jump();
    } else if (p.mode === 'hold') {
      this.scene.releaseMind();
    } else if (p.mode === 'aim') {
      const aim = this.scene.aimController;
      if (Math.hypot(dx, dy) < TOUCH.cancelAim || !this.canAim()) {
        aim.cancelTouchAim();
      } else {
        aim.setTouchAim(dx, -dy);
        aim.fireTouch();
      }
    }
    this.primary = null;
    this.second = null;
    this.walkDir = 0;
  }

  cancelAim() {
    if (this.primary) this.primary.mode = 'none';
    if (this.scene.aimController) this.scene.aimController.cancelTouchAim();
  }

  jump() {
    if (this.canMove()) this.scene.sendAction({ type: 'jump' });
  }

  pickWeapon(pointer) {
    const selector = this.scene.weaponSelector;
    if (!selector || !selector.inputEnabled) return;
    const index = selector.slotAt(pointer.x, pointer.y);
    if (index >= 0) {
      selector.selectedIndex = index;
      selector.updateSelection();
      selector.confirmSelection(); // un'arma finita resta lì evidenziata, senza sceglierla
    } else if (!selector.contains(pointer.x, pointer.y)) {
      selector.cancel();
    }
  }
}

/**
 * Sul telefono, al primo tocco, il gioco prende tutto lo schermo
 * (dove il browser lo permette: per esempio su iPhone non si può, e resta com'è)
 */
export function enterFullscreenOnTouch(scene) {
  try {
    if (!isTouchDevice() || mouseActsAsTouch()) return;
    const scale = scene.scale;
    if (scale && scale.fullscreen && scale.fullscreen.available && !scale.isFullscreen) scale.startFullscreen();
  } catch (e) {
    // a schermo intero non si va: pazienza
  }
}
