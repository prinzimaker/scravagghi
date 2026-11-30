/**
 * Disegno di uno scarafaggio: legge lo stato da un Beetle della simulazione
 * (posizione, vita, direzione) e lo anima. Non cambia mai lo stato di gioco.
 */
export class BeetleView {
  constructor(scene, beetle) {
    this.beetle = beetle;

    this.hasFadedOut = false;
    this.isMoving = false;
    this.legAnimPhase = 0;
    this.animPrevX = beetle.position.x;
    this.idleTime = 0;
    this.displayY = beetle.position.y;
    this.displayAngle = 0;
    this.action = null; // 'jump' | 'strain' | null: zampe animate a parte

    this.spriteScale = 1.4; // disegno ~20x12 px → 28x17 come Beetle.WIDTH/HEIGHT

    this.container = null;
    this.body = null;
    this.head = null;
    this.bandana = null;
    this.legs = [];
    this.antennae = [];
    this.hpBar = null;
    this.hpBarBg = null;
    this.nameText = null;

    this.createSprite(scene);
  }

  // Dati letti dalla simulazione
  get id() { return this.beetle.id; }
  get name() { return this.beetle.name; }
  get team_id() { return this.beetle.team_id; }
  get position() { return this.beetle.position; }
  get health() { return this.beetle.health; }
  get maxHealth() { return this.beetle.maxHealth; }
  get isActive() { return this.beetle.isActive; }
  get airborne() { return this.beetle.airborne; }
  get width() { return this.beetle.width; }
  get height() { return this.beetle.height; }
  isDead() { return this.beetle.isDead(); }
  isAlive() { return this.beetle.isAlive(); }

  /**
   * Animazioni speciali delle zampe: 'jump' (salto), 'strain' (sforzo
   * mentre fa la pallina), null per tornare alla camminata normale
   */
  setAction(action) {
    this.action = action;
    if (!action) this.drawLegs(0);
  }

  /**
   * Crea lo sprite scarafaggio in Phaser
   */
  createSprite(scene) {

    // Colori UGUALI per tutti gli scarafaggi (marrone naturale)
    const bodyColor = 0x4a3728;      // Marrone scuro corpo
    const shellColor = 0x6b4423;     // Marrone guscio

    // Colore della bandana/cappello in base al team
    const teamColor = this.team_id === 0 ? 0x22aa22 : 0xcc2222; // Verde o Rosso
    const teamColorDark = this.team_id === 0 ? 0x116611 : 0x881111;

    // Container per tutto lo scarafaggio.
    // Vista di FIANCO: l'origine (0, 0) è la riga dei piedi, il muso guarda verso +x.
    this.container = scene.add.container(this.position.x, this.position.y);
    this.container.setDepth(10);
    this.container.setScale(this.beetle.facing * this.spriteScale, this.spriteScale);

    // Zampe del lato lontano (più scure, dietro al corpo)
    this.farLegs = scene.add.graphics();
    this.container.add(this.farLegs);

    // Corpo principale (guscio) sollevato da terra sulle zampe
    this.body = scene.add.ellipse(-1, -7, 17, 9, shellColor);
    this.body.setStrokeStyle(1, bodyColor);
    this.container.add(this.body);

    // Pancia più scura sotto il guscio
    const belly = scene.add.graphics();
    belly.fillStyle(bodyColor, 1);
    belly.fillEllipse(-1, -4.6, 13, 2.6);
    this.container.add(belly);

    // Linea che separa le due elitre, vista di lato
    const shellLine = scene.add.graphics();
    shellLine.lineStyle(1, bodyColor);
    shellLine.beginPath();
    shellLine.arc(-1, -4, 6.5, Math.PI * 1.15, Math.PI * 1.85);
    shellLine.strokePath();
    this.container.add(shellLine);

    // Antenne (ridisegnate a ogni fotogramma per l'animazione di attesa)
    this.antennaeGfx = scene.add.graphics();
    this.container.add(this.antennaeGfx);
    this.antennae.push(this.antennaeGfx);

    // Testa davanti al corpo
    this.head = scene.add.ellipse(8, -6.5, 6, 5.5, bodyColor);
    this.container.add(this.head);

    // BANDANA colorata sulla testa per indicare il team, con il nodo dietro
    this.bandana = scene.add.graphics();
    this.bandana.fillStyle(teamColor, 1);
    this.bandana.fillRect(5.5, -10, 5.5, 2.2);
    this.bandana.fillStyle(teamColorDark, 1);
    this.bandana.fillTriangle(5.8, -9.8, 2.8, -11.8, 3.2, -8);
    this.container.add(this.bandana);

    // Occhio (di fianco se ne vede uno) e pupilla
    this.container.add(scene.add.circle(9.6, -6.8, 1.4, 0xffffff));
    this.container.add(scene.add.circle(10.1, -6.8, 0.75, 0x000000));

    // Zampe del lato vicino (davanti al corpo)
    this.nearLegs = scene.add.graphics();
    this.container.add(this.nearLegs);
    this.legs = [this.farLegs, this.nearLegs];

    // Fase diversa per ogni scarafaggio, così le antenne non si muovono tutte insieme
    this.idleSeed = (String(this.id).split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 17) * 0.37;
    this.animTime = 0;

    // Disegna zampe e antenne nella posizione iniziale (in piedi)
    this.drawLegs(0);
    this.drawAntennae(0);

    // Barra HP (sotto lo scarafaggio) - dimensioni adattate alla scala
    const hpBarHeight = 5;
    const hpBarY = 10;

    this.hpBarBg = scene.add.rectangle(
      this.position.x - this.width / 2,
      this.position.y + hpBarY,
      this.width,
      hpBarHeight,
      0x000000
    );
    this.hpBarBg.setOrigin(0, 0);
    this.hpBarBg.setStrokeStyle(1, 0xffffff, 0.5);
    this.hpBarBg.setDepth(11);

    this.hpBar = scene.add.rectangle(
      this.position.x - this.width / 2,
      this.position.y + hpBarY,
      this.width * (this.health / this.maxHealth),
      hpBarHeight,
      0x00ff00
    );
    this.hpBar.setOrigin(0, 0);
    this.hpBar.setDepth(11);

    // Nome del giocatore (sopra lo scarafaggio) con colore team
    const nameColor = this.team_id === 0 ? '#44ff44' : '#ff4444';
    this.nameText = scene.add.text(
      this.position.x,
      this.position.y - this.height - 15,
      this.name,
      {
        fontSize: '12px',
        fill: nameColor,
        stroke: '#000000',
        strokeThickness: 2,
        fontStyle: 'bold'
      }
    );
    this.nameText.setOrigin(0.5);
    this.nameText.setVisible(true);
    this.nameText.setDepth(12);
  }

