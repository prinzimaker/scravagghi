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

## 🎯 Come si gioca

### Controlli

| Tasto | Azione |
|-------|--------|
| **← →** | Cammina (anche durante la fuga dopo granata o dinamite) |
| **↑ ↓** | Cambia l'angolo di tiro |
| **C** | Salta |
| **SPAZIO** | Tieni premuto per caricare la potenza (2 s = massimo), rilascia per sparare |
| **INVIO** | Apre il selettore armi; ← → per scegliere, INVIO per confermare, ESC per annullare |
| **R** | Nuova partita (dopo la fine) |
| **P** | Rivedi la partita appena finita (replay) |
| **S** | Salva la registrazione della partita in un file `.json` (dopo la fine) |
| **L** | Carica e rivedi una registrazione salvata (in qualunque momento) |

### Regole implementate

1. **Squadre**: Verde (Giuseppe, Giorgio) contro Rossa (Aldus, Giovanna). Le squadre si alternano,
   e in ogni squadra gli scarafaggi vivi giocano a rotazione.
2. **Timer**: 10 secondi per turno, come in `REGOLE.md`. Il tempo si ferma mentre carichi il colpo o scegli l'arma.
3. **Vita**: 100 HP per scarafaggio. Il danno di un'arma è una percentuale degli HP massimi
   e diminuisce con la distanza dal centro dell'esplosione. Le esplosioni spingono via gli scarafaggi.
4. **Terreno distruttibile**: le esplosioni scavano crateri. Gli scarafaggi e le casse che restano
   senza terreno sotto cadono.
5. **Acqua**: in fondo allo schermo c'è l'acqua. Chi ci finisce dentro annega.
6. **Casse di armi**: 5-7 casse nascoste sotto terra. Si scoprono scavando con le esplosioni
   e si raccolgono passandoci sopra.
7. **Punteggio**: chi spara guadagna punti per i danni fatti agli avversari (percentuale di danno × 100).
8. **Vittoria**: vince la squadra che elimina tutti gli scarafaggi avversari.

### Armi

| Arma | Munizioni iniziali / max | Comportamento |
|------|------------------------|---------------|
| 💩 Pallina di Cacca | infinite | Arco parabolico, esplode all'impatto |
| 🔫 Pistola | 10 / 20 | Arco molto teso e lungo, cratere minimo |
| 💣 Bomba a Mano | 3 / 3 | Rimbalza, esplode dopo 5 s; intanto si può scappare |
| 🧨 Dinamite | 5 / 5 | Si posa dove sei, esplode dopo 5 s; intanto si può scappare |
| 🚀 Bazooka | 3 / 3 | Molto veloce, gittata lunga, esplosione grande |

Danni, raggi, velocità e spinta sono in `src/weapons/WeaponSystem.js` (`WeaponDefinitions`);
il contenuto possibile delle casse è in `CrateContents`, nello stesso file.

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
│   │   └── Replay.js              # Registrazione e riproduzione delle partite
│   ├── scenes/
│   │   └── GameScene.js           # Disegna la partita, legge i tasti, suoni e interfaccia
│   ├── views/
│   │   ├── BeetleView.js          # Disegno e animazione di uno scarafaggio
│   │   └── CrateView.js           # Disegno delle casse
│   ├── physics/
│   │   ├── BeetlePhysics.js       # Appoggio, camminata, salto, caduta, annegamento
│   │   └── Physics.js             # Traiettorie dei proiettili e danni delle esplosioni
│   ├── terrain/
│   │   ├── TerrainMask.js         # Terreno distruttibile (maschera di pixel)
│   │   ├── TerrainRenderer.js     # Disegno del terreno su una texture, aggiornata solo dove si scava
│   │   └── BackgroundRenderer.js  # Sfondo (cielo, colline, erba e soffioni giganti, acqua)
│   ├── managers/
│   │   └── SoundManager.js        # Suoni (scelti in base all'entità del danno)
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

In alto a sinistra ci sono FPS, fase di gioco (`aiming`, `shooting`, `escaping`, `animating`), angolo e potenza.

## 🔧 Build per produzione

```bash
npm run build
```

I file ottimizzati finiscono in `dist/`.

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
Una partita intera occupa pochi KB. Rivedendola, la simulazione deve ripassare per le stesse
impronte: alla fine il gioco dice se il replay è identico alla partita originale.

### Cosa manca rispetto al design

- Server, multiplayer in rete, account (i replay esistono solo in locale, come file)
- Punti azione, trappole, enhancing, vento, superfici diverse (fango, sabbia)
- Scarafaggi che si capovolgono
- Menu e scelta della mappa
