/**
 * Fisica degli scarafaggi sul terreno: appoggio, camminata, caduta, salto,
 * spinta delle esplosioni e annegamento.
 *
 * Convenzione: player.position.y è la riga dei "piedi", cioè il primo pixel
 * di terra sotto lo scarafaggio. Il corpo occupa le righe sopra.
 *
 * Prima la posizione verticale veniva presa dal PRIMO pixel solido partendo
 * dall'alto, su una sola colonna al centro: sotto una sporgenza lo scarafaggio
 * veniva teletrasportato in cima, sopra un cratere stava in bilico su un pixel,
 * e la spinta delle esplosioni poteva infilarlo dentro la terra.
 * Qui l'appoggio si cerca SOTTO i piedi, su più colonne della larghezza.
 */
export class BeetlePhysics {
  static GRAVITY = 900;          // px/s²
  static MAX_FALL_SPEED = 900;   // px/s
  static MAX_STEP = 8;           // gradino massimo superabile camminando (px)
  static FOOT_HALF_WIDTH = 8;    // metà della larghezza d'appoggio (px)
  static MAX_UNBURY = 40;        // px massimi di cui spingere su uno scarafaggio sepolto
  static EDGE_MARGIN = 10;       // distanza minima dai bordi dello schermo
  /** Col centro oltre il bordo di questi px, uno scarafaggio spinto fuori è perso */
  static OFFSCREEN_MARGIN = 0;

  /**
   * @param {TerrainMask} terrain
   * @param {number} waterLevel - sotto questa riga si annega
   */
  constructor(terrain, waterLevel) {
    this.terrain = terrain;
    this.waterLevel = waterLevel;
  }

  /**
   * Prima riga solida nella colonna x, partendo da fromY verso il basso.
   * Restituisce l'altezza del terreno se sotto non c'è niente.
   */
  surfaceBelow(x, fromY) {
    const t = this.terrain;
    const col = Math.floor(x);
    for (let y = Math.max(0, Math.floor(fromY)); y < t.height; y++) {
      if (t.isSolid(col, y)) return y;
    }
    return t.height;
  }

  /**
   * Riga d'appoggio più alta sotto le zampe (colonne su tutta la larghezza),
   * cercata da fromY verso il basso. Serve per l'atterraggio: si atterra sul
   * primo punto toccato, anche se il centro è sopra un buco.
   */
  supportY(x, fromY) {
    const hw = BeetlePhysics.FOOT_HALF_WIDTH;
    let best = this.terrain.height;
    for (let dx = -hw; dx <= hw; dx += 4) {
      best = Math.min(best, this.surfaceBelow(x + dx, fromY));
    }
    return best;
  }

  /**
   * True se almeno una zampa (una colonna della larghezza) ha terra entro
   * MAX_STEP pixel sotto footY: lo scarafaggio può stare sopra un buco stretto
   * invece di caderci dentro.
   */
  hasFooting(x, footY) {
    const hw = BeetlePhysics.FOOT_HALF_WIDTH;
    for (let dx = -hw; dx <= hw; dx += 4) {
      const col = Math.floor(x + dx);
      for (let y = Math.floor(footY); y <= footY + BeetlePhysics.MAX_STEP; y++) {
        if (this.terrain.isSolid(col, y)) return true;
      }
    }
    return false;
  }

  /**
   * Nuova altezza dei piedi per uno scarafaggio appoggiato in x, partendo dalla
   * vecchia altezza y: segue il terreno della colonna centrale se cambia di
   * poco, resta dov'è se il centro è sopra un buco ma le zampe toccano.
   * Restituisce null se sotto non c'è appoggio (deve cadere).
   */
  groundedY(x, y) {
    const center = this.surfaceBelow(x, y - BeetlePhysics.MAX_STEP);
    if (center <= y + BeetlePhysics.MAX_STEP) return center;
    if (this.hasFooting(x, y)) return y;
    return null;
  }

  /**
   * True se il corpo (colonna centrale, dalla testa a poco sopra i piedi)
   * con i piedi in footY tocca la terra.
   */
  bodyBlocked(x, footY, height) {
    const col = Math.floor(x);
    for (let y = Math.floor(footY - height); y <= footY - 4; y++) {
      if (this.terrain.isSolid(col, y)) return true;
    }
    return false;
  }

  ensureState(player) {
    if (player.vx === undefined) player.vx = 0;
    if (player.vy === undefined) player.vy = 0;
    if (player.airborne === undefined) player.airborne = false;
  }

  /**
   * Se lo scarafaggio è dentro la terra lo spinge su fino all'aria
   */
  unbury(player) {
    const col = Math.floor(player.position.x);
    let y = Math.floor(player.position.y);
    let moved = 0;
    while (moved < BeetlePhysics.MAX_UNBURY && this.terrain.isSolid(col, y - 1)) {
      y--;
      moved++;
    }
    if (moved > 0) player.position.y = y;
  }

