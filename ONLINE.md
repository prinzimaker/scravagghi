# 🌐 Giocare online (1 contro 1)

Due giocatori, ognuno sul proprio computer, si sfidano dal browser.

## Come si gioca

1. Uno dei due apre il gioco, sceglie **6 Gioca online** e poi **Crea una stanza**.
   Compare un **codice di 4 lettere** e un **link**: li manda all'amico (WhatsApp, email...).
   Chi crea la stanza gioca con il **Team Verde**.
2. L'amico apre il link, oppure sceglie **6 Gioca online**, scrive il codice e preme **Entra**.
   Gioca con il **Team Rosso**.
3. La partita parte da sola. Nel proprio turno si gioca come sempre; nel turno dell'avversario
   si guarda quello che fa (anche dove sta mirando).
4. A fine livello compare il riepilogo con i punti del livello e quelli totali.
   **INVIO** chiede di passare al **livello successivo** (parte quando lo chiedono tutti e due, su un
   campo nuovo e con i punti che continuano), **S** salva la registrazione del livello,
   **Q** smette: la serie finisce per tutti e due e si vede il riepilogo finale (poi **M** torna al menu).

Se uno dei due chiude la pagina o perde la connessione, l'altro viene avvisato.

## Come funziona (in breve)

- La partita gira **nei due browser**: la simulazione è deterministica (stesso seed e stessi
  tasti = stessa partita), quindi si scambiano **solo i tasti premuti**, non lo stato.
  Il codice è in `client/src/net/LockstepSession.js`.
- Per ogni passo di gioco comanda solo chi è di turno; l'altro riceve i suoi passi e li
  rigioca identici, con un ritardo pari al tempo di rete.
- Ogni 5 secondi di gioco i due browser confrontano un'impronta dello stato: se un giorno
  non coincidesse più compare l'avviso "Le due partite non coincidono più".
- Il server (`online-server/`) non conosce le regole: tiene le stanze e passa i messaggi
  tra i due giocatori. Lo stesso codice gira su Node.js (`src/node-server.js`) e su
  Cloudflare (`cloudflare/worker.js`); le regole delle stanze sono in `src/rooms.js`.

## Provare sul proprio computer

Due finestre di terminale:

```bash
# 1) il server delle stanze (ws://localhost:8787)
cd online-server
npm install        # solo la prima volta
npm start

# 2) il gioco
cd client
npm run dev
```

Poi aprire il gioco in **due finestre del browser** (una può essere in incognito): in una si crea la
stanza, nell'altra si entra con il codice. In sviluppo il gioco cerca da solo il server su
`ws://<stesso computer>:8787`. Per provare con un altro computer della stessa rete:
`npm run dev -- --host` e aprire l'indirizzo "Network" che compare.

Per usare un server diverso basta aggiungere `?server=` all'indirizzo del gioco, ad esempio
`http://localhost:3000/?server=wss://scravagghi-online.esempio.workers.dev`.

## Pubblicare il server su Cloudflare (gratis)

Serve **una volta sola**. Cloudflare Workers ha un piano gratuito, senza carta di credito.

1. Creare un account gratuito su <https://dash.cloudflare.com/sign-up> e confermare l'email.
2. Sul proprio computer, nella cartella del progetto:

   ```bash
   cd online-server
   npm install
   npx wrangler login     # si apre il browser: accedere a Cloudflare e premere "Allow"
   npx wrangler deploy
   ```

   La prima volta Cloudflare può chiedere di scegliere un nome per il proprio sottodominio
   `workers.dev`: va bene qualsiasi nome.
   Alla fine compare l'indirizzo del server, simile a
   `https://scravagghi-online.<nome>.workers.dev`. Aprendolo nel browser si legge
   "Scravagghi online: 0 stanze aperte".
3. Dire al gioco pubblicato dove sta il server. Su GitHub:
   **Settings → Secrets and variables → Actions → scheda Variables → New repository variable**
   - Name: `ONLINE_SERVER_URL`
   - Value: lo stesso indirizzo, ma con **`wss://`** al posto di `https://`
     (es. `wss://scravagghi-online.<nome>.workers.dev`)
4. Ripubblicare il gioco: scheda **Actions → "Pubblica su GitHub Pages" → Run workflow**.

Da quel momento in <https://prinzimaker.github.io/scravagghi/> la voce "Gioca online" funziona.
Se la variabile manca, il pannello online dice che il gioco online non è ancora attivo.

Per aggiornare il server dopo una modifica di `online-server/`: di nuovo `npx wrangler deploy`.

### Limiti del piano gratuito

Il server usa un solo *Durable Object* di Cloudflare per tutte le stanze. Secondo la
[pagina dei prezzi](https://developers.cloudflare.com/durable-objects/platform/pricing/)
(novembre 2026), nel piano gratuito ci sono ogni giorno 100.000 richieste e 13.000 GB-s di
tempo di calcolo; i messaggi WebSocket in arrivo contano 1 richiesta ogni 20, quelli in uscita
non contano. Una partita di 10 minuti manda circa 30 messaggi al secondo, cioè circa 900
richieste: all'incirca un centinaio di partite al giorno. Il tempo di calcolo basta anche con
il server sempre occupato (un solo oggetto acceso al massimo 24 ore al giorno).
Se un limite viene superato, le nuove partite falliscono fino a mezzanotte (ora UTC).
