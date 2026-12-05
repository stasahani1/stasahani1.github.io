import { createStore } from './store.js?v=202612052045';
import { DEFAULT_TITLE } from './config.js?v=202612052045';
import {
  ROUNDS, OVERALL, MARKETS, validBets, isFullRanking, marketView, cents, american, upsetLabel,
  callPoints, standings, allJudged, leaderboard, upsets, awards, maxScore, overallOrder,
} from './market.js?v=202612052045';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (p) => `${Math.round(p * 100)}%`;
const ord = (k) => ['1st', '2nd', '3rd'][k - 1] || `${k}th`;
const newId = () => `t${Math.random().toString(36).slice(2, 8)}`;
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

let store;
let event = null;
let bets = [];
let D = null;                 // everything derived from event + bets

// Bet slip (memory only, never saved to the browser).
let slip = { view: 'pick', id: null };   // view: pick | form | ticket
let draft = null;                        // { name, team, guac: [], entree: [] }
let lastBetKey = null;

// Host panel drafts.
let host = null;                          // { title, judge, teams: [{id,name,members}] }
let hostRes = { guac: [], entree: [] };   // judge's rankings being entered
let lastHostKey = null;
let lastResultsKey = null;
const armed = new Set();                  // two-tap confirm buttons
let consensusTab = 'guac';

// ---------- boot ----------
(async function boot() {
  try {
    store = await createStore();
  } catch (err) {
    console.error(err);
    $('#marketsBody').innerHTML = '<p class="error">Couldn’t reach the market. Refresh and try again?</p>';
    return;
  }
  if (store.mode === 'demo') $('#demoBanner').hidden = false;
  store.subscribe(({ event: ev, bets: list }) => {
    event = ev;
    bets = list.filter((b) => b && b.name);
    D = derive();
    renderAll();
  }, (err) => {
    console.error(err);
    toast('Lost connection to the market. Refresh?');
  });
})();

function derive() {
  const teams = event?.teams || [];
  const ids = event?.teamIds || [];
  const names = Object.fromEntries(teams.map((t) => [t.id, t.name]));
  const results = event?.results || { guac: null, entree: null };
  const valid = validBets(bets, ids);
  const views = Object.fromEntries(MARKETS.map((m) => [m.key, marketView(valid, ids, m.key)]));
  const anyResult = ROUNDS.some((r) => results[r.key]);
  const phase = !event || ids.length < 2 ? 'setup'
    : allJudged(results) ? 'settled'
    : anyResult ? 'judging'
    : event.locked ? 'closed' : 'open';
  return { teams, ids, names, results, valid, views, phase, anyResult };
}

const teamName = (id) => D.names[id] || '???';
const teamOf = (id) => D.teams.find((t) => t.id === id);
const isStale = (b) => !isFullRanking(b.guac, D.ids) || !isFullRanking(b.entree, D.ids);

function winnerOf(key) {
  if (key === 'overall') return allJudged(D.results) ? standings(D.ids, D.results)[0].id : null;
  return D.results[key]?.[0] || null;
}

function renderAll() {
  renderStatus();
  renderHero();
  renderTicker();
  renderMarkets();
  renderConsensus();
  renderResults();
  renderBet();
  renderBook();
  renderRules();
  renderHost();
}

// ---------- status + hero ----------
const PHASE = {
  setup: ['Setting up', 'idle'],
  open: ['Market open', 'live'],
  closed: ['Bets locked', 'locked'],
  judging: ['Judging', 'locked'],
  settled: ['Settled', 'done'],
};

function renderStatus() {
  const [label, cls] = PHASE[D.phase];
  const el = $('#status');
  el.className = `status ${cls}`;
  el.innerHTML = `<span class="pulse"></span>${label}`;
}

function renderHero() {
  const title = event?.title || DEFAULT_TITLE;
  $('#title').innerHTML = esc(title).replace(/(\S+-\S+)/g, '<span class="nw">$1</span>');
  document.title = `${title} · Live Odds`;
  const judge = event?.judge ? `Judged by ${esc(event.judge)}. ` : '';
  const sub = {
    setup: 'The host is setting up the teams. Odds open as soon as they’re in.',
    open: `${judge}Rank every team for the guac and the entrée. The odds move with every bet.`,
    closed: `${judge}Bets are locked. These are the closing odds. Now we cook.`,
    judging: `${judge}Results are coming in.`,
    settled: `${judge}It’s official. Here’s who cooked, who choked, and who called it.`,
  }[D.phase];
  $('#sub').innerHTML = sub;
  $('#eyebrow').textContent = `${PHASE[D.phase][0]} · guac ×1 · entrée ×2`;
  $('#statBets').textContent = D.valid.length;
  $('#statTeams').textContent = D.ids.length || '–';
  if (D.phase === 'settled') {
    $('#statFav').textContent = teamName(winnerOf('overall'));
    $('#statFavLbl').textContent = 'head chef 👑';
  } else if (D.ids.length >= 2) {
    const fav = D.views.overall.order[0];
    $('#statFav').textContent = D.valid.length ? `${teamName(fav)} ${pct(D.views.overall.p[fav])}` : 'Anyone’s';
    $('#statFavLbl').textContent = 'favorite to win it all';
  } else {
    $('#statFav').textContent = '–';
  }
  const cta = $('#heroCta');
  if (D.phase === 'open') { cta.textContent = 'Place your bet'; cta.href = '#bet'; }
  else if (D.phase === 'setup') { cta.textContent = 'Set up teams'; cta.href = '#host'; }
  else if (D.anyResult) { cta.textContent = 'See the results'; cta.href = '#results'; }
  else { cta.textContent = 'Find my bet'; cta.href = '#bet'; }
  $('#navResults').hidden = !D.anyResult;
}

