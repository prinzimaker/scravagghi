/**
 * Pallina di sterco disegnata (gli scravagghi sono scarabei stercorari):
 * una sfera marrone irregolare, con grumi più scuri, una luce in alto
 * a sinistra e qualche filo di paglia. Niente emoji.
 */
export const DUNG_BALL_RADIUS = 6;

// Disposizione fissa di grumi e fili: la pallina è sempre uguale
const LUMPS = [
  { a: 0.3, d: 0.55, r: 0.32 },
  { a: 2.1, d: 0.5, r: 0.28 },
  { a: 3.9, d: 0.6, r: 0.3 },
  { a: 5.2, d: 0.35, r: 0.22 }
];
const STRAWS = [
  { a: 0.9, len: 0.8, tilt: 0.7 },
  { a: 2.9, len: 0.7, tilt: -0.5 },
  { a: 4.6, len: 0.6, tilt: 1.2 }
];

/**
 * Disegna la pallina centrata in (0, 0) su un Graphics di Phaser
 * @param {Phaser.GameObjects.Graphics} g
 * @param {number} [radius]
 */
export function drawDungBall(g, radius = DUNG_BALL_RADIUS) {
  const r = radius;
  // Contorno scuro un po' irregolare
  g.fillStyle(0x2b1a0e, 1);
  g.fillCircle(0, 0, r + 1);
  g.fillCircle(r * 0.35, -r * 0.55, r * 0.55);
  // Corpo
  g.fillStyle(0x6b4423, 1);
  g.fillCircle(0, 0, r);
  g.fillCircle(r * 0.35, -r * 0.55, r * 0.45);
  // Grumi scuri
  g.fillStyle(0x4a2c15, 1);
  for (const lump of LUMPS) {
    g.fillCircle(Math.cos(lump.a) * r * lump.d, Math.sin(lump.a) * r * lump.d, r * lump.r);
  }
  // Luce
  g.fillStyle(0x9a6a3c, 0.9);
  g.fillCircle(-r * 0.35, -r * 0.35, r * 0.38);
  g.fillStyle(0xc9955e, 0.8);
  g.fillCircle(-r * 0.45, -r * 0.45, r * 0.15);
  // Fili di paglia
  g.lineStyle(Math.max(1, r * 0.16), 0xd8b45a, 1);
  for (const straw of STRAWS) {
    const x = Math.cos(straw.a) * r * 0.75;
    const y = Math.sin(straw.a) * r * 0.75;
    const dx = Math.cos(straw.a + straw.tilt) * r * straw.len * 0.5;
    const dy = Math.sin(straw.a + straw.tilt) * r * straw.len * 0.5;
    g.lineBetween(x - dx, y - dy, x + dx, y + dy);
  }
}

/**
 * Crea un Graphics con la pallina in (x, y)
 */
export function createDungBall(scene, x, y, radius = DUNG_BALL_RADIUS) {
  const g = scene.add.graphics();
  drawDungBall(g, radius);
  g.setPosition(x, y);
  return g;
}
