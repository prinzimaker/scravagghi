import { OnlineConnection, onlineServerUrl, roomInviteLink } from '../net/OnlineConnection.js';
import { normalizeRoomCode } from '../net/roomCode.js';

/**
 * Pannello "Gioca online" (HTML sopra il gioco).
 *
 * - "Crea una stanza": il server dà un codice di 4 lettere e un link da
 *   mandare all'amico. Chi crea gioca con il Team Verde e sceglie la mappa.
 * - "Entra": si scrive il codice ricevuto (o si apre il link). Si gioca con il Team Rosso.
 *
 * Quando tutti e due sono nella stanza il pannello si chiude e chiama
 * onStart({ connection, localTeam, seed, code }).
 */
const STYLE_ID = 'online-panel-style';
const STYLE = `
#online-panel { position: fixed; inset: 0; z-index: 2000; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,0.6); font-family: Arial, sans-serif; }
#online-panel .op-box { background: #1a1a2e; color: #fff; border: 3px solid #ffd700; border-radius: 10px;
  width: min(520px, calc(100vw - 32px)); padding: 18px 22px; box-sizing: border-box; }
#online-panel h2 { margin: 0 0 6px; color: #ffd700; font-size: 26px; }
#online-panel p { margin: 6px 0; color: #ccc; font-size: 15px; line-height: 1.4; }
#online-panel .op-row { display: flex; gap: 10px; align-items: center; margin: 14px 0; flex-wrap: wrap; }
#online-panel button { background: #2d5a27; color: #fff; border: 1px solid #6a6; border-radius: 6px;
  padding: 9px 16px; cursor: pointer; font-size: 16px; font-weight: bold; }
#online-panel button:hover { border-color: #ffd700; }
#online-panel button.op-secondary { background: #333; border-color: #666; font-weight: normal; }
#online-panel button:disabled { opacity: 0.5; cursor: default; }
#online-panel input { font-size: 22px; width: 5.5em; padding: 6px 10px; text-transform: uppercase;
  letter-spacing: 0.2em; border-radius: 6px; border: 1px solid #666; background: #111; color: #fff; }
#online-panel .op-code { font-size: 44px; font-weight: bold; letter-spacing: 0.25em; color: #ffd700;
  text-align: center; margin: 8px 0; }
#online-panel .op-link { width: 100%; font-size: 13px; letter-spacing: 0; text-transform: none; }
#online-panel .op-status { min-height: 1.3em; color: #ffd700; font-size: 15px; }
#online-panel .op-status.error { color: #ff7777; }
#online-panel .op-or { color: #888; font-size: 13px; }
`;

