// Pure logic for the cook-off market: odds, cooking points, bet scoring,
// upsets and awards. No DOM, no Firebase, so it can be tested with node.
//
// A "ranking" is an array of team ids from best (index 0) to worst.

export const ROUNDS = [
  { key: 'guac', label: 'Guac', course: 'Appetizer', emoji: '🥑', mult: 1 },
  { key: 'entree', label: 'Cook-Off', course: 'Entrée', emoji: '🍳', mult: 2 },
];
export const OVERALL = { key: 'overall', label: 'Final Scores', course: 'Head chef', emoji: '🏆', mult: 1 };
export const MARKETS = [...ROUNDS, OVERALL];

// Bettor scoring, per round, before the round multiplier (guac ×1, entrée ×2).
export const BET_POINTS = { exact: 3, close: 1, perfect: 5, callMax: 10 };

// Odds model. Each bet adds weight to every team by where it ranked them:
// 1st = 1, 2nd = 0.2, 3rd = 0.04 ... Every team also starts with a small
// prior, so one bet can't make anyone a 100% lock.
const DECAY = 0.2;
const PRIOR = 0.5;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

export function isFullRanking(r, teamIds) {
  return Array.isArray(r) && r.length === teamIds.length
    && teamIds.every((id) => r.includes(id)) && new Set(r).size === r.length;
}

// Bets whose rankings match the current team list (a team added or removed
// after someone bet makes their bet stale until they update it).
export function validBets(bets, teamIds) {
  if (teamIds.length < 2) return [];
  return bets.filter((b) => b && isFullRanking(b.guac, teamIds) && isFullRanking(b.entree, teamIds));
}

// Win probability for each team, from a list of rankings. Sums to 1.
export function odds(rankings, teamIds) {
  const w = Object.fromEntries(teamIds.map((id) => [id, PRIOR]));
  for (const r of rankings) r.forEach((id, i) => { if (id in w) w[id] += DECAY ** i; });
  const total = sum(Object.values(w));
  return Object.fromEntries(teamIds.map((id) => [id, total ? w[id] / total : 0]));
}

// Average predicted finishing spot (1 = best). With no bets, everyone is mid-pack.
export function expectedRank(rankings, teamIds) {
  const n = teamIds.length;
  return Object.fromEntries(teamIds.map((id) => {
    if (!rankings.length) return [id, (n + 1) / 2];
    return [id, sum(rankings.map((r) => r.indexOf(id) + 1)) / rankings.length];
  }));
}

// dist[id][k] = share of bets that put team id in spot k (0-based).
export function distribution(rankings, teamIds) {
  const n = teamIds.length;
  return Object.fromEntries(teamIds.map((id) => {
    const row = Array(n).fill(0);
    rankings.forEach((r) => { const k = r.indexOf(id); if (k >= 0) row[k] += 1; });
    return [id, row.map((c) => (rankings.length ? c / rankings.length : 0))];
  }));
}

// Cooking points for finishing in `place` (0-based) of n teams.
// Last place gets 1 × mult, first gets n × mult.
export const placePoints = (n, place, mult) => (place < 0 ? 0 : (n - place) * mult);

// The overall order a set of round rankings implies: total cooking points,
// ties broken by the entrée.
export function overallOrder(byRound, teamIds) {
  const n = teamIds.length;
  const pts = (id) => sum(ROUNDS.map((r) => placePoints(n, byRound[r.key].indexOf(id), r.mult)));
  return [...teamIds].sort((a, b) => pts(b) - pts(a) || byRound.entree.indexOf(a) - byRound.entree.indexOf(b));
}

// Rankings each market uses: the bet's guac order, entrée order, or implied overall order.
export function marketRankings(bets, teamIds, key) {
  return bets.map((b) => (key === 'overall' ? overallOrder(b, teamIds) : b[key]));
}

// Everything a market card shows, from the bets placed so far.
export function marketView(bets, teamIds, key) {
  const rankings = marketRankings(bets, teamIds, key);
  const p = odds(rankings, teamIds);
  // Price history: replay the bets in the order they came in.
  const ordered = [...bets].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const history = [odds([], teamIds)];
  const seen = [];
  for (const b of ordered) {
    seen.push(key === 'overall' ? overallOrder(b, teamIds) : b[key]);
    history.push(odds(seen, teamIds));
  }
  return {
    key,
    p,
    exp: expectedRank(rankings, teamIds),
    dist: distribution(rankings, teamIds),
    history: Object.fromEntries(teamIds.map((id) => [id, history.map((h) => h[id])])),
    order: [...teamIds].sort((a, b) => p[b] - p[a]),
    count: rankings.length,
  };
}

