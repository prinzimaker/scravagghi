/**
 * Serie di livelli: si va al livello successivo solo vincendo, e il punteggio
 * delle squadre si somma, anche quando è negativo.
 *
 * Vite: ogni giocatore parte con START_LIVES e ne perde una per ogni livello
 * perso; quelle trovate nelle casse si aggiungono. Il computer non ha vite
 * (null): se vince lui, il giocatore rigioca lo stesso livello su un campo
 * nuovo. In due c'è sempre un vincitore, quindi si va avanti e perde una vita
 * chi ha perso. La serie finisce quando una squadra resta senza vite, oppure
 * quando qualcuno smette (allora vince chi ha più punti).
 *
 * Munizioni: i giocatori non ricaricano le armi tra un livello e l'altro
 * (richiesta di Aldus). Ogni scarafaggio riparte con i colpi che gli erano
 * rimasti, anche se era morto e anche se il livello è perso. Il computer
 * invece ricomincia sempre con i colpi iniziali.
 *
 * Solo dati semplici (niente Phaser): passa da un livello all'altro con
 * scene.restart({ series }) ed è identica nei due browser di una partita
 * online, perché si calcola dalla simulazione (deterministica).
 *
 * series = {
 *   level: 1, 2, ...            // livello che si sta giocando
 *   lives: [verde, rosso],       // vite PRIMA di questo livello; null = il computer, senza vite
 *   totals: [verde, rosso],      // punti delle squadre PRIMA di questo livello
 *   playerTotals: { id: punti }, // punti di ogni scarafaggio prima di questo livello
 *   ammo: { id: { arma: colpi } }, // colpi con cui comincia questo livello; chi manca ha quelli iniziali
 *   history: [{ level, seed, teamScores: [v, r], winnerTeam }]  // livelli finiti
 * }
 */

/** Vite di ogni giocatore all'inizio della serie */
export const START_LIVES = 3;

export function newSeries() {
  return { level: 1, lives: [START_LIVES, START_LIVES], totals: [0, 0], playerTotals: {}, ammo: {}, history: [] };
}

/**
 * La stessa serie con le vite adatte a chi gioca: la squadra del computer non
 * ne ha, le squadre dei giocatori sì
 * @param {number|null} computerTeam - squadra del computer (null: solo giocatori)
 */
export function withPlayers(series, computerTeam = null) {
  const lives = series.lives.map((n, team) => (team === computerTeam ? null : n === null ? START_LIVES : n));
  return { ...series, lives };
}

/**
 * Controlla e ripulisce una serie arrivata da fuori (es. dentro un registro)
 */
export function normalizeSeries(series) {
  if (!series || !Number.isInteger(series.level) || series.level < 1) return newSeries();
  const totals = Array.isArray(series.totals) && series.totals.length === 2 &&
    series.totals.every(Number.isFinite) ? [...series.totals] : [0, 0];
  const validLives = Array.isArray(series.lives) && series.lives.length === 2 &&
    series.lives.every(n => n === null || (Number.isInteger(n) && n > 0)) && series.lives.some(n => n !== null);
  const lives = validLives ? [...series.lives] : [START_LIVES, START_LIVES];
  const playerTotals = {};
  if (series.playerTotals && typeof series.playerTotals === 'object') {
    for (const [id, points] of Object.entries(series.playerTotals)) {
      if (Number.isFinite(points)) playerTotals[id] = points;
    }
  }
  const ammo = {};
  if (series.ammo && typeof series.ammo === 'object') {
    for (const [id, weapons] of Object.entries(series.ammo)) {
      if (weapons && typeof weapons === 'object') ammo[id] = { ...weapons };
    }
  }
  const history = Array.isArray(series.history) ? series.history.map(h => ({ ...h })) : [];
  return { level: series.level, lives, totals, playerTotals, ammo, history };
}

/**
 * Punti delle due squadre in questo livello (somma degli scarafaggi)
 */
export function teamScores(sim) {
  const scores = [0, 0];
  for (const beetle of sim.beetles) scores[beetle.team_id] += beetle.score;
  return scores;
}

