/**
 * Disegna il terreno distruttibile su una CanvasTexture.
 *
 * Prima il terreno era un oggetto Graphics con un fillRect 1x1 per ogni pixel:
 * Phaser ridisegnava a ogni fotogramma centinaia di migliaia di comandi, e ogni
 * esplosione ne aggiungeva altri senza mai toglierne. Qui invece il terreno è
 * una sola immagine: un'esplosione riscrive solo i pixel dell'area colpita e
 * il costo per fotogramma resta quello di disegnare una texture.
 */
export class TerrainRenderer {
  static OUTLINE_COLOR = [0x2a, 0x1a, 0x0a];

  /**
   * @param {Phaser.Scene} scene
   * @param {TerrainMask} terrain
   * @param {string} textureKey
   */
  constructor(scene, terrain, textureKey = 'terrain') {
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
   * Colori del terreno (stessa palette del vecchio renderer)
   */
  computeBaseColors() {
    for (let x = 0; x < this.width; x++) {
      const surfaceY = this.terrain.getGroundY(x);
      for (let y = surfaceY; y < this.height; y++) {
        const depth = y - surfaceY;
        const noise = ((x * 7 + y * 13) % 20) / 20;
        const noise2 = ((x * 11 + y * 3) % 15) / 15;
        const dither = ((x + y) % 2) * 0.1;

        let r, g, b;
        if (depth < 3) {
          // ERBA - superficie
          const grassShade = 15 + noise * 25 + dither * 20;
          r = 40 + grassShade * 0.3;
          g = 150 + grassShade;
          b = 30 + grassShade * 0.2;
        } else if (depth < 8) {
          // RADICI/TERRA SUPERFICIALE
          const soilShade = noise * 20 + dither * 15;
          r = 110 + soilShade;
          g = 85 + soilShade * 0.7 + (8 - depth) * 6;
          b = 45 + soilShade * 0.3;
        } else if (depth < 30) {
          // TERRA
          const earthShade = noise * 25 + noise2 * 15 + dither * 10;
          r = 130 + earthShade;
          g = 90 + earthShade * 0.5;
          b = 50 + earthShade * 0.2;
        } else {
          // TERRA PROFONDA/ROCCIA
          const rockShade = noise * 20 + dither * 10;
          r = 100 + rockShade;
          g = 75 + rockShade * 0.5;
          b = 45 + rockShade * 0.3;
        }

        const i = (y * this.width + x) * 3;
        this.baseColors[i] = r;
        this.baseColors[i + 1] = g;
        this.baseColors[i + 2] = b;
      }
    }
  }

  /**
   * Fili d'erba sopra la superficie (stessa forma del vecchio renderer)
   */
  computeGrass() {
    for (let x = 0; x < this.width; x += 2) {
      const groundY = this.terrain.getGroundY(x);
      if (groundY >= this.height || groundY <= 0) continue;

      const grassHeight = 4 + ((x * 7) % 5);
      const grassShade = (x * 3) % 40;
      const r = 25 + grassShade * 0.5;
      const g = 130 + grassShade;
      const b = 15 + grassShade * 0.3;

      for (let i = 0; i < grassHeight; i++) {
        const px = x + Math.floor(Math.sin(x * 0.15 + i * 0.5) * 1.5);
        const py = groundY - i - 1;
        if (px < 0 || px >= this.width || py < 0) continue;
        if (this.terrain.isSolid(px, py)) continue;
        const d = (py * this.width + px) * 4;
        this.decoration[d] = r;
        this.decoration[d + 1] = g;
        this.decoration[d + 2] = b;
        this.decoration[d + 3] = 230; // ~0.9 di opacità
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
          data[o] = this.baseColors[c];
          data[o + 1] = this.baseColors[c + 1];
          data[o + 2] = this.baseColors[c + 2];
          data[o + 3] = 255;
        } else if (this.touchesSolid(x, y)) {
          // Bordo scuro di un pixel attorno al terreno (stile Worms)
          data[o] = or;
          data[o + 1] = og;
          data[o + 2] = ob;
          data[o + 3] = 255;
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
