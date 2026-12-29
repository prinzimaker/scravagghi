/**
 * Sistema di gestione armi per il gioco
 * Definisce tutte le armi disponibili e le loro caratteristiche
 */

export const WeaponType = {
  POOP_BALL: 'poop_ball',
  GRENADE: 'grenade',
  DYNAMITE: 'dynamite',
  BAZOOKA: 'bazooka',
  CLUSTER_BOMB: 'cluster_bomb',
  BALLOON: 'balloon',
  MIND_FORCE: 'mind_force'
};

/**
 * Tipi di contenuto delle casse: armi (type + amount) oppure kit medico
 * (healPercent = percentuale della vita massima restituita, senza superarla)
 */
export const CrateContents = [
  { type: WeaponType.GRENADE, amount: 2, icon: '💣', name: '+2 Bombe' },
  { type: WeaponType.GRENADE, amount: 1, icon: '💣', name: '+1 Bomba' },
  { type: WeaponType.DYNAMITE, amount: 2, icon: '🧨', name: '+2 Dinamite' },
  { type: WeaponType.DYNAMITE, amount: 1, icon: '🧨', name: '+1 Dinamite' },
  { type: WeaponType.BAZOOKA, amount: 1, icon: '🚀', name: '+1 Razzo' },
  { type: WeaponType.BAZOOKA, amount: 2, icon: '🚀', name: '+2 Razzi' },
  { type: WeaponType.CLUSTER_BOMB, amount: 1, icon: '🎆', name: '+1 Bomba a grappolo' },
  { type: WeaponType.BALLOON, amount: 1, icon: '🎈', name: '+1 Palloncino' },
  { type: WeaponType.MIND_FORCE, amount: 1, icon: '🧠', name: '+1 Forza mentale' },
  { healPercent: 30, icon: '🩹', name: 'Kit medico +30%' },
  { healPercent: 50, icon: '💊', name: 'Kit medico +50%' }
];

/**
 * Livello della serie da cui un'arma è disponibile (richiesta di Aldus): prima
 * nessuno ce l'ha, nemmeno il computer, e non si trova nelle casse. Le armi
 * che non sono qui ci sono dal livello 1.
 */
export const WEAPON_FROM_LEVEL = Object.freeze({
  [WeaponType.BAZOOKA]: 3,
  [WeaponType.BALLOON]: 5,
  [WeaponType.MIND_FORCE]: 7
});

export function weaponFromLevel(weaponType) {
  return WEAPON_FROM_LEVEL[weaponType] || 1;
}

/** Contenuti possibili delle casse a un certo livello */
export function crateContentsForLevel(level) {
  return CrateContents.filter(c => !c.type || weaponFromLevel(c.type) <= level);
}

/** Vita in più per la serie (vedi Series.js): sta in una cassa ogni tanto */
export const LifeCrateContent = Object.freeze({ life: 1, icon: '❤️', name: '+1 Vita' });
/** Probabilità che una cassa nascosta contenga una vita */
export const LIFE_CRATE_CHANCE = 0.1;

/**
 * Gittata delle armi da lancio rispetto ai valori originali (+25%).
 * In un tiro parabolico la gittata cresce col quadrato della velocità,
 * quindi la velocità massima si moltiplica per √1,25 (~1,118).
 */
export const RANGE_MULTIPLIER = 1.25;
const SPEED_FOR_RANGE = Math.sqrt(RANGE_MULTIPLIER);
const speed = (base) => Math.round(base * SPEED_FOR_RANGE);

/**
 * Quante volte più lento vola il razzo del bazooka rispetto all'inizio
 * (prima attraversava lo schermo in mezzo secondo)
 */
export const BAZOOKA_SLOWDOWN = 2.5;

/**
 * Velocità del razzo rispetto a prima (gittata -25%, richiesta di Aldus).
 * Dopo il calo della spinta il razzo vola come un sasso lanciato (parabola
 * con gravità normale): per accorciare la gittata senza farlo cadere in
 * verticale si abbassa la velocità, non si frena il volo.
 */
export const BAZOOKA_SPEED = 0.7;

