/**
 * Forza mentale (richiesta di Aldus).
 *
 * Tenendo premuto SPAZIO lo scarafaggio solleva con la mente le rocce di marmo
 * che stanno entro MIND_RANGE px da ogni avversario vivo, anche quelle sepolte.
 * Più a lungo si tiene premuto, più salgono: al massimo MIND_MAX_HEIGHT px in
 * MIND_MAX_SECONDS secondi. Lasciando il tasto (o allo scadere) cadono di botto
 * e schiacciano chi sta sotto, come gli altri massi (vedi Rocks.js).
 *
 * Una roccia sepolta attraversa la terra: ogni pixel di terra che incontra
 * sopra passa sotto di lei, quindi il buco si richiude e resta solo
 * un'impronta in superficie.
 *
 * Solo dati e regole, niente Phaser: fa parte della simulazione deterministica.
 * Il disegno è in views/MindForce.js.
 */
import { TerrainMask } from '../terrain/TerrainMask.js';
import { MIN_ROLLING_ROCK } from './Rocks.js';

/** Distanza massima (px) tra il centro della roccia e un avversario */
export const MIND_RANGE = 200;
/** Altezza massima (px) a cui salgono le rocce */
export const MIND_MAX_HEIGHT = 200;
/** Durata massima (s) della pressione: poi cadono da sole */
export const MIND_MAX_SECONDS = 3;
const MAX_TICKS = MIND_MAX_SECONDS * 60;

/** Altezza (px interi) dopo `ticks` passi di pressione */
export function mindHeight(ticks) {
  return Math.floor(MIND_MAX_HEIGHT * Math.min(ticks, MAX_TICKS) / MAX_TICKS);
}

/** Tempo massimo raggiunto? */
export function mindExpired(ticks) {
  return ticks >= MAX_TICKS;
}

/** I punti attorno a cui si cercano le rocce: il centro di ogni avversario vivo */
export function mindTargets(beetle, beetles) {
  return beetles
    .filter(b => b.isAlive() && b.team_id !== beetle.team_id)
    .map(b => ({ x: b.position.x, y: b.position.y - b.height / 2 }));
}

/**
 * Alza la roccia di un pixel. La terra che ha sopra passa sotto, colonna per colonna.
 * @param {number[]} moved - vi aggiunge le coppie [da, a] dei pixel di terra spostati
 * Le schegge di marmo si spostano come la terra; un'altra roccia la blocca.
 * @param {RockField} field
 * @returns {boolean} false se è bloccata da un'altra roccia
 */
export function raiseRock(field, rock, moved) {
  const { width: w, height: h, data } = field.terrain;
  if (!rock.runs) rock.runs = columnRuns(rock);
  const index = (x, y) => (y >= 0 && y < h ? y * w + rock.ax + x : -1);

  for (const { x, top } of rock.runs) {
    const p = index(x, rock.ay + top - 1);
    if (p >= 0 && data[p] === TerrainMask.MARBLE &&
        field.floodRock(p, new Set()).length >= MIN_ROLLING_ROCK) return false;
  }
  for (const { x, top, bottom } of rock.runs) {
    const from = index(x, rock.ay + top - 1);
    if (from < 0 || data[from] === TerrainMask.EMPTY) continue;
    const to = index(x, rock.ay + bottom);
    data[to] = data[from];
    data[from] = TerrainMask.EMPTY;
    moved.push(from, to);
  }
  rock.ay -= 1;
  return true;
}

/** Tratti verticali continui della roccia: { x, top, bottom } rispetto all'àncora */
function columnRuns(rock) {
  const columns = Array.from({ length: rock.width }, () => []);
  for (let i = 0; i < rock.offsets.length; i += 2) columns[rock.offsets[i]].push(rock.offsets[i + 1]);
  const runs = [];
  columns.forEach((ys, x) => {
    ys.sort((a, b) => a - b);
    let top = ys[0];
    ys.forEach((y, i) => {
      if (ys[i + 1] === y + 1) return;
      runs.push({ x, top, bottom: y });
      top = ys[i + 1];
    });
  });
  return runs;
}
