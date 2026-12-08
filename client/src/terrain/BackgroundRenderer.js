import { Noise } from '../utils/Noise.js';

/**
 * Sfondo del giardino visto da uno scarafaggio: cielo, colline lontane,
 * siepe, fili d'erba e soffioni giganti, acqua in basso.
 * Disegnato una sola volta su una CanvasTexture (prima erano centinaia di
 * rettangoli di un Graphics ridisegnati a ogni fotogramma).
 */
export function renderGardenBackground(scene, width, height, waterLevel, seed, textureKey = 'background', weather = null, islands = false) {
  if (scene.textures.exists(textureKey)) {
    scene.textures.remove(textureKey);
  }
  const texture = scene.textures.createCanvas(textureKey, width, height);
  const ctx = texture.getContext();
  const noise = new Noise(seed + 303);

  // === CIELO ===
  const sky = ctx.createLinearGradient(0, 0, 0, waterLevel);
  sky.addColorStop(0, '#7cc4f2');
  sky.addColorStop(0.6, '#b4e0f5');
  sky.addColorStop(1, '#e6f3e4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, waterLevel);

  if (islands) {
    // Isole: al posto del giardino il mare aperto fino all'orizzonte
    paintOpenSea(ctx, width, height, noise);
  } else {
  // === COLLINE LONTANE (due strati, più chiari = più lontani) ===
  const ridge = (baseY, amplitude, scale, offset, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, waterLevel);
    for (let x = 0; x <= width; x += 4) {
      const y = baseY - noise.fbm1(x / scale + offset, 4) * amplitude;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, waterLevel);
    ctx.closePath();
    ctx.fill();
  };
  ridge(height * 0.52, 140, 260, 10, 'rgba(150, 190, 185, 0.75)');
  ridge(height * 0.62, 110, 180, 40, 'rgba(118, 168, 140, 0.8)');

  // === SIEPE: cespugli tondi ===
  ctx.fillStyle = 'rgba(92, 140, 100, 0.85)';
  for (let x = -20; x < width + 40; x += 26) {
    const r = 22 + noise.value1(x / 40) * 26;
    const y = height * 0.66 - noise.fbm1(x / 150 + 70, 3) * 50;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillRect(0, height * 0.66, width, waterLevel - height * 0.66);

  // === FILI D'ERBA GIGANTI (siamo scarafaggi: l'erba è alta come alberi) ===
  for (let i = 0; i < 46; i++) {
    const x = noise.hash(i, 11) * width;
    const bladeH = 120 + noise.hash(i, 12) * 220;
    const bend = (noise.hash(i, 13) - 0.5) * 120;
    const w = 6 + noise.hash(i, 14) * 8;
    const shade = 90 + Math.floor(noise.hash(i, 15) * 50);
    ctx.fillStyle = `rgba(${shade - 30}, ${shade + 40}, ${shade - 40}, 0.55)`;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, waterLevel);
    ctx.quadraticCurveTo(x - w / 4 + bend * 0.3, waterLevel - bladeH * 0.6, x + bend, waterLevel - bladeH);
    ctx.quadraticCurveTo(x + w / 4 + bend * 0.3, waterLevel - bladeH * 0.6, x + w / 2, waterLevel);
    ctx.closePath();
    ctx.fill();
  }

  // === SOFFIONI (stelo + pallina di semi) ===
  for (let i = 0; i < 5; i++) {
    const x = 60 + noise.hash(i, 21) * (width - 120);
    const topY = 120 + noise.hash(i, 22) * 140;
    const lean = (noise.hash(i, 23) - 0.5) * 60;
    ctx.strokeStyle = 'rgba(110, 150, 100, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, waterLevel);
    ctx.quadraticCurveTo(x + lean * 0.2, (waterLevel + topY) / 2, x + lean, topY);
    ctx.stroke();

    const r = 18 + noise.hash(i, 24) * 10;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(x + lean, topY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + lean, topY);
      ctx.lineTo(x + lean + Math.cos(a) * r, topY + Math.sin(a) * r);
      ctx.stroke();
    }
  }

  }

  // === ACQUA ===
  const water = ctx.createLinearGradient(0, waterLevel, 0, height);
  water.addColorStop(0, '#3a8fd0');
  water.addColorStop(1, '#123e74');
  ctx.fillStyle = water;
  ctx.fillRect(0, waterLevel, width, height - waterLevel);
  ctx.fillStyle = 'rgba(200, 230, 255, 0.55)';
  for (let x = 0; x < width; x += 10) {
    const y = waterLevel + 3 + Math.sin(x * 0.05) * 2;
    ctx.fillRect(x, y, 6, 1);
  }

  // === TEMPORALE: cielo coperto e banco di nuvole (disegnati qui una volta sola) ===
  if (weather && weather.rainy) paintStormySky(ctx, width, height, weather.intensity, noise);
  // === NEVE: cielo bianco-grigio, colline e siepe imbiancate, acqua gelida ===
  if (weather && weather.snowy) paintSnowySky(ctx, width, height, waterLevel, weather.intensity, noise);

  texture.refresh();

  const image = scene.add.image(0, 0, textureKey);
  image.setOrigin(0, 0);
  image.setDepth(-10);
  return image;
}

