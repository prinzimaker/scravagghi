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

    this.spriteScale = 2;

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
    const legColor = 0x3d2817;       // Marrone zampe

    // Colore della bandana/cappello in base al team
    const teamColor = this.team_id === 0 ? 0x22aa22 : 0xcc2222; // Verde o Rosso
    const teamColorDark = this.team_id === 0 ? 0x116611 : 0x881111;

    // Container per tutto lo scarafaggio
    this.container = scene.add.container(this.position.x, this.position.y);
    this.container.setDepth(10);
    this.container.setScale(this.beetle.facing * this.spriteScale, this.spriteScale);

    // Corpo principale (ellisse)
    this.body = scene.add.ellipse(0, -6, 16, 10, shellColor);
    this.body.setStrokeStyle(1, bodyColor);
    this.container.add(this.body);

    // Testa
    this.head = scene.add.ellipse(8, -6, 6, 5, bodyColor);
    this.container.add(this.head);

    // BANDANA/CAPPELLO colorato sulla testa per indicare il team
    // Piccola bandana che avvolge la testa
    this.bandana = scene.add.graphics();
    this.bandana.fillStyle(teamColor, 1);
    // Fascia sulla testa
    this.bandana.fillRect(5, -10, 8, 3);
    // Nodo della bandana
    this.bandana.fillStyle(teamColorDark, 1);
    this.bandana.fillTriangle(13, -10, 16, -12, 13, -7);
    this.container.add(this.bandana);

    // Antenne
    const antenna1 = scene.add.graphics();
    antenna1.lineStyle(1, legColor);
    antenna1.moveTo(10, -11);
    antenna1.lineTo(14, -15);
    this.container.add(antenna1);
    this.antennae.push(antenna1);

    const antenna2 = scene.add.graphics();
    antenna2.lineStyle(1, legColor);
    antenna2.moveTo(10, -4);
    antenna2.lineTo(14, -2);
    this.container.add(antenna2);
    this.antennae.push(antenna2);

    // Zampe (6 zampe - 3 per lato)
    // Le zampe sono graphics objects che animeremo
    for (let i = 0; i < 6; i++) {
      const leg = scene.add.graphics();
      leg.lineStyle(2, legColor);
      this.legs.push(leg);
      this.container.add(leg);
    }

    // Disegna zampe nella posizione iniziale
    this.drawLegs(0);

    // Occhietti
    const eye1 = scene.add.circle(9, -7, 1.5, 0xffffff);
    const eye2 = scene.add.circle(9, -5, 1.5, 0xffffff);
    this.container.add(eye1);
    this.container.add(eye2);

    // Pupille
    const pupil1 = scene.add.circle(9.5, -7, 0.8, 0x000000);
    const pupil2 = scene.add.circle(9.5, -5, 0.8, 0x000000);
    this.container.add(pupil1);
    this.container.add(pupil2);

    // Linea centrale del guscio
    const shellLine = scene.add.graphics();
    shellLine.lineStyle(1, bodyColor);
    shellLine.moveTo(-6, -6);
    shellLine.lineTo(6, -6);
    this.container.add(shellLine);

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
   * Disegna le zampe in una determinata fase di animazione
   */
  drawLegs(phase) {
    if (!this.legs || this.legs.length < 6) return;

    const legLength = 8; // Zampe più lunghe per visibilità
    const bodyOffsetY = -6;
    const legColor = 0x3d2817; // Marrone zampe (uguale per tutti)

    // Posizioni base delle zampe sul corpo
    const legPositions = [
      { x: -4, y: bodyOffsetY - 3 },  // Zampa anteriore sinistra
      { x: -4, y: bodyOffsetY + 3 },  // Zampa anteriore destra
      { x: 0, y: bodyOffsetY - 4 },   // Zampa centrale sinistra
      { x: 0, y: bodyOffsetY + 4 },   // Zampa centrale destra
      { x: 4, y: bodyOffsetY - 3 },   // Zampa posteriore sinistra
      { x: 4, y: bodyOffsetY + 3 },   // Zampa posteriore destra
    ];

    // Le zampe si muovono in due gruppi alternati (andatura a treppiede).
    // La fase avanza con la distanza percorsa (vedi animate()), non coi fotogrammi.
    const wave = Math.sin(phase * 0.8) * 5;

    this.legs.forEach((leg, i) => {
      leg.clear();
      leg.lineStyle(2, legColor); // Linea più spessa per visibilità

      const pos = legPositions[i];
      const isLeftSide = i % 2 === 0;

      // Schema di camminata alternato: gruppi 1-4 e 2-3-5-6 si alternano
      // Simula il movimento reale di un insetto
      const isGroupA = (i === 0 || i === 3 || i === 4);
      const groupOffset = isGroupA ? wave : -wave;

      // Punto di partenza (sul corpo)
      const startX = pos.x;
      const startY = pos.y;

      // Punto finale (estremità zampa) con movimento verticale più pronunciato
      const endX = startX + (isLeftSide ? -legLength : legLength);
      const endY = startY + groupOffset * 0.6;

      // Disegna zampa con ginocchio che si alza quando cammina
      const kneeX = startX + (isLeftSide ? -4 : 4);
      const kneeY = startY - 3 + groupOffset * 0.4;

      leg.moveTo(startX, startY);
      leg.lineTo(kneeX, kneeY);
      leg.lineTo(endX, endY);
      leg.strokePath();
    });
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
