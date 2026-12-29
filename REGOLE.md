## 🕹️ Regole di Gioco e Flusso della Partita

### 👥 Giocatori e Squadre

- Il numero minimo di giocatori è **pari**
- Le squadre sono sempre bilanciate

Configurazioni supportate:
- **1 giocatore umano** → gioca contro il computer
- **2 giocatori umani** → 1 contro 1
- **4 giocatori umani** → 2 contro 2
- (configurazioni future possibili: 6, 8 giocatori)

Ogni giocatore controlla **uno scarabeo alla volta** appartenente alla propria squadra.

---

### 🪲 Identità dello Scarabeo

Ogni giocatore ha:
- un **nome univoco**
- uno scarabeo associato

Durante tutta la partita:
- il **nome del giocatore è sempre visibile** sopra, sotto o nei pressi dello scarabeo
- accanto al nome (o come sottolineatura) è presente una **barra della vita**
  - indica la **percentuale di vita residua**
  - varia visivamente al diminuire della salute

Questo permette al giocatore di:
- identificare immediatamente il proprio scarabeo
- leggere lo stato di salute di alleati e nemici

---

### 🎲 Inizio della Partita

- All’inizio della partita:
  - il sistema sceglie **randomicamente** il primo giocatore
- Gli scarabei vengono posizionati in aree iniziali random della mappa
- Le trappole ambientali e gli enhancing sono già presenti o vengono generati in casi particolari, ad esempio quando la morte di uno scarafaggio è cruenta e immediata, il sistema può decidere random di sostituire il cadavere dello scarabeo con un enhancement (es. dinamite, fucile a pompa, palla di cemento, ecc.).

---

### ⏱️ Turno di Gioco

Ogni turno segue questa struttura:

> Nel prototipo il timer è di **10 secondi** e si ferma mentre si carica il colpo
> o si sceglie l'arma (vedi `client/README.md`).

1. **Inizio turno**
   - viene selezionato uno scarabeo di una squadra che diventa attiva
   - parte un timer di **10 secondi**

2. **Fase di strategia (max 10 secondi)**  
   Durante questo tempo il giocatore può:
   - muoversi
   - saltare
   - scavare o modellare il terreno
   - raccogliere enhancing
   - costruire ponti con foglie o elementi ambientali
   - posizionarsi tatticamente

3. **Fase di attacco**
   - il turno termina immediatamente quando il giocatore:
     - spara
     - lancia un’arma
     - attiva un attacco (bomba di cacca, dinamite, fucile, bombardamento, ecc.)
   - l’arma viene risolta completamente (fisica, danni, cadute, trappole)

4. **Fine turno**
   - il controllo passa alla **squadra avversaria**
   - se uno scarabeo muore, viene rimosso dal gioco

Se il timer di 10 secondi scade **senza attacco**, il turno termina automaticamente e lo scarafaggio perde il **5% della vita**.

### 🌧️ Pioggia e terreno bagnato

Circa una partita su quattro si gioca sotto la pioggia (lo decide il campo di gioco, quindi è uguale per tutti i giocatori, anche online e nei replay).
Con la pioggia il terreno è bagnato e molle: **la bomba a mano rimbalza più bassa e più corta** (a ogni rimbalzo tiene circa il 55% della spinta verso l'alto e l'80% di quella in avanti rispetto al terreno asciutto), quindi si ferma prima. Le altre armi non rimbalzano e non cambiano.

### ❄️ Neve e bomba che scivola

Delle partite in cui non piove, circa una su cinque si gioca con la neve (in tutto circa 15 partite su 100). Come per la pioggia lo decide il campo di gioco, quindi è uguale per tutti, anche online e nei replay.
Con la neve il cielo è bianco, cadono i fiocchi e il terreno è coperto da uno strato di neve. La neve fresca attutisce il colpo: **la bomba a mano rimbalza poco e poi scivola sul terreno** invece di fermarsi:
- in discesa accelera, in salita rallenta e può tornare indietro;
- si ferma solo quando la neve la frena abbastanza (in piano scivola ancora per un bel tratto);
- se arriva al bordo di un dirupo vola giù, se sbatte contro una parete torna un po' indietro;
- esplode comunque dopo 5 secondi, anche se sta ancora scivolando.

