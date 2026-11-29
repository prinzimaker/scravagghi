/**
 * Disegna il terreno distruttibile su una CanvasTexture.
 *
 * Prima il terreno era un oggetto Graphics con un fillRect 1x1 per ogni pixel:
 * Phaser ridisegnava a ogni fotogramma centinaia di migliaia di comandi, e ogni
 * esplosione ne aggiungeva altri senza mai toglierne. Qui invece il terreno è
 * una sola immagine: un'esplosione riscrive solo i pixel dell'area colpita e
 * il costo per fotogramma resta quello di disegnare una texture.
 */
import { Noise } from '../utils/Noise.js';

export class TerrainRenderer {
  static OUTLINE_COLOR = [0x2a, 0x1a, 0x0a];

  /**
   * @param {Phaser.Scene} scene
   * @param {TerrainMask} terrain
   * @param {number} seed - per il rumore dei colori (stesso seed, stessa mappa)
   * @param {string} textureKey
   */
  constructor(scene, terrain, seed = 1, textureKey = 'terrain') {
    this.noise = new Noise(seed + 101);
    this.scene = scene;
    this.terrain = terrain;
    this.width = terrain.width;
    this.height = terrain.height;
    this.textureKey = textureKey;

    // Colore "naturale" di ogni pixel di terra, calcolato una volta sola
    // rispetto alla superficie originale (così l'interno di un cratere mostra
    // terra e non erba).
    this.baseColors = new Uint8ClampedArray(this.width * this.height * 3);
    // Decorazioni sopra la superficie (fili d'erba): RGBA, alpha 0 = niente
    this.decoration = new Uint8ClampedArray(this.width * this.height * 4);

    // Se la scena viene riavviata la texture esiste già
    if (scene.textures.exists(textureKey)) {
      scene.textures.remove(textureKey);
    }
    this.texture = scene.textures.createCanvas(textureKey, this.width, this.height);
    this.context = this.texture.getContext();
    this.imageData = this.context.createImageData(this.width, this.height);

    this.computeBaseColors();
    this.computeGrass();
    this.redrawRegion(0, 0, this.width, this.height);

    this.image = scene.add.image(0, 0, textureKey);
    this.image.setOrigin(0, 0);
    this.image.setDepth(0); // Sopra lo sfondo, sotto i giocatori
  }

  /**
   * Colori del terreno: erba, terriccio con radici, strati di terra ondulati,
   * sassi e roccia in profondità. Tutto da rumore deterministico.
   */
  computeBaseColors() {
    const n = this.noise;
    for (let x = 0; x < this.width; x++) {
      const surfaceY = this.terrain.getGroundY(x);
      // Spessore dell'erba variabile lungo la superficie
      const grassDepth = 3 + Math.floor(n.value1(x / 9) * 3);

      for (let y = surfaceY; y < this.height; y++) {
        const depth = y - surfaceY;
        const grain = n.hash(x, y);              // grana fine
        const blotch = n.fbm2(x / 24, y / 24, 3); // macchie larghe
        let r, g, b;

        if (depth < grassDepth) {
          // ERBA: verde con riflessi più chiari in alto
          const light = 1 - depth / grassDepth;
          r = 52 + light * 30 + grain * 18;
          g = 128 + light * 45 + grain * 22 + blotch * 15;
          b = 32 + light * 10 + grain * 10;
        } else if (depth < grassDepth + 9) {
          // TERRICCIO scuro e umido, con radici
          r = 88 + grain * 18 + blotch * 14;
          g = 60 + grain * 12 + blotch * 10;
          b = 38 + grain * 8;
        } else {
          // TERRA a strati ondulati, sempre più scura in profondità
          const wave = n.fbm2(x / 90, y / 40, 2) * 22;
          const strata = Math.sin((y + wave) / 7.5) * 0.5 + 0.5;
          const dark = Math.max(0.62, 1 - depth / 420);
          r = (118 + strata * 22 + blotch * 26 + grain * 14) * dark;
          g = (80 + strata * 14 + blotch * 18 + grain * 10) * dark;
          b = (50 + strata * 8 + blotch * 10 + grain * 8) * dark;

          // SASSI: macchie di rumore sopra soglia
          const stone = n.fbm2(x / 11 + 300, y / 9 + 300, 3);
          if (stone > 0.7 && depth > 14) {
            const shade = (stone - 0.7) / 0.3; // 0 bordo, 1 centro
            const top = n.fbm2(x / 11 + 300, (y - 2) / 9 + 300, 3) < stone ? 14 : 0; // luce dall'alto
            const grey = (96 + shade * 40 + grain * 12 + top) * dark;
            r = grey * 1.02;
            g = grey;
            b = grey * 0.95;
          } else if (grain > 0.993) {
            // Sassolini chiari
            r = 170 * dark; g = 155 * dark; b = 130 * dark;
          }
        }

        const i = (y * this.width + x) * 3;
        this.baseColors[i] = r;
        this.baseColors[i + 1] = g;
        this.baseColors[i + 2] = b;
      }
    }
    this.drawRoots();
  }

