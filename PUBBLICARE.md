# 📦 Pubblicare Scravagghi

> Scravagghi is a open source game by Aldo Prinzi

Il gioco gira tutto nel browser: non serve un server. La versione da distribuire è una
cartella di file statici (`client/dist/`) che si può mettere su qualsiasi sito.

## 1. Preparare la build

```bash
cd client
npm ci          # solo la prima volta (o dopo un aggiornamento delle dipendenze)
npm test        # facoltativo: controlla regole e simulazione
npm run build   # crea client/dist/
```

`npm run build` rigenera da solo l'elenco dei suoni (`public/sounds/sounds.json`) prima di
creare la build.

Dentro `client/dist/` ci sono:

- `index.html`: la pagina del gioco
- `assets/`: il codice del gioco (Phaser compreso)
- `sounds/`: tutti i suoni

I percorsi sono relativi, quindi la cartella funziona sia alla radice di un sito
(`https://esempio.it/`) sia in una sottocartella (`https://esempio.it/giochi/scravagghi/`).

Nella build il riquadro di debug (FPS, angolo...) non compare: si vede solo con `npm run dev`.

## 2. Provare la build sul proprio computer

```bash
cd client
npm run preview
```

e aprire l'indirizzo che compare (di solito <http://localhost:4173/>).

Aprire `dist/index.html` con un doppio clic **non** funziona: il browser blocca il caricamento
dei suoni da file locali. Serve sempre un piccolo server web, come `npm run preview`.

## 3. GitHub Pages (scelta attuale)

Il gioco si pubblica da solo su **<https://prinzimaker.github.io/scravagghi/>**
con il workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml): a ogni modifica
di `main` GitHub esegue i test, fa la build e pubblica `client/dist/`.
Se un test fallisce, il sito resta alla versione precedente.

Da fare **una volta sola** nelle impostazioni del repository:

1. Aprire <https://github.com/prinzimaker/scravagghi/settings/pages>
2. In **Build and deployment**, alla voce **Source**, scegliere **GitHub Actions**
3. Aprire la scheda **Actions**, scegliere "Pubblica su GitHub Pages" e premere **Run workflow**
   (oppure aspettare la prossima modifica di `main`)

Dopo un paio di minuti il gioco è online. Lo stato di ogni pubblicazione si vede nella scheda Actions.

> Il gioco online (1 contro 1) ha bisogno anche di un piccolo server: vedi [ONLINE.md](ONLINE.md).

## 4. Altri posti dove pubblicarla

Tutte queste strade sono gratuite. Basta caricare il **contenuto** di `client/dist/`.

| Dove | Come | Indirizzo che ottieni |
|---|---|---|
| **GitHub Pages** | Un workflow GitHub Actions fa la build a ogni modifica di `main` e la pubblica | `https://prinzimaker.github.io/scravagghi/` |
| **itch.io** | Comprimere il contenuto di `dist/` in uno zip (con `index.html` in cima, non dentro una cartella), creare un progetto di tipo "HTML" e caricare lo zip | `https://<utente>.itch.io/scravagghi` |
| **Netlify / Cloudflare Pages** | Collegare il repository; comando di build `npm run build`, cartella del progetto `client`, cartella da pubblicare `client/dist` | un sottodominio gratuito o un dominio proprio |
| **Un sito proprio** | Copiare il contenuto di `dist/` via FTP o simili in una cartella del sito | quello del sito |

### Note per itch.io

- Dimensioni della finestra consigliate: **1200 × 600** (il gioco si adatta comunque).
- Attivare "Fullscreen button" se si vuole il pulsante a schermo intero.
- Lo zip si crea così (da `client/`): `cd dist && zip -r ../scravagghi-web.zip . && cd ..`

## Cosa resta nel browser del giocatore

I suoni aggiunti dal giocatore nel pannello "Esclamazioni" restano salvati nel suo browser
(IndexedDB) e sono legati all'indirizzo del sito: se il gioco cambia indirizzo, il giocatore
riparte dai suoni originali.
