#!/usr/bin/env node
/**
 * Genera i suoni "effetto" di partenza (sintetici, segnaposto):
 *   sounds/poop/prep   preparazione della pallina (3 varianti)
 *   sounds/poop/throw  lancio della pallina (3 varianti)
 *   sounds/bomb/prep   preparazione della bomba, miccia (3 varianti)
 *   sounds/bomb/throw  lancio della bomba (3 varianti)
 *   sounds/bomb/bounce rimbalzo della bomba, colpo di metallo sordo (3 varianti)
 *   sounds/boom/bomb, sounds/boom/dynamite  botto della bomba a mano e del candelotto (1 ciascuno)
 *   sounds/boom/cluster  la bomba a grappolo si apre in aria (1)
 *   sounds/boom/bomblet  botti delle bombette (3 varianti)
 *   sounds/rifle/fire, sounds/balloon/pop  fucilata e scoppio del palloncino (1 ciascuno)
 *   sounds/mind/lift   forza mentale, ronzio che pulsa (1, in loop senza stacchi)
 *   sounds/walk        passi (1 suono, ripetuto mentre si cammina)
 *   sounds/clock/tic, sounds/clock/tac  tic tac del tempo del turno (1 suono ciascuno)
 *   sounds/clock/gong  GONG del tempo scaduto (1)
 *   sounds/weather/rain     pioggia (1, in loop senza stacchi)
 *   sounds/weather/thunder  tuoni dopo i lampi (3 varianti)
 *   sounds/weather/sea      mare in tempesta sulle isole (1, in loop senza stacchi)
 *   sounds/weather/splash   tuffo di uno scarafaggio in mare (2 varianti)
 *
 * Sono file WAV fatti con rumore e onde semplici, sempre uguali (seed fisso).
 * Si possono sostituire con suoni veri mettendo i file nelle cartelle,
 * oppure dal gioco (menu → 5 Esclamazioni).
 *
 * Uso: node scripts/generate-effect-sounds.js [cartella...]
 *   con una o più cartelle (es. weather/sea weather/splash) scrive solo quelle,
 *   così i suoni già sostituiti nelle altre cartelle non si toccano
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOUNDS_DIR = path.join(__dirname, '../client/public/sounds');
const RATE = 22050;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function writeWav(file, samples) {
  const data = Buffer.alloc(samples.length * 2);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 0.85 / peak : 1;
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * gain)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, data]));
}

const envelope = (t, dur, attack, release) =>
  Math.min(1, t / attack) * Math.min(1, Math.max(0, (dur - t) / release));

/** Sforzo + "squish" bagnato: grugnito basso con vibrato e rumore filtrato */
function poopPrep(v) {
  const r = rng(100 + v);
  const dur = 0.6;
  const base = [95, 120, 80][v];
  const out = [];
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const f = base * (1 + 0.35 * t / dur) * (1 + 0.06 * Math.sin(2 * Math.PI * (7 + v) * t));
    phase += 2 * Math.PI * f / RATE;
    const grunt = Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase);
    lp += 0.08 * ((r() * 2 - 1) - lp);
    const squish = lp * (0.5 + 0.5 * Math.sin(2 * Math.PI * (11 + 3 * v) * t)) * 3;
    out.push((grunt * 0.5 + squish) * envelope(t, dur, 0.06, 0.15));
  }
  return out;
}

/** Fruscio di lancio: rumore con filtro che sale, più un piccolo "plop" */
function whoosh(seed, dur, low, high, plopFreq) {
  const r = rng(seed);
  const out = [];
  let lp = 0;
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const k = low + (high - low) * Math.sin(Math.PI * t / dur);
    const n = r() * 2 - 1;
    lp += k * (n - lp);
    hp = 0.9 * (hp + lp - prev);
    prev = lp;
    const plop = t < 0.06 ? Math.sin(2 * Math.PI * plopFreq * t * (1 - t * 6)) * (1 - t / 0.06) : 0;
    out.push(hp * 2 * envelope(t, dur, dur * 0.3, dur * 0.5) + plop * 0.8);
  }
  return out;
}

/** Miccia: scatto metallico e sfrigolio con scoppiettii */
function bombPrep(v) {
  const r = rng(300 + v);
  const dur = 0.45;
  const out = [];
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const n = r() * 2 - 1;
    hp = 0.7 * (hp + n - prev);
    prev = n;
    const click = t < 0.02 ? Math.sin(2 * Math.PI * (2200 + 400 * v) * t) * (1 - t / 0.02) : 0;
    const crackle = r() < 0.004 ? (r() * 2 - 1) * 3 : 0;
    const hiss = t > 0.03 ? hp * 0.5 * envelope(t - 0.03, dur - 0.03, 0.05, 0.1) : 0;
    out.push(click + hiss + crackle * envelope(t, dur, 0.05, 0.1));
  }
  return out;
}

