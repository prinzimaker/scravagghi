import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene.js';
import { HowToPlayScene } from './scenes/HowToPlayScene.js';
import { isTouchDevice } from './input/TouchControls.js';

// Telefono o tablet: comandi col dito e gioco a tutto schermo (vedi index.html)
const touch = isTouchDevice();
if (touch) document.documentElement.classList.add('touch');

/**
 * Configurazione principale di Phaser
 */
const config = {
  type: Phaser.AUTO,
  width: 1200,
  height: 600,
  parent: 'game-container',
  backgroundColor: '#1a1a2e',
  // GameScene parte per prima (carica i suoni), poi mostra HowToPlayScene come schermata iniziale
  scene: [GameScene, HowToPlayScene],
  pixelArt: false,
  antialias: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    // A schermo intero va tutta la pagina: così restano visibili anche i
    // pannelli HTML (Esclamazioni, Gioca online)
    fullscreenTarget: touch ? document.documentElement : undefined
  },
  // Due dita insieme: una cammina, l'altra tocca per saltare
  input: { activePointers: touch ? 3 : 1 },
  physics: {
    default: 'arcade',
    arcade: {
      debug: false
    }
  }
};

// Il riquadro di debug (FPS, angolo...) serve solo durante lo sviluppo
if (!import.meta.env.DEV) {
  document.getElementById('debug-info')?.remove();
}

// Crea il gioco
const game = new Phaser.Game(config);

console.log('🎮 Scravagghi Client v0.1');
console.log('📦 Phaser:', Phaser.VERSION);

// Export per debug
window.game = game;