/**
 * Spinta del razzo (richieste di Aldus): finché la spinta è forte il razzo
 * va quasi dritto; quando si è allontanato dal punto di lancio di
 * `distanceFraction` della larghezza del campo la spinta cala e da lì è
 * un tiro balistico: tiene la sua velocità in avanti e cade con la gravità
 * normale (Physics.GRAVITY, 980 px/s²), cioè una parabola.
 * - distanceFraction: distanza (in linea d'aria dal punto di lancio) dove la
 *   spinta cala, come parte della larghezza del campo (0,37 = 444 px).
 *   Era 1/4 (300 px, gittata ~848 px): Aldus ha chiesto +20% di gittata,
 *   la spinta dura di più e il razzo arriva a ~1020 px
 * - rampSeconds: in quanto tempo la spinta passa da forte a nulla
 * - fallGravity: gravità (px/s²) quando la spinta è finita
 */
export const ROCKET_THRUST = Object.freeze({ distanceFraction: 0.37, rampSeconds: 0.15, fallGravity: 980 });

/**
 * La pallina di cacca lanciata lontano si sfalda in volo: arriva più
 * larga e colpisce una superficie più grande.
 * - startDistance: fino a questa distanza (px, in orizzontale) resta intera
 * - fullDistance: a questa distanza (e oltre) è sfaldata del tutto
 * - maxGrowth: raggio dell'esplosione in più quando è sfaldata del tutto (+60%)
 */
/**
 * Candelotto di dinamite lanciato (richiesta di Aldus: "si può lanciare,
 * anche se il lancio è molto vicino").
 * - DYNAMITE_THROW_SPEED: velocità a piena carica (px/s). A 45° su terreno
 *   piano arriva a circa 160 px, poco più di due raggi della sua esplosione
 *   (la bomba a mano arriva a ~625 px)
 * - DYNAMITE_PLACE_POWER: sotto questa potenza (SPAZIO appena toccato) il
 *   candelotto non si lancia, si posa ai piedi come prima
 */
export const DYNAMITE_THROW_SPEED = 400;
export const DYNAMITE_PLACE_POWER = 0.1;

export const POOP_CRUMBLE = Object.freeze({ startDistance: 300, fullDistance: 750, maxGrowth: 0.6 });

/**
 * Quanto si è sfaldata la pallina dopo `distance` px: 0 (intera) .. 1
 */
export function poopCrumble(distance) {
  const { startDistance, fullDistance } = POOP_CRUMBLE;
  const d = Math.abs(distance);
  if (d <= startDistance) return 0;
  return Math.min(1, (d - startDistance) / (fullDistance - startDistance));
}

/**
 * Raggio dell'esplosione di un colpo partito da `startX` ed esploso in
 * `impactX`: uguale a quello dell'arma, tranne la pallina di cacca
 * lanciata lontano, che si allarga (vedi POOP_CRUMBLE)
 */
export function explosionRadiusFor(weaponType, weaponDef, startX = null, impactX = null) {
  const radius = weaponDef.explosionRadius;
  if (weaponType !== WeaponType.POOP_BALL || startX === null || impactX === null) return radius;
  return Math.round(radius * (1 + POOP_CRUMBLE.maxGrowth * poopCrumble(impactX - startX)));
}

/**
 * Definizioni delle armi con le loro caratteristiche
 */