// Display helpers.
export const cents = (p) => `${Math.round(p * 100)}¢`;
export function american(p) {
  if (p <= 0 || p >= 1) return '—';
  return p >= 0.5 ? `−${Math.round((100 * p) / (1 - p))}` : `+${Math.round((100 * (1 - p)) / p)}`;
}
export function upsetLabel(p) {
  if (p >= 0.5) return { tag: 'Chalk', note: 'the favorite delivered' };
  if (p >= 0.3) return { tag: 'Mild surprise', note: 'not the favorite, not a shock' };
  if (p >= 0.15) return { tag: 'Upset', note: 'the market was not on this' };
  return { tag: 'Stunner', note: 'nobody saw this coming' };
}

// Points for calling the winner, priced like a prediction-market share:
// (100 − closing price in ¢) ÷ 10, at least 1. A 20¢ underdog pays 8, an 80¢ favorite pays 2.
export const callPoints = (price) => Math.max(1, Math.round(BET_POINTS.callMax * (1 - price)));

// Actual results. results = { guac: ranking|null, entree: ranking|null }.
export function standings(teamIds, results) {
  const n = teamIds.length;
  const rows = teamIds.map((id) => {
    const row = { id, total: 0 };
    for (const r of ROUNDS) {
      const order = results?.[r.key];
      if (order) {
        const place = order.indexOf(id);
        row[r.key] = { place, pts: placePoints(n, place, r.mult) };
        row.total += row[r.key].pts;
      } else row[r.key] = null;
    }
    return row;
  });
  const entreePlace = (row) => (row.entree ? row.entree.place : n);
  rows.sort((a, b) => b.total - a.total || entreePlace(a) - entreePlace(b));
  rows.forEach((row, i) => { row.place = i; });
  return rows;
}

export const allJudged = (results) => ROUNDS.every((r) => Array.isArray(results?.[r.key]));

// Score one bet against whatever results are in. `closing` = { guac, entree, overall } market views.
export function scoreBet(bet, teamIds, results, closing) {
  const out = { total: 0, rounds: {}, exact: 0, bestCall: null };
  for (const r of ROUNDS) {
    const actual = results?.[r.key];
    if (!actual) { out.rounds[r.key] = null; continue; }
    const pred = bet[r.key];
    let exact = 0, close = 0;
    pred.forEach((id, i) => {
      const a = actual.indexOf(id);
      if (a === i) exact += 1;
      else if (Math.abs(a - i) === 1) close += 1;
    });
    const perfect = exact === actual.length;
    const price = closing[r.key].p[actual[0]];
    const called = pred[0] === actual[0];
    const call = called ? callPoints(price) : 0;
    const raw = exact * BET_POINTS.exact + close * BET_POINTS.close + (perfect ? BET_POINTS.perfect : 0) + call;
    out.rounds[r.key] = { exact, close, perfect, called, call: call * r.mult, points: raw * r.mult, price };
    out.total += raw * r.mult;
    out.exact += exact;
    if (called && (!out.bestCall || price < out.bestCall.price)) out.bestCall = { round: r.key, team: actual[0], price };
  }
  if (allJudged(results)) {
    const champ = standings(teamIds, results)[0].id;
    const price = closing.overall.p[champ];
    const called = overallOrder(bet, teamIds)[0] === champ;
    const call = called ? callPoints(price) * OVERALL.mult : 0;
    out.rounds.overall = { called, call, points: call, price };
    out.total += call;
    if (called && (!out.bestCall || price < out.bestCall.price)) out.bestCall = { round: 'overall', team: champ, price };
  } else out.rounds.overall = null;
  return out;
}

// Max a bet can earn with n teams (shown in the rules).
export function maxScore(n) {
  const perRound = n * BET_POINTS.exact + BET_POINTS.perfect + BET_POINTS.callMax;
  return sum(ROUNDS.map((r) => perRound * r.mult)) + BET_POINTS.callMax * OVERALL.mult;
}

// Leaderboard of bettors, best first. Ties: more exact spots, then earlier bet.
export function leaderboard(bets, teamIds, results, closing) {
  return bets
    .map((b) => ({ bet: b, score: scoreBet(b, teamIds, results, closing) }))
    .sort((a, b) => b.score.total - a.score.total || b.score.exact - a.score.exact
      || (a.bet.createdAt || 0) - (b.bet.createdAt || 0));
}

// How each team did against the market, per judged round and overall.
// delta > 0: finished better than the bettors expected.
export function upsets(teamIds, results, closing) {
  const list = [];
  for (const r of ROUNDS) {
    const actual = results?.[r.key];
    if (!actual) continue;
    for (const id of teamIds) {
      const exp = closing[r.key].exp[id];
      const place = actual.indexOf(id) + 1;
      list.push({ id, round: r.key, exp, place, delta: exp - place, p: closing[r.key].p[id] });
    }
  }
  return list;
}

