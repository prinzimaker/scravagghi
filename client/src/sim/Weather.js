/**
 * Tempo atmosferico della partita: sereno, pioggia con temporale oppure neve.
 *
 * Si decide SOLO dal seed della partita, quindi è sempre uguale per lo stesso
 * campo: nei replay, online (tutti e due i giocatori vedono la stessa pioggia)
 * e con ?seed=N.
 *
 * Quando piove il terreno è bagnato e i rimbalzi sono più morbidi
 * (vedi WET_BOUNCE e Physics.simulateShot); quando nevica il terreno è
 * innevato e la bomba a mano, appena smette di rimbalzare, scivola sulla neve
 * (vedi SNOW_SURFACE). Per questo il tempo fa parte della simulazione e deve
 * restare deterministico.
 *
 * Nessuna dipendenza da Phaser (si prova con `npm test`).
 */

/** Probabilità che una partita sia piovosa */
export const RAIN_CHANCE = 0.25;

/** Probabilità che una partita sia innevata (tra quelle in cui non piove) */
export const SNOW_CHANCE = 0.2;

/**
 * Terreno bagnato: quanto resta della velocità a ogni rimbalzo, oltre al
 * bounceDecay dell'arma. normal = verso l'alto, fuori dal terreno (la bomba
 * rimbalza più bassa, la terra molle assorbe il colpo); tangent = lungo il
 * terreno (scivola un po' meno, il fango frena). Col sereno non cambia nulla.
 */
export const WET_BOUNCE = Object.freeze({ normal: 0.55, tangent: 0.8 });

/**
 * Terreno innevato: la neve fresca attutisce il colpo (normal basso, la bomba
 * rimbalza poco) ma non frena lungo il terreno (tangent alto). Quando i
 * rimbalzi diventano piccoli la bomba si appoggia e SCIVOLA: accelera in
 * discesa, rallenta in salita e si ferma solo quando l'attrito (friction,
 * molto basso) la vince. Se arriva a un bordo vola giù, se sbatte contro una
 * parete torna un po' indietro.
 */
export const SNOW_SURFACE = Object.freeze({
  normal: 0.35,
  tangent: 0.97,
  // bareFriction: attrito sulla terra scoperta (crateri), dove la neve non c'è più
  slide: Object.freeze({ friction: 0.15, bareFriction: 0.6, startSpeed: 90, wallBounce: 0.3 }),
  // Dove un'esplosione ha tolto la neve la terra sotto è bagnata: come con la pioggia
  bare: WET_BOUNCE
});

/** Spessore dello strato di neve: da SNOW_MIN_DEPTH a SNOW_MIN_DEPTH + 6 pixel, a cumuli */
export const SNOW_MIN_DEPTH = 6;

/**
 * Dove c'è la neve. Si fissa all'inizio della partita: in ogni colonna lo
 * strato parte dalla superficie di allora (top) ed è spesso depth pixel.
 * Un pixel di terra è innevato solo se sta ancora dentro quello strato:
 * dove un'esplosione ha scavato più in basso esce la terra (bagnata).
 * Il marmo non è mai innevato. Dipende solo dal seed e dal terreno iniziale,
 * quindi è uguale nei replay e online; TerrainRenderer usa gli stessi numeri.
 */
export class SnowCover {
  constructor(terrain, seed) {
    this.terrain = terrain;
    this.width = terrain.width;
    this.top = new Int16Array(terrain.width);
    this.depth = new Uint8Array(terrain.width);
    const STEP = 23; // larghezza media di un cumulo
    for (let x = 0; x < terrain.width; x++) {
      this.top[x] = terrain.getGroundY(x);
      const k = Math.floor(x / STEP);
      const f = x / STEP - k;
      const t = f * f * (3 - 2 * f);
      const a = mix(seed, 1000 + k);
      const b = mix(seed, 1001 + k);
      this.depth[x] = SNOW_MIN_DEPTH + Math.floor((a + (b - a) * t) * 7);
    }
  }

  /** Il pixel (x, y) è terra coperta di neve? */
  isSnow(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.terrain.height) return false;
    if (this.terrain.data[iy * this.width + ix] !== 1) return false; // vuoto o marmo
    const top = this.top[ix];
    return iy >= top && iy < top + this.depth[ix];
  }
}

/**
 * Superficie per la partita: come bounceSurface, ma con la neve aggiunge
 * dove la neve c'è ancora (cover), così sulla terra scoperta la bomba si
 * comporta come sul bagnato
 */
export function gameSurface(weather, cover) {
  const surface = bounceSurface(weather);
  if (surface === SNOW_SURFACE && cover) return Object.freeze({ ...SNOW_SURFACE, cover });
  return surface;
}

/**
 * Superficie per i rimbalzi: null col sereno (fisica di sempre), WET_BOUNCE se
 * piove, SNOW_SURFACE se nevica
 */
export function bounceSurface(weather) {
  if (weather && weather.rainy) return WET_BOUNCE;
  if (weather && weather.snowy) return SNOW_SURFACE;
  return null;
}

/** Mescola i bit del seed (così seed vicini danno risultati indipendenti) */
function mix(seed, salt) {
  let h = (Math.floor(Math.abs(seed)) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * @param {number} seed - seed della partita
 * @param {string} [override] - 'pioggia', 'neve' o 'sereno' per forzarlo (solo prove locali)
 * @returns {{rainy: boolean, snowy: boolean, intensity: number, wind: number, lightningEveryMs: number}}
 *   intensity da 0,5 (pioviggine / qualche fiocco) a 1 (acquazzone / nevicata fitta),
 *   wind = inclinazione di gocce o fiocchi (negativa verso sinistra),
 *   lightningEveryMs = pausa media tra due lampi (solo con la pioggia)
 */
export function weatherForSeed(seed, override = null) {
  let kind;
  if (override === 'pioggia' || override === 'neve' || override === 'sereno') {
    kind = override;
  } else if (mix(seed, 1) < RAIN_CHANCE) {
    kind = 'pioggia';
  } else {
    // Le partite piovose restano quelle di prima; la neve si prende una parte
    // di quelle che erano serene
    kind = mix(seed, 4) < SNOW_CHANCE ? 'neve' : 'sereno';
  }
  if (kind === 'sereno') return { rainy: false, snowy: false, intensity: 0, wind: 0, lightningEveryMs: 0 };
  const intensity = 0.5 + mix(seed, 2) * 0.5;
  const wind = (mix(seed, 3) - 0.5) * 0.6;
  if (kind === 'neve') return { rainy: false, snowy: true, intensity, wind, lightningEveryMs: 0 };
  // Più piove, più spesso lampeggia: da circa 16 a circa 8 secondi
  const lightningEveryMs = Math.round(16000 - 8000 * (intensity - 0.5) * 2);
  return { rainy: true, snowy: false, intensity, wind, lightningEveryMs };
}
