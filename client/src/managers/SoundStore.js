/**
 * Suoni delle esclamazioni scelti dal giocatore, salvati nel browser.
 *
 * I suoni originali stanno in public/sounds/ (elencati in sounds.json).
 * Dal pannello "Esclamazioni" il giocatore può aggiungerne di suoi,
 * sostituirli o toglierli: le modifiche restano in questo browser
 * (IndexedDB), i file originali non vengono mai toccati e
 * "Ripristina suoni originali" torna alla situazione di partenza.
 *
 * Questo modulo non usa Phaser: le funzioni pure (mergeSoundLists,
 * validateSoundFile) si provano anche in Node.
 */

import { assetUrl } from '../utils/assetUrl.js';

/** Categorie dei suoni, nell'ordine del pannello */
export const SOUND_CATEGORIES = [
  { id: 'byte-low', folder: 'byte/low', label: 'Colpito, danno basso (meno del 25%)' },
  { id: 'byte-med', folder: 'byte/med', label: 'Colpito, danno medio (25-50%)' },
  { id: 'byte-hig', folder: 'byte/hig', label: 'Colpito, danno alto (oltre il 50%)' },
  { id: 'kill', folder: 'kill', label: 'Scarafaggio morto' },
  { id: 'frust', folder: 'frust', label: 'Frustrazione (tempo scaduto, colpo a vuoto)' },
  { id: 'flyoff', folder: 'flyoff', label: 'Spinto fuori dallo schermo (vola via e muore)' },
  { id: 'rock-hit', folder: 'rock/hit', label: 'Una roccia colpisce uno scarafaggio' },
  { id: 'ant-ouch', folder: 'ant/ouch', label: 'Morso di formica: il grido ("ahi", "ahie", "uhi")' },
  { id: 'ant-bite', folder: 'ant/bite', label: 'Morso di formica: rumore del morso' },
  { id: 'ufo', folder: 'ufo', label: 'Ufo che passa nel cielo (si ripete finché si vede)' },
  { id: 'poop-prep', folder: 'poop/prep', label: 'Preparazione della pallina' },
  { id: 'poop-throw', folder: 'poop/throw', label: 'Lancio della pallina' },
  { id: 'bomb-prep', folder: 'bomb/prep', label: 'Preparazione della bomba (miccia)' },
  { id: 'bomb-throw', folder: 'bomb/throw', label: 'Lancio della bomba' },
  { id: 'bomb-bounce', folder: 'bomb/bounce', label: 'Rimbalzo della bomba (metallo sordo, martellata)' },
  { id: 'bazooka-fire', folder: 'bazooka/fire', label: 'Sparo del bazooka (il razzo parte)' },
  { id: 'rifle-fire', folder: 'rifle/fire', label: 'Fucilata al palloncino' },
  { id: 'balloon-pop', folder: 'balloon/pop', label: 'Il palloncino scoppia' },
  { id: 'mind-lift', folder: 'mind/lift', label: 'Forza mentale (si ripete mentre le rocce salgono)' },
  { id: 'boom-bomb', folder: 'boom/bomb', label: 'Esplosione della bomba a mano (botto forte)' },
  { id: 'boom-dynamite', folder: 'boom/dynamite', label: 'Esplosione del candelotto di dinamite (botto forte)' },
  { id: 'boom-rocket', folder: 'boom/rocket', label: 'Esplosione del razzo del bazooka (botto forte)' },
  { id: 'boom-cluster', folder: 'boom/cluster', label: 'La bomba a grappolo si apre in aria (botto)' },
  { id: 'boom-bomblet', folder: 'boom/bomblet', label: 'Bombette che esplodono (botti in serie)' },
  { id: 'jump', folder: 'jump', label: 'Salto dello scarafaggio (BOING!)' },
  { id: 'walk', folder: 'walk', label: 'Passi (si ripete mentre lo scarafaggio cammina)' },
  { id: 'clock-tic', folder: 'clock/tic', label: 'Tempo che passa: "tic" (sempre più forte)' },
  { id: 'clock-tac', folder: 'clock/tac', label: 'Tempo che passa: "tac" (sempre più forte)' },
  { id: 'gong', folder: 'clock/gong', label: 'Tempo scaduto, tocca a un altro scarafaggio (GONG)' },
  { id: 'rain', folder: 'weather/rain', label: 'Pioggia (si ripete per tutta la partita quando piove)' },
  { id: 'thunder', folder: 'weather/thunder', label: 'Tuono dopo il lampo (quando piove)' },
  { id: 'sea', folder: 'weather/sea', label: 'Mare in tempesta, onde (si ripete per tutta la partita sulle isole)' },
  { id: 'splash', folder: 'weather/splash', label: 'Tuffo: uno scarafaggio cade in mare (isole)' }
];

export const MAX_SOUND_BYTES = 3 * 1024 * 1024; // 3 MB per file
const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.ogg'];

/**
 * File della categoria nel manifest sounds.json
 * ({ byte: { low, med, hig }, kill, frust, flyoff, rock: { hit }, ant: { ouch, bite }, ufo, poop: { prep, throw }, bomb: { prep, throw, bounce }, bazooka: { fire }, rifle: { fire }, balloon: { pop }, mind: { lift }, boom: { bomb, dynamite, rocket, cluster, bomblet }, jump, walk, clock: { tic, tac, gong }, weather: { rain, thunder, sea, splash } }):
 * la cartella "byte/low" corrisponde a manifest.byte.low
 */
