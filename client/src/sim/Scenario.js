/**
 * Scenario della partita: il campo di sempre oppure due isole col mare in
 * tempesta in mezzo.
 *
 * ISOLE: ogni squadra sta su un'isola (la Verde a sinistra, la Rossa a
 * destra). In mezzo c'è un tratto di mare largo circa 200-330 pixel, troppo
 * per un salto (~50 px): chi ci cade dentro, camminando o spinto da un
 * botto, annega e muore. Le armi invece passano sopra il mare. Il mare è in
 * tempesta: piove sempre forte, con lampi e onde alte (solo disegno: per la
 * simulazione la superficie dell'acqua è la riga waterLevel).
 *
 * Come il tempo, lo scenario si decide SOLO dal seed (ISLANDS_CHANCE delle
 * partite), quindi è uguale nei replay, online e con ?seed=N. Nelle prove
 * locali ?scenario=isole (o ?scenario=campo) lo forza.
 *
 * Nessuna dipendenza da Phaser (si prova con `npm test`).
 */

/** Probabilità che una partita si giochi sulle isole */
export const ISLANDS_CHANCE = 0.15;

/** Sulle isole il mare è più alto: la superficie sta tanti pixel sopra il fondo */
export const SEA_DEPTH = 95;

/** Le isole restano almeno tanti pixel sopra il mare (prima delle esplosioni) */
export const ISLAND_FREEBOARD = 28;

/** Larghezza del tratto di mare alla superficie: da min a max pixel (dal seed) */
export const SEA_WIDTH = Object.freeze({ min: 240, max: 320 });

/** Larghezza della spiaggia in discesa fra l'isola e il mare (pixel) */
export const SHORE_WIDTH = 80;

export const SCENARIOS = Object.freeze(['campo', 'isole']);

/** Mescola i bit del seed (così seed vicini danno risultati indipendenti) */
function mix(seed, salt) {
  let h = (Math.floor(Math.abs(seed)) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Valore valido di ?scenario (o del registro), altrimenti null */
export function normalizeScenario(value) {
  return SCENARIOS.includes(value) ? value : null;
}

/**
 * @param {number} seed
 * @param {string} [override] - 'isole' o 'campo' per forzarlo (prove locali, registro)
 * @returns {'campo'|'isole'}
 */
export function scenarioForSeed(seed, override = null) {
  const forced = normalizeScenario(override);
  if (forced) return forced;
  return mix(seed, 78) < ISLANDS_CHANCE ? 'isole' : 'campo';
}

/**
 * Dove sta il mare sulle isole (dal seed)
 * @returns {{waterLevel:number, seaCenter:number, seaHalfWidth:number, shore:number,
 *            leftCoast:number, rightCoast:number, maxGround:number}}
 *   leftCoast/rightCoast: ultimo pixel dell'isola sinistra e primo della destra
 *   sopra il pelo dell'acqua (circa: la spiaggia scende ancora un po')
 */
export function islandLayout(seed, width, height) {
  const waterLevel = height - SEA_DEPTH;
  const seaCenter = width / 2 + (mix(seed, 72) - 0.5) * 60;
  const seaHalfWidth = (SEA_WIDTH.min + mix(seed, 73) * (SEA_WIDTH.max - SEA_WIDTH.min)) / 2;
  return {
    waterLevel,
    seaCenter,
    seaHalfWidth,
    shore: SHORE_WIDTH,
    leftCoast: seaCenter - seaHalfWidth,
    rightCoast: seaCenter + seaHalfWidth,
    maxGround: waterLevel - ISLAND_FREEBOARD
  };
}

/**
 * Trasforma il profilo del terreno (riga della superficie per ogni colonna)
 * in due isole: le colline restano sopra il mare e in mezzo il terreno
 * scende sotto il fondo (lì c'è solo acqua). Lavora sul profilo PRIMA che
 * venga ammorbidito, così le spiagge sono tonde.
 * @param {Float64Array} profile - modificato sul posto
 * @param {object} layout - da islandLayout
 * @param {number} height
 */
export function carveIslands(profile, layout, height) {
  const { seaCenter, seaHalfWidth, shore, waterLevel, maxGround } = layout;
  const deep = height + 40; // sotto il fondo: colonna vuota
  const beach = waterLevel + 40; // dove la spiaggia entra in acqua
  for (let x = 0; x < profile.length; x++) {
    const land = Math.min(profile[x], maxGround);
    const d = Math.abs(x - seaCenter);
    if (d <= seaHalfWidth - shore / 2) {
      profile[x] = deep;
    } else if (d < seaHalfWidth + shore) {
      // Da 0 (in acqua) a 1 (sull'isola), morbido
      const t = (d - (seaHalfWidth - shore / 2)) / (shore * 1.5);
      const s = t * t * (3 - 2 * t);
      const under = t < 0.35 ? deep + (beach - deep) * (t / 0.35) : beach;
      profile[x] = under + (land - under) * s;
    } else {
      profile[x] = land;
    }
  }
  return profile;
}

/**
 * Tempesta sul mare: come la pioggia (vedi Weather.weatherForSeed) ma
 * sempre forte, con più vento e lampi più frequenti
 */
export function stormForSeed(seed) {
  const intensity = 0.85 + mix(seed, 74) * 0.15;
  const wind = (mix(seed, 75) < 0.5 ? -1 : 1) * (0.25 + mix(seed, 76) * 0.15);
  const lightningEveryMs = Math.round(9000 - 3000 * mix(seed, 77));
  return { rainy: true, snowy: false, stormy: true, intensity, wind, lightningEveryMs };
}
