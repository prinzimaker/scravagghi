# Scravagghi Client - Prototipo Standalone

Prototipo giocabile nel browser: partita 2 contro 2 sullo stesso computer (a turni, senza server).

> Questo file descrive **quello che il codice fa oggi**. Il design completo del gioco
> (punti azione, trappole, enhancing, server, replay) è in `../README.md`, `../REGOLE.md`
> e `../ARCHITECTURE.md`, ma in gran parte non è ancora implementato.

## 🚀 Requisiti

- **Node.js** 20.19 o superiore (oppure 22.12+), richiesto da Vite 7
- **npm**

## 📦 Installazione e avvio

```bash
cd client
npm install
npm run dev
```

Il gioco si apre nel browser su `http://localhost:3000`.

Aggiungendo `?seed=NUMERO` all'indirizzo (es. `http://localhost:3000/?seed=777`) la mappa,
le casse e il resto della generazione sono sempre gli stessi: utile per provare e confrontare.
Senza seed si usa l'ora corrente, quindi ogni partita è diversa.

### 🌧️ Tempo piovoso

Circa una partita su quattro si gioca sotto la pioggia: cielo coperto, nuvole grigie,
lampi sullo sfondo con il tuono che arriva dopo, gocce che schizzano sul terreno.
Lo decide il seed (stesso seed = stesso tempo, anche nei replay e online).
Il terreno bagnato è più molle: **la bomba a mano rimbalza più bassa e più corta**
(`WET_BOUNCE` in `src/sim/Weather.js`); il computer ne tiene conto quando mira.
Per provarlo: `?meteo=pioggia`, `?meteo=neve` o `?meteo=sereno` (solo nelle partite locali, e finisce
nel registro della partita; es. `?seed=42` piove già da solo). Pioggia e tuoni si
possono sostituire dal menu → 5 Esclamazioni.

### ❄️ Neve

Delle partite senza pioggia, circa una su cinque (`SNOW_CHANCE`) è innevata: cielo
bianco, fiocchi che scendono ondeggiando, terreno coperto di neve (i crateri mostrano la
terra sotto). Lo decide il seed come la pioggia. La bomba a mano rimbalza poco e poi
**scivola** lungo il terreno (`SNOW_SURFACE` in `src/sim/Weather.js`,
`Physics.slideStep`): gravità in discesa, attrito basso, vola giù dai bordi, torna
indietro contro le pareti. Per provarlo: `?meteo=neve` (es. `?seed=8` nevica già da solo).

### 🪨 Rocce di marmo e frane

Nella terra ci sono alcune rocce di marmo (`src/sim/Rocks.js`, valore 2 nella maschera
del terreno). Resistono di più alle esplosioni; quando restano scoperte cadono, scivolano
e rotolano; terra e marmo che cadono addosso schiacciano gli scarafaggi (regole e numeri
in `REGOLE.md`). Con la pioggia i massi scivolano sul fango (`ROCK_GROUND.mud`).

## 🎯 Come si gioca

### Modalità

All'avvio si vede subito il campo di gioco già disegnato (mappa, scarafaggi, titolo) con la scritta
**Clicca per giocare**. Un clic (oppure INVIO) apre il menu; nel menu **ESC** torna alla schermata iniziale.
Il menu chiede come giocare (tasti **1-4** o clic):

| Tasto | Modalità |
|-------|----------|
| **1** | Due giocatori sullo stesso PC (Verde contro Rosso, a turno sulla stessa tastiera) |
| **2** | Contro il computer, facile: usa solo la pallina di cacca e sbaglia spesso la mira |
| **3** | Contro il computer, medio: usa anche bomba a mano e bomba a grappolo, sbaglia meno |
| **4** | Contro il computer, difficile: usa anche il bazooka (e la bomba a grappolo), mira quasi perfetta |

Con il tasto **5** (o un clic sulla voce) si apre il pannello **Esclamazioni**: vedi sotto.

Contro il computer tu giochi con il Team Verde e il computer con il Team Rosso.
Nei turni del computer la tastiera non fa nulla: si vede il mirino che prende la mira e poi il colpo.
Il computer non usa la dinamite. Per saltare il menu: `?cpu=facile`, `?cpu=medio` o `?cpu=difficile` nell'URL.

### Controlli