/**
 * Colpo di metallo sordo, come una martellata su un pezzo di ferro spesso:
 * botta iniziale di rumore cupo, poche parziali basse "stonate" che si
 * spengono subito e un tonfo grave sotto
 */
function clank(v) {
  const r = rng(600 + v);
  const dur = 0.35;
  const base = [310, 260, 360][v];
  // rapporti di frequenza, ampiezza, tempo di spegnimento (s): niente code squillanti
  const partials = [[1, 1, 0.07], [1.47, 0.6, 0.05], [2.09, 0.45, 0.035], [2.83, 0.25, 0.02]];
  const out = [];
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    let s = 0;
    for (const [ratio, amp, decay] of partials) {
      s += amp * Math.sin(2 * Math.PI * base * ratio * t + ratio) * Math.exp(-t / decay);
    }
    const n = r() * 2 - 1;
    lp += 0.25 * (n - lp);
    lp2 += 0.25 * (lp - lp2);
    const hit = lp2 * 4 * Math.exp(-t / 0.012);
    const thud = Math.sin(2 * Math.PI * 85 * t) * Math.exp(-t / 0.06) * 0.9;
    out.push(Math.tanh((s * 0.7 + hit + thud) * 1.5) * Math.min(1, t / 0.0008) * Math.min(1, (dur - t) / 0.05));
  }
  return out;
}

/**
 * Botto: schiocco iniziale, colpo basso che scende di tono e rombo di rumore
 * che si spegne piano. Saturato apposta per suonare il più forte possibile.
 */
function boom({ seed, dur, thump, rumble, crackle }) {
  const r = rng(seed);
  const out = [];
  let lp = 0;
  let lp2 = 0;
  let phase = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const n = r() * 2 - 1;
    lp += 0.12 * (n - lp);
    lp2 += 0.03 * (lp - lp2);
    phase += 2 * Math.PI * thump * (0.45 + 0.55 * Math.exp(-t / 0.12)) / RATE;
    const crack = n * Math.exp(-t / 0.025) * 1.5;
    const body = Math.sin(phase) * Math.exp(-t / 0.35) * 1.6;
    const roar = (lp * 2 + lp2 * 6) * Math.exp(-t / rumble);
    const pops = r() < crackle * Math.exp(-t / 0.6) ? (r() * 2 - 1) * 2 : 0;
    const v = (crack + body + roar + pops) * Math.min(1, t / 0.002) * Math.min(1, (dur - t) / 0.2);
    out.push(Math.tanh(v * 2.5));
  }
  return out;
}

/**
 * Gong: colpo di battente morbido e parziali basse "stonate" che battono tra
 * loro e si spengono lentamente
 */
function gong() {
  const r = rng(900);
  const dur = 3.5;
  const base = 98;
  const partials = [[1, 1, 2.2], [1.004, 0.6, 2.0], [1.52, 0.55, 1.6], [2.0, 0.4, 1.3], [2.61, 0.3, 0.9], [3.27, 0.2, 0.6], [4.4, 0.12, 0.35]];
  const out = [];
  let lp = 0;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    let s = 0;
    for (const [ratio, amp, decay] of partials) {
      // le parziali alte arrivano un attimo dopo: il gong "si apre"
      const swell = 1 - Math.exp(-t / (0.01 + 0.03 * ratio));
      s += amp * swell * Math.sin(2 * Math.PI * base * ratio * t + ratio * 2) * Math.exp(-t / decay);
    }
    lp += 0.1 * ((r() * 2 - 1) - lp);
    const mallet = lp * Math.exp(-t / 0.02) * 2;
    out.push((s + mallet) * Math.min(1, (dur - t) / 0.3));
  }
  return out;
}

/** Tic tac: colpetto di legno, il "tac" un po' più basso e pieno */
function clock(freq, seed) {
  const r = rng(seed);
  const dur = 0.09;
  const out = [];
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / 0.018)
      + 0.4 * Math.sin(2 * Math.PI * freq * 2.3 * t) * Math.exp(-t / 0.008);
    const click = t < 0.003 ? (r() * 2 - 1) * (1 - t / 0.003) : 0;
    out.push(body + click * 0.7);
  }
  return out;
}

/** Passi: due piccoli colpetti secchi (si ripete mentre si cammina) */
function walk() {
  const r = rng(500);
  const dur = 0.3;
  const out = [];
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    let v = 0;
    for (const start of [0, 0.15]) {
      const dt = t - start;
      if (dt >= 0 && dt < 0.035) v += (r() * 2 - 1) * (1 - dt / 0.035) * 0.8 + Math.sin(2 * Math.PI * 180 * dt) * (1 - dt / 0.035);
    }
    out.push(v);
  }
  return out;
}