**La bomba scivola solo dove c'è ancora la neve.** Dove un'esplosione ha scavato e tolto la neve (nei crateri si vede la terra marrone) la terra sotto è bagnata: lì la bomba si comporta come con la pioggia, rimbalza meno e si ferma presto. Se scivolando arriva su un tratto senza neve, si ferma poco dopo.

Le altre armi non rimbalzano e non cambiano. Rocce e scarafaggi si muovono come col sereno.

### 🏝️ Due isole e il mare in tempesta

Circa una partita su sette si gioca su **due isole**: la squadra Verde sta sull'isola di sinistra, la Rossa su quella di destra. In mezzo c'è un tratto di mare in tempesta (largo almeno 200 pixel, troppo per un salto) che gli scarafaggi **non possono attraversare**. Lo decide il campo di gioco, quindi è uguale per tutti, anche online e nei replay; nelle prove si può forzare con `?scenario=isole` nell'indirizzo (`?scenario=campo` per il campo di sempre). `?seed=31` è una partita sulle isole.
- Chi entra in mare, camminando giù dalla spiaggia o spinto da un'esplosione, **annega e muore**.
- Se è stato spinto da un colpo dell'altra squadra, chi ha sparato prende 500 punti, come per chi vola fuori dallo schermo (vale anche quando si annega in una buca piena d'acqua sul campo di sempre).
- Le armi passano sopra il mare: si spara da un'isola all'altra.
- Sulle isole c'è sempre la tempesta: piove forte, con lampi e tuoni, e la bomba a mano rimbalza come sul bagnato.
- Le formiche che cadono in mare annegano anche loro. Le casse non sono mai sott'acqua.

### 🪨 Rocce di marmo, frane e schiacciamento