| Tasto | Azione |
|-------|--------|
| **← →** | Cammina (anche durante la fuga dopo granata o dinamite) |
| **↑ ↓** | Cambia l'angolo di tiro |
| **C** | Salta |
| **SPAZIO** | Tieni premuto per caricare la potenza (2 s = massimo), rilascia per sparare |
| **INVIO** | Apre il selettore armi; ← → per scegliere, INVIO per confermare, ESC per annullare |
| **INVIO** (o N) | A fine livello: prossimo livello (o rigioca, se si è perso), i punti delle squadre continuano |
| **Q** | A fine livello: smetti (riepilogo della serie) |
| **R** | Dopo aver smesso: nuova serie da zero nella stessa modalità |
| **M** | Dopo aver smesso: torna al menu delle modalità |
| **ESC** | Nel menu: torna alla schermata iniziale |
| **P** | A fine livello: rivedi il livello appena finito (replay) |
| **S** | A fine livello: salva la registrazione del livello in un file `.json` |
| **L** | Carica e rivedi una registrazione salvata (in qualunque momento) |

### Regole implementate

1. **Squadre**: Verde (Aldus, Ale, i giocatori umani) contro Rossa (Giuseppe, Giovanna, il computer). Le squadre si alternano,
   e in ogni squadra gli scarafaggi vivi giocano a rotazione.
2. **Timer**: 10 secondi per turno, come in `REGOLE.md`. Il tempo si ferma mentre carichi il colpo o scegli l'arma.
   Se scade, lo scarafaggio perde il **5% della vita** (GONG) e tocca all'altra squadra.
3. **Vita**: 100 HP per scarafaggio. Il danno di un'arma è una percentuale degli HP massimi
   e diminuisce con la distanza dal centro dell'esplosione. Le esplosioni spingono via gli scarafaggi.
4. **Terreno distruttibile**: la mappa ha colline e valli tondeggianti e qualche pendio più ripido,
   senza bitorzoli appuntiti (il profilo viene ammorbidito, `TERRAIN_SMOOTHING`; sempre generata dal seed). Le esplosioni scavano crateri irregolari, con il bordo frastagliato e
   qualche zolla staccata, come terra che si sbriciola: il bordo arriva fino a 1,3 volte il raggio
   dell'arma (i danni usano il raggio normale). La forma del cratere dipende solo dal seed della partita
   e dal passo di gioco (`TerrainMask.excavate`), quindi i replay restano identici.
   Un pezzo di terra che dopo un'esplosione resta staccato (niente a destra, a sinistra e sotto che lo
   colleghi al resto del terreno) cade giù tutto intero finché non si appoggia (`TerrainMask.settleFloating`);
   le briciole sotto i 12 pixel spariscono. Anche questo è deterministico.
   Gli scarafaggi e le casse che restano senza terreno sotto cadono.
5. **Acqua**: in fondo allo schermo c'è l'acqua. Chi ci finisce dentro annega.
6. **Casse di armi**: 5-7 casse nascoste sotto terra. Si scoprono scavando con le esplosioni
   e si raccolgono passandoci sopra. Circa una su dieci contiene una vita.
7. **Punteggio**: chi spara guadagna 100 punti per ogni 1% di vita tolta agli avversari
   e +500 per ogni avversario ucciso; camminare costa 1 punto per passo di gioco, saltare 5.
   Il punteggio può andare sotto zero.
8. **Vittoria e livelli**: vince il livello la squadra che elimina tutti gli scarafaggi avversari.
   Contro il computer si passa al livello successivo solo vincendo; ogni livello perso toglie una delle
   3 vite. A ogni livello campo nuovo e vita piena, e i punti delle squadre si sommano
   (`sim/Series.js`), finché qualcuno finisce le vite (e perde) o smette con **Q** (vince chi ha più punti in totale).
   Ogni livello ha la sua registrazione; dentro c'è anche il numero del livello e i punti di partenza.

### Armi

