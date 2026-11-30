/**
 * Codici delle stanze online: 4 lettere, senza I e O.
 * Stesse regole del server (online-server/src/rooms.js).
 */
export function normalizeRoomCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}