export const WeaponDefinitions = {
  [WeaponType.POOP_BALL]: {
    name: 'Pallina di Cacca',
    icon: '💩',
    description: 'Sempre disponibile, arco parabolico',
    damage: 30, // 30% del max HP per colpo diretto (raddoppiato)
    maxAmmo: Infinity,
    startingAmmo: Infinity,
    // Fisica del proiettile
    gravity: 980, // Gravità normale
    maxVelocity: speed(800), // Velocità massima (894 px/s)
    arcFactor: 1.0, // Fattore arco (riferimento base)
    explosionRadius: 40,
    // Comportamento speciale
    bounces: false,
    explodeOnImpact: true,
    delayedExplosion: false,
    explosionDelay: 0,
    knockbackMultiplier: 1.0,
    // Tipo di lancio
    launchType: 'throw' // throw = arco parabolico
  },

  [WeaponType.GRENADE]: {
    name: 'Bomba a Mano',
    icon: '💣',
    description: 'Esplode dopo 5 sec, rimbalza',
    damage: 65, // 65% del max HP per colpo diretto
    maxAmmo: 3,
    startingAmmo: 3,
    // Fisica del proiettile
    gravity: 980,
    maxVelocity: speed(700), // 783 px/s
    arcFactor: 1.0,
    explosionRadius: 60,
    // Comportamento speciale
    bounces: true,
    bounceDecay: 0.6, // Perde 40% velocità ad ogni rimbalzo
    maxBounces: 5,
    explodeOnImpact: false, // Non esplode all'impatto
    delayedExplosion: true,
    explosionDelay: 5000, // 5 secondi
    knockbackMultiplier: 2.0, // Knockback forte
    bombPrep: true, // si accende (suono della miccia) prima del lancio
    // Tipo di lancio
    launchType: 'throw'
  },

  [WeaponType.DYNAMITE]: {
    name: 'Candelotto di Dinamite',
    icon: '🧨',
    description: 'Posalo o lancialo vicino, esplode dopo 5 sec',
    damage: 75, // 75% del max HP per colpo diretto
    maxAmmo: 5,
    startingAmmo: 5,
    // Fisica del lancio (richiesta di Aldus): si può lanciare, ma molto vicino.
    // Pesante e senza rimbalzi: dove tocca terra si ferma.
    gravity: 980,
    maxVelocity: DYNAMITE_THROW_SPEED,
    arcFactor: 0.5,
    explosionRadius: 70,
    // Comportamento speciale
    bounces: false,
    explodeOnImpact: false,
    delayedExplosion: true,
    explosionDelay: 5000, // 5 secondi
    knockbackMultiplier: 2.5, // Knockback molto forte
    bombPrep: true, // si accende (suono della miccia) prima del lancio
    // Con potenza sotto questa soglia (SPAZIO appena toccato) non si lancia:
    // si posa ai piedi come prima
    placeBelowPower: DYNAMITE_PLACE_POWER,
    // Tipo di lancio
    launchType: 'throw'
  },

  [WeaponType.BAZOOKA]: {
    name: 'Bazooka',
    icon: '🚀',
    description: 'Gittata lunga, danno devastante',
    damage: 85, // 85% del max HP per colpo diretto
    maxAmmo: 3,
    startingAmmo: 3,
    // Fisica del proiettile - gravità bassissima finché c'è spinta
    // Rallentato (richiesta di Aldus): il razzo ci mette BAZOOKA_SLOWDOWN
    // volte il tempo di prima, così lo si vede volare.
    // Con la spinta quasi niente gravità: va quasi dritto
    gravity: 120 / (BAZOOKA_SLOWDOWN * BAZOOKA_SLOWDOWN), // 19,2
    maxVelocity: Math.round(speed(2000 / BAZOOKA_SLOWDOWN) * BAZOOKA_SPEED), // 626 px/s (prima 894)
    // Oltre 0,37 dello schermo la spinta finisce e il razzo fa una parabola (ROCKET_THRUST)
    thrust: ROCKET_THRUST,
    arcFactor: 8.0, // Arco molto lungo
    explosionRadius: 80, // Esplosione grande
    // Comportamento speciale
    bounces: false,
    explodeOnImpact: true,
    delayedExplosion: false,
    explosionDelay: 0,
    knockbackMultiplier: 3.0, // Knockback devastante
    instantFire: true, // Spara sempre alla massima velocità (grilletto)
    // Tipo di lancio
    launchType: 'shoot'
  },

  [WeaponType.CLUSTER_BOMB]: {
    name: 'Bomba a Grappolo',
    icon: '🎆',
    description: 'Si apre in aria e fa piovere 10 bombette',
    // I valori di danno e raggio sono quelli di OGNI BOMBETTA:
    // 15% della vita massima a ogni scarafaggio preso, senza calo con la distanza
    damage: 15,
    flatDamage: true,
    maxAmmo: 3,
    startingAmmo: 1,
    // Fisica della bomba (prima di aprirsi)
    gravity: 980,
    maxVelocity: speed(800), // 894 px/s, come la pallina
    arcFactor: 1.0,
    explosionRadius: 18, // cratere di ogni bombetta (frastagliato come gli altri)
    bounces: false,
    explodeOnImpact: true, // se tocca qualcosa prima del punto più alto, si apre lì
    delayedExplosion: false,
    explosionDelay: 0,
    knockbackMultiplier: 0.6,
    bombPrep: true, // si accende (suono della miccia) prima del lancio
    // Si apre in aria mentre scende, ~110 px sopra il terreno (mai prima di 0,3 s)
    cluster: { count: 10, burstMinTicks: 18 },
    launchType: 'throw'
  },

  [WeaponType.BALLOON]: {
    name: 'Palloncino con Bomba',
    icon: '🎈',
    description: 'Vola verso i nemici: SPAZIO spara e fa cadere la bomba',
    // Piccola bomba appesa (richiesta di Aldus): cade e scoppia appena tocca il
    // terreno o uno scarafaggio. Danno, raggio e spinta come la bomba a mano
    // (Aldus: "fa lo stesso danno della bomba con la miccia")
    damage: 65,
    maxAmmo: 3,
    startingAmmo: 2,
    gravity: 0,
    maxVelocity: 0,
    arcFactor: 1.0,
    explosionRadius: 60,
    bounces: false,
    explodeOnImpact: true,
    delayedExplosion: false,
    explosionDelay: 0,
    knockbackMultiplier: 2.0,
    instantFire: true, // SPAZIO lo lascia andare subito, niente carica
    noAim: true,       // niente mirino: va da solo verso i nemici (sim/Balloon.js)
    aimHint: { keys: 'SPAZIO: parte da solo verso i nemici', touch: 'Trascina in su e solleva: parte da solo' },
    launchType: 'release'
  },

  [WeaponType.MIND_FORCE]: {
    name: 'Forza Mentale',
    icon: '🧠',
    description: 'Tieni premuto: solleva le rocce vicino ai nemici, poi cadono',
    // Il danno lo fanno le rocce che cadono, in base alla grandezza (sim/Rocks.js)
    damage: 0,
    maxAmmo: 2,
    startingAmmo: 2,
    gravity: 0,
    maxVelocity: 0,
    arcFactor: 1.0,
    explosionRadius: 0,
    bounces: false,
    explodeOnImpact: false,
    delayedExplosion: false,
    explosionDelay: 0,
    knockbackMultiplier: 1.0,
    instantFire: true, // le rocce salgono appena si preme SPAZIO
    noAim: true,       // sceglie da sola le rocce vicino agli avversari (sim/MindForce.js)
    holdToLift: true,  // e cadono quando lo si lascia (azione mindRelease)
    aimHint: { keys: 'Tieni premuto SPAZIO: rocce su, poi lascia', touch: 'Trascina in su e tieni: rocce su, poi solleva' },
    launchType: 'mind'
  }
};

