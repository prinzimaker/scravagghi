/**
 * Indirizzo di un file di public/ (es. "sounds/sounds.json").
 *
 * Con la build il gioco può stare in una sottocartella del sito
 * (es. https://utente.github.io/scravagghi/): Vite mette in BASE_URL
 * la cartella giusta. Fuori da Vite (test con node) vale "/".
 */
const BASE_URL = (import.meta.env && import.meta.env.BASE_URL) || '/';

export function assetUrl(path) {
  return BASE_URL + path.replace(/^\/+/, '');
}
