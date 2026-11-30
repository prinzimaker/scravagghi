import { NO_INPUT } from '../sim/GameSimulation.js';
import { encodeInput, decodeInput } from '../sim/Replay.js';

/**
 * Partita online 1 contro 1, "a passo con l'avversario" (lockstep).
 *
 * Tutti e due i browser fanno girare la stessa simulazione deterministica
 * (stesso seed). Si scambiano solo gli input: per ogni passo comanda la
 * squadra di turno (sim.teamId prima del passo), e solo il suo giocatore
 * decide tasti e azioni. L'altro aspetta di ricevere quel passo e lo rigioca
 * identico. Così le due partite restano uguali senza mandare lo stato.
 *
 * - Chi è di turno non aspetta mai: gioca e spedisce i suoi passi.
 * - Chi guarda resta indietro del tempo di rete (pochi centesimi di secondo).
 * - Al cambio turno i ruoli si scambiano da soli, nello stesso passo per tutti e due.
 * - Ogni CHECK_EVERY passi i due browser confrontano l'impronta dello stato:
 *   se differisce la partita è "fuori sincrono" (non dovrebbe succedere mai).
 *
 * Messaggi tra i giocatori (passano dal server così come sono):
 *  {t:'in', g, upTo, f:[[tick, bits|null, actions|null], ...]}  passi confermati fino a upTo
 *  {t:'hash', g, tick, h}    impronta dello stato a quel passo
 *  (g = numero della partita, per scartare i messaggi del livello prima)
 *  {t:'aim', a, p}           mirino di chi è di turno (solo per mostrarlo)
 *  {t:'start', seed}         livello successivo (lo manda chi ha creato la stanza)
 *  {t:'next', level}         a fine livello: voglio andare avanti
 *  {t:'quit'}                a fine livello: smetto (fine della serie)
 */
export const CHECK_EVERY = 300;
/** Chi guarda e resta indietro di più di tanti passi recupera più in fretta */
export const CATCH_UP_SLACK = 6;
/** I passi si spediscono a gruppi, al massimo ogni tanti ms (meno messaggi sul server) */
export const FLUSH_EVERY_MS = 50;

export class LockstepSession {
  /**
   * @param {object} options
   * @param {(msg: object) => void} options.send - manda un messaggio all'avversario
   * @param {number} options.localTeam - 0 = Team Verde (chi crea la stanza), 1 = Team Rosso
   * @param {number} [options.game] - numero della partita (il seed): i messaggi
   *   rimasti in viaggio da una partita precedente (rivincita) si scartano
   */
  constructor({ send, localTeam, game = 0 }) {
    this.send = send;
    this.localTeam = localTeam;
    this.game = game;
    this.reset();
  }

  /**
   * Da chiamare all'inizio di ogni partita (anche le rivincite)
   */
  reset() {
    // Passi dell'avversario ricevuti: confermati fino a remoteUpTo
    this.remoteFrames = new Map(); // tick -> [bits|null, actions|null]
    this.remoteUpTo = 0;
    this.remoteInput = { ...NO_INPUT };

    // Passi nostri da spedire
    this.pendingActions = [];
    this.outFrames = [];
    this.localUpTo = 0;
    this.sentUpTo = 0;
    this.lastLocalBits = 0;
    this.lastFlushAt = -Infinity;

    this.localHashes = new Map();
    this.remoteHashes = new Map();
    this.desync = null;
    this.remoteAim = null;
  }

  /**
   * Comanda la nostra squadra nel prossimo passo?
   */
  isLocalTurn(sim) {
    return sim.teamId === this.localTeam;
  }

  /**
   * Il prossimo passo si può giocare? (chi guarda deve averlo ricevuto)
   */
  canStep(sim) {
    return this.isLocalTurn(sim) || this.remoteUpTo >= sim.tick + 1;
  }

  /**
   * Passi ricevuti e non ancora giocati (chi guarda)
   */
  backlog(sim) {
    return Math.max(0, this.remoteUpTo - sim.tick);
  }