/**
 * Classe per gestire l'inventario armi di un giocatore
 */
export class WeaponInventory {
  /**
   * @param {number} [weaponLevel] - livello che decide le armi disponibili
   *   (senza: tutte)
   */
  constructor(weaponLevel = Infinity) {
    this.weaponLevel = weaponLevel;
    this.ammo = {};
    this.currentWeapon = WeaponType.POOP_BALL;

    // Inizializza munizioni
    this.reset();
  }

  /**
   * Resetta l'inventario alle munizioni iniziali
   */
  reset() {
    for (const [type, def] of Object.entries(WeaponDefinitions)) {
      this.ammo[type] = this.isLocked(type) ? 0 : def.startingAmmo;
    }
    this.currentWeapon = WeaponType.POOP_BALL;
  }

  /**
   * L'arma arriva solo a un livello più avanti?
   */
  isLocked(weaponType) {
    return weaponFromLevel(weaponType) > this.weaponLevel;
  }

  /**
   * I colpi contati, da portare al livello successivo. Mancano le armi infinite e
   * quelle non ancora disponibili, che al loro livello arrivano coi colpi iniziali
   */
  limitedAmmo() {
    return Object.fromEntries(Object.entries(this.ammo).filter(([type, n]) => Number.isFinite(n) && !this.isLocked(type)));
  }