| Arma | Munizioni iniziali / max | Comportamento |
|------|------------------------|---------------|
| 💩 Pallina di Cacca | infinite | Arco parabolico, esplode all'impatto. In volo è una pallina di sterco disegnata (`views/DungBall.js`) che gira su se stessa. Lanciata lontano si sfalda (perde briciole) e arriva più larga: oltre 300 px il raggio dell'esplosione cresce fino a +60% (`POOP_CRUMBLE`) |
| 💣 Bomba a Mano | 3 / 3 | Rimbalza, esplode dopo 5 s; intanto si può scappare |
| 🧨 Dinamite | 5 / 5 | Si posa dove sei, esplode dopo 5 s; intanto si può scappare |
| 🚀 Bazooka | 3 / 3 | Gittata lunga, traiettoria quasi dritta, esplosione grande. Rallentato di 2,5 volte (`BAZOOKA_SLOWDOWN`) per vederlo volare: stessa traiettoria di prima |
| 🎆 Bomba a Grappolo | 1 / 3 | Si lancia come la pallina; mentre scende si apre in aria (~110 px sopra il terreno, o prima se tocca qualcosa) e fa piovere **10 bombette**. Ogni bombetta esplode appena tocca il terreno o uno scarafaggio, scava un piccolo cratere frastagliato e toglie il **15% della vita** a ogni scarafaggio che prende (senza calo con la distanza) |
| 🎈 Palloncino con Bomba | 2 / 3 | SPAZIO lo lascia andare: vola da solo verso il nemico più vicino, per 5 s al massimo (poi scoppia da solo). SPAZIO di nuovo: fucilata a mira automatica, il palloncino scoppia e la piccola bomba cade in verticale ed esplode appena tocca il terreno (stesso danno della bomba a mano: 65%, raggio 60 px). Regole in `src/sim/Balloon.js` |
| 🧠 Forza Mentale | 2 / 2 | Tenendo premuto SPAZIO si sollevano le rocce di marmo (anche sepolte) entro 200 px da ogni avversario vivo: fino a 200 px in 3 s. Lasciando il tasto, o allo scadere, cadono di botto e schiacciano chi sta sotto (danno in base alla grandezza della roccia). Senza rocce vicine il colpo non parte e non si consuma. Regole in `src/sim/MindForce.js` |

La pistola non c'è più (richiesta di Aldus, dicembre 2026).
Mentre si mira con le armi da lancio (pallina, bomba a mano, bomba a grappolo) si vede, a puntini, l'inizio della curva di gittata per l'angolo e la potenza del momento (`TRAJECTORY_PREVIEW` in `src/input/AimController.js`).

La bomba a grappolo si trova anche nelle casse (+1). È deterministica come il resto: il ventaglio
delle bombette dipende dal seed del turno e ogni bombetta avanza a passi di 1/60 s
(`src/sim/Cluster.js`), quindi i replay restano identici e il computer può prevedere dove cadranno.

La gittata delle armi da lancio è del 25% più lunga dei valori originali (`RANGE_MULTIPLIER`):
la velocità massima di ogni arma è moltiplicata per √1,25, perché in un tiro a parabola la gittata
cresce col quadrato della velocità.

Gli scarafaggi misurano 28×17 px (`Beetle.WIDTH`/`HEIGHT`), più piccoli rispetto ai 40×24 di prima.

Danni, raggi, velocità e spinta sono in `src/weapons/WeaponSystem.js` (`WeaponDefinitions`);
il contenuto possibile delle casse è in `CrateContents`, nello stesso file.

### Esclamazioni (suoni)