  /**
   * Radici sottili che scendono dalla superficie nel terriccio
   */
  drawRoots() {
    const n = this.noise;
    for (let x = 6; x < this.width - 6; x += 7) {
      if (n.hash(x, 7) < 0.45) continue;
      let rx = x + n.hash(x, 8) * 4;
      let ry = this.terrain.getGroundY(x) + 3;
      const length = 8 + Math.floor(n.hash(x, 9) * 18);
      for (let k = 0; k < length; k++) {
        rx += (n.value1(x * 3.1 + k / 5) - 0.5) * 1.4;
        ry += 1;
        const px = Math.floor(rx);
        if (px < 0 || px >= this.width || ry >= this.height) break;
        if (!this.terrain.isSolid(px, ry)) break;
        const i = (ry * this.width + px) * 3;
        this.baseColors[i] = 140;
        this.baseColors[i + 1] = 110;
        this.baseColors[i + 2] = 72;
      }
    }
  }

  /**
   * Fili d'erba sopra la superficie, con qualche fiorellino
   */
  computeGrass() {
    const n = this.noise;
    const flowerColors = [[250, 240, 120], [255, 255, 255], [235, 90, 90], [200, 150, 240]];

    for (let x = 0; x < this.width; x++) {
      const groundY = this.terrain.getGroundY(x);
      if (groundY >= this.height || groundY <= 0) continue;
      if (n.hash(x, 1) < 0.35) continue; // non tutti i pixel hanno un filo

      // Ciuffi: l'altezza segue un rumore lento, più qualche filo lungo
      const tuft = n.value1(x / 14);
      const grassHeight = Math.floor(2 + tuft * 7 + (n.hash(x, 2) > 0.9 ? 5 : 0));
      const lean = (n.value1(x / 30 + 50) - 0.5) * 0.25; // piega col "vento"
      const shade = n.hash(x, 3);
      const r = 40 + shade * 30;
      const g = 120 + shade * 60;
      const b = 25 + shade * 20;

      let topX = x;
      let topY = groundY - 1;
      for (let i = 0; i < grassHeight; i++) {
        const px = Math.round(x + lean * i * i * 0.5);
        const py = groundY - i - 1;
        if (px < 0 || px >= this.width || py < 0) break;
        if (this.terrain.isSolid(px, py)) break;
        const d = (py * this.width + px) * 4;
        const tip = i / grassHeight; // la punta è più chiara
        this.decoration[d] = r + tip * 25;
        this.decoration[d + 1] = g + tip * 30;
        this.decoration[d + 2] = b + tip * 10;
        this.decoration[d + 3] = 255;
        topX = px;
        topY = py;
      }

      // Fiorellini rari sulle punte più alte
      if (grassHeight >= 7 && n.hash(x, 4) > 0.93) {
        const c = flowerColors[Math.floor(n.hash(x, 5) * flowerColors.length)];
        for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 0]]) {
          const px = topX + dx;
          const py = topY + dy - 1;
          if (px < 0 || px >= this.width || py < 0) continue;
          const d = (py * this.width + px) * 4;
          const center = dx === 0 && dy === 0;
          this.decoration[d] = center ? 240 : c[0];
          this.decoration[d + 1] = center ? 200 : c[1];
          this.decoration[d + 2] = center ? 60 : c[2];
          this.decoration[d + 3] = 255;
        }
      }
    }
  }

  /**
   * Ricalcola i pixel di un rettangolo e li copia sulla texture
   */
  redrawRegion(x0, y0, x1, y1) {
    const minX = Math.max(0, Math.floor(x0));
    const minY = Math.max(0, Math.floor(y0));
    const maxX = Math.min(this.width, Math.ceil(x1));
    const maxY = Math.min(this.height, Math.ceil(y1));
    if (minX >= maxX || minY >= maxY) return;

    const data = this.imageData.data;
    const [or, og, ob] = TerrainRenderer.OUTLINE_COLOR;

    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const p = y * this.width + x;
        const o = p * 4;

        if (this.terrain.isSolid(x, y)) {
          const c = p * 3;
          // Luce dall'alto: bordo superiore più chiaro, pareti e soffitti
          // dei crateri più scuri (dà profondità ai buchi)
          let light = 1;
          if (!this.terrain.isSolid(x, y - 1)) light = 1.12;
          else if (!this.terrain.isSolid(x, y + 1) || !this.terrain.isSolid(x, y + 2)) light = 0.7;
          else if (!this.terrain.isSolid(x - 1, y) || !this.terrain.isSolid(x + 1, y)) light = 0.85;
          data[o] = this.baseColors[c] * light;
          data[o + 1] = this.baseColors[c + 1] * light;
          data[o + 2] = this.baseColors[c + 2] * light;
          data[o + 3] = 255;
        } else if (this.decoration[o + 3] === 0 && this.touchesSolid(x, y)) {
          // Bordo scuro semitrasparente attorno al terreno (l'erba ci passa sopra)
          data[o] = or;
          data[o + 1] = og;
          data[o + 2] = ob;
          data[o + 3] = 170;
        } else {
          data[o] = this.decoration[o];
          data[o + 1] = this.decoration[o + 1];
          data[o + 2] = this.decoration[o + 2];
          data[o + 3] = this.decoration[o + 3];
        }
      }
    }

    this.context.putImageData(this.imageData, 0, 0, minX, minY, maxX - minX, maxY - minY);
    this.texture.refresh();
  }

  /**
   * True se un pixel vuoto confina (anche in diagonale) con la terra
   */
  touchesSolid(x, y) {
    const t = this.terrain;
    return t.isSolid(x - 1, y) || t.isSolid(x + 1, y) ||
           t.isSolid(x, y - 1) || t.isSolid(x, y + 1) ||
           t.isSolid(x - 1, y - 1) || t.isSolid(x + 1, y - 1) ||
           t.isSolid(x - 1, y + 1) || t.isSolid(x + 1, y + 1);
  }

  /**
   * Aggiorna la grafica dopo un cratere.
   * L'erba sospesa sopra il terreno rimosso sparisce.
   */
  onExcavate(centerX, centerY, radius) {
    const r = Math.ceil(radius) + 2;
    const minX = Math.max(0, Math.floor(centerX - r));
    const maxX = Math.min(this.width, Math.ceil(centerX + r));
    // L'erba arriva fino a ~9 px sopra la superficie: allarga l'area verso l'alto
    const minY = Math.max(0, Math.floor(centerY - r - 10));
    const maxY = Math.min(this.height, Math.ceil(centerY + r));

    for (let x = minX; x < maxX; x++) {
      for (let y = minY; y < maxY; y++) {
        const d = (y * this.width + x) * 4;
        if (this.decoration[d + 3] === 0) continue;
        // Toglie il filo d'erba se sotto di lui (entro 10 px) non c'è più terra
        let supported = false;
        for (let k = 1; k <= 10 && y + k < this.height; k++) {
          if (this.terrain.isSolid(x, y + k)) { supported = true; break; }
        }
        if (!supported) this.decoration[d + 3] = 0;
      }
    }

    this.redrawRegion(minX, minY, maxX, maxY);
  }

  destroy() {
    if (this.image) this.image.destroy();
    if (this.scene.textures.exists(this.textureKey)) {
      this.scene.textures.remove(this.textureKey);
    }
  }
}