/**
 * Risultato del livello appena giocato, con i totali aggiornati
 */
export function levelResult(series, sim) {
  const levelScores = teamScores(sim);
  // Nessuno ha vinto (pari, formiche o ufo): il livello si rigioca uguale e
  // punti e vite trovate non contano
  const repeat = !!(sim.antsWon || sim.ufoWon) || sim.winnerTeam === -1;
  const counted = repeat ? [0, 0] : levelScores;
  const winnerTeam = !repeat && (sim.winnerTeam === 0 || sim.winnerTeam === 1) ? sim.winnerTeam : -1;
  const livesFound = repeat ? [0, 0] : [...sim.crates.livesFound];
  const lives = series.lives.map((n, team) => (
    n === null ? null : n + livesFound[team] - (winnerTeam === 1 - team ? 1 : 0)
  ));
  return {
    level: series.level,
    seed: sim.seed,
    repeat,
    winnerTeam,
    lives,
    // Si va avanti solo se ha vinto un giocatore (non il computer)
    advance: winnerTeam !== -1 && series.lives[winnerTeam] !== null,
    // Squadra rimasta senza vite: la serie è finita (-1 = nessuna)
    outOfLives: lives.indexOf(0),
    teamScores: levelScores,
    totals: [series.totals[0] + counted[0], series.totals[1] + counted[1]],
    players: sim.beetles.map(b => ({
      id: b.id,
      name: b.name,
      team: b.team_id,
      alive: b.isAlive(),
      score: b.score,
      ammo: b.weaponInventory.limitedAmmo(),
      total: (series.playerTotals[b.id] || 0) + (repeat ? 0 : b.score)
    }))
  };
}

/**
 * La serie dopo un livello finito: il livello successivo parte da qui
 */
export function advanceSeries(series, result) {
  // Livello da ripetere: si resta allo stesso livello, con gli stessi punti
  // e gli stessi colpi con cui era cominciato
  if (result.repeat) return normalizeSeries(series);
  const playerTotals = { ...series.playerTotals };
  result.players.forEach(p => { playerTotals[p.id] = p.total; });
  // Solo i giocatori: la squadra del computer (senza vite) ricomincia coi colpi iniziali
  const ammo = {};
  result.players.forEach(p => { if (series.lives[p.team] !== null) ammo[p.id] = { ...p.ammo }; });
  return {
    level: series.level + (result.advance ? 1 : 0),
    lives: [...result.lives],
    totals: [...result.totals],
    playerTotals,
    ammo,
    history: [...series.history, {
      level: result.level,
      seed: result.seed,
      teamScores: [...result.teamScores],
      winnerTeam: result.winnerTeam
    }]
  };
}

/**
 * Livelli vinti da ogni squadra
 */
export function levelsWon(history) {
  const won = [0, 0];
  history.forEach(h => { if (h.winnerTeam === 0 || h.winnerTeam === 1) won[h.winnerTeam]++; });
  return won;
}

/**
 * Chi vince la serie quando finisce: chi ha ancora vite, altrimenti (qualcuno
 * ha smesso) chi ha più punti
 */
export function seriesWinner(series) {
  const out = series.lives.indexOf(0);
  return out === -1 ? seriesLeader(series.totals) : 1 - out;
}

/**
 * Chi è in testa ai punti: la squadra con più punti in totale (-1 = pari)
 */
export function seriesLeader(totals) {
  if (totals[0] > totals[1]) return 0;
  if (totals[1] > totals[0]) return 1;
  return -1;
}

/**
 * Campo del livello successivo, ricavato dal campo di quello appena finito:
 * con ?seed=N nell'URL tutta la serie si ripete uguale (comodo per le prove)
 */
export function nextLevelSeed(seed, level) {
  let h = (Math.imul((seed >>> 0) ^ 0x9e3779b9, 2654435761) + Math.imul(level, 40503)) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return 1 + (h % 999999999);
}

/**
 * Punti con il segno davanti (+120, -35, 0)
 */
export function signed(points) {
  return points > 0 ? `+${points.toLocaleString('it-IT')}` : points.toLocaleString('it-IT');
}