export class OnlinePanel {
  /**
   * @param {object} options
   * @param {(game: {connection, localTeam:number, seed:number, code:string}) => void} options.onStart
   * @param {() => void} [options.onClose] - chiuso senza iniziare
   * @param {string} [options.joinCode] - entra subito in questa stanza (link ricevuto)
   */
  constructor({ onStart, onClose, joinCode }) {
    this.onStart = onStart;
    this.onCloseCb = onClose;
    this.joinCode = joinCode ? normalizeRoomCode(joinCode) : '';
    this.root = null;
    this.connection = null;
    this.started = false;
    // ESC chiude il pannello; i tasti scritti nel pannello non arrivano al gioco
    this.onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    };
    this.onPanelKeyDown = (event) => {
      event.stopPropagation();
      this.onKeyDown(event);
    };
  }

  open() {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    this.root = document.createElement('div');
    this.root.id = 'online-panel';
    this.root.addEventListener('keydown', this.onPanelKeyDown);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKeyDown);

    if (!onlineServerUrl()) {
      this.render(`
        <h2>🌐 Gioca online</h2>
        <p>Il gioco online non è ancora attivo su questo sito: manca l'indirizzo del server.</p>
        <div class="op-row"><button class="op-secondary" data-act="close">Chiudi</button></div>`);
      return;
    }
    if (this.joinCode) {
      this.join(this.joinCode);
    } else {
      this.showChoice();
    }
  }

  render(html) {
    this.root.innerHTML = `<div class="op-box" role="dialog" aria-label="Gioca online">${html}</div>`;
    this.root.querySelectorAll('[data-act]').forEach(el => {
      el.addEventListener('click', () => this.action(el.dataset.act));
    });
  }

  action(act) {
    if (act === 'close') this.close();
    else if (act === 'create') this.create();
    else if (act === 'join') this.join(this.root.querySelector('input[name=code]').value);
    else if (act === 'back') {
      this.disconnect();
      this.showChoice();
    } else if (act === 'copy') this.copyLink();
  }

  showChoice(error = '') {
    this.render(`
      <h2>🌐 Gioca online</h2>
      <p>Sfida un amico su un altro computer. Uno crea la stanza e manda il codice, l'altro entra.</p>
      <div class="op-row"><button data-act="create">Crea una stanza</button>
        <span class="op-or">giochi con il Team Verde</span></div>
      <div class="op-row">
        <input name="code" maxlength="4" placeholder="ABCD" autocomplete="off" spellcheck="false" aria-label="Codice stanza">
        <button data-act="join">Entra</button>
        <span class="op-or">giochi con il Team Rosso</span>
      </div>
      <div class="op-status ${error ? 'error' : ''}">${escapeHtml(error)}</div>
      <div class="op-row"><button class="op-secondary" data-act="close">Indietro (ESC)</button></div>`);
    const input = this.root.querySelector('input[name=code]');
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.join(input.value);
    });
    input.focus();
  }

  status(text, isError = false) {
    const el = this.root && this.root.querySelector('.op-status');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', isError);
  }

  async connect() {
    this.disconnect();
    const connection = new OnlineConnection(onlineServerUrl());
    this.connection = connection;
    await connection.connect();
    this.unsubscribe = connection.onMessage(message => this.onMessage(message));
    return connection;
  }

  async create() {
    this.render(`<h2>🌐 Crea una stanza</h2><div class="op-status">Collegamento al server…</div>
      <div class="op-row"><button class="op-secondary" data-act="back">Annulla</button></div>`);
    try {
      const connection = await this.connect();
      connection.send({ t: 'create' });
    } catch (e) {
      this.showChoice('Server non raggiungibile. Riprova tra poco.');
    }
  }

  async join(rawCode) {
    const code = normalizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.showChoice('Il codice è di 4 lettere');
      return;
    }
    this.render(`<h2>🌐 Entra nella stanza ${code}</h2><div class="op-status">Collegamento al server…</div>
      <div class="op-row"><button class="op-secondary" data-act="back">Annulla</button></div>`);
    try {
      const connection = await this.connect();
      connection.send({ t: 'join', code });
      this.code = code;
    } catch (e) {
      this.showChoice('Server non raggiungibile. Riprova tra poco.');
    }
  }

  onMessage(message) {
    switch (message.t) {
      case 'created':
        this.code = message.code;
        this.link = roomInviteLink(message.code);
        this.render(`
          <h2>🌐 La tua stanza</h2>
          <p>Manda all'amico questo codice (deve scegliere "Gioca online" e poi "Entra"):</p>
          <div class="op-code">${escapeHtml(message.code)}</div>
          <p>oppure questo link:</p>
          <div class="op-row"><input class="op-link" readonly value="${escapeHtml(this.link)}">
            <button class="op-secondary" data-act="copy">Copia link</button></div>
          <div class="op-status">Aspetto che entri l'avversario…</div>
          <div class="op-row"><button class="op-secondary" data-act="back">Chiudi la stanza</button></div>`);
        break;
      case 'peerJoined': {
        // Chi crea la stanza sceglie la mappa
        const seed = 1 + Math.floor(Math.random() * 999999999);
        this.connection.send({ t: 'start', seed });
        this.start(0, seed);
        break;
      }
      case 'joined':
        this.status('Entrato! Si comincia…');
        break;
      case 'start':
        if (Number.isFinite(message.seed)) this.start(1, message.seed);
        break;
      case 'error':
        this.disconnect();
        this.showChoice(message.text || 'Errore');
        break;
      case 'peerLeft':
        this.status('L\'avversario è uscito', true);
        break;
      case 'disconnected':
        this.showChoice('Collegamento con il server perso');
        break;
      default:
        break;
    }
  }

  start(localTeam, seed) {
    const connection = this.connection;
    this.connection = null; // ora appartiene alla partita
    if (this.unsubscribe) this.unsubscribe();
    this.started = true;
    this.remove();
    this.onStart({ connection, localTeam, seed, code: this.code });
  }

  copyLink() {
    const input = this.root.querySelector('.op-link');
    const done = () => this.status('Link copiato. Aspetto che entri l\'avversario…');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(this.link).then(done, () => {
        input.select();
        document.execCommand('copy');
        done();
      });
    } else {
      input.select();
      document.execCommand('copy');
      done();
    }
  }

  disconnect() {
    if (this.connection) this.connection.close();
    this.connection = null;
  }

  remove() {
    window.removeEventListener('keydown', this.onKeyDown);
    if (this.root) this.root.remove();
    this.root = null;
  }

  close() {
    this.disconnect();
    this.remove();
    if (!this.started && this.onCloseCb) this.onCloseCb();
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