  /**
   * Prova a camminare di dx pixel. Restituisce true se si è mosso.
   * Sale gradini piccoli, si ferma contro pareti ripide, e se il terreno
   * davanti scende più di MAX_STEP inizia a cadere invece di "teletrasportarsi".
   */
  tryWalk(player, dx) {
    this.ensureState(player);
    if (player.airborne || !player.isAlive()) return false;

    const x = player.position.x;
    const y = player.position.y;
    const nx = x + dx;
    if (nx < BeetlePhysics.EDGE_MARGIN || nx > this.terrain.width - BeetlePhysics.EDGE_MARGIN) {
      return false;
    }

    const center = this.surfaceBelow(nx, y - BeetlePhysics.MAX_STEP);
    const rise = y - center;
    // Salita consentita: piccole irregolarità sempre, altrimenti pendenza max ~60°
    const maxRise = Math.max(3, Math.abs(dx) * 1.8);
    if (rise > maxRise) return false;

    const newY = this.groundedY(nx, y);
    if (this.bodyBlocked(nx, newY === null ? y : newY, player.height)) return false;

    player.lastX = x;
    player.position.x = nx;
    if (newY === null) {
      // Il terreno davanti scende troppo: cade
      player.airborne = true;
      player.vx = 0;
      player.vy = 0;
    } else {
      player.position.y = newY;
    }
    return true;
  }

  /**
   * Lancia lo scarafaggio con una velocità (salto o spinta di un'esplosione)
   * @param {{canLeave?: boolean}} [options] - canLeave: true = spinto da
   *   un'esplosione o da un masso: può volare oltre i bordi dello schermo
   *   (e lì muore). Camminando o saltando invece i bordi fermano sempre.
   */
  launch(player, vx, vy, { canLeave = false } = {}) {
    this.ensureState(player);
    player.vx = vx;
    player.vy = vy;
    player.airborne = true;
    player.blasted = canLeave;
  }

  /**
   * Avanza la fisica di uno scarafaggio di dt secondi.
   * @returns {'landed'|'drowned'|'flewOff'|null} evento accaduto in questo passo
   *   (flewOff = spinto fuori dallo schermo di lato)
   */
  step(player, dt) {
    this.ensureState(player);
    if (!player.isAlive()) return null;

    this.unbury(player);

    const x = player.position.x;
    const y = player.position.y;

    if (!player.airborne) {
      const newY = this.groundedY(x, y);
      if (newY === null) {
        // Il terreno sotto è sparito: inizia a cadere
        player.airborne = true;
        player.vx = 0;
        player.vy = 0;
      } else {
        player.position.y = newY;
        // Sceso camminando sotto il pelo dell'acqua (sulle isole: la spiaggia
        // che entra in mare): annega come chi ci cade dentro
        return newY > this.waterLevel + 5 ? 'drowned' : null;
      }
    }

    // In aria: gravità + collisioni
    player.vy = Math.min(player.vy + BeetlePhysics.GRAVITY * dt, BeetlePhysics.MAX_FALL_SPEED);

    let nx = x + player.vx * dt;
    const outOfBounds = nx < BeetlePhysics.EDGE_MARGIN ||
                        nx > this.terrain.width - BeetlePhysics.EDGE_MARGIN;
    // Spinto da un'esplosione: il bordo dello schermo non è un muro
    const wall = outOfBounds && !player.blasted;
    if (player.vx !== 0 && (wall || this.bodyBlocked(nx, y, player.height))) {
      // Contro una parete: perde la velocità orizzontale
      player.vx = 0;
      nx = x;
    }

    let ny = y + player.vy * dt;
    if (player.vy < 0 && this.terrain.isSolid(Math.floor(nx), Math.floor(ny - player.height))) {
      // Sbatte la testa
      player.vy = 0;
      ny = y;
    }

    let event = null;
    const support = this.supportY(nx, y);
    if (ny >= support) {
      ny = support;
      player.airborne = false;
      player.blasted = false;
      player.vx = 0;
      player.vy = 0;
      event = 'landed';
    }

    player.lastX = x;
    player.position.x = nx;
    player.position.y = ny;

    // Volato oltre il bordo: sparito dallo schermo, è perso
    if (nx < -BeetlePhysics.OFFSCREEN_MARGIN || nx > this.terrain.width + BeetlePhysics.OFFSCREEN_MARGIN) {
      return 'flewOff';
    }
    if (ny > this.waterLevel + 5) {
      return 'drowned';
    }
    return event;
  }

  /**
   * True se almeno uno scarafaggio vivo è ancora in aria
   */
  anyAirborne(players) {
    return players.some(p => p.isAlive() && p.airborne);
  }
}
