/**
 * Server per le partite online, con Node.js e WebSocket.
 *
 *   cd online-server && npm install && npm start
 *
 * Ascolta sulla porta PORT (predefinita 8787). Il gioco si collega a
 * ws://localhost:8787 in sviluppo, oppure all'indirizzo scritto in
 * VITE_ONLINE_SERVER al momento della build (vedi ONLINE.md).
 */
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { RoomRegistry, MAX_MESSAGE_BYTES } from './rooms.js';

export function startServer({ port = 8787, log = console.log } = {}) {
  const registry = new RoomRegistry();

  const server = http.createServer((req, res) => {
    // Pagina di controllo: il server è acceso?
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Scravagghi online: ${registry.size} stanze aperte\n`);
  });

  const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });
  wss.on('connection', (socket) => {
    const player = {
      send: (obj) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(obj));
      },
      close: () => socket.close()
    };
    socket.on('message', (data) => {
      let message = null;
      try {
        message = JSON.parse(data.toString());
      } catch (e) {
        return;
      }
      registry.handle(player, message);
    });
    socket.on('close', () => registry.leave(player));
    socket.on('error', () => registry.leave(player));
  });

  return new Promise((resolve) => {
    server.listen(port, () => {
      const actualPort = server.address().port;
      log(`🪲 Scravagghi online in ascolto su ws://localhost:${actualPort}`);
      resolve({
        port: actualPort,
        registry,
        close: () => new Promise(done => {
          wss.clients.forEach(c => c.terminate());
          wss.close(() => server.close(() => done()));
        })
      });
    });
  });
}

// Avvio diretto: node src/node-server.js
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer({ port: Number(process.env.PORT) || 8787 });
}
