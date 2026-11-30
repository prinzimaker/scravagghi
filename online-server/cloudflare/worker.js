/**
 * Server per le partite online su Cloudflare Workers (piano gratuito).
 *
 * Un solo Durable Object ("Lobby") tiene tutte le stanze in memoria e
 * passa i messaggi tra i due giocatori di ogni stanza. Le regole delle
 * stanze sono le stesse del server Node: src/rooms.js.
 *
 * Pubblicazione: vedi ONLINE.md nella cartella principale del repository.
 */
import { RoomRegistry, MAX_MESSAGE_BYTES } from '../src/rooms.js';

export class Lobby {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.registry = new RoomRegistry();
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(`Scravagghi online: ${this.registry.size} stanze aperte\n`, {
        headers: { 'content-type': 'text/plain; charset=utf-8' }
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const player = {
      send: (obj) => {
        try {
          server.send(JSON.stringify(obj));
        } catch (e) {
          // collegamento già chiuso
        }
      },
      close: () => server.close()
    };
    server.addEventListener('message', (event) => {
      if (typeof event.data !== 'string' || event.data.length > MAX_MESSAGE_BYTES) return;
      let message = null;
      try {
        message = JSON.parse(event.data);
      } catch (e) {
        return;
      }
      this.registry.handle(player, message);
    });
    const leave = () => this.registry.leave(player);
    server.addEventListener('close', leave);
    server.addEventListener('error', leave);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const id = env.LOBBY.idFromName('lobby');
    return env.LOBBY.get(id).fetch(request);
  }
};