  /**
   * Riparte dai colpi rimasti nel livello precedente. Un'arma che manca
   * dall'elenco ha i colpi iniziali.
   */
  restoreAmmo(ammo) {
    for (const [type, def] of Object.entries(WeaponDefinitions)) {
      if (!this.isLocked(type) && Number.isFinite(def.startingAmmo) && Number.isInteger(ammo[type]) && ammo[type] >= 0) {
        this.ammo[type] = ammo[type];
      }
    }
  }

  /**
   * Ottiene le munizioni per un'arma
   */
  getAmmo(weaponType) {
    return this.ammo[weaponType] || 0;
  }

  /**
   * Usa una munizione
   * Se le munizioni finiscono, torna automaticamente alla cacca
   */
  useAmmo(weaponType) {
    if (this.ammo[weaponType] === Infinity) return true;
    if (this.ammo[weaponType] > 0) {
      this.ammo[weaponType]--;

      // Se le munizioni sono finite, torna alla cacca
      if (this.ammo[weaponType] <= 0 && weaponType !== WeaponType.POOP_BALL) {
        console.log(`🎯 ${WeaponDefinitions[weaponType].name} esaurita! Torno alla cacca`);
        this.currentWeapon = WeaponType.POOP_BALL;
      }

      return true;
    }
    return false;
  }

  /**
   * Aggiunge munizioni (es. da una cassa): si sommano sempre a quelle che ha,
   * senza tetto (richiesta di Aldus: 3 razzi + 1 dalla cassa = 4 razzi).
   * maxAmmo non limita più quello che si raccoglie.
   */
  addAmmo(weaponType, amount) {
    if (this.ammo[weaponType] === Infinity) return;
    if (WeaponDefinitions[weaponType]) {
      this.ammo[weaponType] = (this.ammo[weaponType] || 0) + amount;
    }
  }

  /**
   * Controlla se l'arma può essere usata
   */
  canUse(weaponType) {
    return this.ammo[weaponType] === Infinity || this.ammo[weaponType] > 0;
  }

  /**
   * Seleziona un'arma
   */
  selectWeapon(weaponType) {
    if (this.canUse(weaponType)) {
      this.currentWeapon = weaponType;
      return true;
    }
    return false;
  }

  /**
   * Ottiene l'arma corrente
   */
  getCurrentWeapon() {
    return this.currentWeapon;
  }

  /**
   * Ottiene la definizione dell'arma corrente
   */
  getCurrentWeaponDef() {
    return WeaponDefinitions[this.currentWeapon];
  }

  /**
   * Ottiene tutte le armi disponibili con le loro munizioni
   */
  getAllWeapons() {
    return Object.entries(WeaponDefinitions).map(([type, def]) => ({
      type,
      ...def,
      ammo: this.ammo[type],
      canUse: this.canUse(type),
      isSelected: type === this.currentWeapon
    }));
  }
}

/**
 * Classe per gestire la UI del selettore armi
 */
export class WeaponSelector {
  constructor(scene) {
    this.scene = scene;
    this.isVisible = false;
    this.container = null;
    this.weaponSlots = [];
    this.onWeaponSelected = null;
    this.selectedIndex = 0;
    this.inputEnabled = false;
    this.keys = null; // Riferimento ai tasti condivisi (Phaser semplice)
  }

