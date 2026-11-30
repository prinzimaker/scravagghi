import { defineConfig } from 'vite';

export default defineConfig({
  // Percorsi relativi: la build funziona in qualsiasi cartella del sito
  // (radice di un dominio, sottocartella di GitHub Pages, itch.io...)
  base: './',
  server: {
    port: 3000,
    open: true
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // Phaser da solo pesa più di 1 MB: l'avviso di Vite qui non serve
    chunkSizeWarningLimit: 2000
  }
});
