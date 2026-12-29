import { WeaponDefinitions, WeaponType } from '../weapons/WeaponSystem.js';
import { apexToShot, shotApex } from './TouchControls.js';

/**
 * Pezzo di traiettoria mostrato mentre si mira con le armi da lancio
 * (pallina di cacca, bombe): solo l'inizio della curva, non tutta.
 * - fraction: parte del volo mostrata (del tempo per tornare all'altezza di partenza)
 * - minSeconds / maxSeconds: limiti della parte mostrata
 * - dotEvery: un puntino ogni quanti secondi di volo
 */
export const TRAJECTORY_PREVIEW = Object.freeze({ fraction: 0.4, minSeconds: 0.2, maxSeconds: 0.9, dotEvery: 1 / 30 });

/**
 * Punti dell'inizio della traiettoria (senza ostacoli), dalla posizione
 * (x, y) con angolo in gradi, potenza 0..1 e l'arma.
 * @returns {Array<{x:number, y:number}>}
 */
export function previewTrajectory(x, y, angle, power, weaponDef) {
  if (!weaponDef || weaponDef.launchType !== 'throw' || power <= 0) return [];
  const g = weaponDef.gravity;
  const v = power * weaponDef.maxVelocity;
  const rad = angle * Math.PI / 180;
  const vx = Math.cos(rad) * v;
  const vy = -Math.sin(rad) * v;
  const flight = vy < 0 ? 2 * -vy / g : 0;
  const { fraction, minSeconds, maxSeconds, dotEvery } = TRAJECTORY_PREVIEW;
  const shown = Math.max(minSeconds, Math.min(maxSeconds, flight * fraction));
  const points = [];
  for (let t = dotEvery; t <= shown + 1e-9; t += dotEvery) {
    points.push({ x: x + vx * t, y: y + vy * t + 0.5 * g * t * t });
  }
  return points;
}

/**
 * Gestisce il mirino e l'input dell'utente per sparare
 */
export class AimController {
  constructor(scene) {
    this.scene = scene;
    this.isAiming = false;
    this.angle = 45; // Gradi
    this.power = 0.5; // [0, 1]
    this.minAngle = 5; // Quasi orizzontale a destra
    this.maxAngle = 175; // Quasi orizzontale a sinistra

    // Arma corrente
    this.currentWeapon = WeaponType.POOP_BALL;
    this.currentWeaponDef = WeaponDefinitions[WeaponType.POOP_BALL];

    // Grafica
    this.aimLine = null;
    this.powerBar = null;
    this.powerBarBg = null;
    this.angleText = null;
    this.powerText = null;
    this.weaponIcon = null;
    this.weaponName = null;

    // Input
    this.keys = null; // Riferimento ai tasti condivisi
    this.isCharging = false;
    this.chargeStartTime = 0;
    this.maxChargeTime = 2000; // 2 secondi per carica massima
    this.locked = false; // true nel turno del computer: la tastiera non spara
    this.touchAiming = false; // si sta mirando col dito (vedi TouchControls)
  }

  /**
   * Inizializza grafica
   */
  create() {
    // Crea grafica mirino
    this.createAimGraphics();
  }

  /**
   * Imposta i tasti condivisi (chiamato da GameScene)
   */
  setKeys(keys) {
    this.keys = keys;

    // Event listener per spazio
    if (this.keys.space) {
      this.keys.space.on('down', () => this.startCharging());
      this.keys.space.on('up', () => this.releaseShot());
    }
  }

  /**
   * Getter per compatibilità con GameScene (per il movimento)
   */
  get cursors() {
    return this.keys;
  }

  /**
   * Crea la grafica del mirino
   */
  createAimGraphics() {
    // Linea di mira
    this.aimLine = this.scene.add.graphics();

    // Barra della potenza (in alto a sinistra)
    const barX = 20;
    const barY = 110;
    const barWidth = 200;
    const barHeight = 20;

    // Icona e nome arma (sopra la barra)
    this.weaponIcon = this.scene.add.text(barX, barY - 55, '💩', {
      fontSize: '32px'
    });

    this.weaponName = this.scene.add.text(barX + 45, barY - 50, 'Pallina di Cacca', {
      fontSize: '14px',
      fill: '#ffff00',
      fontStyle: 'bold'
    });

    this.powerBarBg = this.scene.add.rectangle(
      barX,
      barY,
      barWidth,
      barHeight,
      0x333333
    );
    this.powerBarBg.setOrigin(0, 0);
    this.powerBarBg.setStrokeStyle(2, 0xffffff);

    this.powerBar = this.scene.add.rectangle(
      barX + 2,
      barY + 2,
      (barWidth - 4) * this.power,
      barHeight - 4,
      0x00ff00
    );
    this.powerBar.setOrigin(0, 0);

    // Testo info
    this.angleText = this.scene.add.text(barX, barY - 25, 'Angolo: 45°', {
      fontSize: '16px',
      fill: '#fff'
    });

    this.powerText = this.scene.add.text(barX + barWidth + 10, barY + 2, '50%', {
      fontSize: '16px',
      fill: '#fff'
    });
  }