  /**
   * Crea la UI del selettore
   */
  create() {
    const gameHeight = this.scene.gameHeight;
    const gameWidth = this.scene.gameWidth;

    // Container principale (inizialmente nascosto sotto lo schermo)
    this.container = this.scene.add.container(gameWidth / 2, gameHeight + 60);
    this.container.setDepth(100); // Sempre sopra tutto

    // Sfondo della barra
    const barWidth = Object.keys(WeaponDefinitions).length * 70 + 40;
    const barHeight = 80;
    const bg = this.scene.add.rectangle(0, 0, barWidth, barHeight, 0x000000, 0.85);
    bg.setStrokeStyle(2, 0xffffff, 0.8);
    this.container.add(bg);

    // Titolo
    const title = this.scene.add.text(0, -barHeight/2 + 12, 'SELEZIONA ARMA', {
      fontSize: '12px',
      fill: '#ffff00',
      fontStyle: 'bold'
    });
    title.setOrigin(0.5);
    this.container.add(title);

    // Crea slot per ogni arma
    const weapons = Object.entries(WeaponDefinitions);
    const slotWidth = 70;
    const startX = -(weapons.length * slotWidth) / 2 + slotWidth / 2;

    weapons.forEach(([type, def], index) => {
      const x = startX + index * slotWidth;
      const slot = this.createWeaponSlot(type, def, x, 5, index);
      this.weaponSlots.push(slot);
    });

    this.barWidth = barWidth;
    this.barHeight = barHeight;

    // Istruzioni (sul telefono si tocca)
    const help = this.scene.touchControls && this.scene.touchControls.enabled
      ? 'Tocca un\'arma per sceglierla, tocca fuori per chiudere'
      : '← → per scegliere, INVIO per confermare, ESC per annullare';
    const instructions = this.scene.add.text(0, barHeight/2 - 10, help, {
      fontSize: '10px',
      fill: '#aaaaaa'
    });
    instructions.setOrigin(0.5);
    this.container.add(instructions);
  }

  /**
   * Imposta i riferimenti ai tasti (chiamato da GameScene)
   * Usa event listener puri invece di polling
   */
  setKeys(keys) {
    this.keys = keys;

    // Event listener per LEFT - seleziona precedente
    keys.left.on('down', () => {
      if (this.inputEnabled) {
        this.selectPrevious();
      }
    });

    // Event listener per RIGHT - seleziona successivo
    keys.right.on('down', () => {
      if (this.inputEnabled) {
        this.selectNext();
      }
    });

    // Event listener per ENTER - conferma selezione
    keys.enter.on('down', () => {
      if (this.inputEnabled) {
        this.confirmSelection();
      }
    });

    // Event listener per ESC - annulla
    keys.esc.on('down', () => {
      if (this.inputEnabled) {
        this.cancel();
      }
    });
  }

  /**
   * Crea uno slot per un'arma
   */
  createWeaponSlot(type, def, x, y, index) {
    const slotContainer = this.scene.add.container(x, y);

    // Sfondo slot
    const slotBg = this.scene.add.rectangle(0, 0, 60, 50, 0x333333, 0.8);
    slotBg.setStrokeStyle(2, 0x666666);

    slotContainer.add(slotBg);

    // Icona arma
    const icon = this.scene.add.text(0, -8, def.icon, {
      fontSize: '24px'
    });
    icon.setOrigin(0.5);
    slotContainer.add(icon);

    // Quantità munizioni
    const ammoText = this.scene.add.text(0, 18, '∞', {
      fontSize: '12px',
      fill: '#00ff00',
      fontStyle: 'bold'
    });
    ammoText.setOrigin(0.5);
    slotContainer.add(ammoText);

    this.container.add(slotContainer);

    return {
      type,
      def,
      container: slotContainer,
      bg: slotBg,
      icon,
      ammoText,
      index
    };
  }

  /**
   * Mostra il selettore armi
   */
  show(inventory, callback) {
    if (this.isVisible) return;

    this.isVisible = true;
    this.inventory = inventory;
    this.onWeaponSelected = callback;

    // Trova l'indice dell'arma corrente
    const currentWeapon = inventory.getCurrentWeapon();
    this.selectedIndex = this.weaponSlots.findIndex(s => s.type === currentWeapon);
    if (this.selectedIndex < 0) this.selectedIndex = 0;

    // Aggiorna display munizioni
    this.updateAmmoDisplay();

    // Aggiorna selezione
    this.updateSelection();

    // Anima l'entrata
    this.scene.tweens.add({
      targets: this.container,
      y: this.scene.gameHeight - 50,
      duration: 200,
      ease: 'Back.easeOut'
    });

    // Abilita input con piccolo delay per evitare che il tasto ENTER venga rilevato subito
    this.scene.time.delayedCall(100, () => {
      this.inputEnabled = true;
    });
  }