// Awards, once both rounds are judged. Each: { key, emoji, title, who, line }.
// `names` maps team id -> display name.
export function awards({ teamIds, results, closing, bets, names }) {
  if (!allJudged(results) || teamIds.length < 2) return [];
  const out = [];
  const nm = (id) => names[id] || '?';
  const pct = (p) => `${Math.round(p * 100)}%`;
  const ord = (k) => ['1st', '2nd', '3rd'][k - 1] || `${k}th`;
  const table = standings(teamIds, results);
  const champ = table[0];

  out.push({ key: 'champ', emoji: '👑', title: 'Head Chef', who: nm(champ.id),
    line: `${champ.total} cooking points. The market had them at ${pct(closing.overall.p[champ.id])} to take it all.` });
  for (const r of ROUNDS) {
    const w = results[r.key][0];
    out.push({ key: `win-${r.key}`, emoji: r.emoji, title: r.key === 'guac' ? 'Holy Guacamole' : 'Main Character Energy', who: nm(w),
      line: `Won the ${r.label.toLowerCase()} round at ${pct(closing[r.key].p[w])} odds (${upsetLabel(closing[r.key].p[w]).tag.toLowerCase()}).` });
  }

  const ups = upsets(teamIds, results, closing);
  const best = [...ups].sort((a, b) => b.delta - a.delta || a.p - b.p)[0];
  if (best && best.delta >= 0.5) {
    const r = ROUNDS.find((x) => x.key === best.round);
    out.push({ key: 'upset', emoji: '📈', title: 'Biggest Upset', who: nm(best.id),
      line: `Bettors had them finishing around ${best.exp.toFixed(1)} in the ${r.label.toLowerCase()}. They came ${ord(best.place)}.` });
  }
  const worst = [...ups].sort((a, b) => a.delta - b.delta || b.p - a.p)[0];
  if (worst && worst.delta <= -0.5) {
    const r = ROUNDS.find((x) => x.key === worst.round);
    out.push({ key: 'flop', emoji: '📉', title: 'Overpriced', who: nm(worst.id),
      line: `Priced to finish around ${worst.exp.toFixed(1)} in the ${r.label.toLowerCase()}, came ${ord(worst.place)}. The market owes them an apology (or vice versa).` });
  }
  const last = table[table.length - 1];
  out.push({ key: 'spoon', emoji: '🥄', title: 'Wooden Spoon', who: nm(last.id),
    line: `Last overall with ${last.total} points. Somebody had to. Thank you for your service.` });

  if (bets.length) {
    const lb = leaderboard(bets, teamIds, results, closing);
    const top = lb[0];
    out.push({ key: 'oracle', emoji: '🔮', title: 'The Oracle', who: top.bet.name,
      line: `Best bettor with ${top.score.total} points.` });
    const sharp = [...lb].sort((a, b) => b.score.exact - a.score.exact)[0];
    if (sharp.score.exact > 0 && sharp !== top) {
      out.push({ key: 'sharp', emoji: '🎯', title: 'Sharpshooter', who: sharp.bet.name,
        line: `${sharp.score.exact} spots called exactly right across both rounds.` });
    }
    const calls = lb.filter((x) => x.score.bestCall).sort((a, b) => a.score.bestCall.price - b.score.bestCall.price);
    if (calls.length && calls[0].score.bestCall.price < 0.5) {
      const c = calls[0].score.bestCall;
      const label = c.round === 'overall' ? 'the overall title' : `the ${ROUNDS.find((x) => x.key === c.round).label.toLowerCase()}`;
      out.push({ key: 'contrarian', emoji: '💎', title: 'Diamond Hands', who: calls[0].bet.name,
        line: `Called ${nm(c.team)} winning ${label} at ${cents(c.price)}. Everyone else was on someone else.` });
    }
    if (lb.length > 2) {
      const bottom = lb[lb.length - 1];
      out.push({ key: 'fade', emoji: '🙃', title: 'Inverse Oracle', who: bottom.bet.name,
        line: `${bottom.score.total} points. Next time, bet the opposite of whatever they say.` });
    }
    // Ranked their own team first in both rounds; the further it fell, the better the award.
    const delusional = bets
      .filter((b) => b.team && teamIds.includes(b.team) && b.guac[0] === b.team && b.entree[0] === b.team)
      .map((b) => ({ b, place: table.findIndex((row) => row.id === b.team) }))
      .filter((x) => x.place > 0)
      .sort((a, b) => b.place - a.place)[0];
    if (delusional) {
      out.push({ key: 'delusion', emoji: '🫠', title: 'Unshakeable Self-Belief', who: delusional.b.name,
        line: `Bet their own team to win both rounds. They finished ${ord(delusional.place + 1)}. Respect.` });
    }
  }
  return out;
}
