import { SOUND_CATEGORIES, SoundStore, mergeSoundLists, validateSoundFile } from '../managers/SoundStore.js';

/**
 * Pannello "Esclamazioni": per ogni categoria di suoni si possono
 * ascoltare, aggiungere (caricare), sostituire e togliere i file.
 * Le modifiche restano in questo browser (vedi SoundStore.js);
 * "Ripristina suoni originali" annulla tutto.
 *
 * È un pannello HTML sopra il gioco: per scegliere file dal computer
 * serve comunque il selettore del browser.
 */
const STYLE_ID = 'sound-panel-style';
const STYLE = `
#sound-panel { position: fixed; inset: 0; z-index: 2000; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,0.6); font-family: Arial, sans-serif; }
#sound-panel .sp-box { background: #1a1a2e; color: #fff; border: 3px solid #ffd700; border-radius: 10px;
  width: min(760px, calc(100vw - 32px)); max-height: calc(100vh - 48px); display: flex; flex-direction: column; }
#sound-panel header { padding: 14px 18px 8px; }
#sound-panel h2 { margin: 0 0 4px; color: #ffd700; font-size: 24px; }
#sound-panel .sp-hint { margin: 0; color: #bbb; font-size: 13px; }
#sound-panel .sp-body { overflow-y: auto; padding: 0 18px; }
#sound-panel section { border-top: 1px solid #333; padding: 10px 0; }
#sound-panel h3 { margin: 0 0 6px; font-size: 16px; color: #ffe680; }
#sound-panel ul { list-style: none; margin: 0 0 8px; padding: 0; }
#sound-panel li { display: flex; align-items: center; gap: 8px; padding: 3px 0; flex-wrap: wrap; }
#sound-panel .sp-name { flex: 1 1 180px; overflow-wrap: anywhere; }
#sound-panel .sp-tag { font-size: 11px; padding: 1px 6px; border-radius: 8px; background: #333; color: #ccc; }
#sound-panel .sp-tag.mine { background: #2d5a27; color: #cfc; }
#sound-panel .sp-empty { color: #ff9966; font-size: 13px; }
#sound-panel button { background: #333; color: #fff; border: 1px solid #666; border-radius: 5px;
  padding: 4px 10px; cursor: pointer; font-size: 13px; }
#sound-panel button:hover { border-color: #ffd700; }
#sound-panel button.sp-add { background: #2d5a27; }
#sound-panel button.sp-danger { background: #5a2727; }
#sound-panel footer { display: flex; gap: 10px; justify-content: space-between; align-items: center;
  padding: 12px 18px; border-top: 1px solid #333; flex-wrap: wrap; }
#sound-panel .sp-status { flex: 1 1 200px; font-size: 13px; color: #ffd700; min-height: 1em; }
#sound-panel .sp-status.error { color: #ff7777; }
`;

