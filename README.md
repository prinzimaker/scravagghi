![SCRAVAGGHI](https://github.com/prinzimaker/scravagghi/blob/main/img/scravagghi.png)

# 🪲 Scravagghi

> **Scravagghi is a open source game by Aldo Prinzi**

**Scravagghi** è un *artillery game* a turni ambientato in un giardino ostile e vivo, dove scarabei stercorari combattono una guerra brutale usando armi improvvisate, terreno deformabile, trappole casuali e un sistema audio fortemente personalizzabile.

Il terreno non è neutrale.  
La gravità non perdona.  
Le formiche osservano.

---

> **Nota:** questo documento descrive il gioco *come è progettato*. Oggi esiste un prototipo
> giocabile nel browser (2 contro 2 sullo stesso computer): cosa fa davvero e come avviarlo è in
> [client/README.md](client/README.md); cosa manca è in [Stato del Progetto](#-stato-del-progetto).

---

## 🎮 Core Concept

- **Genere:** Artillery Game / Turn-Based Strategy
- **Ispirazioni:** Worms, Scorched Earth, Pocket Tanks
- **Ambientazione:** Giardino (aiuole, fiumi, cunicoli, burroni)
- **Protagonisti:** Scarabei stercorari (*scravagghi*)
- **Tono:** Tattico, ironico, crudele

---

## 🧠 Gameplay Overview

### Turn-Based Artillery
- Il gioco si svolge a turni
- Ogni turno il giocatore controlla **uno scarabeo**
- Le azioni consumano **Punti Azione (PA)**

Azioni principali:
- Muoversi
- Saltare
- Scavare / modellare il terreno
- Preparare un’arma
- Attaccare
- Usare enhancing
- Mettersi in guardia

---

## 🎬 Come si gioca (animazione iniziale)

La schermata iniziale è una partita dimostrativa che si gioca da sola, in loop e con i suoni del gioco a 3/4 del volume, con una didascalia per ogni cosa: squadre, tempo del turno, camminare (← →), saltare (C), mirare (↑ ↓), caricare e lanciare (SPAZIO), scegliere l'arma (INVIO), bomba a mano, dinamite, bazooka, casse, bomba a grappolo e i suoni (ognuno li personalizza dalla voce 5 del menu, "Esclamazioni", di cui si vede la schermata). Alla fine gli scarabei giocano da soli per 20 secondi, senza didascalie, poi la spiegazione ricomincia. Clic o INVIO aprono il menu. I browser non fanno suonare una pagina finché non la si tocca: alla prima apertura l'animazione è muta e in basso a destra c'è "🔈 Accendi i suoni", che accende l'audio senza uscire.

### Sul telefono (comandi touch)

Su smartphone e tablet il gioco va a tutto schermo e si gioca in orizzontale (in verticale chiede di girare il telefono). La tastiera resta com'era; col dito:

- **trascina di lato**: lo scarafaggio cammina da quella parte (conta dove sta il dito rispetto a dove l'hai appoggiato; torna al punto di partenza e si ferma);
- **tocco veloce** (meno di 0,2 s): salto, anche da fermo; mentre cammini puoi saltare toccando con un secondo dito;
- **pulsante "Armi"** in basso a destra: apre la scelta dell'arma; tocca l'arma che vuoi, o tocca fuori per chiudere;
- **trascina in su** (o in diagonale in su): mira. Il cerchietto giallo è il **vertice** della curva, cioè il punto più alto del tiro, e segue il dito; più in alto e più lontano = tiro più forte. Il bazooka segue solo la direzione; la dinamite fa un arco corto (trascinando appena la si lancia vicinissimo);
- **solleva il dito**: parte il colpo. Per annullare riporta il dito vicino a dove l'hai appoggiato e sollevalo.

Il dito deve spostarsi di almeno 16 px prima che il gioco decida se cammini o miri; la direzione del primo trascinamento sceglie e resta quella finché non alzi il dito. A fine livello i comandi diventano pulsanti. Per provare i gesti dal computer col mouse: `?touch=1` nell'indirizzo (`?touch=0` li spegne).

Il copione è in `client/src/sim/HowToPlayScript.js` (senza Phaser, provato da `npm test`), la grafica in `client/src/scenes/HowToPlayScene.js`. La scena si può riusare dove si aspetta (per esempio una sala d'attesa): `this.scene.launch('HowToPlayScene', { prompt: 'In attesa…', exitOnInput: false })` e poi `this.scene.stop('HowToPlayScene')`.

---

## 🪲 Movimento e Fisica degli Scarabei

Gli scarabei si muovono in modo **credibile e ispirato alla realtà**:

- Camminata lenta e pesante
- Difficoltà sui pendii
- Scivolamento su fango o sabbia
- Possibilità di **saltare**
  - salto corto
  - atterraggio instabile
  - rischio ribaltamento

Se uno scarabeo cade:
- può rimanere **capovolto**
- se non riesce a raddrizzarsi:
  - viene aggredito e divorato dalle formiche
  - viene eliminato dal gioco

> Muoversi è sempre una scelta tattica rischiosa.

---

## ❤️ Vita ed Eliminazione

- Ogni scarabeo ha **100 punti vita**
- Il danno dipende da:
  - arma
  - precisione
  - distanza
  - ambiente
- Eliminazione immediata se:
  - cade in acqua (trascinato via)
  - cade in un burrone
  - resta capovolto troppo a lungo

---

## 🌍 Terreno, Ambiente e Trappole

### Terreno Deformabile
- Cumuli di terra
- Crateri
- Cunicoli
- Collassi improvvisi: la terra rimasta sospesa cade, e se cade addosso a uno scarabeo lo schiaccia (50% di vita per ogni "volume-scarabeo" di terra, almeno un volume)
- Rocce di marmo sepolte: resistono di più alle esplosioni; quando restano scoperte cadono, scivolano e rotolano giù come massi e schiacciano chi trovano (100% di vita per ogni volume-scarabeo di roccia). Con la pioggia scivolano sul fango. Dettagli in [REGOLE.md](REGOLE.md)

### Superfici
- Terra asciutta
- Fango (scivoloso)
- Sabbia mobile
- Pietra (rimbalzi)
- Erba

### Trappole Casuali
Ogni mappa contiene trappole generate casualmente:
- Bombette interrate
- Pozze di fango viscoso
- Sabbie mobili
- Trappole improvvisate
- Formicai aggressivi

Le trappole possono:
- infliggere danno
- immobilizzare
- ribaltare lo scarabeo
- modificare il terreno

---

## 🔫 Armi

La palla di cacca è solo l’inizio.

Armi disponibili (esempi):
- Palla di cacca (base e varianti)
- Bombetta
- Dinamite
- Bombardamento
- Fucile
- Mine
- Cariche da scavo

Ogni arma ha:
- danno
- raggio
- knockback
- rischio per chi la usa

> Le armi sono potenti, ma raramente sicure.

---

## ⬆️ Enhancing (con Controindicazioni)

Ogni enhancing fornisce vantaggi chiari ma introduce **nuove vulnerabilità**.

### Esempi

#### 🪽 Ali
- ✔ Attacco dall’alto
- ✔ Ignora coperture
- ✖ Non può atterrare
- ✖ Cade sempre
- ✖ Se cade di schiena → formiche

#### 🌀 Teletrasporto
- ✔ Spostamento istantaneo
- ✔ Utile per attacco o fuga
- ✖ Destinazione parzialmente imprevedibile
- ✖ Rischio di:
  - caduta
  - acqua
  - burrone
  - trappole

#### 🧱 Corazza
- ✔ Riduce i danni
- ✖ Aumenta il peso
- ✖ Maggior rischio di scivolare

---

## 🔊 Sistema Audio: Lamenti, Morte e Personalizzazione

L’audio è una **caratteristica fondamentale** di Scravagghi.

Ogni colpo e ogni morte sono accompagnati da suoni che comunicano chiaramente **quanto dolore è stato inflitto**.

### 📂 Struttura dei File Sonori

Tutti i suoni sono contenuti in una specifica cartella:

```

( vedi dev/sounds.md ) 

```

Struttura completa:

```

/suoni
  ├── byte
  ├── frust
  └── kill

```

- **byte: ferire** → colpi non letali  
- **kill: uccidere** → colpi fatali  
- **frust: frustrazione** → colpo errato, tempo scaduto

Ogni cartella può contenere **più file audio**.

La cartella byte, ha sottocartelle per definire il suono dipendentemente dall'intensità del colpo subìto

Esempio:
```

/sounds/byte/med/
              ├── ahio.wav
              └── mannaggia.wav

```

Quando uno scarabeo viene colpito con intensità **media**, il gioco seleziona **randomicamente** uno dei file presenti nella cartella.

---

### 🪲 Lamenti e Suoni di Morte

- Ogni colpo genera un lamento
- Ogni morte genera un suono dedicato
- Il file audio dipende da:
  - evento (ferire / uccidere)
  - intensità del colpo (basso / medio / alto)
- La scelta del file è **casuale** tra quelli disponibili

Questo sistema:
- migliora il feedback di gioco
- rende ogni partita diversa
- permette modding, meme e doppiaggi personalizzati

> In Scravagghi il dolore non è solo visibile.  
> È udibile.

---

## 🗺️ Livelli

- Mappe statiche e semi-procedurali
- Fronti contrapposti separati da:
  - fiumi
  - burroni
  - zone instabili
- Biomi:
  - aiuole
  - fango
  - cunicoli
  - formicai

Ogni livello introduce:
- nuove trappole
- nuove superfici
- nuovi rischi ambientali

---

## 🏆 Condizioni di Vittoria e Punteggio

- Un livello lo vince la squadra che elimina tutti gli scarabei del team avversario
- Si gioca una **serie di livelli**: si va al livello successivo **solo vincendo**, su un campo nuovo, e il **punteggio delle
  squadre continua** (anche negativo), finché qualcuno smette o finisce le vite
- Ogni giocatore ha **3 vite**: ogni livello perso ne toglie una; in alcune casse nascoste c'è una vita in più
- Alcune armi arrivano più avanti: razzi dal livello 3, palloncini dal 5, forza mentale dal 7
- Le armi **non si ricaricano** tra un livello e l'altro: restano i colpi avanzati, altri si trovano nelle casse
- Punti: +100 per ogni 1% di vita tolta a un avversario, +500 per ogni avversario ucciso,
  -1 per ogni passo di gioco camminato, -5 per ogni salto
- A ogni fine livello c'è un riepilogo (punti del livello e totali) con le scelte: prossimo livello,
  rivedi, salva la registrazione del livello, smetti
- Chi finisce le vite perde la serie; se invece qualcuno smette la vince la squadra con **più punti in totale**

Dettagli in [REGOLE.md](REGOLE.md#-livelli-in-sequenza).

Modalità future:
- controllo territorio
- obiettivi ambientali
- sopravvivenza

---

## 🛠️ Architettura del Gioco

**Client-Heavy Architecture**: tutta la logica di gioco vive nel browser.

### Client (Phaser 3)
- Game State Manager
- Physics & Ballistics (custom)
- Terrain Deformabile (bitmap mask)
- Collision Detection
- Damage Calculator
- Audio System (seed-based)
- Rendering & Animations

### Server (Node.js)
- WebSocket Relay (sincronizzazione turni)
- REST API (auth, tornei, replay)
- PostgreSQL Database
- Stripe Integration
- Replay Storage (Cloudflare R2/S3)

Vedi **ARCHITECTURE.md** per dettagli completi.

---

## 🎬 Replay System

**Feature rivoluzionaria:** ogni partita è automaticamente salvata come replay.

### Come Funziona
Il server logga ogni comando in sequenza. I replay sono file leggerissimi (3-8 KB compressi) che il client riesegue deterministicamente.

### Features
- **Replay partite**: rivedi le tue partite (Premium)
- **Clip creation**: crea clip di max 60s e condividi (Premium)
- **Statistiche avanzate**: heatmap, accuracy, damage (Premium+)
- **Tutorial interattivi**: con annotazioni pause/slow-mo (Premium+)
- **Controlli**: play/pause, speed (0.25x-8x), seek, frame-by-frame

Vedi **REPLAY_SYSTEM.md** per dettagli.

---

## 💰 Modello di Business

### Tier Utenti

**FREE**
- ✅ Partite casual illimitate
- ✅ Mappe base (3-5)
- ✅ Armi standard

**PREMIUM (€4.99/mese)**
- ✅ Replay proprie partite (30 giorni)
- ✅ Creazione clip + share
- ✅ Custom sound pack
- ✅ Stats avanzate
- ✅ Tornei premium gratuiti

**PREMIUM+ (€6.99/mese)**
- ✅ Replay storici illimitati
- ✅ Tutorial creation tools
- ✅ Analytics completi
- ✅ Frame-by-frame playback

### Tornei a Pagamento
- Entry fee: €2-20
- Prize pool: 70% distribuito (50/30/20)
- Replay pubblici automatici

Vedi **MONETIZATION.md** per dettagli.

---

## 📚 Documentazione Tecnica

- **client/README.md** - Prototipo attuale: avvio, controlli, regole implementate, struttura del codice
- **ARCHITECTURE.md** - Architettura client-server completa
- **REGOLE.md** - Regole di gioco dettagliate
- **TECH.md** - Stack tecnologico
- **REPLAY_SYSTEM.md** - Replay, clip, tutorial
- **MONETIZATION.md** - Business model
- **DEPLOYMENT.md** - Guida deploy server
- **database/schema.sql** - Schema PostgreSQL
- **dev/** - Design documents

---

## 🚧 Stato del Progetto

**Fase:** prototipo client giocabile; server, replay e monetizzazione solo progettati.

### Documentazione ✅
- [x] Game design completo
- [x] Architettura client-server
- [x] Replay system design
- [x] Monetizzazione e business model
- [x] Schema database
- [x] API endpoints design
- [x] Deployment strategy

### Milestone Implementazione
- [ ] Client Phaser 3 MVP
  - [x] Movimento e salto degli scarabei (camminata fluida, cadute, annegamento)
  - [x] Sistema di armi base (5 armi, casse di armi nascoste)
  - [x] Terreno deformabile
  - [x] Sistema audio
  - [ ] Punti azione, trappole, enhancing, vento
  - [ ] Stato di gioco deterministico (necessario per replay e multiplayer)
- [ ] Server Node.js (esiste solo una bozza in `server/src/api/replays.js`)
  - [ ] WebSocket relay
  - [ ] REST API
  - [ ] Database setup
- [ ] Replay System
  - [ ] Logging server-side
  - [ ] Replay player client
- [ ] Monetizzazione
  - [ ] Stripe integration
  - [ ] Tier system
- [ ] Vertical Slice giocabile (2v2) — oggi solo in locale sullo stesso computer
- [ ] Closed Beta
- [ ] Public Launch

---

## 🤝 Contribuire

Idee, suggerimenti e follia controllata sono benvenuti.

Apri una **Issue** o **Discussion** per:
- nuove armi
- nuove trappole
- nuovi suoni
- enhancing con pro/contro

---

## 📦 Giocare e pubblicare

Il gioco gira nel browser: **gioca su <https://prinzimaker.github.io/scravagghi/>**.
Per provarlo in locale: `cd client && npm ci && npm run dev`.
Per creare la versione da distribuire (`npm run build`) e per sapere dove pubblicarla
vedi [PUBBLICARE.md](PUBBLICARE.md).
Per giocare online 1 contro 1 (stanza con codice) e pubblicare il server gratuito su Cloudflare,
vedi [ONLINE.md](ONLINE.md).

---

## 📜 Licenza

MIT

Scravagghi is a open source game by Aldo Prinzi

---

## 🪲 Scravagghi

> Ogni colpo fa male.  
> Ogni urlo racconta una storia.  
> Nel giardino, nessuno muore in silenzio.
```