// ---------- ticker ----------
function renderTicker() {
  const ticker = $('#ticker');
  if (D.ids.length < 2) { ticker.hidden = true; return; }
  ticker.hidden = false;
  const items = MARKETS.flatMap((m) => D.views[m.key].order.map((id) => {
    const h = D.views[m.key].history[id];
    const move = h.length > 1 ? Math.round((h[h.length - 1] - h[h.length - 2]) * 100) : 0;
    const arrow = move > 0 ? `<i class="up">▲${move}</i>` : move < 0 ? `<i class="down">▼${-move}</i>` : '<i>–</i>';
    return `<span>${m.emoji} ${esc(teamName(id))} <b>${cents(D.views[m.key].p[id])}</b> ${arrow}</span>`;
  })).join('');
  $('#tickerTrack').innerHTML = `<div>${items}</div><div>${items}</div>`;
}

// ---------- markets ----------
function sparkline(values, max) {
  const w = 84, h = 26;
  if (values.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`);
  const up = values[values.length - 1] >= values[0];
  return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts.join(' ')}" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

function marketQuestion(m) {
  if (m.key === 'overall') return 'Who wins it all?';
  return m.key === 'guac' ? 'Who makes the best guac?' : 'Who wins the entrée?';
}

function renderMarkets() {
  const body = $('#marketsBody');
  if (D.ids.length < 2) {
    body.innerHTML = `<div class="empty">
      <p><b>No teams yet.</b> The odds board opens once the host adds at least two teams.</p>
      <a class="btn btn-ghost btn-small" href="#host" data-open-host>Host: set up teams</a></div>`;
    return;
  }
  body.innerHTML = MARKETS.map((m) => {
    const v = D.views[m.key];
    const win = winnerOf(m.key);
    const max = Math.max(0.3, ...D.ids.flatMap((id) => v.history[id]));
    const longshot = v.order[v.order.length - 1];
    const state = win ? 'Resolved' : D.phase === 'open' ? 'Open' : 'Closed';
    const rows = v.order.map((id) => {
      const p = v.p[id];
      const h = v.history[id];
      const move = h.length > 1 ? Math.round((h[h.length - 1] - h[h.length - 2]) * 100) : 0;
      const tag = win === id ? '<span class="tag won">✓ Won</span>'
        : !win && v.count && id === v.order[0] ? '<span class="tag fav">Favorite</span>'
        : !win && v.count && D.ids.length > 2 && id === longshot ? '<span class="tag long">Long shot</span>' : '';
      return `<li class="outcome ${win ? (win === id ? 'won' : 'lost') : ''}">
        <div class="o-name"><b>${esc(teamName(id))}</b>${tag}<small>${esc(teamOf(id)?.members || '')}</small></div>
        ${sparkline(h, max)}
        <div class="o-price"><b>${pct(p)}</b><small>${cents(p)}<span class="am"> · ${american(p)}</span>${move ? ` · <i class="${move > 0 ? 'up' : 'down'}">${move > 0 ? '▲' : '▼'}${Math.abs(move)}</i>` : ''}</small></div>
        <div class="o-bar"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
      </li>`;
    }).join('');
    const foot = win
      ? `<p class="m-foot settled"><b>${esc(teamName(win))}</b> won at ${cents(v.p[win])}. <span class="u-tag">${upsetLabel(v.p[win]).tag}</span> ${upsetLabel(v.p[win]).note}.</p>`
      : `<p class="m-foot">${v.count} bet${v.count === 1 ? '' : 's'}${m.key === 'overall' ? ' · from each bet’s guac + entrée (×2)' : ` · ${m.course.toLowerCase()} · points ×${m.mult}`}</p>`;
    return `<article class="market m-${m.key}">
      <header><span class="m-emoji">${m.emoji}</span><div><h3>${marketQuestion(m)}</h3><p>${m.key === 'overall' ? 'Head chef · most cooking points' : `${m.label} round · ${m.course}`}</p></div>
        <span class="m-state s-${state.toLowerCase()}">${state}</span></header>
      <ol class="outcomes">${rows}</ol>
      ${foot}
    </article>`;
  }).join('');
}

function renderConsensus() {
  const el = $('#consensus');
  if (D.ids.length < 2) { el.innerHTML = ''; return; }
  const m = MARKETS.find((x) => x.key === consensusTab);
  const v = D.views[m.key];
  const n = D.ids.length;
  const actual = m.key === 'overall'
    ? (allJudged(D.results) ? standings(D.ids, D.results).map((r) => r.id) : null)
    : D.results[m.key];
  const order = [...D.ids].sort((a, b) => v.exp[a] - v.exp[b] || v.p[b] - v.p[a]);
  const heads = Array.from({ length: n }, (_, k) => `<th>${ord(k + 1)}</th>`).join('');
  const rows = order.map((id, i) => {
    const cells = v.dist[id].map((s) => `<td><span class="heat" style="--a:${s.toFixed(3)}">${s ? pct(s) : '·'}</span></td>`).join('');
    let act = '';
    if (actual) {
      const place = actual.indexOf(id) + 1;
      const delta = v.exp[id] - place;
      const cls = delta >= 0.5 ? 'up' : delta <= -0.5 ? 'down' : '';
      act = `<td class="act ${cls}">${ord(place)} ${cls === 'up' ? '▲' : cls === 'down' ? '▼' : ''}</td>`;
    }
    return `<tr><td class="rk">${i + 1}</td><td class="tm">${esc(teamName(id))}</td><td class="num">${v.count ? v.exp[id].toFixed(1) : '–'}</td>${cells}${act}</tr>`;
  }).join('');
  el.innerHTML = `
    <div class="cons-head">
      <div><h3>Projected finish</h3><p>Where bettors put each team. Heat = share of bets.</p></div>
      <div class="tabs" role="tablist">${MARKETS.map((x) => `<button role="tab" aria-selected="${x.key === consensusTab}" data-tab="${x.key}">${x.emoji} ${x.label}</button>`).join('')}</div>
    </div>
    <div class="scroll"><table class="cons">
      <thead><tr><th></th><th>Team</th><th>Avg spot</th>${heads}${actual ? '<th>Actual</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { consensusTab = tab.dataset.tab; renderConsensus(); }
  if (e.target.closest('[data-open-host]')) $('#hostDetails').open = true;
});

// ---------- results ----------
function renderResults() {
  const sec = $('#results');
  if (!D.anyResult) { sec.hidden = true; lastResultsKey = null; return; }
  sec.hidden = false;
  const key = JSON.stringify([D.results, D.names, D.valid.map((b) => [b.id, b.name, b.updatedAt])]);
  if (key === lastResultsKey) return;
  const first = lastResultsKey === null;
  lastResultsKey = key;

  const settled = D.phase === 'settled';
  $('#resultsKicker').textContent = settled
    ? `Final${event?.judge ? `, as judged by ${event.judge}` : ''}. Closing odds decide the upsets and payouts.`
    : `${ROUNDS.filter((r) => D.results[r.key]).map((r) => r.label).join(' & ')} judged. ${ROUNDS.filter((r) => !D.results[r.key]).map((r) => r.label).join(' & ')} still to come.`;

  const table = standings(D.ids, D.results);
  const ups = upsets(D.ids, D.results, D.views);
  const vsMarket = (id) => {
    const mine = ups.filter((u) => u.id === id);
    if (!mine.length) return '';
    const d = mine.reduce((s, u) => s + u.delta, 0);
    const cls = d >= 0.5 ? 'up' : d <= -0.5 ? 'down' : '';
    return `<span class="vs ${cls}">${d > 0 ? '+' : ''}${d.toFixed(1)}</span>`;
  };
  const cell = (row, r) => (row[r.key] ? `${ord(row[r.key].place + 1)} <small>+${row[r.key].pts}</small>` : '<span class="dim">—</span>');
  const standingsHTML = `
    <div class="card">
      <h3 class="card-h">${settled ? 'Final standings' : 'Standings so far'}</h3>
      <div class="scroll"><table class="standings">
        <thead><tr><th></th><th>Team</th>${ROUNDS.map((r) => `<th>${r.emoji} ${r.label} <small>×${r.mult}</small></th>`).join('')}<th>Points</th><th title="Spots better (+) or worse (−) than the bettors expected">vs. odds</th></tr></thead>
        <tbody>${table.map((row, i) => `<tr class="${i === 0 && settled ? 'champ' : ''}">
          <td class="rk">${settled && i === 0 ? '👑' : i + 1}</td>
          <td class="tm">${esc(teamName(row.id))}<small>${esc(teamOf(row.id)?.members || '')}</small></td>
          ${ROUNDS.map((r) => `<td>${cell(row, r)}</td>`).join('')}
          <td class="num total">${row.total}</td><td>${vsMarket(row.id)}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;

  const meters = [...ROUNDS, ...(settled ? [OVERALL] : [])].filter((m) => winnerOf(m.key)).map((m) => {
    const w = winnerOf(m.key);
    const p = D.views[m.key].p[w];
    const u = upsetLabel(p);
    return `<div class="meter">
      <p class="m-lbl">${m.emoji} ${m.key === 'overall' ? 'Head chef' : `${m.label} winner`}</p>
      <p class="m-who">${esc(teamName(w))}</p>
      <div class="gauge"><i style="left:${(p * 100).toFixed(1)}%"></i></div>
      <div class="gauge-scale"><span>Stunner</span><span>Upset</span><span>Surprise</span><span>Chalk</span></div>
      <p class="m-note">Closed at <b>${cents(p)}</b> (${american(p)}). <b class="u-tag">${u.tag}</b>: ${u.note}.</p>
    </div>`;
  }).join('');

  const aw = settled ? awards({ teamIds: D.ids, results: D.results, closing: D.views, bets: D.valid, names: D.names }) : [];
  const awardsHTML = aw.length ? `<h3 class="sub-h">Awards</h3><div class="awards">${aw.map((a) => `
    <div class="award a-${a.key}"><span class="a-emoji">${a.emoji}</span><p class="a-title">${a.title}</p><p class="a-who">${esc(a.who)}</p><p class="a-line">${esc(a.line)}</p></div>`).join('')}</div>` : '';

  const lb = leaderboard(D.valid, D.ids, D.results, D.views);
  const roundCell = (s) => (s ? `${s.points}<small>${s.exact} exact${s.close ? ` · ${s.close} close` : ''}${s.called ? ` · called it +${s.call}` : ''}${s.perfect ? ' · perfect!' : ''}</small>` : '<span class="dim">—</span>');
  const lbHTML = lb.length ? `
    <div class="card">
      <h3 class="card-h">Bettor leaderboard</h3>
      <div class="scroll"><table class="standings lb">
        <thead><tr><th></th><th>Bettor</th>${ROUNDS.map((r) => `<th>${r.emoji} ${r.label}</th>`).join('')}<th>👑 Champ call</th><th>Points</th></tr></thead>
        <tbody>${lb.map((x, i) => `<tr><td class="rk">${i + 1}</td><td class="tm">${esc(x.bet.name)}${x.bet.team && D.names[x.bet.team] ? `<small>cooking with ${esc(teamName(x.bet.team))}</small>` : ''}</td>
          ${ROUNDS.map((r) => `<td>${roundCell(x.score.rounds[r.key])}</td>`).join('')}
          <td>${x.score.rounds.overall ? (x.score.rounds.overall.called ? `+${x.score.rounds.overall.call}` : '0') : '<span class="dim">—</span>'}</td>
          <td class="num total">${x.score.total}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>` : '';

  $('#resultsBody').innerHTML = `${awardsHTML}<div class="meters">${meters}</div>${standingsHTML}${lbHTML}`;
  if (settled && first === false) confetti();
}

// ---------- bet slip ----------
function betKey() {
  const base = `${slip.view}:${slip.id}:${D.phase}:${D.ids.join(',')}:${JSON.stringify(D.names)}`;
  if (slip.view === 'form') return base;
  if (slip.view === 'ticket') return `${base}:${JSON.stringify(bets.find((b) => b.id === slip.id))}:${JSON.stringify(D.results)}:${D.valid.length}`;
  return `${base}:${bets.map((b) => b.id + b.name + isStale(b)).join('|')}`;
}

function renderBet(force = false) {
  // A ticket for a bet that hasn't arrived from the database yet (just placed) waits for it.
  if (slip.id && slip.view !== 'ticket' && !bets.some((b) => b.id === slip.id)) slip = { view: 'pick', id: null };
  if (slip.view === 'form' && D.phase !== 'open') { slip = { view: slip.id ? 'ticket' : 'pick', id: slip.id }; toast('Bets just got locked.'); }
  const key = betKey();
  if (!force && key === lastBetKey) return;
  lastBetKey = key;

  const body = $('#betBody');
  const open = D.phase === 'open';
  $('#betTitle').textContent = slip.view === 'ticket' ? 'Your ticket' : slip.view === 'form' && slip.id ? 'Edit your bet' : open ? 'Place your bet' : 'Find your bet';
  $('#betKicker').textContent = open ? 'Rank every team, best to worst, for both rounds. You can change it until the host locks bets.'
    : D.phase === 'setup' ? 'Betting opens once the teams are set.' : 'Bets are locked. Tap your name to see your ticket.';

  if (D.phase === 'setup') {
    body.innerHTML = '<div class="card empty"><p>Waiting on the host to add the teams.</p></div>';
    return;
  }
  if (slip.view === 'form') { body.innerHTML = formHTML(); wireForm(); return; }
  if (slip.view === 'ticket') {
    const b = bets.find((x) => x.id === slip.id);
    body.innerHTML = b ? ticketHTML(b) : '<div class="card"><p class="loading">Placing your bet…</p></div>';
    return;
  }

  const sorted = [...bets].sort((a, b) => a.name.localeCompare(b.name));
  body.innerHTML = `<div class="card">
    ${open ? '<button class="btn btn-yes" data-new>+ New bet</button>' : ''}
    ${sorted.length ? `<p class="lede">${open ? 'Already bet? Tap your name to see or change it.' : 'Tap your name to see your ticket.'}</p>
      <div class="chips">${sorted.map((b) => `<button class="chip ${isStale(b) ? 'stale' : ''}" data-pick="${esc(b.id)}">${esc(b.name)}${isStale(b) ? '<small>needs update</small>' : ''}</button>`).join('')}</div>`
      : `<p class="lede">${open ? 'No bets yet. Be the first to move the market.' : 'Nobody bet. Bold.'}</p>`}
  </div>`;
}

function pickBettor(id) {
  slip = { view: 'ticket', id };
  renderBet(true);
  $('#bet').scrollIntoView({ behavior: 'smooth' });
}

function startForm(id) {
  const b = id ? bets.find((x) => x.id === id) : null;
  const keep = (r) => (r || []).filter((x) => D.ids.includes(x));
  draft = { name: b?.name || '', team: b?.team && D.ids.includes(b.team) ? b.team : '', guac: keep(b?.guac), entree: keep(b?.entree) };
  slip = { view: 'form', id: id || null };
  renderBet(true);
  $('#bet').scrollIntoView({ behavior: 'smooth' });
}

function rankerHTML(scope, key, order) {
  const r = ROUNDS.find((x) => x.key === key);
  const pool = D.ids.filter((id) => !order.includes(id));
  const done = !pool.length;
  return `<div class="ranker ${done ? 'done' : ''}" data-scope="${scope}" data-key="${key}">
    <div class="ranker-h"><span>${r.emoji} ${r.label}</span><small>${r.course} · ×${r.mult}</small>
      <span class="ranker-n">${done ? 'All ranked ✓' : `${order.length}/${D.ids.length}`}</span></div>
    ${order.length ? `<ol class="ranked">${order.map((id, i) => `<li>
      <span class="pos">${i + 1}</span><span class="nm">${esc(teamName(id))}</span>
      <button type="button" class="ic" data-mv="-1" data-i="${i}" aria-label="Move ${esc(teamName(id))} up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="ic" data-mv="1" data-i="${i}" aria-label="Move ${esc(teamName(id))} down" ${i === order.length - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" class="ic rm" data-rm="${i}" aria-label="Unrank ${esc(teamName(id))}">×</button></li>`).join('')}</ol>` : ''}
    ${pool.length ? `<p class="hint">${order.length ? 'Next best:' : 'Tap the best one first, then the next best, down to the worst.'}</p>
      <div class="pool">${pool.map((id) => `<button type="button" class="chip" data-add="${esc(id)}">${esc(teamName(id))}</button>`).join('')}</div>` : ''}
    ${scope === 'bet' && order.length ? `<p class="payout">If <b>${esc(teamName(order[0]))}</b> wins at ${cents(D.views[key].p[order[0]])} now, calling it pays <b>+${callPoints(D.views[key].p[order[0]]) * r.mult}</b>.</p>` : ''}
  </div>`;
}

function formHTML() {
  const ready = draft.name.trim() && ROUNDS.every((r) => draft[r.key].length === D.ids.length);
  const champ = ROUNDS.every((r) => draft[r.key].length === D.ids.length) ? overallOrder(draft, D.ids)[0] : null;
  return `<form class="card slip" id="slipForm" autocomplete="off">
    <div class="row2">
      <label class="field"><span>Your name</span>
        <input id="fName" maxlength="40" value="${esc(draft.name)}" placeholder="e.g. Nate" ${slip.id ? '' : 'autofocus'} required></label>
      <label class="field"><span>Are you cooking?</span>
        <select id="fTeam"><option value="">No, just here to eat</option>
          ${D.teams.map((t) => `<option value="${esc(t.id)}" ${draft.team === t.id ? 'selected' : ''}>Yes, with ${esc(t.name)}</option>`).join('')}</select></label>
    </div>
    <div class="rankers" id="slipRankers">
      ${ROUNDS.map((r) => rankerHTML('bet', r.key, draft[r.key])).join('')}
    </div>
    <p class="implied" id="implied">${champ ? `Your rankings add up to <b>${esc(teamName(champ))}</b> as head chef (${cents(D.views.overall.p[champ])} right now).` : 'Rank both rounds to see who you’ve got winning it all.'}</p>
    <div class="actions">
      <button class="btn btn-yes" type="submit" id="fSubmit" ${ready ? '' : 'disabled'}>${slip.id ? 'Update bet' : 'Lock it in'}</button>
      <button class="btn btn-ghost btn-small" type="button" data-cancel>Cancel</button>
    </div>
  </form>`;
}

function refreshSlip() {
  $('#slipRankers').innerHTML = ROUNDS.map((r) => rankerHTML('bet', r.key, draft[r.key])).join('');
  const full = ROUNDS.every((r) => draft[r.key].length === D.ids.length);
  const champ = full ? overallOrder(draft, D.ids)[0] : null;
  $('#implied').innerHTML = champ ? `Your rankings add up to <b>${esc(teamName(champ))}</b> as head chef (${cents(D.views.overall.p[champ])} right now).` : 'Rank both rounds to see who you’ve got winning it all.';
  $('#fSubmit').disabled = !(draft.name.trim() && full);
}

function wireForm() {
  const form = $('#slipForm');
  $('#fName').addEventListener('input', (e) => { draft.name = e.target.value; refreshSlip(); });
  $('#fTeam').addEventListener('change', (e) => { draft.team = e.target.value; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = draft.name.trim().replace(/\s+/g, ' ');
    const clash = bets.find((b) => b.id !== slip.id && sameName(b.name, name));
    if (clash) { toast(`${clash.name} already has a bet. Tap their name to edit it.`); return; }
    if (!ROUNDS.every((r) => isFullRanking(draft[r.key], D.ids))) { toast('Rank every team in both rounds.'); return; }
    const btn = $('#fSubmit');
    btn.disabled = true; btn.textContent = 'Placing…';
    try {
      const id = await store.saveBet(slip.id, { name, team: draft.team, guac: draft.guac, entree: draft.entree });
      toast(slip.id ? 'Bet updated. Watch the odds move.' : 'You’re in. Watch the odds move.');
      slip = { view: 'ticket', id };
      draft = null;
      renderBet(true);
    } catch (err) {
      console.error(err);
      toast(D.phase !== 'open' ? 'Bets are locked.' : 'Couldn’t place that bet. Try again?');
      btn.disabled = false; btn.textContent = slip.id ? 'Update bet' : 'Lock it in';
    }
  });
}

function ticketHTML(b) {
  const stale = isStale(b);
  const scored = D.anyResult && !stale ? leaderboard(D.valid, D.ids, D.results, D.views) : null;
  const mine = scored?.find((x) => x.bet.id === b.id);
  const place = scored ? scored.indexOf(mine) + 1 : 0;
  const line = (r) => {
    if (!isFullRanking(b[r.key], D.ids)) return '<p class="dim">Out of date. The teams changed after this bet.</p>';
    const act = D.results[r.key];
    return `<ol class="t-order">${b[r.key].map((id, i) => {
      const a = act ? act.indexOf(id) : -1;
      const cls = !act ? '' : a === i ? 'hit' : Math.abs(a - i) === 1 ? 'close' : 'miss';
      return `<li class="${cls}"><span class="pos">${i + 1}</span>${esc(teamName(id))}${act ? `<small>${a === i ? '✓' : `was ${ord(a + 1)}`}</small>` : ''}</li>`;
    }).join('')}</ol>`;
  };
  const champ = stale ? null : overallOrder(b, D.ids)[0];
  return `<div class="card ticket">
    <div class="t-head">
      <div><p class="t-name">${esc(b.name)}</p><p class="dim">${b.team && D.names[b.team] ? `Cooking with ${esc(teamName(b.team))}` : 'Here to eat'}</p></div>
      ${mine ? `<div class="t-score"><b>${mine.score.total}</b><small>points · ${ord(place)} of ${scored.length}</small></div>` : ''}
    </div>
    <div class="t-rounds">${ROUNDS.map((r) => `<div><p class="t-lbl">${r.emoji} ${r.label}${mine?.score.rounds[r.key] ? ` <b>+${mine.score.rounds[r.key].points}</b>` : ''}</p>${line(r)}</div>`).join('')}</div>
    ${champ ? `<p class="implied">Head chef pick: <b>${esc(teamName(champ))}</b>${mine?.score.rounds.overall ? (mine.score.rounds.overall.called ? ` ✓ <b>+${mine.score.rounds.overall.call}</b>` : ' ✗') : ` · ${cents(D.views.overall.p[champ])} now`}</p>` : ''}
    ${stale && D.phase === 'open' ? '<p class="warn">The teams changed since this bet, so it doesn’t count yet. Update it to get back in.</p>' : ''}
    ${stale && D.phase !== 'open' ? '<p class="warn">The teams changed after this bet and bets are locked, so it doesn’t count.</p>' : ''}
    <div class="actions">
      ${D.phase === 'open' ? `<button class="btn btn-yes btn-small" data-edit="${esc(b.id)}">${stale ? 'Update my bet' : 'Change my bet'}</button>` : ''}
      <button class="btn btn-ghost btn-small" data-back>Not you? Pick someone else</button>
    </div>
  </div>`;
}

// One click handler for both rankers (bet slip and judge panel).
function rankerClick(e) {
  const box = e.target.closest('.ranker');
  if (!box) return false;
  const btn = e.target.closest('button');
  if (!btn) return true;
  const { scope, key } = box.dataset;
  const order = scope === 'bet' ? draft[key] : hostRes[key];
  if (btn.dataset.add) order.push(btn.dataset.add);
  else if (btn.dataset.rm !== undefined) order.splice(Number(btn.dataset.rm), 1);
  else if (btn.dataset.mv) {
    const i = Number(btn.dataset.i), j = i + Number(btn.dataset.mv);
    if (j >= 0 && j < order.length) [order[i], order[j]] = [order[j], order[i]];
  }
  if (scope === 'bet') refreshSlip(); else refreshJudge(key);
  return true;
}

document.addEventListener('click', (e) => {
  if (rankerClick(e)) return;
  const t = e.target.closest('[data-new],[data-pick],[data-edit],[data-back],[data-cancel]');
  if (!t) return;
  if (t.dataset.new !== undefined) startForm(null);
  else if (t.dataset.pick) pickBettor(t.dataset.pick);
  else if (t.dataset.edit) startForm(t.dataset.edit);
  else if (t.dataset.back !== undefined) { slip = { view: 'pick', id: null }; renderBet(true); }
  else if (t.dataset.cancel !== undefined) { slip = slip.id ? { view: 'ticket', id: slip.id } : { view: 'pick', id: null }; draft = null; renderBet(true); }
});

// ---------- every bet ----------
function renderBook() {
  const body = $('#bookBody');
  if (D.phase === 'setup') { body.innerHTML = ''; $('#book').hidden = true; return; }
  $('#book').hidden = false;
  $('#bookTitle').textContent = `Every bet${bets.length ? ` (${bets.length})` : ''}`;
  if (!bets.length) { body.innerHTML = '<p class="dim">No bets yet.</p>'; return; }
  const sorted = [...bets].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const seq = (r) => r.map((id) => `<span>${esc(teamName(id))}</span>`).join('<i>›</i>');
  body.innerHTML = `<ul class="book">${sorted.map((b) => {
    const stale = isStale(b);
    return `<li class="${stale ? 'stale' : ''}">
      <button class="b-name" data-pick="${esc(b.id)}">${esc(b.name)}<small>${stale ? 'needs update' : b.team && D.names[b.team] ? `cooking · ${esc(teamName(b.team))}` : 'here to eat'}</small></button>
      ${stale ? '<p class="dim">Placed before the teams changed.</p>' : `
      <p class="b-line"><em>🥑</em>${seq(b.guac)}</p>
      <p class="b-line"><em>🍽️</em>${seq(b.entree)}</p>
      <p class="b-line champ"><em>👑</em><span>${esc(teamName(overallOrder(b, D.ids)[0]))}</span></p>`}
    </li>`;
  }).join('')}</ul>`;
}

// ---------- rules ----------
function renderRules() {
  const n = Math.max(D.ids.length, 2);
  const known = D.ids.length >= 2;
  $$('.nT').forEach((el) => { el.textContent = known ? n : 'N'; });
  $('#pg1').textContent = known ? n : 'N';
  $('#pg2').textContent = known ? n - 1 : 'N−1';
  $('#pe1').textContent = known ? 2 * n : '2N';
  $('#pe2').textContent = known ? 2 * (n - 1) : '2N−2';
  $('#maxScore').textContent = known ? `${maxScore(n)} points with ${n} teams` : 'depends on how many teams';
}

// ---------- host & judge ----------
function hostKey() {
  if (!event) return 'none';
  const { title, judge, teams, teamIds, locked, results } = event;
  return JSON.stringify({ title, judge, teams, teamIds, locked, results });
}

function renderHost(force = false) {
  const key = hostKey();
  if (!force && key === lastHostKey) return;
  const resultsChanged = !lastHostKey || lastHostKey === 'none' || JSON.stringify(JSON.parse(lastHostKey).results) !== JSON.stringify(event?.results);
  lastHostKey = key;
  host = {
    title: event?.title || DEFAULT_TITLE,
    judge: event?.judge || '',
    teams: (event?.teams || []).map((t) => ({ ...t })),
  };
  if (!host.teams.length) host.teams = [{ id: newId(), name: '', members: '' }, { id: newId(), name: '', members: '' }];
  if (resultsChanged) {
    hostRes = Object.fromEntries(ROUNDS.map((r) => [r.key, [...(D.results[r.key] || [])].filter((id) => D.ids.includes(id))]));
  }
  armed.clear();
  drawHost();
}

function drawHost() {
  const locked = !!event?.locked;
  const teamRows = host.teams.map((t, i) => `<div class="team-row" data-i="${i}">
    <input class="tName" maxlength="40" placeholder="Team name" value="${esc(t.name)}" aria-label="Team ${i + 1} name">
    <input class="tMembers" maxlength="60" placeholder="Who’s on it (optional)" value="${esc(t.members || '')}" aria-label="Team ${i + 1} members">
    ${locked ? '' : `<button type="button" class="ic rm" data-del-team="${i}" aria-label="Remove team">×</button>`}
  </div>`).join('');

  const setup = `<div class="host-block">
    <h3>1 · The event</h3>
    <div class="row2">
      <label class="field"><span>Name</span><input id="hTitle" maxlength="60" value="${esc(host.title)}"></label>
      <label class="field"><span>Judge</span><input id="hJudge" maxlength="40" value="${esc(host.judge)}" placeholder="Who’s tasting?"></label>
    </div>
    <h3>2 · Teams <small>${locked ? 'Names can still be fixed. Adding or removing teams is off while bets are locked.' : 'A team can be one person.'}</small></h3>
    <div id="teamRows">${teamRows}</div>
    <div class="actions">
      ${locked ? '' : '<button type="button" class="btn btn-ghost btn-small" data-add-team>+ Add team</button>'}
      <button type="button" class="btn btn-yes btn-small" data-save-event>${event ? 'Save' : 'Open the market'}</button>
    </div>
  </div>`;
  if (!event) { $('#hostBody').innerHTML = setup; return; }

  const anyRes = ROUNDS.some((r) => event.results?.[r.key]);
  const market = `<div class="host-block">
    <h3>3 · The market <small>${locked ? 'Locked. These are the closing odds.' : `Open. ${D.valid.length} bet${D.valid.length === 1 ? '' : 's'} in.`}</small></h3>
    <p class="dim">Lock bets right before the cook starts. Results can only go in once bets are locked.</p>
    <div class="actions">
      ${locked
        ? (anyRes ? '<p class="dim">Clear the results to reopen betting.</p>' : `<button type="button" class="btn btn-ghost btn-small" data-confirm="unlock">${armed.has('unlock') ? 'Tap again to reopen' : 'Reopen betting'}</button>`)
        : `<button type="button" class="btn btn-no btn-small" data-confirm="lock" ${D.ids.length < 2 ? 'disabled' : ''}>${armed.has('lock') ? 'Tap again: lock all bets' : '🔒 Lock bets'}</button>`}
    </div>
  </div>`;

  const judge = `<div class="host-block">
    <h3>4 · Judge’s results <small>${locked ? 'Tap teams best to worst, then post.' : 'Lock bets first.'}</small></h3>
    ${locked ? `<div class="rankers">${ROUNDS.map((r) => `<div>${rankerHTML('judge', r.key, hostRes[r.key])}
      <div class="actions" data-judge-actions="${r.key}">${judgeActions(r.key)}</div></div>`).join('')}</div>` : ''}
  </div>`;
  $('#hostBody').innerHTML = setup + market + judge;
}

function judgeActions(key) {
  const posted = event?.results?.[key];
  const same = posted && JSON.stringify(posted) === JSON.stringify(hostRes[key]);
  const full = hostRes[key].length === D.ids.length;
  const label = ROUNDS.find((r) => r.key === key).label.toLowerCase();
  return `<button type="button" class="btn btn-yes btn-small" data-post="${key}" ${full && !same ? '' : 'disabled'}>${posted ? (same ? 'Posted ✓' : `Update ${label} results`) : `Post ${label} results`}</button>
    ${posted ? `<button type="button" class="btn btn-ghost btn-small" data-confirm="clear-${key}">${armed.has(`clear-${key}`) ? 'Tap again to clear' : 'Clear'}</button>` : ''}`;
}

function refreshJudge(key) {
  const box = $(`.ranker[data-scope="judge"][data-key="${key}"]`);
  box.outerHTML = rankerHTML('judge', key, hostRes[key]);
  $(`[data-judge-actions="${key}"]`).innerHTML = judgeActions(key);
}

function readHostInputs() {
  if (!$('#hTitle')) return;
  host.title = $('#hTitle').value;
  host.judge = $('#hJudge').value;
  $$('#teamRows .team-row').forEach((row) => {
    const t = host.teams[Number(row.dataset.i)];
    t.name = $('.tName', row).value;
    t.members = $('.tMembers', row).value;
  });
}

async function saveEvent() {
  readHostInputs();
  const teams = host.teams
    .map((t) => ({ id: t.id, name: t.name.trim().replace(/\s+/g, ' ').slice(0, 40), members: (t.members || '').trim().slice(0, 60) }))
    .filter((t) => t.name);
  if (teams.length < 2) { toast('Add at least two teams.'); return; }
  if (new Set(teams.map((t) => t.name.toLowerCase())).size !== teams.length) { toast('Two teams have the same name.'); return; }
  if (event?.locked && teams.map((t) => t.id).join() !== event.teamIds.join()) { toast('Bets are locked, so teams can’t be added or removed.'); return; }
  const patch = { title: host.title.trim().slice(0, 60) || DEFAULT_TITLE, judge: host.judge.trim().slice(0, 40), teams, teamIds: teams.map((t) => t.id) };
  const changedTeams = event && patch.teamIds.join() !== event.teamIds.join();
  const affected = changedTeams ? bets.filter((b) => !isStale(b)).length : 0;
  const isNew = !event;
  try {
    if (isNew) await store.createEvent(patch); else await store.updateEvent(patch);
    toast(!isNew ? (affected ? `Saved. ${affected} bet${affected === 1 ? '' : 's'} will need updating for the new teams.` : 'Saved.') : 'Market’s open. Share the link!');
  } catch (err) {
    console.error(err);
    toast('Couldn’t save. Try again?');
  }
}

async function confirmAction(what) {
  try {
    if (what === 'lock') { await store.updateEvent({ locked: true }); toast('Bets locked. Closing odds are set. Go cook.'); }
    else if (what === 'unlock') { await store.updateEvent({ locked: false }); toast('Betting is open again.'); }
    else if (what.startsWith('clear-')) {
      const key = what.slice(6);
      await store.updateEvent({ results: { ...event.results, [key]: null } });
      toast('Results cleared.');
    }
  } catch (err) {
    console.error(err);
    toast('That didn’t go through. Try again?');
  }
}

async function postResults(key) {
  if (!isFullRanking(hostRes[key], D.ids)) { toast('Rank every team first.'); return; }
  try {
    await store.updateEvent({ results: { ...event.results, [key]: [...hostRes[key]] } });
    toast(`${ROUNDS.find((r) => r.key === key).label} results are in!`);
    setTimeout(() => $('#results').scrollIntoView({ behavior: 'smooth' }), 300);
  } catch (err) {
    console.error(err);
    toast('Couldn’t post results. Try again?');
  }
}

$('#hostBody').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t || t.closest('.ranker')) return;
  if (t.dataset.addTeam !== undefined) {
    readHostInputs();
    host.teams.push({ id: newId(), name: '', members: '' });
    drawHost();
    $$('#teamRows .tName').pop()?.focus();
  } else if (t.dataset.delTeam !== undefined) {
    readHostInputs();
    host.teams.splice(Number(t.dataset.delTeam), 1);
    drawHost();
  } else if (t.dataset.saveEvent !== undefined) {
    saveEvent();
  } else if (t.dataset.confirm) {
    const what = t.dataset.confirm;
    if (armed.has(what)) { armed.delete(what); confirmAction(what); return; }
    readHostInputs();
    armed.add(what);
    if (what.startsWith('clear-')) $(`[data-judge-actions="${what.slice(6)}"]`).innerHTML = judgeActions(what.slice(6));
    else drawHost();
    setTimeout(() => { if (armed.delete(what)) { readHostInputs(); drawHost(); } }, 4000);
  } else if (t.dataset.post) {
    postResults(t.dataset.post);
  }
});

// ---------- floating Ayo ----------
const AYO = 'ayo.webp?v=202612052045';
(function floatAyo() {
  const layer = $('#ayoLayer');
  const count = matchMedia('(max-width: 640px)').matches ? 9 : 16;
  for (let i = 0; i < count; i++) {
    const wrap = document.createElement('span');
    wrap.className = 'ayo';
    const size = 40 + Math.random() * 64;            // px
    const dur = 26 + Math.random() * 34;             // seconds to cross the screen
    wrap.style.cssText = `--x:${(i + Math.random()) / count * 100}vw;--size:${size.toFixed(0)}px;`
      + `--dur:${dur.toFixed(1)}s;--delay:${(-Math.random() * dur).toFixed(1)}s;`
      + `--sway:${(3 + Math.random() * 5).toFixed(1)}s;--spin:${(Math.random() * 30 - 15).toFixed(0)}deg;`
      + `--o:${(0.45 + Math.random() * 0.3).toFixed(2)}`;
    wrap.innerHTML = `<img src="${AYO}" alt="" width="${size.toFixed(0)}" loading="lazy" decoding="async">`;
    layer.appendChild(wrap);
  }
})();

// ---------- toast + confetti ----------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const bits = ['🥑', '🍋', '🌶️', '🧅', '🍅', '👑', '💸'];
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    if (i % 4 === 0) s.innerHTML = `<img src="${AYO}" alt="" width="44">`;
    else s.textContent = bits[i % bits.length];
    s.style.left = `${Math.random() * 100}vw`;
    s.style.animationDelay = `${Math.random() * 0.6}s`;
    s.style.animationDuration = `${2.2 + Math.random() * 1.6}s`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 5000);
  }
}