- In ogni partita ci sono **da 8 a 11 rocce di marmo** sepolte nella terra, in posti a caso (sempre gli stessi per lo stesso campo, quindi uguali online e nei replay). Si vedono come macchie bianco-grigie con le venature.
- Il marmo **si rompe meno della terra**: un'esplosione lo sbriciola solo vicino al centro (entro circa il 40% del raggio del cratere), mentre la terra salta fino al bordo.
- **Quando una roccia viene scoperta** (un'esplosione o una frana le toglie la terra sotto o di lato) si stacca e diventa un masso: cade, scivola e rotola giù per la collina come un masso vero, e quando si ferma torna a far parte del terreno. Una roccia ancora ben piantata nella terra resta dov'è; se è quasi tutta scoperta, o resta appesa solo di lato, la poca terra che la tiene si sbriciola e lei cade.
- **Volume di uno scarafaggio** = l'area del suo rettangolo, 28 × 17 = 476 pixel.
- **Terra che cade addosso** (frana): si conta la terra caduta sopra lo scarafaggio (nelle colonne che occupa). Sotto un volume-scarafaggio non fa niente; da un volume in su toglie il **50% della vita per ogni volume-scarafaggio** (1 volume = 50%, 2 volumi = morto).
- **Marmo che cade addosso**: toglie il **100% della vita per ogni volume-scarafaggio** di roccia. Un masso grande quanto lo scarafaggio lo uccide, uno grande la metà toglie il 50%. Per un masso che rotola o cade conta tutta la roccia; se lo scarafaggio sopravvive viene spinto via.
- Chi ha sparato prende i punti come per un'esplosione (se lo scarafaggio schiacciato è avversario).
- **Con la pioggia** il fango cambia la fisica dei massi: la terra bagnata tiene meno le rocce, che si staccano prima; in discesa scivolano (invece di rotolare) anche su pendenze più dolci e vanno più veloci; non rimbalzano e, arrivati in piano, il fango le frena prima.
- **Pietre scagliate dalle esplosioni**: una pietra libera (scoperta per almeno metà del bordo e con spazio sopra) vicina a un'esplosione (fino a 1,8 volte il raggio) viene scagliata via, dalla parte opposta al botto e un po' verso l'alto; più è vicina e piccola, più va lontano. Poi ricade, rotola e si ferma come gli altri massi, e può schiacciare chi trova. Le pietre sepolte restano dove sono.
- Il turno dopo parte quando tutti i massi si sono fermati.

### 💨 Fuori dallo schermo

Uno scarafaggio spinto da un'esplosione (o da un masso) oltre il bordo sinistro o destro dello schermo **vola via e muore**, con la sua esclamazione (menu 5, "Spinto fuori dallo schermo"). Conta come un'uccisione: +500 punti a chi ha sparato, se era un avversario. Camminando o saltando invece il bordo ferma sempre.

### 💩 Pallina di cacca da lontano

Lanciata lontano, la pallina si sfalda in volo (perde briciole): oltre 300 px in orizzontale dal punto di lancio arriva più larga, fino a +60% del raggio dell'esplosione a 750 px e oltre. Colpisce quindi una superficie più grande (il danno al centro resta lo stesso).

### 🧨 Candelotto di dinamite: posato o lanciato vicino

Con SPAZIO appena toccato (potenza sotto il 10%) il candelotto si **posa ai piedi** dello scarafaggio, come sempre. Caricando un po' di più lo si **lancia**, ma molto vicino: a piena carica arriva a circa 160 px (a 45° su terreno piano), poco più di due volte il raggio della sua esplosione. Non rimbalza: dove tocca terra si ferma. In entrambi i casi esplode dopo 5 secondi e intanto lo scarafaggio può scappare.

### 🎈 Palloncino con bomba

Un palloncino con una piccola bomba appesa (2 all'inizio, altri nelle casse). Non si prende la mira:

1. **SPAZIO** lascia andare il palloncino, che sale e si sposta da solo **verso il nemico più vicino**, scavalcando le colline;
2. **SPAZIO di nuovo**: lo scarafaggio spara col fucile. La mira è automatica e il colpo prende sempre il palloncino, che scoppia;
3. la bomba **cade in verticale** ed **esplode appena tocca il terreno** (o uno scarafaggio): fa lo stesso danno della bomba a mano (fino al 65% della vita, raggio 60 px).

Conta solo il momento giusto: il palloncino vola **al massimo 5 secondi dal lancio** (il conto alla rovescia è sopra il palloncino; intanto il tempo del turno è fermo). Se non si spara prima, **scoppia da solo** e la bomba cade lo stesso dove si trova; se invece è già uscito dallo schermo, il colpo è perso. La bomba che cade in acqua non esplode. Sul telefono: trascina in su e solleva per lasciarlo andare, poi tocca lo schermo per sparare. Il computer per ora non lo usa.

### 🧠 Forza mentale

Con la mente lo scarafaggio solleva le **rocce di marmo** che stanno **entro 200 px da ogni avversario vivo**, anche quelle sepolte (2 all'inizio, altre nelle casse). Mentre si sceglie il momento, le rocce che si solleverebbero sono cerchiate di viola:

1. **tenendo premuto SPAZIO** le rocce salgono: più a lungo si tiene premuto, più vanno in alto, al massimo **200 px in 3 secondi**. Quelle sepolte escono dalla terra, che si richiude sotto di loro lasciando un'impronta;
2. **lasciando SPAZIO** (o allo scadere dei 3 secondi) **cadono di botto** e schiacciano chi sta sotto: il danno è quello dei massi, in base alla grandezza della roccia. Poi possono rotolare giù per la collina.

Mentre salgono non fanno male, e il tempo del turno è fermo. Una roccia molto profonda, se si lascia presto, resta sottoterra. Se vicino agli avversari non c'è nessuna roccia il colpo non parte e non si consuma. Sul telefono: trascina in su e tieni il dito sullo schermo, poi sollevalo per farle cadere. Il computer per ora non la usa.

## Esempi

Uno scarafaggio scava fin sotto un altro scarafaggio, posiziona e accende la dinamite (entro 10 sec) e poi scappa mentre la miccia sta andando (anche se è fuori dai 10 sec, in realtà poi c'è un tempo in cui l'attacco ha una azione "terza" e poi termina. 
Es. lanciare una palla di cacca è un attacco e deve essere fatto entro i 10sec. Anche ma al decimo sec. Quindi scatta "il tempo di azione", che é il tempo rappresentato, in questo caso, tra il momento del lancio e il momento in cui, dopo avere volato fino dall'altro lato dello schermo e magari rimbalzanto più volte tra le rocce, finisce per ferire un altro scarafaggio (anche della stessa squadra) oppure termina la corsa senza colpire nessuno.   

---

### 🔁 Alternanza dei Turni

- I turni si alternano **tra le squadre**
- Una squadra gioca solo se ha almeno **uno scarabeo vivo**
- Se una squadra perde tutti gli scarabei:
  - viene immediatamente sconfitta

---

### 🏆 Condizione di Vittoria

- Vince il livello la squadra che:
  - **uccide tutti gli scarabei dell’altra fazione**

Non esistono pareggi:
- ogni partita termina con una squadra vincente
- l’ambiente e il tempo impediscono stalli infiniti

---

### 🔢 Punteggio

Ogni scarafaggio guadagna o perde punti durante il livello:

| Cosa succede | Punti |
|---|---|
| Colpire uno scarafaggio **avversario** | **+100** per ogni 1% di vita tolta |
| Uccidere uno scarafaggio avversario | **+500** in più |
| Camminare | **-1** per ogni passo di gioco (1/60 di secondo) in cui si cammina |
| Saltare | **-5** per ogni salto |

Il danno si calcola sulla vita massima: togliere il 30% della vita vale **+3.000 punti**.
Colpire i propri compagni o sé stessi non dà punti.
Il punteggio di una squadra è la somma dei suoi scarafaggi e **può essere negativo**
(per esempio se si cammina tanto e si colpisce poco).

---

### ❤️ Vite

- Ogni giocatore comincia con **3 vite** (`START_LIVES` in `client/src/sim/Series.js`).
- **Ogni livello perso toglie una vita.** Senza vite la serie finisce.
- Contro il computer: **si va al livello successivo solo vincendo**. Se vince il computer si rigioca lo
  stesso livello, su un campo nuovo. Il computer non ha vite.
- In due (stesso PC o online) le vite le hanno tutti e due: un giocatore vince sempre, quindi si va avanti,
  e chi perde il livello perde una vita. Chi resta senza vite **perde la serie**, qualunque siano i punti.
- **Vite nelle casse**: circa una cassa nascosta su dieci contiene una vita (`LIFE_CRATE_CHANCE`). Chi la
  raccoglie la aggiunge alle sue, **senza un massimo**. Se la prende il computer va persa.
- Se non vince nessuno (pari, formiche o ufo) il livello si ripete sullo stesso campo: non si perdono vite,
  e quelle trovate in quel tentativo non contano, come i punti.

---

### 🔓 Armi che arrivano più avanti

| Arma | Disponibile dal livello |
|---|---|
| 🚀 Bazooka (razzi) | **3** |
| 🎈 Palloncino con bomba | **5** |
| 🧠 Forza mentale | **7** |

Prima di quel livello non le ha nessuno, nemmeno il computer, e non si trovano nelle casse: nel selettore sono
spente, con scritto da che livello arrivano. Quando arrivano si hanno i colpi iniziali. Le altre armi ci sono dal livello 1
(`WEAPON_FROM_LEVEL` in `client/src/weapons/WeaponSystem.js`). Prove: `?livello=7`.

### 🎒 Munizioni tra un livello e l'altro

- Le armi dei giocatori **non si ricaricano** passando di livello: ogni scarafaggio comincia con i colpi che gli
  erano rimasti, compresi quelli trovati nelle casse. Vale anche per chi era morto e dopo un livello perso.
- Per avere altri colpi bisogna trovarli nelle **casse**. La palla di cacca resta infinita.
- Il **computer** invece ricomincia ogni livello con i colpi iniziali.
- Se non vince nessuno (pari, formiche o ufo) il livello si ripete con i colpi che si avevano al suo inizio.
- Una **serie nuova** riparte con i colpi iniziali.

---

### 🪜 Livelli in sequenza

Una partita è una **serie di livelli**:

1. Quando un livello finisce (una squadra perde tutti gli scarafaggi) compare il **riepilogo del livello**:
   - chi ha vinto il livello;
   - i punti di ogni scarafaggio **in questo livello** e **in totale**;
   - i punti di ogni squadra nel livello e il **totale della serie** (positivo o negativo);
   - quanti livelli ha vinto ogni squadra e chi è in testa.
2. Dal riepilogo si sceglie:
   - **INVIO** (o N): **prossimo livello** se si è vinto, altrimenti **rigioca il livello** (vedi Vite), su un campo nuovo, con tutti gli scarafaggi di nuovo al 100%
     di vita; i punti delle squadre **continuano** dal totale;
   - **P**: rivedi il livello appena giocato (alla fine si torna allo stesso riepilogo);
   - **S**: salva la registrazione **di questo livello** (un file per livello);
   - **Q**: **smetti**.
3. Si va avanti finché qualcuno smette o finisce le vite. Allora compare il **riepilogo della serie**: i punti di ogni
   livello, il totale e i livelli vinti. Se qualcuno ha smesso **vince la serie la squadra con più punti in totale**
   (se i totali sono uguali è pareggio). Poi **R** inizia una serie nuova da zero, **M** torna al menu.

Durante il gioco, in alto a sinistra, si vedono sempre il numero del livello, le vite e i punti totali delle due
squadre (compresi quelli fatti nel livello in corso).

Online si va al livello successivo solo quando **tutti e due** i giocatori premono INVIO; se uno dei due
preme Q la serie finisce per tutti e due.

### 🐜 Formiche (dal livello 3)

Dal **livello 3** della serie (costante `ANTS_FROM_LEVEL` in `client/src/sim/Ants.js`) entrano in campo le formiche:

- **non entrano subito**: le prime arrivano dopo **120 secondi** di gioco al livello 3, e a ogni livello
  successivo **5 secondi prima** (115 s al livello 4, 110 s al 5, ...), mai prima di 30 secondi
  (`antsDelaySeconds` in `client/src/sim/Ants.js`);
- entrano dai **bordi destro e sinistro** del campo **una volta sola**, quando scade il tempo (anche a
  metà turno); poi non ne entrano altre e restano quelle. Quante per lato dipende dal livello
  (`antsPerSideForLevel`): livelli 3-5 **una**, 6-7 **due**, 8 **tre**, poi **due in più** a ogni
  livello (5, 7, 9, ...); al massimo 80 formiche in campo;
- vanno sempre verso lo **scarafaggio di turno**: quando il turno passa, cambiano direzione;
- camminano veloci come uno scarafaggio, non saltano e non volano: restano **sempre attaccate al contorno
  del terreno**, su per le pareti e **a testa in giù** sotto le sporgenze (sull'acqua galleggiano);
- mordono **solo lo scarafaggio di turno, finché non ha sparato** (gli altri li scavalcano; dopo il colpo
  e tra un turno e l'altro non mordono nessuno): una formica sopra di lui lo **morde**: ogni morso toglie l'**1%** della vita, al massimo un
  morso al secondo per formica. Si sente un grido ("ahi", "ahie", "uhi") e il rumore del morso
  (menu 5 Esclamazioni: categorie "Morso di formica");
- i morsi non danno punti a nessuno; le **esplosioni uccidono le formiche** vicine e ogni formica uccisa
  dà **250 punti** a chi ha sparato (`ANT_KILL_POINTS`);
- se le formiche uccidono **l'ultimo scarafaggio della squadra di turno** nessuno vince: il livello
  **si ripete** sullo stesso campo e i punti fatti nel tentativo perso non contano.

Prove: `?livello=3` nell'indirizzo fa partire la serie dal livello 3 (con `?livello=21` le formiche arrivano dopo 30 s).

### 🛸 Ufo (dal livello 10)

Dal **livello 10** (costanti in `client/src/sim/Ufo.js`) di tanto in tanto passa un ufo:

- arriva da un orizzonte, attraversa il cielo, **sgancia un solo candelotto di dinamite** e se ne va;
  intanto **il gioco continua**: il tempo del turno scorre e gli scarafaggi si muovono;
- il **primo passaggio** arriva dopo **90 secondi** di gioco al livello 10, **5 secondi prima** a ogni
  livello successivo (11: 85 s, 12: 80 s, ...), mai prima di 20 s; colpisce la **squadra di turno**;
- quando il candelotto è esploso, **dopo 10-30 secondi** (scelti dal seed) l'ufo torna e colpisce
  **l'altra squadra**; poi, dopo di nuovo il tempo iniziale, il ciclo ricomincia;
- se è ora mentre qualcuno sta sparando, l'ufo aspetta che il colpo sia finito;
- sgancia il candelotto quando è sopra lo **scarafaggio attivo** della squadra (preciso, con un errore
  fino a 14 px); il candelotto **cade in verticale fino al terreno** (una **montagna sopra lo
  scarafaggio lo ferma prima**) ed **esplode dopo 5 secondi** come la dinamite normale: c'è tempo
  per scappare;
- se il candelotto cade vicino a uno scarafaggio **che non sta giocando** (di solito al passaggio
  contro l'altra squadra), il turno si **sospende** (tempo fermo, niente tiri) e **lui può scappare**,
  mosso da chi gioca con la sua squadra (il computer scappa da solo); dopo il botto il turno riprende
  con il tempo che aveva;
- i botti dell'ufo non danno punti a nessuno;
- se l'ufo uccide **lo scarafaggio che sta giocando** (prima che abbia tirato), tocca subito
  **all'altro scarafaggio della stessa squadra**, con il tempo del turno pieno;
- se l'ufo uccide **l'ultimo scarafaggio di una squadra** nessuno vince: il livello **si ripete**
  sullo stesso campo, come con le formiche.

Suono: ronzio dell'ufo (menu 5 Esclamazioni, categoria "Ufo"); la miccia e il botto sono quelli
della dinamite. Prove: `?livello=10` (o più alto per vederlo prima).

---

### ⚖️ Filosofia del Turno

- 10 secondi impongono decisioni rapide
- Non tutto può essere fatto in un turno
- Ogni movimento è una scelta
- Ogni attacco è definitivo

In **Scravagghi** il turno serve solo a **sopravvivere abbastanza a lungo da colpire**.

---

## 🎬 Replay e Analisi Partite

Ogni partita viene **automaticamente salvata** come replay.

### Accesso Replay

- **Giocatori FREE**: nessun accesso replay
- **Giocatori PREMIUM**: possono rivedere le proprie partite (30 giorni)
- **Giocatori PREMIUM+**: accesso illimitato a tutti i replay (anche storici)

### Utilizzo Replay

I replay permettono di:
- **Studiare gli errori**: rivedere cosa è andato storto
- **Imparare dalle vittorie**: capire le strategie vincenti
- **Analizzare avversari**: studiare il loro stile di gioco
- **Creare contenuti**: clip da condividere sui social

### Replay Tornei

Le partite di torneo sono **sempre pubbliche** e accessibili a tutti.

Questo permette:
- Trasparenza nelle competizioni
- Studio delle strategie dei top player
- Crescita della community

---

## 📊 Statistiche e Progressione

### Stats Tracciati

Il gioco registra (per utenti Premium):
- Accuracy: percentuale colpi a segno
- Damage medio per colpo
- Weapon effectiveness: danno per arma
- Win rate generale e per mappa
- Kill/Death ratio
- Tempo medio per decisione

### Leaderboard

- **ELO rating**: basato su partite ranked
- **Aggiornamento**: in tempo reale
- **Requisiti**: minimo 5 partite giocate
- **Visibilità**: pubblica per top 100

---

## 🎓 Tutorial e Apprendimento

Premium+ permette creazione tutorial con annotazioni:
- **Pause interattive**: spiegazioni dettagliate
- **Slow-motion**: evidenziare momenti chiave
- **Highlights**: cerchi e frecce per focus
- **Text overlay**: commenti testuali

Questo favorisce:
- Community di insegnamento
- Miglioramento skill generale
- Content creation di qualità
