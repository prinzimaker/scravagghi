/**
 * Serie di livelli: a fine livello si passa a un campo nuovo e il punteggio
 * delle squadre si somma, anche quando è negativo. La serie finisce quando
 * qualcuno smette; vince la squadra con il totale più alto.
 *
 * Solo dati semplici (niente Phaser): passa da un livello all'altro con
 * scene.restart({ series }) ed è identica nei due browser di una partita
 * online, perché si calcola dalla simulazione (deterministica).
 *
 * series = {
 *   level: 1, 2, ...            // livello che si sta giocando
 *   totals: [verde, rosso],      // punti delle squadre PRIMA di questo livello
 *   playerTotals: { id: punti }, // punti di ogni scarafaggio prima di questo livello
 *   history: [{ level, seed, teamScores: [v, r], winnerTeam }]  // livelli finiti
 * }
 */

export function newSeries() {
  return { level: 1, totals: [0, 0], playerTotals: {}, history: [] };
}

/**
 * Controlla e ripulisce una serie arrivata da fuori (es. dentro un registro)
 */
export function normalizeSeries(series) {
  if (!series || !Number.isInteger(series.level) || series.level < 1) return newSeries();
  const totals = Array.isArray(series.totals) && series.totals.length === 2 &&
    series.totals.every(Number.isFinite) ? [...series.totals] : [0, 0];
  const playerTotals = {};
  if (series.playerTotals && typeof series.playerTotals === 'object') {
    for (const [id, points] of Object.entries(series.playerTotals)) {
      if (Number.isFinite(points)) playerTotals[id] = points;
    }
  }
  const history = Array.isArray(series.history) ? series.history.map(h => ({ ...h })) : [];
  return { level: series.level, totals, playerTotals, history };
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
  // Hanno vinto le formiche o un ufo: il livello si rigioca e i suoi punti non contano
  const repeat = !!(sim.antsWon || sim.ufoWon);
  const counted = repeat ? [0, 0] : levelScores;
  return {
    level: series.level,
    seed: sim.seed,
    repeat,
    winnerTeam: !repeat && (sim.winnerTeam === 0 || sim.winnerTeam === 1) ? sim.winnerTeam : -1,
    teamScores: levelScores,
    totals: [series.totals[0] + counted[0], series.totals[1] + counted[1]],
    players: sim.beetles.map(b => ({
      id: b.id,
      name: b.name,
      team: b.team_id,
      alive: b.isAlive(),
      score: b.score,
      total: (series.playerTotals[b.id] || 0) + (repeat ? 0 : b.score)
    }))
  };
}

/**
 * La serie dopo un livello finito: il livello successivo parte da qui
 */
export function advanceSeries(series, result) {
  // Livello da ripetere: si resta allo stesso livello, con gli stessi punti
  if (result.repeat) return normalizeSeries(series);
  const playerTotals = { ...series.playerTotals };
  result.players.forEach(p => { playerTotals[p.id] = p.total; });
  return {
    level: series.level + 1,
    totals: [...result.totals],
    playerTotals,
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
 * Chi vince la serie: la squadra con più punti in totale (-1 = pari)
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