  /**
   * Disegna le 6 zampe viste di fianco: 3 sul lato vicino e 3 sul lato
   * lontano (più scure). Le zampe partono dalla pancia e i piedi poggiano
   * sulla riga y = 0, così da fermo lo scarafaggio sta in piedi.
   * @param {number} phase - fase della camminata (0 = fermo)
   */
  drawLegs(phase) {
    if (!this.nearLegs || !this.farLegs) return;

    const hipY = -4;
    // Attacco sul corpo e appoggio del piede (anteriore, centrale, posteriore)
    const legs = [
      { hipX: 4, footX: 8 },
      { hipX: 0, footX: 0.5 },
      { hipX: -4, footX: -8 },
    ];

    // Andatura a treppiede: anteriore e posteriore di un lato si muovono
    // insieme alla centrale dell'altro lato. La fase avanza con la strada
    // fatta (vedi animate()), non coi fotogrammi.
    const draw = (gfx, color, shiftX, groupFlip) => {
      gfx.clear();
      gfx.lineStyle(1.6, color);
      legs.forEach((leg, i) => {
        const inGroupA = (i !== 1) !== groupFlip;
        const p = phase * 0.8 + (inGroupA ? 0 : Math.PI);
        const swing = phase === 0 ? 0 : Math.sin(p) * 2.5;
        const lift = phase === 0 ? 0 : Math.max(0, Math.cos(p)) * 2;

        const hipX = leg.hipX + shiftX;
        const footX = leg.footX + shiftX + swing;
        const footY = -lift;
        // Ginocchio sopra e in fuori, come nelle zampe degli insetti
        const kneeX = hipX + (footX - hipX) * 0.55;
        const kneeY = hipY - 3.2 - lift * 0.4;

        gfx.beginPath();
        gfx.moveTo(hipX, hipY);
        gfx.lineTo(kneeX, kneeY);
        gfx.lineTo(footX, footY);
        gfx.strokePath();
      });
    };

    draw(this.farLegs, 0x2a1a0e, 1.2, true);
    draw(this.nearLegs, 0x3d2817, 0, false);
  }

  /**
   * Antenne: da fermo ondeggiano piano, mentre cammina restano più tese
   */
  drawAntennae(time) {
    if (!this.antennaeGfx) return;
    const g = this.antennaeGfx;
    const t = time + (this.idleSeed || 0);
    const amp = this.isMoving ? 0.4 : 1.2;
    const a1 = Math.sin(t * 2.1) * amp;
    const a2 = Math.sin(t * 1.7 + 1.3) * amp;

    g.clear();
    g.lineStyle(1, 0x2a1a0e);
    // Antenna lontana
    g.beginPath();
    g.moveTo(9.5, -8.5);
    g.lineTo(12, -12 + a2 * 0.5);
    g.lineTo(15.5 + a2 * 0.4, -13.5 + a2);
    g.strokePath();
    // Antenna vicina
    g.lineStyle(1, 0x3d2817);
    g.beginPath();
    g.moveTo(10, -8);
    g.lineTo(13, -11 + a1 * 0.5);
    g.lineTo(16.5 + a1 * 0.4, -11.5 + a1);
    g.strokePath();
  }