/**
 * Sfondo delle isole: mare grigio-verde fino all'orizzonte, qualche isoletta
 * lontana e strisce di schiuma (il mare vicino, con le onde che si muovono,
 * è in views/SeaView.js)
 */
function paintOpenSea(ctx, width, height, noise) {
  const horizon = height * 0.5;
  // Isolette lontane, appena visibili
  ctx.fillStyle = 'rgba(96, 118, 120, 0.7)';
  for (let i = 0; i < 3; i++) {
    const cx = noise.hash(i, 61) * width;
    const w = 60 + noise.hash(i, 62) * 120;
    const h = 8 + noise.hash(i, 63) * 18;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, horizon + 1);
    ctx.quadraticCurveTo(cx, horizon - h * 2, cx + w / 2, horizon + 1);
    ctx.closePath();
    ctx.fill();
  }
  const sea = ctx.createLinearGradient(0, horizon, 0, height);
  sea.addColorStop(0, '#5f8a94');
  sea.addColorStop(0.35, '#3d6f7f');
  sea.addColorStop(1, '#1c4659');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, width, height - horizon);
  // Creste di schiuma: più piccole e fitte verso l'orizzonte (lontane)
  for (let i = 0; i < 160; i++) {
    const d = noise.hash(i, 64); // 0 = lontano, 1 = vicino
    const y = horizon + 3 + d * d * (height - horizon - 10);
    const x = noise.hash(i, 65) * width;
    const len = 6 + d * 34 + noise.hash(i, 66) * 10;
    ctx.fillStyle = `rgba(225, 240, 244, ${0.25 + 0.35 * noise.hash(i, 67)})`;
    ctx.fillRect(x, y, len, 1 + Math.floor(d * 2));
  }
}

/**
 * Piove: tutto lo sfondo più scuro e grigio-blu, in alto ancora di più,
 * e un banco di nuvole grigie lungo il bordo alto
 */
function paintStormySky(ctx, width, height, intensity, noise) {
  ctx.fillStyle = `rgba(44, 55, 70, ${0.28 + 0.14 * intensity})`;
  ctx.fillRect(0, 0, width, height);
  const top = ctx.createLinearGradient(0, 0, 0, height * 0.35);
  top.addColorStop(0, 'rgba(30, 37, 48, 0.45)');
  top.addColorStop(1, 'rgba(30, 37, 48, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, height * 0.35);

  ctx.fillStyle = 'rgba(74, 83, 97, 0.9)';
  ctx.fillRect(0, 0, width, 18);
  for (let i = 0, x = -30; x < width + 60; x += 34, i++) {
    ctx.beginPath();
    ctx.arc(x, 10 + noise.hash(i, 41) * 18, 26 + noise.hash(i, 42) * 18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(93, 102, 116, 0.85)';
  for (let i = 0, x = -10; x < width + 60; x += 46, i++) {
    ctx.beginPath();
    ctx.arc(x, 30 + noise.hash(i, 43) * 16, 16 + noise.hash(i, 44) * 12, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Nevica: una velatura bianco-azzurra su tutto lo sfondo (il paesaggio sembra
 * imbiancato), più fitta in alto dove il cielo è coperto, l'acqua più fredda
 * e un banco di nuvole chiare lungo il bordo alto
 */
function paintSnowySky(ctx, width, height, waterLevel, intensity, noise) {
  ctx.fillStyle = `rgba(226, 234, 244, ${0.38 + 0.14 * intensity})`;
  ctx.fillRect(0, 0, width, waterLevel);
  const top = ctx.createLinearGradient(0, 0, 0, height * 0.4);
  top.addColorStop(0, 'rgba(196, 206, 220, 0.6)');
  top.addColorStop(1, 'rgba(196, 206, 220, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, height * 0.4);

  // Acqua gelida: più grigio-azzurra
  ctx.fillStyle = 'rgba(190, 215, 235, 0.35)';
  ctx.fillRect(0, waterLevel, width, height - waterLevel);

  ctx.fillStyle = 'rgba(214, 221, 231, 0.92)';
  ctx.fillRect(0, 0, width, 16);
  for (let i = 0, x = -30; x < width + 60; x += 34, i++) {
    ctx.beginPath();
    ctx.arc(x, 8 + noise.hash(i, 51) * 16, 24 + noise.hash(i, 52) * 16, 0, Math.PI * 2);
    ctx.fill();
  }
}
