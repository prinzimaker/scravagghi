/**
 * Tempo atmosferico della partita: sereno oppure pioggia con temporale.
 *
 * Si decide SOLO dal seed della partita, quindi è sempre uguale per lo stesso
 * campo: nei replay, online (tutti e due i giocatori vedono la stessa pioggia)
 * e con ?seed=N. È solo estetico: non cambia la fisica né la simulazione.
 *
 * Nessuna dipendenza da Phaser (si prova con `npm test`).
 */

/** Probabilità che una partita sia piovosa */
export const RAIN_CHANCE = 0.25;

/** Mescola i bit del seed (così seed vicini danno risultati indipendenti) */
function mix(seed, salt) {
  let h = (Math.floor(Math.abs(seed)) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * @param {number} seed - seed della partita
 * @param {string} [override] - 'pioggia' o 'sereno' per forzarlo (solo prove locali)
 * @returns {{rainy: boolean, intensity: number, wind: number, lightningEveryMs: number}}
 *   intensity da 0,5 (pioviggine) a 1 (acquazzone), wind = inclinazione della pioggia
 *   (negativa verso sinistra), lightningEveryMs = pausa media tra due lampi
 */
export function weatherForSeed(seed, override = null) {
  const rainy = override === 'pioggia' ? true : override === 'sereno' ? false : mix(seed, 1) < RAIN_CHANCE;
  if (!rainy) return { rainy: false, intensity: 0, wind: 0, lightningEveryMs: 0 };
  const intensity = 0.5 + mix(seed, 2) * 0.5;
  const wind = (mix(seed, 3) - 0.5) * 0.6;
  // Più piove, più spesso lampeggia: da circa 16 a circa 8 secondi
  const lightningEveryMs = Math.round(16000 - 8000 * (intensity - 0.5) * 2);
  return { rainy, intensity, wind, lightningEveryMs };
}