  /**
   * Animazione di ogni fotogramma: altezza morbida, inclinazione sulla
   * pendenza, zampe che si muovono in base alla strada fatta.
   * @param {number} delta - ms dall'ultimo fotogramma
   * @param {number} slopeAngle - pendenza del terreno sotto lo scarafaggio (radianti)
   */
  animate(delta, slopeAngle = 0) {
    if (!this.container || this.isDead()) return;

    const dt = Math.min(delta, 100) / 1000;
    const grounded = !this.airborne;
    const dx = this.position.x - this.animPrevX;
    this.animPrevX = this.position.x;
    this.animTime += dt;

    // Altezza: in aria segue la fisica; a terra insegue i gradini del terreno
    // invece di saltarci sopra di colpo
    const dy = this.position.y - this.displayY;
    if (!grounded || Math.abs(dy) > 24) {
      this.displayY = this.position.y;
    } else {
      this.displayY += dy * Math.min(1, dt * 18);
    }

    // Inclinazione: segue la pendenza a terra, torna dritto in aria
    const targetAngle = grounded ? slopeAngle : 0;
    this.displayAngle += (targetAngle - this.displayAngle) * Math.min(1, dt * 10);

    // Direzione: quella decisa dalla simulazione
    this.container.setScale(this.beetle.facing * this.spriteScale, this.spriteScale);

    // Zampe: veloci durante salto e sforzo, altrimenti in base alla strada fatta
    if (this.action) {
      this.legAnimPhase += dt * (this.action === 'jump' ? 50 : 20);
      this.drawLegs(this.legAnimPhase);
    } else if (grounded && Math.abs(dx) > 0.01) {
      this.legAnimPhase += Math.abs(dx) * 0.35;
      this.drawLegs(this.legAnimPhase);
      this.isMoving = true;
      this.idleTime = 0;

    } else if (grounded && this.isMoving) {
      // Aspetta un attimo prima di fermare le zampe: evita il tremolio
      // quando un fotogramma non registra movimento
      this.idleTime += dt;
      if (this.idleTime > 0.08) {
        this.drawLegs(0);
        this.isMoving = false;
      }
    }

    this.drawAntennae(this.animTime);
    this.updateSprite();
  }

  /**
   * Aggiorna posizione e decorazioni dello sprite
   */
  updateSprite() {
    if (!this.container) return;

    // Mentre cammina il corpo ondeggia appena, al ritmo delle zampe
    const bob = this.isMoving ? -Math.abs(Math.sin(this.legAnimPhase * 0.8)) * 0.6 : 0;
    const baseY = this.airborne ? this.position.y : this.displayY;
    const drawY = baseY + bob;

    // Aggiorna posizione container
    const shake = this.action === 'strain' ? Math.sin(this.legAnimPhase * 3) * 0.8 : 0;
    this.container.setPosition(this.position.x + shake, drawY);
    this.container.setRotation(this.displayAngle);

    // Evidenzia se è attivo (bordo giallo)
    if (this.body) {
      if (this.isActive) {
        this.body.setStrokeStyle(2, 0xffff00);
      } else {
        this.body.setStrokeStyle(1, 0x4a3728); // Marrone scuro
      }
    }

    // Aggiorna barra HP
    if (this.hpBar && this.hpBarBg) {
      const hpBarHeight = 5;
      const hpBarY = baseY + 10;
      const hpWidth = this.width * (this.health / this.maxHealth);

      this.hpBar.setSize(hpWidth, hpBarHeight);
      this.hpBar.setPosition(this.position.x - this.width / 2, hpBarY);
      this.hpBarBg.setPosition(this.position.x - this.width / 2, hpBarY);

      // Colore barra HP
      if (this.health < 30) {
        this.hpBar.setFillStyle(0xff0000);
      } else if (this.health < 60) {
        this.hpBar.setFillStyle(0xffff00);
      } else {
        this.hpBar.setFillStyle(0x00ff00);
      }
    }

    // Aggiorna nome
    if (this.nameText) {
      this.nameText.setPosition(this.position.x, baseY - this.height - 15);
      this.nameText.setVisible(true);
    }

    // Se morto, nascondi UI
    if (this.isDead()) {
      if (this.hpBar) this.hpBar.setVisible(false);
      if (this.hpBarBg) this.hpBarBg.setVisible(false);
      if (this.nameText) this.nameText.setVisible(false);
    }
  }

  /**
   * Avvia animazione di fade out quando il player muore
   */
  fadeOut(scene) {
    if (this.hasFadedOut || !this.isDead()) return;

    this.hasFadedOut = true;

    const fadeDuration = 2500;
    const targets = [this.container, this.hpBar, this.hpBarBg, this.nameText].filter(Boolean);

    if (targets.length > 0) {
      scene.tweens.add({
        targets: targets,
        alpha: 0,
        duration: fadeDuration,
        ease: 'Power2'
      });
    }
  }

  /**
   * Distrugge lo sprite
   */
  destroySprite() {
    if (this.container) this.container.destroy(true);
    if (this.hpBar) this.hpBar.destroy();
    if (this.hpBarBg) this.hpBarBg.destroy();
    if (this.nameText) this.nameText.destroy();
  }
}