export class SoundPanel {
  /**
   * @param {object} options
   * @param {SoundStore} [options.store]
   * @param {object} options.manifest - contenuto di sounds.json
   * @param {AudioContext} [options.audioContext] - per controllare che i file siano audio veri
   * @param {Function} [options.onClose] - chiamata alla chiusura (con changed = true se è cambiato qualcosa)
   */
  constructor({ store, manifest, audioContext, onClose }) {
    this.store = store || (SoundStore.isAvailable() ? new SoundStore() : null);
    this.manifest = manifest;
    this.audioContext = audioContext || null;
    this.onClose = onClose;
    this.changed = false;
    this.root = null;
    this.preview = null;
    this.confirmReset = false;
    this.onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      }
    };
  }

  async open() {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    this.root = document.createElement('div');
    this.root.id = 'sound-panel';
    this.root.innerHTML = `
      <div class="sp-box" role="dialog" aria-label="Esclamazioni">
        <header>
          <h2>🔊 Esclamazioni</h2>
          <p class="sp-hint">Aggiungi, sostituisci o togli i suoni del gioco (.wav, .mp3, .ogg, massimo 3 MB).
          Restano salvati in questo browser; gli originali non vengono cancellati.</p>
        </header>
        <div class="sp-body"></div>
        <footer>
          <button class="sp-danger" data-action="reset">Ripristina suoni originali</button>
          <span class="sp-status" aria-live="polite"></span>
          <button data-action="close">Chiudi (ESC)</button>
        </footer>
      </div>`;
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    this.root.querySelector('[data-action="close"]').addEventListener('click', () => this.close());
    this.root.querySelector('[data-action="reset"]').addEventListener('click', () => this.resetAll());
    document.addEventListener('keydown', this.onKeyDown, true);
    document.body.appendChild(this.root);

    if (!this.store) {
      this.setStatus('Questo browser non permette di salvare suoni.', true);
    }
    await this.render();
  }

  close() {
    if (!this.root) return;
    this.stopPreview();
    document.removeEventListener('keydown', this.onKeyDown, true);
    this.root.remove();
    this.root = null;
    if (this.onClose) this.onClose(this.changed);
  }

  setStatus(text, isError = false) {
    if (!this.root) return;
    const status = this.root.querySelector('.sp-status');
    status.textContent = text;
    status.classList.toggle('error', isError);
  }

  async loadState() {
    if (!this.store) return { customs: [], hidden: [] };
    const [customs, hidden] = await Promise.all([this.store.getCustomSounds(), this.store.getHiddenDefaults()]);
    return { customs, hidden };
  }

  async render() {
    if (!this.root) return;
    let state;
    try {
      state = await this.loadState();
    } catch (error) {
      this.setStatus('Non riesco a leggere i suoni salvati nel browser.', true);
      state = { customs: [], hidden: [] };
    }
    this.customs = new Map(state.customs.map(c => [c.id, c]));
    const lists = mergeSoundLists(this.manifest, state.hidden, state.customs);
    const body = this.root.querySelector('.sp-body');
    body.innerHTML = '';

    for (const category of SOUND_CATEGORIES) {
      const section = document.createElement('section');
      const title = document.createElement('h3');
      title.textContent = category.label;
      section.appendChild(title);

      const list = document.createElement('ul');
      for (const entry of lists[category.id]) list.appendChild(this.renderEntry(entry));
      section.appendChild(list);

      if (lists[category.id].length === 0) {
        const empty = document.createElement('p');
        empty.className = 'sp-empty';
        empty.textContent = 'Nessun suono: in questi casi non si sente nulla.';
        section.appendChild(empty);
      }

      const add = document.createElement('button');
      add.className = 'sp-add';
      add.textContent = '+ Aggiungi suoni';
      add.addEventListener('click', () => this.pickFiles(true, files => this.addFiles(category.id, files)));
      section.appendChild(add);
      body.appendChild(section);
    }
  }

  renderEntry(entry) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'sp-name';
    name.textContent = entry.name;
    const tag = document.createElement('span');
    tag.className = entry.source === 'custom' ? 'sp-tag mine' : 'sp-tag';
    tag.textContent = entry.source === 'custom' ? 'tuo' : 'originale';

    const play = this.button('▶ Ascolta', () => this.playEntry(entry));
    const replace = this.button('Sostituisci', () => this.pickFiles(false, files => this.replaceEntry(entry, files[0])));
    const remove = this.button('Togli', () => this.removeEntry(entry));
    remove.classList.add('sp-danger');
    if (!this.store) { replace.disabled = true; remove.disabled = true; }

    item.append(name, tag, play, replace, remove);
    return item;
  }

  button(text, onClick) {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  pickFiles(multiple, onPicked) {
    if (!this.store) return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'audio/*,.wav,.mp3,.ogg';
    picker.multiple = multiple;
    picker.onchange = () => {
      const files = Array.from(picker.files || []);
      if (files.length > 0) onPicked(files);
    };
    picker.click();
  }

  /**
   * Legge un file e controlla che sia un audio che il browser sa suonare
   * @returns {Promise<{data: ArrayBuffer} | {error: string}>}
   */
  async readSound(file) {
    const invalid = validateSoundFile(file);
    if (invalid) return { error: invalid };
    const data = await file.arrayBuffer();
    if (this.audioContext) {
      try {
        await this.audioContext.decodeAudioData(data.slice(0));
      } catch (e) {
        return { error: `"${file.name}" non si riesce a suonare: è un file audio valido?` };
      }
    }
    return { data };
  }

  async addFiles(categoryId, files) {
    const errors = [];
    let added = 0;
    for (const file of files) {
      const result = await this.readSound(file);
      if (result.error) { errors.push(result.error); continue; }
      await this.store.addCustomSound(categoryId, file.name, file.type || '', result.data);
      added++;
    }
    if (added > 0) this.changed = true;
    const done = added === 1 ? 'Aggiunto 1 suono.' : `Aggiunti ${added} suoni.`;
    this.setStatus(errors.length ? [done, ...errors].join(' · ') : done, errors.length > 0);
    await this.render();
  }

  async replaceEntry(entry, file) {
    const result = await this.readSound(file);
    if (result.error) {
      this.setStatus(result.error, true);
      return;
    }
    if (entry.source === 'custom') {
      await this.store.replaceCustomSound(entry.id, file.name, file.type || '', result.data);
    } else {
      // Un originale non si cancella: si nasconde e il nuovo file entra in fondo alla lista
      await this.store.hideDefault(entry.category, entry.file);
      await this.store.addCustomSound(entry.category, file.name, file.type || '', result.data);
    }
    this.changed = true;
    this.setStatus(`"${entry.name}" sostituito con "${file.name}".`);
    await this.render();
  }

  async removeEntry(entry) {
    if (entry.source === 'custom') await this.store.removeCustomSound(entry.id);
    else await this.store.hideDefault(entry.category, entry.file);
    this.changed = true;
    this.setStatus(`"${entry.name}" tolto.`);
    await this.render();
  }

  async resetAll() {
    if (!this.store) return;
    // Doppio clic di conferma, senza finestre del browser
    if (!this.confirmReset) {
      this.confirmReset = true;
      this.setStatus('Clicca di nuovo "Ripristina" per togliere tutti i tuoi suoni.', true);
      setTimeout(() => { this.confirmReset = false; }, 4000);
      return;
    }
    this.confirmReset = false;
    await this.store.resetAll();
    this.changed = true;
    this.setStatus('Rimessi i suoni originali.');
    await this.render();
  }

  playEntry(entry) {
    this.stopPreview();
    let url = entry.url;
    let revoke = false;
    if (entry.source === 'custom') {
      const custom = this.customs.get(entry.id);
      if (!custom) return;
      url = URL.createObjectURL(new Blob([custom.data], { type: custom.type || 'audio/wav' }));
      revoke = true;
    }
    const audio = new Audio(url);
    audio.onended = () => { if (revoke) URL.revokeObjectURL(url); };
    audio.play().catch(() => this.setStatus(`Non riesco a suonare "${entry.name}".`, true));
    this.preview = audio;
  }

  stopPreview() {
    if (this.preview) {
      this.preview.pause();
      this.preview = null;
    }
  }
}
