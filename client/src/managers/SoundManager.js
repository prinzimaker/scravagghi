import {
  SOUND_CATEGORIES, SoundStore, manifestFiles, mergeSoundLists, defaultSoundKey, customSoundKey
} from './SoundStore.js';
import { assetUrl } from '../utils/assetUrl.js';

/**
 * Gestisce il sistema audio di Scravagghi seguendo le linee guida ufficiali
 *
 * Struttura dei suoni originali (elencati in sounds.json):
 * /sounds/byte/low/   - Danni bassi (< 25% HP)
 * /sounds/byte/med/   - Danni medi (25-50% HP)
 * /sounds/byte/hig/   - Danni alti (> 50% HP)
 * /sounds/kill/       - Morte
 * /sounds/frust/      - Frustrazione (timeout, miss)
 * /sounds/flyoff/     - Scarafaggio spinto fuori dallo schermo (vola via)
 * /sounds/rock/hit/   - Una roccia di marmo colpisce uno scarafaggio
 * /sounds/poop/prep/, /sounds/poop/throw/ - Preparazione e lancio della pallina
 * /sounds/bomb/prep/, /sounds/bomb/throw/ - Preparazione e lancio delle bombe
 * /sounds/bomb/bounce/ - Colpo di metallo sordo a ogni rimbalzo della bomba
 * /sounds/bazooka/fire/ - Sparo del bazooka (uno a caso)
 * /sounds/rifle/fire/, /sounds/balloon/pop/ - Fucilata e scoppio del palloncino
 * /sounds/mind/lift/  - Forza mentale (ripetuto mentre le rocce salgono)
 * /sounds/jump/       - "BOING!" quando lo scarafaggio salta
 * /sounds/boom/bomb/, /sounds/boom/dynamite/ - Botto della bomba a mano e del candelotto
 * /sounds/boom/rocket/ - Esplosione del razzo del bazooka
 * /sounds/boom/cluster/, /sounds/boom/bomblet/ - Bomba a grappolo che si apre, bombette
 * /sounds/walk/       - Passi (ripetuti mentre si cammina)
 * /sounds/ufo/        - Ufo che passa (ripetuto finché si vede)
 * /sounds/clock/tic/, /sounds/clock/tac/ - Tic tac del tempo del turno
 * /sounds/clock/gong/ - GONG quando il tempo scade
 * /sounds/weather/rain/ - Pioggia (in loop, solo nelle partite piovose)
 * /sounds/weather/thunder/ - Tuono dopo un lampo
 * /sounds/weather/sea/ - Mare in tempesta (in loop, solo sulle isole)
 * /sounds/weather/splash/ - Tuffo: uno scarafaggio cade in mare
 *
 * A questi si aggiungono (o si tolgono) i suoni scelti dal giocatore nel
 * pannello "Esclamazioni", salvati nel browser (vedi SoundStore.js).
 */
/** Categorie delle "voci": ne suona una alla volta */
/** Volume del primo tic tac, in decibel sotto il volume pieno */
const CLOCK_MIN_DB = -45;

/** Categorie che si ripetono in loop */
const LOOP_CATEGORIES = ['walk', 'rain', 'ufo', 'sea', 'mind-lift'];

/** Volume delle onde del mare in tempesta (piano: non deve coprire le voci) */
const SEA_VOLUME = 0.35;

const VOICE_CATEGORIES = ['byte-low', 'byte-med', 'byte-hig', 'kill', 'frust', 'flyoff'];

/** Botto dedicato per arma (le altre armi non hanno ancora un botto loro) */
const BOOM_CATEGORY = { grenade: 'boom-bomb', dynamite: 'boom-dynamite', bazooka: 'boom-rocket', balloon: 'boom-bomb' };

export class SoundManager {
  constructor(scene) {
    this.scene = scene;
    this.library = {}; // { categoria: [suoni] }, vedi SOUND_CATEGORIES
    this.walkSound = null;
    this.ufoSound = null;
    this.mindSound = null;
    this.rainSound = null;
    this.rainVolume = 0;
    this.seaSound = null;
    this.lastPlayed = {}; // Traccia ultimo suono riprodotto per evitare ripetizioni
    this.masterVolume = 1.0;
    this.enabled = true;
    this.soundsConfig = null; // Configurazione caricata da sounds.json
    this.store = SoundStore.isAvailable() ? new SoundStore() : null;
    this.loadId = 0;
  }