  /**
   * Imposta l'arma corrente
   */
  setWeapon(weaponType, weaponDef) {
    this.currentWeapon = weaponType;
    this.currentWeaponDef = weaponDef;

    // Aggiorna UI
    if (this.weaponIcon) {
      this.weaponIcon.setText(weaponDef.icon);
    }
    if (this.weaponName) {
      this.weaponName.setText(weaponDef.name);
    }
    if (this.isAiming) this.updateGraphics();
  }

  /**
   * Inizia la carica del colpo
   */
  startCharging() {
    if (!this.isAiming || this.locked) return;

    // Armi con instantFire sparano immediatamente a potenza massima (grilletto)
    if (this.currentWeaponDef && this.currentWeaponDef.instantFire) {
      this.power = 1.0;
      this.fireInstant();
      return;
    }

    this.isCharging = true;
    this.chargeStartTime = Date.now();
    this.power = 0;
  }

  /**
   * Spara istantaneamente (per armi con grilletto)
   */
  fireInstant() {
    if (!this.isAiming) return;

    // Notifica la scene che il colpo è stato sparato
    this.scene.events.emit('shot-fired', {
      angle: this.angle,
      power: this.power,
      weaponType: this.currentWeapon,
      weaponDef: this.currentWeaponDef
    });

    this.stopAiming();
  }

  /**
   * Rilascia il colpo
   */
  releaseShot() {
    if (!this.isAiming || !this.isCharging) return;

    this.isCharging = false;

    // Calcola potenza finale in base al tempo di carica
    const chargeTime = Date.now() - this.chargeStartTime;
    this.power = Math.min(1, chargeTime / this.maxChargeTime);

    // Notifica la scene che il colpo è stato sparato
    this.scene.events.emit('shot-fired', {
      angle: this.angle,
      power: this.power,
      weaponType: this.currentWeapon,
      weaponDef: this.currentWeaponDef
    });

    this.stopAiming();
  }

  /**
   * Mira col dito: dx, up = dove si vuole il vertice del tiro rispetto allo scarafaggio
   */
  setTouchAim(dx, up) {
    if (!this.isAiming || this.locked) return;
    const shot = apexToShot(dx, up, this.currentWeaponDef, this.minAngle, this.maxAngle);
    this.touchAiming = true;
    this.angle = shot.angle;
    this.power = shot.power;
    this.updateGraphics();
  }

  /**
   * Dito sollevato: parte il colpo con l'angolo e la potenza della mira col dito
   */
  fireTouch() {
    if (!this.isAiming || this.locked) return;
    this.touchAiming = false;
    if (this.currentWeaponDef && this.currentWeaponDef.instantFire) this.power = 1.0;
    this.fireInstant();
  }

  /**
   * Mira col dito annullata: il mirino resta, senza vertice
   */
  cancelTouchAim() {
    if (!this.touchAiming) return;
    this.touchAiming = false;
    if (this.isAiming) this.updateGraphics();
  }

  /**
   * Inizia la fase di mira
   */
  startAiming(beetleX, beetleY, flipped) {
    this.isAiming = true;
    this.shooterX = beetleX;
    this.shooterY = beetleY;
    this.flipped = flipped;

    // Reset - angolo iniziale basato sulla direzione
    // 45° spara a destra, 135° spara a sinistra
    this.angle = flipped ? 135 : 45;
    this.power = 0.5;
    this.isCharging = false;
    this.touchAiming = false;

    this.setVisible(true);
  }

  /**
   * Ferma la fase di mira
   */
  stopAiming() {
    this.isAiming = false;
    this.isCharging = false;
    this.touchAiming = false;
    this.setVisible(false);
  }

  /**
   * Mostra/nasconde la UI
   */
  setVisible(visible) {
    if (this.aimLine) this.aimLine.setVisible(visible);
    if (this.powerBar) this.powerBar.setVisible(visible);
    if (this.powerBarBg) this.powerBarBg.setVisible(visible);
    if (this.angleText) this.angleText.setVisible(visible);
    if (this.powerText) this.powerText.setVisible(visible);
    if (this.weaponIcon) this.weaponIcon.setVisible(visible);
    if (this.weaponName) this.weaponName.setVisible(visible);
  }

