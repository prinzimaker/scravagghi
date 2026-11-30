// Stanze del server online: `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { RoomRegistry, normalizeRoomCode, ROOM_CODE_LETTERS } from '../src/rooms.js';
import { startServer } from '../src/node-server.js';

function fakePlayer() {
  const player = { inbox: [], send: (m) => player.inbox.push(m), close: () => {} };
  return player;
}

test('crea, entra, inoltra e chiude una stanza', () => {
  const rooms = new RoomRegistry();
  const host = fakePlayer();
  const guest = fakePlayer();

  rooms.handle(host, { t: 'create' });
  const created = host.inbox.pop();
  assert.equal(created.t, 'created');
  assert.equal(created.code.length, 4);
  assert.ok([...created.code].every(c => ROOM_CODE_LETTERS.includes(c)));

  rooms.handle(guest, { t: 'join', code: created.code.toLowerCase() });
  assert.deepEqual(guest.inbox.pop(), { t: 'joined', code: created.code });
  assert.deepEqual(host.inbox.pop(), { t: 'peerJoined' });

  rooms.handle(host, { t: 'start', seed: 42 });
  assert.deepEqual(guest.inbox.pop(), { t: 'start', seed: 42 });
  rooms.handle(guest, { t: 'in', upTo: 3, f: [] });
  assert.deepEqual(host.inbox.pop(), { t: 'in', upTo: 3, f: [] });

  rooms.leave(guest);
  assert.deepEqual(host.inbox.pop(), { t: 'peerLeft' });
  assert.equal(rooms.size, 0);
});

test('stanza inesistente, piena, o la propria', () => {
  const rooms = new RoomRegistry();
  const [a, b, c] = [fakePlayer(), fakePlayer(), fakePlayer()];
  rooms.handle(a, { t: 'join', code: 'ZZZZ' });
  assert.equal(a.inbox.pop().code, 'noRoom');

  rooms.handle(a, { t: 'create' });
  const { code } = a.inbox.pop();
  rooms.handle(a, { t: 'join', code });
  assert.equal(a.inbox.pop().code, 'sameRoom');
  rooms.handle(b, { t: 'join', code });
  rooms.handle(c, { t: 'join', code });
  assert.equal(c.inbox.pop().code, 'full');
});

test('i messaggi senza stanza non vanno a nessuno', () => {
  const rooms = new RoomRegistry();
  const a = fakePlayer();
  rooms.handle(a, { t: 'in', upTo: 1 });
  rooms.handle(a, null);
  rooms.handle(a, { nope: 1 });
  assert.equal(a.inbox.length, 0);
});

test('codici normalizzati', () => {
  assert.equal(normalizeRoomCode(' ab-c d9 '), 'ABCD');
  assert.equal(normalizeRoomCode(undefined), '');
});

test('server Node: due giocatori si parlano via WebSocket', async () => {
  const server = await startServer({ port: 0, log: () => {} });
  const open = () => new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${server.port}`);
    ws.inbox = [];
    ws.waiters = [];
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      const w = ws.waiters.shift();
      if (w) w(m); else ws.inbox.push(m);
    });
    ws.next = () => new Promise(r => (ws.inbox.length ? r(ws.inbox.shift()) : ws.waiters.push(r)));
    ws.on('open', () => resolve(ws));
  });
  const host = await open();
  const guest = await open();
  host.send(JSON.stringify({ t: 'create' }));
  const { code } = await host.next();
  guest.send(JSON.stringify({ t: 'join', code }));
  assert.equal((await guest.next()).t, 'joined');
  assert.equal((await host.next()).t, 'peerJoined');
  guest.send(JSON.stringify({ t: 'aim', a: 45, p: 0.5 }));
  assert.deepEqual(await host.next(), { t: 'aim', a: 45, p: 0.5 });
  guest.close();
  assert.equal((await host.next()).t, 'peerLeft');
  host.close();
  await server.close();
});