/**
 * Pioggia: fruscio di rumore filtrato con tante gocce che ticchettano.
 * L'ultimo mezzo secondo sfuma nell'inizio, così in loop non si sente lo stacco.
 */
function rain() {
  const r = rng(1000);
  const dur = 4;
  const fade = 0.5;
  const total = Math.round((dur + fade) * RATE);
  const raw = new Float32Array(total);
  let lp = 0;
  let lp2 = 0;
  let prev = 0;
  let hp = 0;
  const drops = [];
  for (let i = 0; i < total; i++) {
    const n = r() * 2 - 1;
    lp += 0.35 * (n - lp);
    lp2 += 0.05 * (lp - lp2);
    hp = 0.97 * (hp + lp - prev);
    prev = lp;
    if (r() < 0.012) drops.push({ start: i, freq: 1800 + r() * 3200, amp: 0.15 + r() * 0.35 });
    raw[i] = hp * 0.55 + lp2 * 0.8;
  }
  for (const d of drops) {
    const len = Math.round(0.012 * RATE);
    for (let k = 0; k < len && d.start + k < total; k++) {
      const t = k / RATE;
      raw[d.start + k] += Math.sin(2 * Math.PI * d.freq * t) * Math.exp(-t / 0.003) * d.amp;
    }
  }
  const n = Math.round(dur * RATE);
  const f = Math.round(fade * RATE);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (i < f) {
      const a = i / f;
      out.push(raw[i] * Math.sqrt(a) + raw[n + i] * Math.sqrt(1 - a));
    } else out.push(raw[i]);
  }
  return out;
}

/**
 * Tuono: schiocco iniziale e un lungo brontolio basso che va e viene
 */
function thunder(v) {
  const r = rng(1100 + v);
  const dur = [3.2, 4.0, 3.6][v];
  const out = [];
  let lp = 0;
  let lp2 = 0;
  let lp3 = 0;
  let swell = 0;
  let target = 1;
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const n = r() * 2 - 1;
    lp += 0.2 * (n - lp);
    lp2 += 0.02 * (lp - lp2);
    lp3 += 0.006 * (lp2 - lp3);
    if (r() < 0.0006) target = 0.3 + r();
    swell += 0.0004 * (target - swell);
    const crack = n * Math.exp(-t / 0.05) * (v === 1 ? 0.3 : 0.9);
    const rumble = (lp2 * 4 + lp3 * 14) * (0.4 + swell) * Math.exp(-t / (dur * 0.38));
    out.push(Math.tanh((crack + rumble) * 2) * Math.min(1, t / 0.01) * Math.min(1, (dur - t) / 0.6));
  }
  return out;
}

/**
 * Mare in tempesta: rombo basso di rumore filtrato con onde che salgono e si
 * rompono (ogni 2-3 s) e un fruscio di schiuma. Sfuma nell'inizio per il loop.
 */
function sea() {
  const r = rng(1200);
  const dur = 8;
  const fade = 1;
  const total = Math.round((dur + fade) * RATE);
  const raw = new Float32Array(total);
  let lp = 0;
  let lp2 = 0;
  let hp = 0;
  let prev = 0;
  // Onde: istanti in cui si rompono
  const breaks = [];
  for (let t = 0.6; t < dur + fade; t += 1.9 + r() * 1.2) breaks.push({ t, amp: 0.6 + r() * 0.5 });
  for (let i = 0; i < total; i++) {
    const t = i / RATE;
    const n = r() * 2 - 1;
    lp += 0.08 * (n - lp);
    lp2 += 0.01 * (lp - lp2);
    hp = 0.96 * (hp + lp - prev);
    prev = lp;
    let swell = 0.35;
    for (const b of breaks) {
      const d = t - b.t;
      if (d > -1.2 && d < 0) swell += b.amp * (1 + d / 1.2) * (1 + d / 1.2) * 0.6;
      else if (d >= 0 && d < 2.2) swell += b.amp * Math.exp(-d / 0.7);
    }
    raw[i] = lp2 * 6 * (0.6 + swell * 0.6) + hp * 0.5 * swell;
  }
  const n = Math.round(dur * RATE);
  const f = Math.round(fade * RATE);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (i < f) {
      const a = i / f;
      out.push(raw[i] * Math.sqrt(a) + raw[n + i] * Math.sqrt(1 - a));
    } else out.push(raw[i]);
  }
  return out;
}

/**
 * Tuffo: "plof" (colpo basso che scende), spruzzo di rumore e qualche bolla
 */