  /**
   * Un'azione del giocatore locale (salto, colpo, arma): va nel prossimo passo
   */
  queueLocalAction(action) {
    this.pendingActions.push({ ...action });
  }

  /**
   * Input del prossimo passo. Accoda nella simulazione le azioni del passo.
   * Va chiamata solo se canStep(sim) è vero.
   * @param {object} sim
   * @param {object} localInput - tasti del giocatore locale
   */
  inputFor(sim, localInput) {
    const tick = sim.tick + 1;
    if (this.isLocalTurn(sim)) {
      const input = { ...NO_INPUT, ...localInput };
      const bits = encodeInput(input);
      const actions = this.pendingActions;
      this.pendingActions = [];
      actions.forEach(action => sim.queueAction({ ...action }));
      if (bits !== this.lastLocalBits || actions.length > 0) {
        this.outFrames.push([tick, bits !== this.lastLocalBits ? bits : null, actions.length ? actions : null]);
        this.lastLocalBits = bits;
      }
      this.localUpTo = tick;
      return input;
    }

    // Le azioni premute mentre non era il nostro turno non valgono
    this.pendingActions = [];
    const frame = this.remoteFrames.get(tick);
    if (frame) {
      const [bits, actions] = frame;
      if (bits !== null) this.remoteInput = decodeInput(bits);
      if (actions) actions.forEach(action => sim.queueAction({ ...action }));
      this.remoteFrames.delete(tick);
    }
    return this.remoteInput;
  }

  /**
   * Da chiamare dopo ogni passo: impronte di controllo
   */
  afterStep(sim) {
    if (sim.tick % CHECK_EVERY !== 0) return;
    const h = sim.hash();
    this.localHashes.set(sim.tick, h);
    this.send({ t: 'hash', g: this.game, tick: sim.tick, h });
    this.compareHash(sim.tick);
  }

  /**
   * Spedisce i passi nostri non ancora spediti (da chiamare a ogni fotogramma)
   * @param {number} [nowMs] - ora attuale; senza, spedisce subito
   */
  flush(nowMs) {
    if (this.localUpTo <= this.sentUpTo) return;
    if (nowMs !== undefined && nowMs - this.lastFlushAt < FLUSH_EVERY_MS) return;
    this.lastFlushAt = nowMs !== undefined ? nowMs : this.lastFlushAt;
    this.send({ t: 'in', g: this.game, upTo: this.localUpTo, f: this.outFrames });
    this.outFrames = [];
    this.sentUpTo = this.localUpTo;
  }

  /**
   * Mostra all'avversario dove stiamo mirando (non cambia la partita)
   */
  sendAim(angle, power) {
    this.send({ t: 'aim', a: angle, p: power });
  }

  /**
   * Un messaggio dell'avversario. Restituisce true se l'ha gestito.
   */
  receive(message) {
    // Passi e impronte di un'altra partita (prima della rivincita): non valgono
    if ((message.t === 'in' || message.t === 'hash') && (message.g ?? 0) !== this.game) return true;
    switch (message.t) {
      case 'in':
        if (Array.isArray(message.f)) {
          for (const [tick, bits, actions] of message.f) {
            if (tick > this.remoteUpTo) this.remoteFrames.set(tick, [bits, actions]);
          }
        }
        if (Number.isFinite(message.upTo)) this.remoteUpTo = Math.max(this.remoteUpTo, message.upTo);
        return true;
      case 'hash':
        this.remoteHashes.set(message.tick, message.h);
        this.compareHash(message.tick);
        return true;
      case 'aim':
        this.remoteAim = { angle: Number(message.a) || 0, power: Number(message.p) || 0 };
        return true;
      default:
        return false;
    }
  }

  compareHash(tick) {
    const mine = this.localHashes.get(tick);
    const theirs = this.remoteHashes.get(tick);
    if (mine === undefined || theirs === undefined) return;
    if (mine !== theirs && !this.desync) this.desync = { tick, mine, theirs };
    this.localHashes.delete(tick);
    this.remoteHashes.delete(tick);
  }
}
