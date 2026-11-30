/**
 * Collegamento al server delle partite online (WebSocket).
 *
 * L'indirizzo del server, in ordine:
 * 1. ?server=wss://... nell'URL della pagina (utile per le prove)
 * 2. VITE_ONLINE_SERVER al momento della build (vedi ONLINE.md)
 * 3. in sviluppo (npm run dev): ws://<stesso computer>:8787
 */
export function onlineServerUrl() {
  const param = new URLSearchParams(window.location.search).get('server');
  if (param) return param;
  const configured = import.meta.env && import.meta.env.VITE_ONLINE_SERVER;
  if (configured) return configured;
  if (import.meta.env && import.meta.env.DEV) return `ws://${window.location.hostname || 'localhost'}:8787`;
  return null;
}

/**
 * Link da mandare all'amico per entrare nella stanza
 */
export function roomInviteLink(code) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  const server = new URLSearchParams(window.location.search).get('server');
  if (server) url.searchParams.set('server', server);
  url.searchParams.set('stanza', code);
  return url.toString();
}

/**
 * Codice stanza scritto nel link (?stanza=ABCD), se c'è
 */
export function roomCodeFromUrl() {
  return new URLSearchParams(window.location.search).get('stanza');
}

const PING_EVERY_MS = 20000;

export class OnlineConnection {
  constructor(url) {
    this.url = url;
    this.socket = null;
    this.listeners = new Set();
    this.closed = false;
    this.pingTimer = null;
  }

  /**
   * Apre il collegamento; si risolve quando è pronto
   */
  connect() {
    return new Promise((resolve, reject) => {
      let socket;
      try {
        socket = new WebSocket(this.url);
      } catch (e) {
        reject(e);
        return;
      }
      this.socket = socket;
      let opened = false;
      socket.onopen = () => {
        opened = true;
        // Alcuni servizi chiudono i collegamenti muti: un segno di vita ogni tanto
        this.pingTimer = setInterval(() => this.send({ t: 'ping' }), PING_EVERY_MS);
        resolve(this);
      };
      socket.onerror = () => {
        if (!opened) reject(new Error('Server non raggiungibile'));
      };
      socket.onclose = () => {
        clearInterval(this.pingTimer);
        if (!opened) {
          reject(new Error('Server non raggiungibile'));
          return;
        }
        if (!this.closed) {
          this.closed = true;
          this.emit({ t: 'disconnected' });
        }
      };
      socket.onmessage = (event) => {
        let message = null;
        try {
          message = JSON.parse(event.data);
        } catch (e) {
          return;
        }
        if (message && typeof message.t === 'string') this.emit(message);
      };
    });
  }

  send(message) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  /**
   * @param {(message: object) => void} listener
   * @returns {() => void} toglie l'ascoltatore
   */
  onMessage(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(message) {
    [...this.listeners].forEach(listener => listener(message));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pingTimer);
    this.listeners.clear();
    if (this.socket) this.socket.close();
  }
}