  /**
   * Aggiorna ogni frame
   */
  update(delta) {
    if (!this.isAiming) return;

    // Aggiusta angolo con frecce (INTUITIVO: UP sempre verso alto, DOWN sempre verso basso)
    const angleChange = 60 * (delta / 1000);

    if (this.cursors.up.isDown) {
      // UP dovrebbe sempre alzare la freccia
      if (this.angle <= 90) {
        // Lato destro (0-90°): aumenta angolo per alzare
        this.angle += angleChange;
        this.angle = Math.min(this.maxAngle, this.angle);
      } else {
        // Lato sinistro (90-180°): diminuisci angolo per alzare
        this.angle -= angleChange;
        this.angle = Math.max(this.minAngle, this.angle);
      }
    } else if (this.cursors.down.isDown) {
      // DOWN dovrebbe sempre abbassare la freccia
      if (this.angle < 90) {
        // Lato destro (0-90°): diminuisci angolo per abbassare
        this.angle -= angleChange;
        this.angle = Math.max(this.minAngle, this.angle);
      } else {
        // Lato sinistro (90-180°): aumenta angolo per abbassare
        this.angle += angleChange;
        this.angle = Math.min(this.maxAngle, this.angle);
      }
    }

    // Se sta caricando, aumenta la potenza
    if (this.isCharging) {
      const chargeTime = Date.now() - this.chargeStartTime;
      this.power = Math.min(1, chargeTime / this.maxChargeTime);

      // FIX: Auto-fire quando raggiunge 100%
      if (this.power >= 1.0) {
        console.log('💯 Auto-firing at 100% power!');
        this.releaseShot();
      }
    }

    // Aggiorna grafica
    this.updateGraphics();
  }

  /**
   * Aggiorna la grafica del mirino
   */
  updateGraphics() {
    this.aimLine.clear();

    // Palloncino: niente mira né potenza, va da solo verso i nemici
    const noAim = !!(this.currentWeaponDef && this.currentWeaponDef.noAim);
    [this.powerBar, this.powerBarBg, this.powerText].forEach(el => el.setVisible(this.isAiming && !noAim));
    this.angleText.setY(noAim ? 112 : 85); // al posto della barra della potenza
    if (noAim) {
      const touch = this.scene.isTouch && this.scene.isTouch();
      this.angleText.setText(touch ? 'Trascina in su e solleva: parte da solo' : 'SPAZIO: parte da solo verso i nemici');
      return;
    }

    // Linea di mira
    this.aimLine.lineStyle(2, 0xffffff, 0.8);

    const angleRad = (this.angle * Math.PI) / 180;
    const length = 60;
    const endX = this.shooterX + Math.cos(angleRad) * length;
    const endY = this.shooterY - Math.sin(angleRad) * length;

    this.aimLine.moveTo(this.shooterX, this.shooterY);
    this.aimLine.lineTo(endX, endY);
    this.aimLine.strokePath();

    // Freccia alla fine
    const arrowSize = 8;
    const arrowAngle1 = angleRad + (150 * Math.PI / 180);
    const arrowAngle2 = angleRad - (150 * Math.PI / 180);

    this.aimLine.lineTo(
      endX + Math.cos(arrowAngle1) * arrowSize,
      endY - Math.sin(arrowAngle1) * arrowSize
    );
    this.aimLine.moveTo(endX, endY);
    this.aimLine.lineTo(
      endX + Math.cos(arrowAngle2) * arrowSize,
      endY - Math.sin(arrowAngle2) * arrowSize
    );
    this.aimLine.strokePath();

    // Inizio della curva di gittata (armi da lancio): puntini che sfumano
    const dots = previewTrajectory(this.shooterX, this.shooterY, this.angle, this.power, this.currentWeaponDef);
    dots.forEach((p, i) => {
      const k = i / Math.max(1, dots.length - 1);
      const r = 3.4 - 1.6 * k;
      const alpha = 0.95 - 0.6 * k;
      this.aimLine.fillStyle(0x000000, alpha * 0.45); // bordo scuro: si vede anche sul cielo chiaro
      this.aimLine.fillCircle(p.x, p.y, r + 1.2);
      this.aimLine.fillStyle(0xffffff, alpha);
      this.aimLine.fillCircle(p.x, p.y, r);
    });

    // Mira col dito: cerchietto sul vertice della curva (il punto più alto del tiro)
    const apex = this.touchAiming
      ? shotApex(this.shooterX, this.shooterY, this.angle, this.power, this.currentWeaponDef) : null;
    if (apex) {
      this.aimLine.lineStyle(3, 0x000000, 0.5);
      this.aimLine.strokeCircle(apex.x, apex.y, 11);
      this.aimLine.lineStyle(2, 0xffff66, 0.95);
      this.aimLine.strokeCircle(apex.x, apex.y, 10);
      this.aimLine.fillStyle(0xffff66, 0.95);
      this.aimLine.fillCircle(apex.x, apex.y, 2.5);
    }

    // Barra potenza
    const barWidth = 200;
    const barHeight = 20;
    const powerWidth = (barWidth - 4) * this.power;

    this.powerBar.setSize(powerWidth, barHeight - 4);

    // Cambia colore in base alla potenza
    let color = 0x00ff00;
    if (this.power < 0.3) {
      color = 0xffff00;
    } else if (this.power >= 0.7) {
      color = 0xff0000;
    }
    this.powerBar.setFillStyle(color);

    // Testi
    this.angleText.setText(`Angolo: ${Math.round(this.angle)}°`);
    this.powerText.setText(`${Math.round(this.power * 100)}%`);

    // Lampeggia quando è carica massima
    if (this.power >= 1.0 && this.isCharging) {
      const blink = Math.floor(Date.now() / 200) % 2;
      this.powerBar.setAlpha(blink ? 1 : 0.5);
    } else {
      this.powerBar.setAlpha(1);
    }
  }
}