  /**
   * Vista per categorie "storiche" (byte/kill/frust), comoda per debug e test
   */
  get soundLibrary() {
    const lib = (id) => this.library[id] || [];
    return {
      byte: { low: lib('byte-low'), med: lib('byte-med'), hig: lib('byte-hig') },
      kill: lib('kill'),
      frust: lib('frust')
    };
  }

  /**
   * Carica il manifest sounds.json e poi i file audio
   */
  preload() {
    console.log('📦 Loading Scravagghi audio system...');
    this.scene.load.json('sounds-manifest', assetUrl('sounds/sounds.json'));
  }

  /**
   * Dopo il preload, carica i file audio originali elencati nel manifest
   */
  loadSoundFiles() {
    this.soundsConfig = this.scene.cache.json.get('sounds-manifest');
    if (!this.soundsConfig) {
      console.warn('⚠️ sounds.json not found - only player sounds will be used');
      return;
    }
    for (const category of SOUND_CATEGORIES) {
      for (const file of manifestFiles(this.soundsConfig, category.id)) {
        const key = defaultSoundKey(category.id, file);
        if (this.scene.cache.audio.exists(key)) continue;
        this.scene.load.audio(key, assetUrl(`sounds/${category.folder}/${file}`));
      }
    }
  }

  /**
   * Prepara la libreria dei suoni (originali + quelli del giocatore).
   * I suoni del giocatore si leggono dal browser in modo asincrono:
   * finché non sono pronti si usano gli originali.
   */
  create() {
    this.soundsConfig = this.soundsConfig || this.scene.cache.json.get('sounds-manifest') || null;
    this.enabled = true;
    this.buildLibrary(mergeSoundLists(this.soundsConfig, [], []));
    return this.reloadLibrary();
  }

  /**
   * Rilegge i suoni del giocatore e ricostruisce la libreria
   * (dopo una modifica nel pannello "Esclamazioni")
   */
  async reloadLibrary() {
    if (!this.store) return;
    const loadId = ++this.loadId;
    try {
      const [customs, hidden] = await Promise.all([this.store.getCustomSounds(), this.store.getHiddenDefaults()]);
      await Promise.all(customs.map(c => this.decodeCustom(c)));
      // La scena può essere stata chiusa, o è partita una lettura più recente
      if (loadId !== this.loadId || !this.scene.sys || !this.scene.sys.isActive()) return;
      this.buildLibrary(mergeSoundLists(this.soundsConfig, hidden, customs));
    } catch (error) {
      console.warn('⚠️ Could not read player sounds:', error);
    }
  }

  /**
   * Decodifica un suono del giocatore e lo mette nella cache audio di Phaser
   */
  async decodeCustom(custom) {
    const key = customSoundKey(custom);
    const cache = this.scene.cache.audio;
    if (cache.exists(key)) return;
    const context = this.scene.sound && this.scene.sound.context;
    if (!context) return; // senza Web Audio si usano solo gli originali
    try {
      const buffer = await context.decodeAudioData(custom.data.slice(0));
      if (!cache.exists(key)) cache.add(key, buffer);
    } catch (error) {
      console.warn(`⚠️ Could not decode player sound "${custom.name}"`, error);
    }
  }

  /**
   * Crea gli oggetti suono per le liste date (vedi mergeSoundLists)
   */
  buildLibrary(lists) {
    this.destroy();
    this.library = {};
    for (const category of SOUND_CATEGORIES) {
      this.library[category.id] = (lists[category.id] || [])
        .map(entry => this.createSound(entry.key, LOOP_CATEGORIES.includes(category.id)))
        .filter(Boolean);
    }
    console.log('🔊 Audio:', SOUND_CATEGORIES.map(c => `${c.id} ${this.library[c.id].length}`).join(', '));
  }

