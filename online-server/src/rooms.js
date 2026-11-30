/**
 * Stanze per le partite online 1 contro 1.
 *
 * Il server non conosce le regole del gioco: tiene solo le stanze e passa
 * all'altro giocatore della stanza tutti i messaggi che non sono suoi.
 * Le partite si giocano nei due browser (simulazione deterministica).
 *
 * Questo file non dipende da come arrivano i messaggi (WebSocket di Node,
 * Cloudflare...): ogni giocatore è un oggetto con send(obj) e close().
 *
 * Messaggi del server (campo t):
 *  client → server  {t:'create'}            crea una stanza
 *                   {t:'join', code}        entra in una stanza
 *                   {t:'leave'}             esce dalla stanza
 *  server → client  {t:'created', code}     stanza creata (sei il Team Verde)
 *                   {t:'joined', code}      sei entrato (sei il Team Rosso)
 *                   {t:'peerJoined'}        l'avversario è entrato
 *                   {t:'peerLeft'}          l'avversario è uscito
 *                   {t:'error', code, text} errore (es. stanza inesistente)
 * Qualsiasi altro messaggio viene inoltrato così com'è all'avversario.
 */
export const ROOM_CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // niente I e O (si confondono con 1 e 0)
export const ROOM_CODE_LENGTH = 4;
export const MAX_MESSAGE_BYTES = 16 * 1024;
const SERVER_TYPES = new Set(['create', 'join', 'leave', 'ping']);

export function normalizeRoomCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export class RoomRegistry {
  /**
   * @param {object} [options]
   * @param {() => number} [options.random] - numeri casuali in [0, 1) (per i test)
   */
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.rooms = new Map();   // code -> { players: [host, guest|null] }
    this.roomOf = new Map();  // player -> code
  }

  newCode() {
    for (let attempt = 0; attempt < 1000; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_LETTERS[Math.floor(this.random() * ROOM_CODE_LETTERS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Nessun codice libero');
  }

  /**
   * Un messaggio (già decodificato da JSON) arrivato da un giocatore
   */
  handle(player, message) {
    if (!message || typeof message.t !== 'string') return;
    switch (message.t) {
      case 'ping':
        player.send({ t: 'pong' });
        return;
      case 'create': {
        this.leave(player);
        const code = this.newCode();
        this.rooms.set(code, { players: [player, null] });
        this.roomOf.set(player, code);
        player.send({ t: 'created', code });
        return;
      }
      case 'join': {
        const code = normalizeRoomCode(message.code);
        const room = this.rooms.get(code);
        if (!room) {
          player.send({ t: 'error', code: 'noRoom', text: `La stanza ${code || '?'} non esiste` });
          return;
        }
        if (room.players[0] === player) {
          player.send({ t: 'error', code: 'sameRoom', text: 'Sei già in questa stanza' });
          return;
        }
        if (room.players[1]) {
          player.send({ t: 'error', code: 'full', text: `La stanza ${code} è piena` });
          return;
        }
        this.leave(player);
        room.players[1] = player;
        this.roomOf.set(player, code);
        player.send({ t: 'joined', code });
        room.players[0].send({ t: 'peerJoined' });
        return;
      }
      case 'leave':
        this.leave(player);
        return;
      default: {
        if (SERVER_TYPES.has(message.t)) return;
        const other = this.opponentOf(player);
        if (other) other.send(message);
      }
    }
  }

  opponentOf(player) {
    const room = this.rooms.get(this.roomOf.get(player));
    if (!room) return null;
    return room.players.find(p => p && p !== player) || null;
  }

  /**
   * Il giocatore esce dalla stanza (anche quando cade la connessione).
   * La stanza si chiude: l'avversario viene avvisato.
   */
  leave(player) {
    const code = this.roomOf.get(player);
    if (!code) return;
    const room = this.rooms.get(code);
    this.roomOf.delete(player);
    if (!room) return;
    const other = room.players.find(p => p && p !== player);
    this.rooms.delete(code);
    if (other) {
      this.roomOf.delete(other);
      other.send({ t: 'peerLeft' });
    }
  }

  get size() {
    return this.rooms.size;
  }
}