Dal menu, voce **5 Esclamazioni**, si gestiscono i suoni che il gioco fa sentire, divisi per categoria:
colpito con danno basso, medio o alto, scarafaggio morto, frustrazione (tempo scaduto o colpo a vuoto),
preparazione e lancio della pallina, preparazione (miccia), lancio e rimbalzo delle bombe, salto, passi, tic tac del tempo, botti della bomba a mano, del candelotto e della bomba a grappolo.
Per ogni suono si può **ascoltare**, **sostituire** con un altro file o **togliere**; con
**+ Aggiungi suoni** si caricano nuovi file (.wav, .mp3, .ogg, massimo 3 MB l'uno, anche più di uno insieme).
Durante la partita, per ogni evento si sceglie a caso uno dei suoni della categoria:

| Momento | Cartella | Suoni di partenza |
|---------|----------|-------------------|
| Lo scarafaggio prepara la pallina | `poop/prep` | 3 varianti (SFORZO1-3) |
| Lancia la pallina | `poop/throw` | 3 varianti (LANCIO1-3) |
| Accende una bomba (bomba a mano, dinamite) | `bomb/prep` | 3 varianti (MICCIA1-3) |
| Lancia la bomba (bomba a mano) | `bomb/throw` | 3 varianti (TIRO1-3) |
| La bomba a mano rimbalza (colpo di metallo sordo, come una martellata; più il colpo è debole, più è piano e un po' più basso) | `bomb/bounce` | 3 varianti (COLPO1-3) |
| Lo scarafaggio salta ("BOING!") | `jump` | 1 suono (BOING) |
| Cammina (il suono si ripete finché si muove) | `walk` | 1 suono (PASSI) |
| Esplode la bomba a mano (botto forte, a tutto volume) | `boom/bomb` | 1 suono (BOMBA) |
| Esplode il candelotto di dinamite (botto forte, più lungo e cupo) | `boom/dynamite` | 1 suono (CANDELOTTO) |
| Fucilata al palloncino | `rifle/fire` | 1 suono (FUCILE) |
| Il palloncino scoppia | `balloon/pop` | 1 suono (SCOPPIO) |
| Forza mentale (si ripete mentre le rocce salgono) | `mind/lift` | 1 suono (MENTE) |
| La bomba a grappolo si apre in aria (botto) | `boom/cluster` | 1 suono (APERTURA) |
| Ogni bombetta esplode su terreno o scarafaggio (botti in serie, al massimo 3 nello stesso istante) | `boom/bomblet` | 3 varianti (BOTTO1-3) |
| Il tempo del turno passa: "tic" e "tac" alternati ogni mezzo secondo, da quasi impercettibile a volume pieno con crescita logaritmica (si ferma quando si ferma il tempo) | `clock/tic`, `clock/tac` | 1 suono ciascuno (TIC, TAC) |
| Il tempo scade e tocca a un altro scarafaggio (GONG) | `clock/gong` | 1 suono (GONG) |
| Uno scarafaggio spinto fuori dallo schermo vola via e muore (grido) | `flyoff` | 2 suoni scelti da Aldus (GRIDO, VOLO), uno a caso |
| Una roccia di marmo (che rotola, cade o viene scagliata) colpisce uno scarafaggio | `rock/hit` | 1 suono scelto da Aldus (COLPITO) |

Questi suoni di partenza sono **segnaposto sintetici** (rumore e onde semplici), generati da
`scripts/generate-effect-sounds.js`: vanno sostituiti con registrazioni vere, dal pannello o
mettendo i file nelle cartelle. La bomba a mano ora si accende per ~0,4 s prima del lancio,
come la pallina che si prepara.

I file caricati restano salvati **in questo browser** (IndexedDB, `src/managers/SoundStore.js`):
i file originali in `public/sounds/` non vengono mai cancellati e **Ripristina suoni originali** torna
alla situazione di partenza. Un altro browser o un altro computer vede solo gli originali. Per cambiare
gli originali per tutti, si mettono i file nelle cartelle di `public/sounds/` (vedi `public/sounds/README.md`).

### Come gioca il computer

`src/sim/ComputerPlayer.js` non cambia lo stato della partita: a ogni passo guarda la simulazione
e risponde come un giocatore, con i tasti di movimento e le stesse azioni (`selectWeapon`, `shoot`).
Per scegliere il colpo prova tutti gli angoli (e le potenze) delle armi che conosce, calcola con
le stesse regole del gioco dove esploderebbe ciascuno (per la bomba a grappolo, dove cadrebbero
tutte e 10 le bombette) e sceglie quello che fa più danni agli avversari
senza colpire la propria squadra, preferendo i colpi che restano buoni anche sbagliando un po'.
Se nessun colpo arriva, fa qualche passo verso il nemico più vicino (mai verso l'acqua) e riprova.
Poi aggiunge l'errore di mira del livello scelto, con un generatore casuale che parte dal seed
della partita: stessa partita, stesse mosse del computer.

**Il computer impara combattendo** (`LEARNING` in `ComputerPlayer.js`): a ogni turno che gioca
diventa più bravo, e nei livelli successivi della serie parte già con l'esperienza dei livelli
prima (4 turni per livello). Con l'esperienza al massimo (14 turni) sbaglia la mira del 65% in
meno, pensa più in fretta, fa più passi per trovare un colpo buono e impara armi nuove:
a facile la bomba a mano e poi la bomba a grappolo, a medio il bazooka.

Le mosse del computer finiscono nel registro come quelle di una persona, quindi i replay di una
partita contro il computer si rivedono identici, senza bisogno dell'IA.

## 🏗️ Struttura del progetto

```
client/
├── src/
│   ├── main.js                    # Avvio di Phaser
│   ├── sim/                       # LA PARTITA, senza Phaser (gira anche in Node)
│   │   ├── GameSimulation.js      # Regole, turni, armi, esplosioni: avanza a passi di 1/60 s
│   │   ├── Beetle.js              # Stato di uno scarafaggio (vita, posizione, munizioni)
│   │   ├── CrateField.js          # Casse di armi nascoste
│   │   ├── GameState.js           # Fotografia dello stato e impronta (hash)
│   │   ├── ComputerPlayer.js      # Avversario controllato dal computer (3 difficoltà)
│   │   ├── Cluster.js             # Bomba a grappolo: apertura in aria e bombette
│   │   ├── Balloon.js             # Palloncino con dinamite: volo verso i nemici
│   │   ├── MindForce.js           # Forza mentale: rocce sollevate vicino agli avversari
│   │   └── Replay.js              # Registrazione e riproduzione delle partite
│   ├── scenes/
│   │   └── GameScene.js           # Disegna la partita, legge i tasti, suoni e interfaccia
│   ├── views/
│   │   ├── BeetleView.js          # Disegno e animazione di uno scarafaggio
│   │   ├── CrateView.js           # Disegno delle casse
│   │   ├── Balloon.js             # Disegno del palloncino e del fucile
│   │   ├── MindForce.js           # Disegno della forza mentale
│   │   └── DungBall.js            # Pallina di sterco disegnata (in volo e mentre si prepara)
│   ├── physics/
│   │   ├── BeetlePhysics.js       # Appoggio, camminata, salto, caduta, annegamento
│   │   └── Physics.js             # Traiettorie dei proiettili e danni delle esplosioni
│   ├── terrain/
│   │   ├── TerrainMask.js         # Terreno distruttibile (maschera di pixel)
│   │   ├── TerrainRenderer.js     # Disegno del terreno su una texture, aggiornata solo dove si scava
│   │   └── BackgroundRenderer.js  # Sfondo (cielo, colline, erba e soffioni giganti, acqua)
│   ├── managers/
│   │   ├── SoundManager.js        # Suoni (scelti in base all'entità del danno)
│   │   └── SoundStore.js          # Suoni del giocatore salvati nel browser (IndexedDB)
│   ├── ui/
│   │   └── SoundPanel.js          # Pannello "Esclamazioni": ascolta, aggiungi, sostituisci, togli
│   ├── weapons/
│   │   └── WeaponSystem.js        # Definizioni armi, inventario, selettore
│   ├── input/
│   │   └── AimController.js       # Mirino, angolo, carica della potenza
│   └── utils/
│       ├── DeterministicRandom.js # Generatore casuale deterministico (LCG)
│       └── Noise.js               # Rumore deterministico per terreno e grafica
├── tests/                         # Test della simulazione (npm test, senza browser)
├── public/sounds/                 # File audio (vedi public/sounds/README.md)
├── index.html
├── package.json
└── vite.config.js
```

## 🐛 Debug

Solo con `npm run dev`: in alto a sinistra ci sono FPS, fase di gioco (`aiming`, `shooting`, `escaping`, `animating`), angolo e potenza.

## 🔧 Build per produzione

```bash
npm run build
```

I file ottimizzati finiscono in `dist/` (percorsi relativi, funzionano in qualsiasi cartella del sito).
Per provarli: `npm run preview`. Come pubblicarli: [PUBBLICARE.md](../PUBBLICARE.md).

## 📝 Note tecniche

### Simulazione separata dalla grafica

Tutta la partita (regole, turni, fisica, armi, casse) è in `src/sim/` e non usa Phaser.
Avanza solo a passi fissi di 1/60 s con `step(input)`; salto, colpi e scelta dell'arma
sono azioni accodate con `queueAction()` e applicate al passo successivo.
La scena Phaser fa avanzare la simulazione, le passa i tasti e disegna gli eventi che riceve.

Stesso seed + stessi input e azioni per passo = stessa partita, a qualunque FPS e anche in Node:
`sim.hash()` restituisce un'impronta dello stato per verificarlo.

```bash
npm test   # test della simulazione, senza browser
```

### Replay

Ogni partita viene registrata (`src/sim/Replay.js`): seed, e per ogni passo in cui cambia
qualcosa i tasti di movimento e le azioni, più un'impronta dello stato ogni 5 secondi di gioco.
Una partita intera occupa pochi KB. Il registro è alla versione 3 (la 2 ha portato bomba a grappolo e bomba a mano
che si accende prima del lancio, la 3 la penalità del 5% a tempo scaduto): le registrazioni
delle versioni precedenti non si caricano più, perché non
si rigiocherebbero identiche. Rivedendola, la simulazione deve ripassare per le stesse
impronte: alla fine il gioco dice se il replay è identico alla partita originale.

### Cosa manca rispetto al design

- Server, multiplayer in rete, account (i replay esistono solo in locale, come file)
- Punti azione, trappole, enhancing, vento, superfici diverse (fango, sabbia)
- Scarafaggi che si capovolgono
- Menu e scelta della mappa