export function manifestFiles(manifest, categoryId) {
  const category = SOUND_CATEGORIES.find(c => c.id === categoryId);
  if (!manifest || !category) return [];
  let node = manifest;
  for (const part of category.folder.split('/')) node = node ? node[part] : undefined;
  return Array.isArray(node) ? node : [];
}

/** Chiave di un suono originale nella cache audio di Phaser */
export function defaultSoundKey(categoryId, file) {
  return `default:${categoryId}:${file}`;
}

/** Chiave di un suono del giocatore (cambia quando lo si sostituisce) */
export function customSoundKey(custom) {
  return `custom:${custom.id}:${custom.updated || 0}`;
}

/**
 * Elenco finale dei suoni per categoria: originali (tranne quelli tolti)
 * e poi quelli del giocatore, nell'ordine in cui li ha aggiunti.
 * @param {object} manifest - contenuto di sounds.json
 * @param {string[]} hiddenDefaults - originali tolti, come "categoria/file"
 * @param {Array<{id, category, name, updated}>} customs - suoni del giocatore
 * @returns {Object<string, Array>} { 'byte-low': [{source, key, name, ...}], ... }
 */
export function mergeSoundLists(manifest, hiddenDefaults = [], customs = []) {
  const hidden = new Set(hiddenDefaults);
  const lists = {};
  for (const category of SOUND_CATEGORIES) {
    const defaults = manifestFiles(manifest, category.id)
      .filter(file => !hidden.has(`${category.id}/${file}`))
      .map(file => ({
        source: 'default',
        category: category.id,
        name: file,
        file,
        key: defaultSoundKey(category.id, file),
        url: assetUrl(`sounds/${category.folder}/${file}`)
      }));
    const mine = customs
      .filter(c => c.category === category.id)
      .sort((a, b) => a.id - b.id)
      .map(c => ({ source: 'custom', category: category.id, name: c.name, id: c.id, key: customSoundKey(c) }));
    lists[category.id] = defaults.concat(mine);
  }
  return lists;
}

/**
 * Controlla un file prima di salvarlo (il controllo vero è la decodifica audio)
 * @param {{name:string, size:number, type?:string}} file
 * @returns {string|null} messaggio d'errore, oppure null se va bene
 */
export function validateSoundFile(file) {
  const name = String(file.name || '');
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  const typeOk = typeof file.type === 'string' && file.type.startsWith('audio/');
  if (!AUDIO_EXTENSIONS.includes(ext) && !typeOk) {
    return `"${name}" non è un file audio (servono .wav, .mp3 o .ogg)`;
  }
  if (!file.size) return `"${name}" è vuoto`;
  if (file.size > MAX_SOUND_BYTES) {
    return `"${name}" è troppo grande (massimo ${MAX_SOUND_BYTES / 1024 / 1024} MB)`;
  }
  return null;
}

// ---------------------------------------------------------------------
// Archivio nel browser (IndexedDB)
// ---------------------------------------------------------------------

const DB_NAME = 'scravagghi-sounds';
const DB_VERSION = 1;
const CUSTOM = 'custom';
const SETTINGS = 'settings';
const HIDDEN_KEY = 'hiddenDefaults';

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class SoundStore {
  /** IndexedDB disponibile in questo browser? */
  static isAvailable() {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB !== null;
    } catch (e) {
      return false;
    }
  }

  open() {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(CUSTOM)) db.createObjectStore(CUSTOM, { keyPath: 'id', autoIncrement: true });
          if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      // Un errore non resta in memoria: al prossimo tentativo si riprova
      this.dbPromise.catch(() => { this.dbPromise = null; });
    }
    return this.dbPromise;
  }

  async run(storeName, mode, fn) {
    const db = await this.open();
    const tx = db.transaction(storeName, mode);
    const result = await promisify(fn(tx.objectStore(storeName)));
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return result;
  }

  /** Tutti i suoni del giocatore: [{id, category, name, type, data, updated}] */
  getCustomSounds() {
    return this.run(CUSTOM, 'readonly', store => store.getAll());
  }

  /** Originali tolti, come "categoria/file" */
  async getHiddenDefaults() {
    const value = await this.run(SETTINGS, 'readonly', store => store.get(HIDDEN_KEY));
    return Array.isArray(value) ? value : [];
  }

  async setHiddenDefaults(list) {
    await this.run(SETTINGS, 'readwrite', store => store.put([...new Set(list)], HIDDEN_KEY));
  }

  async hideDefault(categoryId, file) {
    const hidden = await this.getHiddenDefaults();
    hidden.push(`${categoryId}/${file}`);
    await this.setHiddenDefaults(hidden);
  }

  /** Aggiunge un suono; restituisce il suo id */
  addCustomSound(categoryId, name, type, data) {
    return this.run(CUSTOM, 'readwrite', store => store.add({
      category: categoryId, name, type, data, updated: Date.now()
    }));
  }

  /** Sostituisce il file di un suono del giocatore (stesso posto nell'elenco) */
  async replaceCustomSound(id, name, type, data) {
    const current = await this.run(CUSTOM, 'readonly', store => store.get(id));
    if (!current) throw new Error('Suono non trovato');
    await this.run(CUSTOM, 'readwrite', store => store.put({ ...current, name, type, data, updated: Date.now() }));
  }

  removeCustomSound(id) {
    return this.run(CUSTOM, 'readwrite', store => store.delete(id));
  }

  /** Toglie tutti i suoni del giocatore e rimette gli originali */
  async resetAll() {
    await this.run(CUSTOM, 'readwrite', store => store.clear());
    await this.run(SETTINGS, 'readwrite', store => store.delete(HIDDEN_KEY));
  }
}