  /**
   * Crea un oggetto sound se il file esiste
   */
  createSound(key, loop = false) {
    try {
      if (this.scene.cache.audio.exists(key)) {
        return this.scene.sound.add(key, { volume: this.masterVolume, loop });
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Seleziona randomicamente un suono da un array, evitando ripetizioni immediate
   */
  selectRandomSound(sounds, category) {
    if (!sounds || sounds.length === 0) return null;
    if (sounds.length === 1) return sounds[0];

    let availableSounds = sounds;
    if (this.lastPlayed[category] && sounds.length > 1) {
      availableSounds = sounds.filter(s => s !== this.lastPlayed[category]);
    }

    const selected = availableSounds[Math.floor(Math.random() * availableSounds.length)];
    this.lastPlayed[category] = selected;
    return selected;
  }

  /**
   * Ferma i suoni in corso e ne suona uno a caso della categoria
   */
  playFrom(sounds, category) {
    if (!this.enabled) return;
    // Una voce alla volta: zittisce le altre esclamazioni, non botti e tic tac
    for (const id of VOICE_CATEGORIES) {
      for (const sound of this.library[id] || []) if (sound.isPlaying) sound.stop();
    }
    const sound = this.selectRandomSound(sounds, category);
    if (sound) sound.play();
  }

  /**
   * Suona un effetto (preparazione, lancio) senza interrompere gli altri suoni
   */
  playEffect(categoryId) {
    if (!this.enabled) return;
    const sound = this.selectRandomSound(this.library[categoryId], categoryId);
    if (sound) sound.play();
  }

  /** EVENT: lo scarafaggio prepara la pallina (una di tre varianti a caso) */
  onPoopPrep() { this.playEffect('poop-prep'); }

  /** EVENT: lo scarafaggio lancia la pallina */
  onPoopThrow() { this.playEffect('poop-throw'); }

  /** EVENT: lo scarafaggio prepara una bomba (accende la miccia) */
  onBombPrep() { this.playEffect('bomb-prep'); }

  /** EVENT: lo scarafaggio salta (BOING!) */
  onJump() { this.playEffect('jump'); }

  /** EVENT: lo scarafaggio lancia una bomba */
  onBombThrow() { this.playEffect('bomb-throw'); }

  /** EVENT: parte il razzo del bazooka */
  onBazookaFire() { this.playEffect('bazooka-fire'); }

  /** EVENT: fucilata al palloncino */
  onRifleShot() { this.playEffect('rifle-fire'); }

  /** EVENT: il palloncino scoppia */
  onBalloonPop() { this.playEffect('balloon-pop'); }

  /**
   * EVENT: la bomba rimbalza. Più il colpo è debole, più il colpo è piano
   * e un po' più basso. Ogni colpo è un suono a sé, così i rimbalzi vicini
   * si sovrappongono invece di tagliarsi.
   * @param {number} strength - forza del rimbalzo, da 0 a 1
   */
  onBombBounce(strength = 1) {
    if (!this.enabled) return;
    const s = Math.max(0, Math.min(1, strength));
    this.playOverlapping('bomb-bounce', {
      volume: this.masterVolume * (0.15 + 0.85 * Math.sqrt(s)),
      detune: -Math.round((1 - s) * 300) // fino a 3 semitoni sotto
    });
  }

  /**
   * EVENT: esplosione. Bomba a mano, candelotto e razzo hanno il loro botto, a tutto volume
   * @param {string} weaponType
   */
  onExplosion(weaponType, bomblet = false) {
    if (!this.enabled) return;
    if (bomblet) {
      // Botti in serie: se ne esplodono tante nello stesso istante, al massimo 3 insieme
      const now = this.scene.time ? this.scene.time.now : 0;
      if (now !== this.bombletFrame) {
        this.bombletFrame = now;
        this.bombletCount = 0;
      }
      if (++this.bombletCount > 3) return;
      this.playOverlapping('boom-bomblet', { volume: this.masterVolume * 0.85 });
      return;
    }
    if (!BOOM_CATEGORY[weaponType]) return;
    this.playOverlapping(BOOM_CATEGORY[weaponType], { volume: this.masterVolume });
  }

  /** EVENT: la bomba a grappolo si apre in aria */
  onClusterOpen() {
    if (!this.enabled) return;
    this.playOverlapping('boom-cluster', { volume: this.masterVolume });
  }

  /**
   * EVENT: il tempo del turno passa (ogni mezzo secondo, "tic" e "tac" alternati).
   * Parte quasi impercettibile (-45 dB) e cresce in modo logaritmico: i decibel
   * salgono in modo regolare, così all'orecchio aumenta sempre allo stesso passo
   * fino al volume pieno allo scadere.
   * @param {boolean} tock - true per il "tac"
   * @param {number} urgency - da 0 (turno appena iniziato) a 1 (tempo scaduto)
   */
  onClockTick(tock, urgency = 0) {
    if (!this.enabled) return;
    const u = Math.max(0, Math.min(1, urgency));
    this.playOverlapping(tock ? 'clock-tac' : 'clock-tic', {
      volume: this.masterVolume * Math.pow(10, CLOCK_MIN_DB * (1 - u) / 20)
    });
  }

  /** EVENT: tempo scaduto, tocca a un altro scarafaggio (GONG) */
  onTimeUp() {
    if (!this.enabled) return;
    this.playOverlapping('gong', { volume: this.masterVolume });
  }

  /**
   * Suona un suono a caso della categoria come suono a sé (con volume o tono
   * propri), così suoni vicini si sovrappongono invece di tagliarsi
   */
  playOverlapping(categoryId, config) {
    const sound = this.selectRandomSound(this.library[categoryId], categoryId);
    if (!sound) return;
    try {
      this.scene.sound.play(sound.key, config);
    } catch (error) {
      sound.play();
    }
  }

  /**
   * Pioggia: il suono si ripete per tutta la partita, piano (non deve coprire le voci)
   * @param {boolean} raining
   * @param {number} intensity - da 0,5 (pioviggine) a 1 (acquazzone)
   */
  setRain(raining, intensity = 1) {
    if (raining && this.enabled) {
      this.rainVolume = 0.12 + 0.18 * Math.max(0, Math.min(1, intensity));
      if (this.rainSound && this.rainSound.isPlaying) return;
      this.rainSound = this.selectRandomSound(this.library.rain, 'rain');
      if (this.rainSound) {
        this.rainSound.setVolume(this.masterVolume * this.rainVolume);
        this.rainSound.play();
      }
    } else if (this.rainSound) {
      if (this.rainSound.isPlaying) this.rainSound.stop();
      this.rainSound = null;
    }
  }

  /**
   * Mare in tempesta (isole): le onde si sentono per tutta la partita
   * @param {boolean} stormySea
   */
  setSea(stormySea) {
    if (stormySea && this.enabled) {
      if (this.seaSound && this.seaSound.isPlaying) return;
      this.seaSound = this.selectRandomSound(this.library.sea, 'sea');
      if (this.seaSound) {
        this.seaSound.setVolume(this.masterVolume * SEA_VOLUME);
        this.seaSound.play();
      }
    } else if (this.seaSound) {
      if (this.seaSound.isPlaying) this.seaSound.stop();
      this.seaSound = null;
    }
  }

  /** EVENT: uno scarafaggio cade in mare (effetto, insieme alla voce della morte) */
  onSplash() { this.playEffect('splash'); }

  /**
   * EVENT: tuono dopo un lampo. Lontano = più piano e più cupo
   * @param {number} distance - da 0 (vicino) a 1 (lontano)
   */
  onThunder(distance = 0.5) {
    if (!this.enabled) return;
    const d = Math.max(0, Math.min(1, distance));
    this.playOverlapping('thunder', {
      volume: this.masterVolume * (0.85 - 0.55 * d),
      detune: -Math.round(d * 400)
    });
  }

  /**
   * Ufo: il suono si ripete finché l'ufo attraversa il cielo
   * @param {boolean} flying
   */
  setUfo(flying) {
    if (flying && this.enabled) {
      if (this.ufoSound && this.ufoSound.isPlaying) return;
      this.ufoSound = this.selectRandomSound(this.library.ufo, 'ufo');
      if (this.ufoSound) this.ufoSound.play();
    } else if (this.ufoSound) {
      if (this.ufoSound.isPlaying) this.ufoSound.stop();
      this.ufoSound = null;
    }
  }

  /**
   * Forza mentale: il suono si ripete finché le rocce salgono
   * @param {boolean} lifting
   */
  setMindLift(lifting) {
    if (lifting && this.enabled) {
      if (this.mindSound && this.mindSound.isPlaying) return;
      this.mindSound = this.selectRandomSound(this.library['mind-lift'], 'mind-lift');
      if (this.mindSound) this.mindSound.play();
    } else if (this.mindSound) {
      if (this.mindSound.isPlaying) this.mindSound.stop();
      this.mindSound = null;
    }
  }

  /**
   * Passi: il suono si ripete finché lo scarafaggio cammina
   * @param {boolean} walking
   */
  setWalking(walking) {
    if (walking && this.enabled) {
      if (this.walkSound && this.walkSound.isPlaying) return;
      this.walkSound = this.selectRandomSound(this.library.walk, 'walk');
      if (this.walkSound) this.walkSound.play();
    } else if (this.walkSound) {
      if (this.walkSound.isPlaying) this.walkSound.stop();
      this.walkSound = null;
    }
  }

  /**
   * EVENT: onDamage - Giocatore subisce danno ma sopravvive
   * @param {string} intensity - 'low', 'med', 'hig'
   */
  onDamage(intensity = 'med') {
    this.playFrom(this.library[`byte-${intensity}`], `byte-${intensity}`);
  }

  /** EVENT: onDeath - Giocatore muore */
  onDeath() {
    this.playFrom(this.library.kill, 'kill');
  }

  /** EVENT: una roccia di marmo colpisce uno scarafaggio (effetto, insieme alla voce) */
  onRockHit() { this.playEffect('rock-hit'); }

  /** EVENT: una formica morde: rumore di morso e un grido ("ahi", "ahie", "uhi") */
  onAntBite() {
    this.playEffect('ant-bite');
    this.playEffect('ant-ouch');
  }

  /**
   * EVENT: uno scarafaggio è stato spinto fuori dallo schermo.
   * Senza suoni di questa categoria usa quelli della morte.
   */
  onFlyOff() {
    const sounds = this.library.flyoff;
    if (sounds && sounds.length > 0) this.playFrom(sounds, 'flyoff');
    else this.onDeath();
  }

  /** EVENT: onTimeout - Giocatore non tira entro il tempo */
  onTimeout() {
    this.playFrom(this.library.frust, 'frust-timeout');
  }

  /** EVENT: onOffTarget - Il tiro manca completamente il bersaglio */
  onOffTarget() {
    this.playFrom(this.library.frust, 'frust-miss');
  }

  /**
   * Calcola l'intensità del danno basata sulla percentuale di HP persi
   * - < 25% HP → low
   * - 25-50% HP → med
   * - > 50% HP → hig
   */
  calculateIntensity(damage, maxHealth) {
    const percentage = (damage / maxHealth) * 100;
    if (percentage < 25) return 'low';
    if (percentage < 50) return 'med';
    return 'hig';
  }

  /**
   * Imposta il volume generale
   */
  setMasterVolume(volume) {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.allSounds().forEach(sound => sound.setVolume(this.masterVolume));
    if (this.rainSound) this.rainSound.setVolume(this.masterVolume * this.rainVolume);
    if (this.seaSound) this.seaSound.setVolume(this.masterVolume * SEA_VOLUME);
  }

  allSounds() {
    return Object.values(this.library).flat();
  }

  /**
   * Abilita/disabilita il sistema audio
   */
  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.scene.sound.stopAll();
  }

  /**
   * Ferma tutti i suoni
   */
  stopAll() {
    this.scene.sound.stopAll();
  }

  /**
   * Distrugge tutti i suoni creati (per cleanup su scene.restart())
   */
  destroy() {
    if (this.scene.sound) this.scene.sound.stopAll();
    this.allSounds().forEach(sound => { if (sound && sound.destroy) sound.destroy(); });
    this.library = {};
    this.walkSound = null;
    this.rainSound = null;
    this.seaSound = null;
    this.ufoSound = null;
    this.mindSound = null;
  }
}
