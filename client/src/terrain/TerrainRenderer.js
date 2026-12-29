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
import { TerrainMask } from './TerrainMask.js';

export class TerrainRenderer {
  static OUTLINE_COLOR = [0x2a, 0x1a, 0x0a];
  static fallCounter = 0;

  /**
   * @param {Phaser.Scene} scene
   * @param {TerrainMask} terrain
   * @param {number} seed - per il rumore dei colori (stesso seed, stessa mappa)
   * @param {string} textureKey
   * @param {object} [weather] - risultato di weatherForSeed: con la neve la
   *   superficie è coperta da uno strato bianco al posto dell'erba
   * @param {object} [snowCover] - SnowCover della simulazione: lo spessore della
   *   neve disegnata è lo stesso che usa la fisica (la bomba scivola solo lì)
   * @param {number|null} [seaLevel] - sulle isole: livello del mare; vicino
   *   all'acqua la superficie è una spiaggia di sabbia (niente erba)
   */
  constructor(scene, terrain, seed = 1, textureKey = 'terrain', weather = null, snowCover = null, seaLevel = null) {
    this.noise = new Noise(seed + 101);
    this.seaLevel = seaLevel;
    this.snowy = !!(weather && weather.snowy);
    this.snowCover = snowCover;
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
    this.computeMarbleColors();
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
      // Spessore della neve (solo quando nevica): da 6 a 12 pixel, a cumuli
      const snowDepth = this.snowCover ? this.snowCover.depth[x] : 6 + Math.floor(n.value1(x / 23 + 70) * 7);

      // Spiaggia (solo sulle isole): la superficie vicina al mare è sabbia
      const sandDepth = this.isBeach(x, surfaceY) ? 8 + Math.floor(n.value1(x / 17 + 40) * 6) : 0;

      for (let y = surfaceY; y < this.height; y++) {
        const depth = y - surfaceY;
        const grain = n.hash(x, y);              // grana fine
        const blotch = n.fbm2(x / 24, y / 24, 3); // macchie larghe
        let r, g, b;

        if (depth < sandDepth) {
          // SABBIA: chiara e asciutta in alto, più scura e bagnata vicino all'acqua
          const wet = Math.max(0, Math.min(1, (y - (this.seaLevel - 22)) / 22));
          const light = 1 - depth / sandDepth;
          r = (206 + light * 22 + grain * 18) * (1 - wet * 0.3);
          g = (184 + light * 20 + grain * 16) * (1 - wet * 0.3);
          b = (128 + light * 14 + grain * 12) * (1 - wet * 0.22);
        } else if (this.snowy && depth < snowDepth) {
          // NEVE: bianca, più azzurrina e in ombra verso il basso, qualche
          // granello che luccica
          const shadow = depth / snowDepth;
          const sparkle = grain > 0.97 ? 14 : 0;
          r = 236 - shadow * 34 + grain * 10 + sparkle;
          g = 241 - shadow * 28 + grain * 8 + sparkle;
          b = 250 - shadow * 12 + grain * 4 + sparkle;
        } else if (this.snowy && depth < snowDepth + 3) {
          // Erba schiacciata e gelata sotto la neve
          r = 70 + grain * 16;
          g = 96 + grain * 18 + blotch * 10;
          b = 70 + grain * 10;
        } else if (!this.snowy && depth < grassDepth) {
          // ERBA: verde con riflessi più chiari in alto
          const light = 1 - depth / grassDepth;
          r = 52 + light * 30 + grain * 18;
          g = 128 + light * 45 + grain * 22 + blotch * 15;
          b = 32 + light * 10 + grain * 10;
        } else if (depth < (this.snowy ? snowDepth + 12 : grassDepth + 9)) {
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
   * Rocce di marmo: bianco caldo con venature grigie e un bordo più scuro.
   * I colori stanno in baseColors, quindi si spostano con la roccia quando
   * cade o rotola.
   */
  computeMarbleColors() {
    const n = this.noise;
    const w = this.width;
    const data = this.terrain.data;
    const MARBLE = TerrainMask.MARBLE;
    for (let p = 0; p < data.length; p++) {
      if (data[p] !== MARBLE) continue;
      const x = p % w;
      const y = (p - x) / w;
      const grain = n.hash(x, y);
      const cloud = n.fbm2(x / 7 + 500, y / 7 + 500, 3);
      // Venature: linee storte che attraversano la roccia
      const vein = Math.abs(Math.sin((x * 0.8 + y * 0.5) / 2.2 + cloud * 7));
      let r = 176 + cloud * 52 + grain * 12;
      let g = 178 + cloud * 50 + grain * 12;
      let b = 184 + cloud * 48 + grain * 12;
      if (vein < 0.12) { r = 92; g = 98; b = 112; }
      else if (vein < 0.28) { r -= 40; g -= 38; b -= 30; }
      // Luce dall'alto: la parte alta della roccia più chiara
      if (data[p - w] !== MARBLE) { r += 30; g += 30; b += 28; }
      // Bordo della roccia più scuro (si vede dove tocca la terra)
      const edge = data[p - 1] !== MARBLE || data[p + 1] !== MARBLE ||
                   data[p - w] !== MARBLE || data[p + w] !== MARBLE;
      const k = edge ? 0.72 : 1;
      const i = p * 3;
      this.baseColors[i] = r * k;
      this.baseColors[i + 1] = g * k;
      this.baseColors[i + 2] = b * k;
    }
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
  /**
   * La colonna x, con la superficie in surfaceY, è spiaggia? Solo sulle isole,
   * quando la superficie è poco sopra il mare (il bordo è frastagliato)
   */
  isBeach(x, surfaceY) {
    if (this.seaLevel === null || this.seaLevel === undefined) return false;
    return surfaceY >= this.seaLevel - 34 - this.noise.value1(x / 13 + 90) * 14;
  }

  computeGrass() {
    // Con la neve l'erba è sepolta: niente fili e niente fiori
    if (this.snowy) return;
    const n = this.noise;
    const flowerColors = [[250, 240, 120], [255, 255, 255], [235, 90, 90], [200, 150, 240]];

    for (let x = 0; x < this.width; x++) {
      const groundY = this.terrain.getGroundY(x);
      if (groundY >= this.height || groundY <= 0) continue;
      if (this.isBeach(x, groundY)) continue; // sulla sabbia niente erba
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
  redrawRegion(x0, y0, x1, y1, refresh = true) {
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

        if (this.isShown(x, y)) {
          const c = p * 3;
          // Luce dall'alto: bordo superiore più chiaro, pareti e soffitti
          // dei crateri più scuri (dà profondità ai buchi)
          let light = 1;
          if (!this.isShown(x, y - 1)) light = 1.12;
          else if (!this.isShown(x, y + 1) || !this.isShown(x, y + 2)) light = 0.7;
          else if (!this.isShown(x - 1, y) || !this.isShown(x + 1, y)) light = 0.85;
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
    if (refresh) this.texture.refresh();
  }

  /**
   * True se un pixel vuoto confina (anche in diagonale) con la terra
   */
  touchesSolid(x, y) {
    return this.isShown(x - 1, y) || this.isShown(x + 1, y) ||
           this.isShown(x, y - 1) || this.isShown(x, y + 1) ||
           this.isShown(x - 1, y - 1) || this.isShown(x + 1, y - 1) ||
           this.isShown(x - 1, y + 1) || this.isShown(x + 1, y + 1);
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

    this.removeUnsupportedGrass(minX, minY, maxX, maxY);
    this.redrawRegion(minX, minY, maxX, maxY);
  }

  /**
   * Terra da disegnare: solida nella maschera e non "nascosta" perché un pezzo
   * che cade non è ancora arrivato lì (vedi onTerrainFell)
   */
  isShown(x, y) {
    if (!this.terrain.isSolid(x, y)) return false;
    return !this.hidden || this.hidden[Math.floor(y) * this.width + Math.floor(x)] === 0;
  }

  /**
   * Toglie i fili d'erba che non hanno più terra sotto (entro 10 px)
   */
  removeUnsupportedGrass(minX, minY, maxX, maxY) {
    for (let x = Math.max(0, minX); x < Math.min(this.width, maxX); x++) {
      for (let y = Math.max(0, minY); y < Math.min(this.height, maxY); y++) {
        const d = (y * this.width + x) * 4;
        if (this.decoration[d + 3] === 0) continue;
        let supported = false;
        for (let k = 1; k <= 10 && y + k < this.height; k++) {
          if (this.terrain.isSolid(x, y + k)) { supported = true; break; }
        }
        if (!supported) this.decoration[d + 3] = 0;
      }
    }
  }

  /**
   * Pezzi di terra rimasti sospesi che cadono (evento 'terrainFell').
   * La maschera è già aggiornata (la simulazione li ha già fatti atterrare):
   * qui si spostano i colori, si nasconde la terra all'arrivo e si fa
   * scendere un'immagine del pezzo; all'atterraggio la si sostituisce con
   * la terra vera.
   */
  onTerrainFell({ falls = [], dust = [] }) {
    const w = this.width;
    for (const d of dust) {
      this.removeUnsupportedGrass(d.minX, d.minY - 10, d.maxX, d.maxY);
      this.redrawRegion(d.minX - 1, d.minY - 10, d.maxX + 1, d.maxY + 1);
    }
    if (!falls.length) return;
    if (!this.hidden) this.hidden = new Uint8Array(w * this.height);

    for (const fall of falls) {
      const shift = fall.dy * w;

      // Sposta i colori con il pezzo (copia prima, poi scrive)
      const colors = new Uint8ClampedArray(fall.pixels.length * 3);
      fall.pixels.forEach((p, i) => colors.set(this.baseColors.subarray(p * 3, p * 3 + 3), i * 3));
      fall.pixels.forEach((p, i) => this.baseColors.set(colors.subarray(i * 3, i * 3 + 3), (p + shift) * 3));
      for (const p of fall.pixels) this.hidden[p + shift]++;

      // Immagine del pezzo nella posizione di partenza
      const bw = fall.maxX - fall.minX;
      const bh = fall.maxY - fall.minY;
      const key = `${this.textureKey}-fall-${TerrainRenderer.fallCounter++}`;
      const tex = this.scene.textures.createCanvas(key, bw, bh);
      const ctx = tex.getContext();
      const img = ctx.createImageData(bw, bh);
      fall.pixels.forEach((p, i) => {
        const x = p % w - fall.minX;
        const y = Math.floor(p / w) - fall.minY;
        const o = (y * bw + x) * 4;
        img.data[o] = colors[i * 3];
        img.data[o + 1] = colors[i * 3 + 1];
        img.data[o + 2] = colors[i * 3 + 2];
        img.data[o + 3] = 255;
      });
      ctx.putImageData(img, 0, 0);
      tex.refresh();
      const sprite = this.scene.add.image(fall.minX, fall.minY, key).setOrigin(0, 0).setDepth(this.image.depth);

      // Caduta con l'accelerazione di gravità (~900 px/s²)
      const duration = Math.max(120, Math.sqrt(2 * fall.dy / 900) * 1000);
      this.scene.tweens.add({
        targets: sprite,
        y: fall.minY + fall.dy,
        duration,
        ease: 'Quad.easeIn',
        onComplete: () => {
          sprite.destroy();
          if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
          if (!this.hidden) return;
          for (const p of fall.pixels) if (this.hidden[p + shift] > 0) this.hidden[p + shift]--;
          this.redrawRegion(fall.minX - 1, fall.minY + fall.dy - 1, fall.maxX + 1, fall.maxY + fall.dy + 1);
        }
      });

      this.removeUnsupportedGrass(fall.minX, fall.minY - 10, fall.maxX, fall.maxY);
      this.redrawRegion(fall.minX - 1, fall.minY - 10, fall.maxX + 1, fall.maxY + fall.dy + 1);
    }
  }

  /**
   * Terra spostata pixel per pixel (evento 'dirtMoved', forza mentale): i
   * colori seguono la terra. La texture si aggiorna una volta sola.
   */
  onDirtMoved({ moved, areas }) {
    for (let i = 0; i < moved.length; i += 2) {
      this.baseColors.copyWithin(moved[i + 1] * 3, moved[i] * 3, moved[i] * 3 + 3);
    }
    for (const a of areas) {
      this.removeUnsupportedGrass(a.minX, a.minY - 10, a.maxX, a.maxY);
      this.redrawRegion(a.minX - 1, a.minY - 10, a.maxX + 1, a.maxY + 1, false);
    }
    this.texture.refresh();
  }

  /**
   * Un masso di marmo si stacca dal terreno (evento 'rockLifted'): la
   * maschera è già vuota lì; i suoi colori diventano un'immagine che la
   * scena muove con updateRocks.
   */
  onRockLifted({ id, pixels, minX, minY, width, height, cx, cy }) {
    const w = this.width;
    if (!this.rockSprites) this.rockSprites = new Map();
    const key = `${this.textureKey}-rock-${TerrainRenderer.fallCounter++}`;
    const tex = this.scene.textures.createCanvas(key, width, height);
    const ctx = tex.getContext();
    const img = ctx.createImageData(width, height);
    for (const p of pixels) {
      const x = p % w - minX;
      const y = Math.floor(p / w) - minY;
      const o = (y * width + x) * 4;
      img.data[o] = this.baseColors[p * 3];
      img.data[o + 1] = this.baseColors[p * 3 + 1];
      img.data[o + 2] = this.baseColors[p * 3 + 2];
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
    // Gira attorno al baricentro (+0,5: centro del pixel)
    const sprite = this.scene.add.image(minX + cx + 0.5, minY + cy + 0.5, key)
      .setOrigin((cx + 0.5) / width, (cy + 0.5) / height)
      .setDepth(this.image.depth + 0.5);
    this.rockSprites.set(id, { sprite, key, cx, cy, colors: pixels.map(p => [
      this.baseColors[p * 3], this.baseColors[p * 3 + 1], this.baseColors[p * 3 + 2]
    ]) });

    this.removeUnsupportedGrass(minX, minY - 10, minX + width, minY + height);
    this.redrawRegion(minX - 1, minY - 10, minX + width + 1, minY + height + 1);
  }

  /**
   * Posizione e rotazione dei massi in movimento (dalla simulazione)
   */
  updateRocks(moving) {
    if (!this.rockSprites) return;
    for (const rock of moving) {
      const entry = this.rockSprites.get(rock.id);
      if (!entry) continue;
      entry.sprite.setPosition(rock.ax + rock.cx + 0.5, rock.ay + rock.cy + 0.5);
      entry.sprite.setRotation(rock.angle);
    }
  }

  /**
   * Il masso si è fermato (evento 'rockLanded'): torna a far parte del
   * terreno, con i colori nella posizione (e rotazione) finale
   */
  onRockLanded({ id, to, minX, minY, maxX, maxY }) {
    const entry = this.rockSprites && this.rockSprites.get(id);
    if (!entry) return;
    to.forEach((p, i) => {
      if (p < 0) return;
      const c = entry.colors[i];
      this.baseColors[p * 3] = c[0];
      this.baseColors[p * 3 + 1] = c[1];
      this.baseColors[p * 3 + 2] = c[2];
    });
    this.removeRockSprite(id);
    this.removeUnsupportedGrass(minX, minY - 10, maxX, maxY);
    this.redrawRegion(minX - 1, minY - 10, maxX + 1, maxY + 1);
  }

  /**
   * Il masso è finito in acqua
   */
  onRockSank({ id }) {
    this.removeRockSprite(id);
  }

  removeRockSprite(id) {
    const entry = this.rockSprites && this.rockSprites.get(id);
    if (!entry) return;
    entry.sprite.destroy();
    if (this.scene.textures.exists(entry.key)) this.scene.textures.remove(entry.key);
    this.rockSprites.delete(id);
  }

  destroy() {
    if (this.rockSprites) {
      for (const id of [...this.rockSprites.keys()]) this.removeRockSprite(id);
    }
    this.hidden = null;
    if (this.image) this.image.destroy();
    if (this.scene.textures.exists(this.textureKey)) {
      this.scene.textures.remove(this.textureKey);
    }
  }
}