function splash(v) {
  const r = rng(1300 + v);
  const dur = 1.1;
  const out = [];
  let lp = 0;
  let phase = 0;
  const bubbles = [];
  for (let k = 0; k < 7; k++) bubbles.push({ t: 0.15 + r() * 0.7, f: 500 + r() * 700 });
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const n = r() * 2 - 1;
    lp += (0.5 - 0.4 * Math.min(1, t / 0.4)) * (n - lp);
    const f = 160 - 100 * Math.min(1, t / 0.12) + v * 30;
    phase += 2 * Math.PI * f / RATE;
    let x = Math.sin(phase) * Math.exp(-t / 0.08) * 0.9;
    x += lp * Math.exp(-t / 0.25) * 1.2 * Math.min(1, t / 0.01);
    for (const b of bubbles) {
      const d = t - b.t;
      if (d >= 0 && d < 0.05) x += Math.sin(2 * Math.PI * b.f * (1 + d * 6) * d) * Math.exp(-d / 0.015) * 0.25;
    }
    out.push(x * Math.min(1, (dur - t) / 0.2));
  }
  return out;
}

/** Scoppio del palloncino: schiocco secco e brevissimo */
function balloonPop() {
  const r = rng(1400);
  const dur = 0.16;
  const out = [];
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    out.push((r() * 2 - 1) * Math.exp(-t / 0.012) + 0.7 * Math.sin(2 * Math.PI * 420 * t * (1 - t * 2)) * Math.exp(-t / 0.03));
  }
  return out;
}

/**
 * Forza mentale: ronzio basso che pulsa. Tutte le frequenze fanno un numero
 * intero di giri in 1 s, così il loop non ha stacchi
 */
function mindLift() {
  const out = [];
  for (let i = 0; i < RATE; i++) {
    const t = 2 * Math.PI * i / RATE;
    const pulse = 0.7 + 0.3 * Math.sin(6 * t);
    out.push(pulse * (0.5 * Math.sin(110 * t) + 0.35 * Math.sin(165 * t + 2 * Math.sin(3 * t)) +
      0.18 * Math.sin(440 * t + 4 * Math.sin(5 * t)) + 0.1 * Math.sin(663 * t)));
  }
  return out;
}

const jobs = [];
for (let v = 0; v < 3; v++) {
  jobs.push([`poop/prep/SFORZO${v + 1}.WAV`, poopPrep(v)]);
  jobs.push([`poop/throw/LANCIO${v + 1}.WAV`, whoosh(200 + v, 0.28 + 0.04 * v, 0.05, 0.35 + 0.1 * v, 220 + 60 * v)]);
  jobs.push([`bomb/prep/MICCIA${v + 1}.WAV`, bombPrep(v)]);
  jobs.push([`bomb/bounce/COLPO${v + 1}.WAV`, clank(v)]);
  jobs.push([`bomb/throw/TIRO${v + 1}.WAV`, whoosh(400 + v, 0.35 + 0.05 * v, 0.03, 0.22 + 0.06 * v, 140 + 30 * v)]);
}
jobs.push(['walk/PASSI.WAV', walk()]);
jobs.push(['boom/bomb/BOMBA.WAV', boom({ seed: 800, dur: 1.4, thump: 70, rumble: 0.35, crackle: 0.002 })]);
jobs.push(['boom/dynamite/CANDELOTTO.WAV', boom({ seed: 801, dur: 2.2, thump: 48, rumble: 0.6, crackle: 0.006 })]);
jobs.push(['boom/cluster/APERTURA.WAV', boom({ seed: 802, dur: 1.0, thump: 110, rumble: 0.18, crackle: 0.01 })]);
for (let v = 0; v < 3; v++) {
  jobs.push([`boom/bomblet/BOTTO${v + 1}.WAV`, boom({ seed: 810 + v, dur: 0.6, thump: [95, 120, 80][v], rumble: 0.12, crackle: 0.003 })]);
}
jobs.push(['rifle/fire/FUCILE.WAV', boom({ seed: 820, dur: 0.45, thump: 150, rumble: 0.07, crackle: 0 })]);
jobs.push(['balloon/pop/SCOPPIO.WAV', balloonPop()]);
jobs.push(['mind/lift/MENTE.WAV', mindLift()]);
jobs.push(['clock/tic/TIC.WAV', clock(1900, 700)]);
jobs.push(['clock/tac/TAC.WAV', clock(1250, 701)]);
jobs.push(['clock/gong/GONG.WAV', gong()]);
jobs.push(['weather/rain/PIOGGIA.WAV', rain()]);
for (let v = 0; v < 3; v++) jobs.push([`weather/thunder/TUONO${v + 1}.WAV`, thunder(v)]);

jobs.push(['weather/sea/MARE.WAV', sea()]);
for (let v = 0; v < 2; v++) jobs.push([`weather/splash/TUFFO${v + 1}.WAV`, splash(v)]);

const only = process.argv.slice(2);
for (const [rel, samples] of jobs) {
  if (only.length > 0 && !only.some(dir => rel.startsWith(dir + '/'))) continue;
  writeWav(path.join(SOUNDS_DIR, rel), samples);
  console.log(`🔊 ${rel}`);
}
