/**
 * Disegno dell'ufo (la logica è in sim/Ufo.js): disco volante grigio con la
 * cupola di vetro e le luci che lampeggiano. Ondeggia appena, solo nel
 * disegno: la posizione vera è quella della simulazione.
 */
export class UfoView {
  constructor(scene) {
    this.graphics = scene.add.graphics();
    this.graphics.setDepth(12);
    this.time = 0;
  }

  /**
   * @param {object|null} ufo - sim.ufo
   * @param {number} delta - ms dall'ultimo frame
   */
  draw(ufo, delta = 16) {
    this.time += delta;
    const g = this.graphics;
    g.clear();
    if (!ufo || ufo.flying === false) return;

    const x = ufo.x;
    const y = ufo.y + Math.sin(this.time / 220) * 2.5;

    // Raggio di luce sotto (tenue)
    g.fillStyle(0xaaffaa, 0.10);
    g.fillTriangle(x - 10, y + 6, x + 10, y + 6, x, y + 40);

    // Cupola di vetro
    g.fillStyle(0x9fe8ff, 0.85);
    g.fillEllipse(x, y - 7, 30, 22);
    g.fillStyle(0xffffff, 0.55);
    g.fillEllipse(x - 5, y - 11, 8, 5);

    // Disco
    g.fillStyle(0x7d8590, 1);
    g.fillEllipse(x, y + 1, 76, 18);
    g.fillStyle(0xb9c0c8, 1);
    g.fillEllipse(x, y - 1, 70, 11);
    g.fillStyle(0x4b5158, 1);
    g.fillEllipse(x, y + 6, 40, 7);

    // Luci che girano lungo il bordo
    const lights = 7;
    const phase = Math.floor(this.time / 120);
    for (let i = 0; i < lights; i++) {
      const lx = x - 30 + i * 10;
      const on = (i + phase) % 3 === 0;
      g.fillStyle(on ? 0xffee33 : 0xff5522, on ? 1 : 0.7);
      g.fillCircle(lx, y + 2, on ? 2.6 : 2);
    }
  }

  destroy() {
    this.graphics.destroy();
  }
}
