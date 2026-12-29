#!/usr/bin/env node

/**
 * Genera automaticamente sounds.json basandosi sui file presenti nelle cartelle
 * Viene eseguito automaticamente prima di avviare il dev server
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SOUNDS_DIR = path.join(__dirname, '../client/public/sounds');
const OUTPUT_FILE = path.join(SOUNDS_DIR, 'sounds.json');

// Formati audio supportati
const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.ogg'];

/**
 * Legge tutti i file audio da una cartella
 */
function getAudioFiles(dir) {
  try {
    if (!fs.existsSync(dir)) {
      return [];
    }

    return fs.readdirSync(dir)
      .filter(file => {
        const ext = path.extname(file).toLowerCase();
        return AUDIO_EXTENSIONS.includes(ext);
      })
      .sort(); // Ordina alfabeticamente per consistenza
  } catch (error) {
    console.warn(`⚠️ Could not read directory: ${dir}`);
    return [];
  }
}

/**
 * Genera il manifest sounds.json
 */
function generateManifest() {
  console.log('🔊 Generating sounds.json manifest...');

  const manifest = {
    byte: {
      low: getAudioFiles(path.join(SOUNDS_DIR, 'byte/low')),
      med: getAudioFiles(path.join(SOUNDS_DIR, 'byte/med')),
      hig: getAudioFiles(path.join(SOUNDS_DIR, 'byte/hig'))
    },
    kill: getAudioFiles(path.join(SOUNDS_DIR, 'kill')),
    frust: getAudioFiles(path.join(SOUNDS_DIR, 'frust')),
    // Scarafaggio spinto fuori dallo schermo
    flyoff: getAudioFiles(path.join(SOUNDS_DIR, 'flyoff')),
    // Roccia che colpisce uno scarafaggio
    rock: {
      hit: getAudioFiles(path.join(SOUNDS_DIR, 'rock/hit'))
    },
    // Formiche (livelli avanzati): grido del morso e rumore del morso
    ant: {
      ouch: getAudioFiles(path.join(SOUNDS_DIR, 'ant/ouch')),
      bite: getAudioFiles(path.join(SOUNDS_DIR, 'ant/bite'))
    },
    // Ufo (dal livello 10): ronzio che si ripete mentre attraversa il cielo
    ufo: getAudioFiles(path.join(SOUNDS_DIR, 'ufo')),
    // Effetti: preparazione e lancio di pallina e bombe, passi
    poop: {
      prep: getAudioFiles(path.join(SOUNDS_DIR, 'poop/prep')),
      throw: getAudioFiles(path.join(SOUNDS_DIR, 'poop/throw'))
    },
    bomb: {
      prep: getAudioFiles(path.join(SOUNDS_DIR, 'bomb/prep')),
      throw: getAudioFiles(path.join(SOUNDS_DIR, 'bomb/throw')),
      bounce: getAudioFiles(path.join(SOUNDS_DIR, 'bomb/bounce'))
    },
    // Sparo del bazooka (suoni dati da Aldus)
    bazooka: {
      fire: getAudioFiles(path.join(SOUNDS_DIR, 'bazooka/fire'))
    },
    // Palloncino con dinamite: fucilata e scoppio
    rifle: {
      fire: getAudioFiles(path.join(SOUNDS_DIR, 'rifle/fire'))
    },
    balloon: {
      pop: getAudioFiles(path.join(SOUNDS_DIR, 'balloon/pop'))
    },
    // Forza mentale: ronzio che si ripete mentre le rocce salgono
    mind: {
      lift: getAudioFiles(path.join(SOUNDS_DIR, 'mind/lift'))
    },
    boom: {
      bomb: getAudioFiles(path.join(SOUNDS_DIR, 'boom/bomb')),
      dynamite: getAudioFiles(path.join(SOUNDS_DIR, 'boom/dynamite')),
      // Esplosione del razzo del bazooka (suono dato da Aldus)
      rocket: getAudioFiles(path.join(SOUNDS_DIR, 'boom/rocket')),
      cluster: getAudioFiles(path.join(SOUNDS_DIR, 'boom/cluster')),
      bomblet: getAudioFiles(path.join(SOUNDS_DIR, 'boom/bomblet'))
    },
    jump: getAudioFiles(path.join(SOUNDS_DIR, 'jump')),
    walk: getAudioFiles(path.join(SOUNDS_DIR, 'walk')),
    clock: {
      tic: getAudioFiles(path.join(SOUNDS_DIR, 'clock/tic')),
      tac: getAudioFiles(path.join(SOUNDS_DIR, 'clock/tac')),
      gong: getAudioFiles(path.join(SOUNDS_DIR, 'clock/gong'))
    },
    // Meteo: pioggia (in loop) e tuoni, solo nelle partite piovose
    weather: {
      rain: getAudioFiles(path.join(SOUNDS_DIR, 'weather/rain')),
      thunder: getAudioFiles(path.join(SOUNDS_DIR, 'weather/thunder')),
      // Isole: mare in tempesta (in loop) e tuffo di chi cade in mare
      sea: getAudioFiles(path.join(SOUNDS_DIR, 'weather/sea')),
      splash: getAudioFiles(path.join(SOUNDS_DIR, 'weather/splash'))
    }
  };

  // Conta i file totali
  const totalFiles =
    manifest.byte.low.length +
    manifest.byte.med.length +
    manifest.byte.hig.length +
    manifest.kill.length +
    manifest.frust.length +
    manifest.ant.ouch.length + manifest.ant.bite.length +
    manifest.poop.prep.length + manifest.poop.throw.length +
    manifest.bomb.prep.length + manifest.bomb.throw.length + manifest.bomb.bounce.length +
    manifest.boom.bomb.length + manifest.boom.dynamite.length +
    manifest.boom.cluster.length + manifest.boom.bomblet.length +
    manifest.jump.length + manifest.walk.length + manifest.clock.tic.length + manifest.clock.tac.length + manifest.clock.gong.length +
    manifest.weather.rain.length + manifest.weather.thunder.length +
    manifest.weather.sea.length + manifest.weather.splash.length;

  if (totalFiles === 0) {
    console.log('⚠️ No audio files found in /sounds/ directories');
    console.log('   Place your audio files in:');
    console.log('   - client/public/sounds/byte/low/');
    console.log('   - client/public/sounds/byte/med/');
    console.log('   - client/public/sounds/byte/hig/');
    console.log('   - client/public/sounds/kill/');
    console.log('   - client/public/sounds/frust/');
    console.log('');
    console.log('   Creating empty sounds.json manifest...');
  }

  // Scrivi il file JSON
  fs.writeFileSync(
    OUTPUT_FILE,
    JSON.stringify(manifest, null, 2) + '\n',
    'utf-8'
  );

  console.log('✅ sounds.json generated:');
  console.log(`   - Byte/Low: ${manifest.byte.low.length} files`);
  console.log(`   - Byte/Med: ${manifest.byte.med.length} files`);
  console.log(`   - Byte/Hig: ${manifest.byte.hig.length} files`);
  console.log(`   - Kill: ${manifest.kill.length} files`);
  console.log(`   - Frust: ${manifest.frust.length} files`);
  console.log(`   - Poop prep/throw: ${manifest.poop.prep.length}/${manifest.poop.throw.length} files`);
  console.log(`   - Bomb prep/throw/bounce: ${manifest.bomb.prep.length}/${manifest.bomb.throw.length}/${manifest.bomb.bounce.length} files`);
  console.log(`   - Boom bomb/dynamite/cluster/bomblet: ${manifest.boom.bomb.length}/${manifest.boom.dynamite.length}/${manifest.boom.cluster.length}/${manifest.boom.bomblet.length} files`);
  console.log(`   - Jump: ${manifest.jump.length} files`);
  console.log(`   - Walk: ${manifest.walk.length} files`);
  console.log(`   - Clock tic/tac/gong: ${manifest.clock.tic.length}/${manifest.clock.tac.length}/${manifest.clock.gong.length} files`);
  console.log(`   - Weather rain/thunder: ${manifest.weather.rain.length}/${manifest.weather.thunder.length} files`);
  console.log(`   - Sea waves/splash: ${manifest.weather.sea.length}/${manifest.weather.splash.length} files`);
  console.log(`   Total: ${totalFiles} audio files`);
  console.log('');

  // Mostra i file trovati se ce ne sono
  if (manifest.byte.low.length > 0) {
    console.log('   Found in byte/low:', manifest.byte.low.join(', '));
  }
  if (manifest.byte.med.length > 0) {
    console.log('   Found in byte/med:', manifest.byte.med.join(', '));
  }
  if (manifest.byte.hig.length > 0) {
    console.log('   Found in byte/hig:', manifest.byte.hig.join(', '));
  }
  if (manifest.kill.length > 0) {
    console.log('   Found in kill:', manifest.kill.join(', '));
  }
  if (manifest.frust.length > 0) {
    console.log('   Found in frust:', manifest.frust.join(', '));
  }

  return manifest;
}

// Esegui
try {
  generateManifest();
} catch (error) {
  console.error('❌ Error generating sounds.json:', error);
  process.exit(1);
}