  /**
   * Nasconde il selettore armi
   */
  hide() {
    if (!this.isVisible) return;

    this.isVisible = false;
    this.inputEnabled = false;

    // Anima l'uscita
    this.scene.tweens.add({
      targets: this.container,
      y: this.scene.gameHeight + 60,
      duration: 200,
      ease: 'Back.easeIn'
    });
  }

  /**
   * Aggiorna il display delle munizioni
   */
  updateAmmoDisplay() {
    if (!this.inventory) return;

    this.weaponSlots.forEach(slot => {
      const ammo = this.inventory.getAmmo(slot.type);
      const canUse = this.inventory.canUse(slot.type);

      // Aggiorna testo munizioni
      if (this.inventory.isLocked(slot.type)) {
        slot.ammoText.setText(`🔒 Liv. ${weaponFromLevel(slot.type)}`);
      } else if (ammo === Infinity) {
        slot.ammoText.setText('∞');
      } else {
        slot.ammoText.setText(`${ammo}`);
      }

      // Colore in base alla disponibilità
      if (!canUse) {
        slot.ammoText.setColor('#ff0000');
        slot.icon.setAlpha(0.4);
      } else if (ammo <= 1 && ammo !== Infinity) {
        slot.ammoText.setColor('#ffff00');
        slot.icon.setAlpha(1);
      } else {
        slot.ammoText.setColor('#00ff00');
        slot.icon.setAlpha(1);
      }
    });
  }

  /**
   * Aggiorna la selezione visiva
   */
  updateSelection() {
    this.weaponSlots.forEach((slot, index) => {
      if (index === this.selectedIndex) {
        slot.bg.setStrokeStyle(3, 0xffff00);
        slot.bg.setFillStyle(0x555500, 0.9);
      } else {
        slot.bg.setStrokeStyle(2, 0x666666);
        slot.bg.setFillStyle(0x333333, 0.8);
      }
    });
  }

  /**
   * Seleziona l'arma precedente
   */
  selectPrevious() {
    this.selectedIndex--;
    if (this.selectedIndex < 0) {
      this.selectedIndex = this.weaponSlots.length - 1;
    }
    this.updateSelection();
  }

  /**
   * Seleziona l'arma successiva
   */
  selectNext() {
    this.selectedIndex++;
    if (this.selectedIndex >= this.weaponSlots.length) {
      this.selectedIndex = 0;
    }
    this.updateSelection();
  }

  /**
   * Conferma la selezione
   */
  confirmSelection() {
    const slot = this.weaponSlots[this.selectedIndex];
    if (slot && this.inventory.canUse(slot.type)) {
      // La scelta vera la fa la simulazione (azione 'selectWeapon'):
      // il selettore mostra soltanto le armi
      this.hide();
      if (this.onWeaponSelected) {
        this.onWeaponSelected(slot.type, slot.def);
      }
      return true;
    }
    return false;
  }

  /**
   * Arma sotto il punto (x, y) dello schermo, o -1 (per il touch)
   */
  slotAt(x, y) {
    if (!this.container) return -1;
    const slot = this.weaponSlots.find(s =>
      Math.abs(x - (this.container.x + s.container.x)) <= 32 &&
      Math.abs(y - (this.container.y + s.container.y)) <= 27);
    return slot ? slot.index : -1;
  }

  /**
   * Il punto (x, y) è dentro la barra delle armi?
   */
  contains(x, y) {
    if (!this.container || !this.barWidth) return false;
    return Math.abs(x - this.container.x) <= this.barWidth / 2 &&
      Math.abs(y - this.container.y) <= this.barHeight / 2;
  }

  /**
   * Annulla la selezione
   */
  cancel() {
    this.hide();
    if (this.onWeaponSelected) {
      this.onWeaponSelected(null, null);
    }
  }

  /**
   * Update chiamato ogni frame (vuoto - usa event listener)
   */
  update() {
    // Niente da fare - tutti i controlli sono gestiti dagli event listener
  }

  /**
   * Distrugge il selettore
   */
  destroy() {
    if (this.container) {
      this.container.destroy(true);
    }
  }
}
