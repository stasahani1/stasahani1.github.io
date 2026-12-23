// Host page (/quiz/host). Setup on a laptop beforehand; the live game and the TV are run
// from the host's phone with the two big buttons at the bottom.
import { connect } from './backend.js';
import { resultsMap, sceneView, parseStreetViewLink } from './maps.js';
import { $, $$, esc, badge, teamTag, km, ordinal, statusBanner, toast, ask, keepAwake, friendly } from './ui.js';

const app = $('#app');
const setStatus = statusBanner();
keepAwake();

let be;
try { be = await connect({ onStatus: setStatus }); }
catch (e) { app.innerHTML = `<div class="screen"><h2>Can\u2019t connect</h2><p class="muted">${esc(friendly(e))}</p><button class="btn" onclick="location.reload()">Try again</button></div>`; throw e; }
window.__quiz = be;

const S = { role: undefined, game: undefined, setup: null, teams: [], results: {}, tv: null, roles: [] };
let tab = null, busy = false, subs = [];

be.watch(`roles/${be.uid}`, (r) => {
  const was = S.role && S.role.role === 'host';
  S.role = r;
  const is = r && r.role === 'host';
  if (is && !was) start();
  if (!is) { subs.forEach((u) => u()); subs = []; showLogin(); }
});

// ---------------------------------------------------------------- sign in
function showLogin() {
  app.innerHTML = `<div class="screen"><p class="fell">Host only</p><h2>Where in the world?</h2>
    <form class="card" style="width:min(100%,380px)" data-login>
      <input type="password" placeholder="Host password" aria-label="Host password" autocomplete="current-password" required>
      <p class="err muted" data-msg style="min-height:1.4em;margin:.5rem 0"></p>
      <button class="btn btn--big">Sign in</button>
    </form>
    ${S.role && S.role.role === 'tv' ? '<p class="muted">This device is currently the TV. Signing in here makes it the host instead.</p>' : ''}</div>`;
  const form = $('[data-login]'), input = $('input', form), msg = $('[data-msg]', form);
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'Checking\u2026';
    try { await be.call('hostLogin', { password: input.value }, { maxTries: 4 }); msg.textContent = ''; }
    catch (err) { msg.textContent = friendly(err); input.select(); }
  });
}

// ---------------------------------------------------------------- live data
function start() {
  app.innerHTML = `<header class="top"><h1>Host</h1><span class="muted" data-phase style="font-family:var(--ui);font-size:.9rem"></span></header>
    <nav class="tabs" role="tablist">
      <button role="tab" data-tab="live">Live</button><button role="tab" data-tab="setup">Setup</button><button role="tab" data-tab="results">Results</button>
    </nav>
    <div class="wrap" data-pane="live"></div>
    <div class="wrap wrap--wide" data-pane="setup" hidden></div>
    <div class="wrap wrap--wide" data-pane="results" hidden></div>
    <div class="dock" data-dock hidden><div class="dock__inner">
      <div class="dock__tv"><b>TV now</b><span data-tv-now></span><b>Next tap</b><span data-tv-next></span></div>
      <div class="dock__btns"><button class="btn btn--ghost" data-game-btn></button><button class="btn" data-tv-btn></button></div>
    </div></div>`;
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('[data-game-btn]').addEventListener('click', () => gameAction());
  $('[data-tv-btn]').addEventListener('click', () => tvAction(nextTv()));
  const r = () => render();
  subs = [
    be.watch('public/game', (g) => { S.game = g; r(); }),
    be.watch('host/setup', (s) => { S.setup = s; if (!setupDirty) loadEditor(); r(); }),
    be.watchAll('teams', (t) => { S.teams = t; r(); }),
    be.watchAll('results', (rs) => { S.results = Object.fromEntries(rs.map((x) => [x.q, x])); r(); }),
    be.watch('tv/state', (t) => { S.tv = t; r(); }),
    be.watchAll('roles', (rs) => { S.roles = rs; r(); }),
  ];
}

function setTab(t) {
  tab = t;
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t; });
  $('[data-dock]').hidden = t !== 'live';
  render();
}

const phase = () => (S.game ? S.game.phase : 'setup');
const teamsList = () => (S.setup ? S.setup.teams : []);
const qCount = () => (S.setup ? S.setup.questions.length : 0);
const teamRec = (id) => S.teams.find((t) => t.id === id) || {};

function render() {
  if (!S.role || S.role.role !== 'host' || !$('[data-pane]')) return;
  if (S.game === undefined) return; // wait for the game status before choosing a tab
  if (!tab) setTab(phase() === 'setup' ? 'setup' : 'live');
  $('[data-phase]').textContent = ({ setup: 'Not set up', lobby: 'Lobby', question: `Question ${S.game && S.game.qIndex + 1} open`, closed: `Question ${S.game && S.game.qIndex + 1} closed`, finished: 'Game over' })[phase()];
  renderDock();
  if (tab === 'live') renderLive();
  if (tab === 'setup') renderSetup();
  if (tab === 'results') renderResults();
}

// ---------------------------------------------------------------- the two big buttons
function gameNext() {
  const p = phase(), g = S.game;
  if (p === 'lobby') return { label: 'Start question 1', run: () => call('next') };
  if (p === 'question') return { label: 'Close question now', danger: true, run: async () => {
    const waiting = joinedTeams().filter((t) => !answeredQ(t.id, g.qIndex)).map((t) => t.name);
    if (await ask({ title: `Close question ${g.qIndex + 1}?`, body: waiting.length ? `Still waiting for ${waiting.join(', ')}. They will rank last.` : 'Everyone has answered.', yes: 'Close it', danger: true })) call('close', { q: g.qIndex });
  } };
  if (p === 'closed') {
    const left = [...Array(qCount()).keys()].filter((q) => !S.results[q]);
    return left.length ? { label: `Next: question ${left[0] + 1}`, run: () => call('next') } : { label: 'Finish the game', run: () => call('next') };
  }
  if (p === 'finished') return { label: 'Game over', disabled: true };
  return { label: 'Set up first', run: () => setTab('setup') };
}
async function gameAction() { const a = gameNext(); if (a.run && !busy) await a.run(); }

// What's on the TV now, in words.
function tvNow() {
  const t = S.tv;
  if (!tvCount()) return 'No TV connected';
  if (!t || t.screen === 'idle') return 'Title screen';
  if (t.screen === 'waiting') return `Question ${t.q + 1}: number of answers in`;
  if (t.screen === 'reveal') return `Q${t.q + 1} answer: ${t.pins.length} of ${t.total} pins${t.winners ? ' + winner' : ''}`;
  if (t.screen === 'grand') return `Final standings: ${t.groups.length} of ${t.total} places`;
  if (t.screen === 'winner') return 'Winner screen with confetti';
  return t.screen;
}

// What the TV button will do next, and its label. Everything shown on the TV goes through here.
function nextTv() {
  const t = S.tv || { screen: 'idle' }, g = S.game || {}, p = phase();
  if (!tvCount()) return { label: 'Connect a TV', detail: 'Pair a TV below first', action: null };
  if (p === 'question' && !(t.screen === 'waiting' && t.q === g.qIndex)) return { action: 'waiting', label: `TV: show question ${g.qIndex + 1}`, detail: `"Question ${g.qIndex + 1}" and how many teams have answered` };
  if (t.screen === 'waiting' && S.results[t.q]) return { action: 'reveal', q: t.q, label: `TV: reveal Q${t.q + 1}`, detail: `Q${t.q + 1}: the correct spot on the map` };
  if (t.screen === 'reveal') {
    const r = S.results[t.q];
    if (r && t.pins.length < t.total) {
      const row = [...r.ranking].reverse()[t.pins.length];
      return { action: 'step', label: `TV: ${row.name}\u2019s pin`, detail: `${row.name}: ${km(row.km)} (${t.total - t.pins.length} left)` };
    }
    if (r && !t.winners) return { action: 'step', label: `TV: Q${t.q + 1} winner`, detail: `Winner: ${r.ranking.filter((x) => r.winners.includes(x.teamId)).map((x) => x.name).join(' & ') || 'nobody'}` };
    const later = Object.keys(S.results).map(Number).filter((q) => q > t.q).sort((a, b) => a - b)[0];
    if (p !== 'question' && later !== undefined && (p === 'finished' || later < g.qIndex)) return { action: 'reveal', q: later, label: `TV: reveal Q${later + 1}`, detail: `Q${later + 1}: the correct spot on the map` };
  }
  if (t.screen === 'idle' && (p === 'closed' || p === 'finished') && S.results[g.qIndex] && p === 'closed') return { action: 'reveal', q: g.qIndex, label: `TV: reveal Q${g.qIndex + 1}`, detail: `Q${g.qIndex + 1}: the correct spot on the map` };
  if (p === 'finished' && t.screen !== 'grand' && t.screen !== 'winner') return { action: 'grand', label: 'TV: grand reveal', detail: 'Final standings, starting from last place (empty at first)' };
  if (t.screen === 'grand') {
    const groups = standings();
    if (t.groups.length < t.total) {
      const gr = [...groups].reverse()[t.groups.length];
      return { action: 'step', label: `TV: ${ordinal(gr.place)} place`, detail: `${ordinal(gr.place)}: ${gr.teams.map((x) => x.name).join(' & ')} (${gr.wins} win${gr.wins === 1 ? '' : 's'})` };
    }
    return { action: 'step', label: 'TV: winner + confetti', detail: `${groups[0].teams.map((x) => x.name).join(' & ')} wins` };
  }
  if (t.screen === 'winner') return { label: 'The end', detail: 'Nothing more to show', action: null };
  return { label: 'Nothing to show', detail: p === 'lobby' ? 'Start question 1 first' : p === 'closed' ? 'Press the Next button for the next question' : 'Waiting for the question to close', action: null };
}

function renderDock() {
  const a = gameNext(), n = nextTv();
  const gb = $('[data-game-btn]'), tb = $('[data-tv-btn]');
  gb.textContent = a.label;
  gb.disabled = busy || !!a.disabled;
  gb.classList.toggle('btn--danger', !!a.danger);
  gb.classList.toggle('btn--ghost', !a.danger);
  tb.textContent = n.label;
  tb.disabled = busy || !n.action || !tvReady();
  $('[data-tv-now]').textContent = tvNow();
  $('[data-tv-next]').textContent = n.action ? n.detail : n.detail || '\u2014';
}

// After a TV step, the TV buttons wait until this phone has seen the TV's new state, so a
// quick second tap always acts on what is really on screen.
let tvWaitSeq = 0;
const tvReady = () => (S.tv ? S.tv.seq || 0 : 0) >= tvWaitSeq;
async function tvAction(n) {
  if (!n || !n.action || busy || !tvReady()) return;
  const seq = S.tv ? S.tv.seq || 0 : 0;
  const res = await call('tv', { action: n.action, q: n.q, seq });
  if (res && res.stale) toast('The TV had already moved on. Check the TV line above.');
  else if (res && res.ok) { tvWaitSeq = seq + 1; render(); }
}

async function call(op, data = {}) {
  busy = true; renderDock();
  try { return await be.call(op, data, { maxTries: 6 }); }
  catch (e) { toast(friendly(e), 'error'); }
  finally { busy = false; render(); }
}

// ---------------------------------------------------------------- live tab
const joinedTeams = () => teamsList().filter((t) => teamRec(t.id).claimedBy);
const answeredQ = (id, q) => !!(teamRec(id).submitted || {})[q];
const tvCount = () => S.roles.filter((r) => r.role === 'tv').length;
let liveMap = null, liveMapEl = null, liveMapKey = '';

function renderLive() {
  const pane = $('[data-pane=live]');
  pane.classList.add('has-dock');
  const p = phase(), g = S.game || {};
  let html = '';
  if (p === 'setup') html = `<div class="card center"><h2>Set up first</h2><p class="muted">Add teams and paste the Street View links.</p><button class="btn" data-goto-setup>Open setup</button></div>`;
  if (p === 'lobby') {
    html = `<div class="card"><h2>Lobby: ${joinedTeams().length} of ${teamsList().length} teams joined</h2><div class="rows">${teamsList().map((t) => {
      const on = !!teamRec(t.id).claimedBy;
      return `<div class="row">${teamTag(t, 'grow')}<span class="state ${on ? 'ok' : ''}">${on ? '\u2713 joined' : 'waiting'}</span>${on ? `<button class="btn btn--ghost btn--small" data-release="${t.id}">Release</button>` : ''}</div>`;
    }).join('')}</div><p class="muted" style="font-size:.9rem;margin:.7rem 0 0">Teams join at <b>anastasiaahani.com/quiz</b>. \u201cRelease\u201d frees a team so another phone can take it.</p></div>`;
  }
  if (p === 'question') {
    const q = g.qIndex;
    const n = teamsList().filter((t) => answeredQ(t.id, q)).length;
    html = `<div class="card"><p class="fell">Question ${q + 1} of ${g.qCount}</p><h2>${n} of ${joinedTeams().length} answered</h2>
      <p class="muted" style="margin-top:-.2rem">${esc(S.setup && S.setup.questions[q] && S.setup.questions[q].label || '')}</p>
      <div class="rows">${teamsList().map((t) => {
        const on = !!teamRec(t.id).claimedBy, done = answeredQ(t.id, q);
        return `<div class="row">${teamTag(t, 'grow')}<span class="state ${done ? 'ok' : ''}">${done ? '\u2713 answered' : on ? '<span class="pulse-dot"></span> thinking' : 'no phone'}</span>${on && !done ? `<button class="btn btn--ghost btn--small" data-release="${t.id}">Release</button>` : ''}</div>`;
      }).join('')}</div><p class="muted" style="font-size:.9rem;margin:.7rem 0 0">Closes by itself when every team with a phone has answered.</p></div>`;
  }
  if (p === 'closed' || p === 'finished') {
    const r = S.results[g.qIndex];
    if (p === 'finished') html += totalsHtml('Game over');
    if (r) html += resultHtml(r, p === 'closed');
  }
  html += tvCardHtml() + safetyHtml();
  // Keep the map element across renders so it isn't reloaded on every update.
  if (liveMapEl) liveMapEl.remove();
  pane.innerHTML = html;
  const slot = $('[data-map-slot]', pane);
  if (slot) {
    if (!liveMapEl) { liveMapEl = document.createElement('div'); liveMapEl.className = 'host-map'; }
    slot.replaceWith(liveMapEl);
    const r = S.results[g.qIndex];
    const key = JSON.stringify([r.q, r.correct, r.ranking.map((x) => x.km)]);
    (async () => {
      if (!liveMap) liveMap = await resultsMap(liveMapEl).catch((e) => { liveMapEl.textContent = friendly(e); });
      if (liveMap && key !== liveMapKey) { liveMapKey = key; liveMap.show({ correct: r.correct, pins: r.ranking }); }
    })();
  }
  bindLive(pane);
}

function resultHtml(r, withMap) {
  const win = r.ranking.filter((x) => r.winners.includes(x.teamId));
  return `<div class="card"><p class="fell">Question ${r.q + 1} result</p>${r.label ? `<p class="muted" style="margin:-.2rem 0 .3rem">${esc(r.label)}</p>` : ''}
    <div class="winner-big">${win.length ? `<p class="fell">${win.length > 1 ? 'Tied winners' : 'Winner'}</p>${win.map((t) => `<h2>${badge(t)} ${esc(t.name)}</h2>`).join('')}<p class="muted">${km(win[0].km)} away</p>` : '<h2>No answers</h2>'}</div>
    <div class="rows">${r.ranking.map((x, i) => `<div class="row ${r.winners.includes(x.teamId) ? 'is-win' : ''}"><span class="rank">${x.km === null ? '\u2013' : i + 1}</span>${teamTag(x, 'grow')}<span class="km">${km(x.km)}</span></div>`).join('')}</div>
    ${withMap ? '<div data-map-slot style="margin-top:.8rem"></div>' : ''}
    <div style="margin-top:.8rem"><button class="linkish" data-reopen="${r.q}">Reopen question ${r.q + 1}</button></div></div>`;
}

function tvCardHtml() {
  const n = tvCount();
  return `<div class="card"><h2>TV ${n ? '<span class="state ok" style="font-size:1rem;font-family:var(--ui)">\u2713 connected</span>' : ''}</h2>
    <p class="muted" style="margin-top:0">On the TV laptop open <b>anastasiaahani.com/quiz/tv</b>, then type the code it shows.</p>
    <form class="grid2" data-pair><input type="text" placeholder="TV code" aria-label="TV code" autocapitalize="characters" autocomplete="off" maxlength="6"><button class="btn">Connect TV</button></form>
    ${n ? `<div class="minis" style="margin-top:.8rem">
      <button class="btn btn--ghost btn--small" data-tv-all ${S.tv && ['reveal', 'grand'].includes(S.tv.screen) && tvReady() ? '' : 'disabled'}>Show all</button>
      <button class="btn btn--ghost btn--small" data-tv-idle ${tvReady() ? '' : 'disabled'}>Blank TV (title)</button>
      ${Object.keys(S.results).length ? `<select data-tv-q aria-label="Question to reveal" style="font:inherit;font-family:var(--ui);background:var(--ink-2);color:var(--cream);border:1px solid var(--line-2);border-radius:999px;padding:.3rem .6rem">${Object.keys(S.results).map(Number).sort((a, b) => a - b).map((q) => `<option value="${q}">Q${q + 1}</option>`).join('')}</select><button class="btn btn--ghost btn--small" data-tv-reveal ${tvReady() ? '' : 'disabled'}>Reveal on TV</button>` : ''}
    </div>` : ''}</div>`;
}

function safetyHtml() {
  const played = Object.keys(S.results).map(Number).sort((a, b) => a - b);
  return `<div class="card"><h2>Undo and reset</h2>
    ${played.length && ['closed', 'finished'].includes(phase()) ? `<div class="grid2" style="margin-bottom:.7rem"><select data-reopen-q aria-label="Question to reopen" style="font:inherit;font-family:var(--ui);background:var(--ink-2);color:var(--cream);border:1px solid var(--line-2);border-radius:10px;padding:.5rem">${played.map((q) => `<option value="${q}">Question ${q + 1}</option>`).join('')}</select><button class="btn btn--ghost btn--small" data-reopen-pick>Reopen</button></div>` : ''}
    <button class="btn btn--danger btn--small" data-reset>Reset the game\u2026</button>
    <p class="muted" style="font-size:.9rem;margin:.6rem 0 0">Reset clears all answers and results (for after a test run). Teams and questions stay.</p></div>`;
}

function bindLive(pane) {
  $$('[data-goto-setup]', pane).forEach((b) => b.addEventListener('click', () => setTab('setup')));
  $$('[data-release]', pane).forEach((b) => b.addEventListener('click', async () => {
    const t = teamsList().find((x) => x.id === b.dataset.release);
    if (await ask({ title: `Release ${t.name}\u2019s phone?`, body: 'Their phone leaves the team, and any phone can then pick it. Answers already in are kept.', yes: 'Release' })) call('releaseTeam', { teamId: t.id });
  }));
  $$('[data-reopen]', pane).forEach((b) => b.addEventListener('click', () => reopen(+b.dataset.reopen)));
  const rp = $('[data-reopen-pick]', pane);
  if (rp) rp.addEventListener('click', () => reopen(+$('[data-reopen-q]', pane).value));
  const pair = $('[data-pair]', pane);
  pair.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('input', pair).value.trim();
    if (!code) return;
    const ok = await call('pairTv', { code });
    if (ok) toast('TV connected.');
  });
  const all = $('[data-tv-all]', pane);
  if (all) all.addEventListener('click', () => tvAction({ action: 'all' }));
  const idle = $('[data-tv-idle]', pane);
  if (idle) idle.addEventListener('click', () => tvAction({ action: 'idle' }));
  const rev = $('[data-tv-reveal]', pane);
  if (rev) rev.addEventListener('click', () => tvAction({ action: 'reveal', q: +$('[data-tv-q]', pane).value }));
  $('[data-reset]', pane).addEventListener('click', async () => {
    const sheet = await ask({
      title: 'Reset the game?', body: 'All answers and results are deleted and the game goes back to the lobby. Teams and questions are kept.',
      yes: 'Reset', danger: true, extra: '<label class="check" style="margin-top:.6rem"><input type="checkbox" data-release-all> Also release every team\u2019s phone</label>',
    });
    if (sheet) call('reset', { confirm: 'RESET', releaseTeams: $('[data-release-all]', sheet).checked });
  });
}

async function reopen(q) {
  if (await ask({ title: `Reopen question ${q + 1}?`, body: 'Its result is removed and teams that haven\u2019t answered can answer. Answers already in stay locked.', yes: 'Reopen' })) call('reopen', { q });
}

// ---------------------------------------------------------------- results tab
function standings() {
  const wins = new Map(teamsList().map((t) => [t.id, 0]));
  for (const r of Object.values(S.results)) for (const id of r.winners) if (wins.has(id)) wins.set(id, wins.get(id) + 1);
  const rows = teamsList().map((t) => ({ ...t, wins: wins.get(t.id) })).sort((a, b) => b.wins - a.wins || a.letter.localeCompare(b.letter));
  const groups = [];
  rows.forEach((r, i) => {
    const last = groups[groups.length - 1];
    if (last && last.wins === r.wins) last.teams.push(r); else groups.push({ place: i + 1, wins: r.wins, teams: [r] });
  });
  return groups;
}
function totalsHtml(title = 'Total wins') {
  const played = Object.keys(S.results).length;
  return `<div class="card totals"><h2>${esc(title)}</h2><p class="muted" style="margin-top:0">${played} of ${qCount()} questions played</p><div class="rows">${standings().map((gr) => gr.teams.map((t) => `<div class="row ${gr.place === 1 && gr.wins > 0 ? 'is-win' : ''}"><span class="rank">${gr.place}</span>${teamTag(t, 'grow')}<span class="km">${t.wins} win${t.wins === 1 ? '' : 's'}</span></div>`).join('')).join('')}</div></div>`;
}
let resultsKey = '';
function renderResults() {
  const pane = $('[data-pane=results]');
  const key = JSON.stringify([S.results, teamsList()]);
  if (key === resultsKey && pane.innerHTML) return; // unchanged: keep the maps as they are
  resultsKey = key;
  const open = new Set($$('details[open]', pane).map((d) => +d.dataset.q));
  const qs = Object.keys(S.results).map(Number).sort((a, b) => a - b);
  pane.innerHTML = totalsHtml() + (qs.length ? qs.map((q) => {
    const r = S.results[q];
    const win = r.ranking.filter((x) => r.winners.includes(x.teamId)).map((x) => x.name).join(' & ') || 'no answers';
    return `<details class="qres card" data-q="${q}" ${open.has(q) ? 'open' : ''}><summary>Question ${q + 1}: ${esc(win)}</summary>
      ${r.label ? `<p class="muted">${esc(r.label)}</p>` : ''}
      <div class="rows">${r.ranking.map((x, i) => `<div class="row ${r.winners.includes(x.teamId) ? 'is-win' : ''}"><span class="rank">${x.km === null ? '\u2013' : i + 1}</span>${teamTag(x, 'grow')}<span class="km">${km(x.km)}</span></div>`).join('')}</div>
      <div class="host-map" data-rmap="${q}" style="margin-top:.8rem"></div></details>`;
  }).join('') : '<p class="muted center">No questions played yet.</p>');
  // Maps load only when a question is opened, to keep Google usage low.
  $$('details.qres', pane).forEach((d) => {
    const draw = async () => {
      if (!d.open || d.dataset.drawn) return;
      d.dataset.drawn = '1';
      const q = +d.dataset.q, el = $(`[data-rmap="${q}"]`, d);
      const m = await resultsMap(el).catch((e) => { el.textContent = friendly(e); });
      if (m) m.show({ correct: S.results[q].correct, pins: S.results[q].ranking });
    };
    d.addEventListener('toggle', draw);
    draw();
  });
}

// ---------------------------------------------------------------- setup tab
let editor = { teams: [], questions: [] }, setupDirty = false, previews = new Map();
function loadEditor() {
  const s = S.setup;
  editor = {
    teams: s && s.teams.length ? s.teams.map((t) => ({ ...t })) : 'ABCDEFGH'.split('').map((l) => ({ name: `Team ${l}` })),
    questions: s ? s.questions.map((q) => ({ ...q })) : [],
  };
}
function markDirty() { setupDirty = true; const b = $('[data-save]'); if (b) b.disabled = false; }

function renderSetup() {
  const pane = $('[data-pane=setup]');
  if (pane.contains(document.activeElement) && pane.dataset.drawn) return; // don't redraw under the cursor
  pane.dataset.drawn = '1';
  const locked = !['setup', 'lobby'].includes(phase());
  pane.innerHTML = `
    ${locked ? '<div class="card"><h2>Setup is locked</h2><p class="muted" style="margin:0">A game is in progress. Reset it (Live tab) to change teams or questions.</p></div>' : ''}
    <fieldset ${locked ? 'disabled' : ''} style="border:0;padding:0;margin:0">
    <div class="card"><h2>Teams</h2><div class="rows" data-team-rows>${editor.teams.map((t, i) => `
      <div class="row">${t.letter ? badge(t) : '<span class="badge" style="--c:#555">+</span>'}
        <input type="text" class="grow" value="${esc(t.name)}" data-team-name="${i}" maxlength="30" aria-label="Team name">
        <button class="btn btn--ghost btn--small" data-team-del="${i}" aria-label="Remove ${esc(t.name)}">\u2715</button></div>`).join('')}</div>
      <button class="btn btn--ghost btn--small" data-team-add style="margin-top:.6rem" ${editor.teams.length >= 12 ? 'disabled' : ''}>Add team</button></div>

    <div class="card"><h2>Questions</h2>
      <p class="muted" style="margin-top:0">In Google Maps, open each place in Street View, face the way you want, then copy the link from the address bar. Paste all of them here, one per line, in question order.</p>
      <textarea data-links placeholder="https://www.google.com/maps/@\u2026,3a,75y,90h,95t/data=\u2026" spellcheck="false">${esc(editor.questions.map((q) => q.url || '').join('\n'))}</textarea>
      <div style="display:flex;gap:.5rem;align-items:center;margin-top:.6rem;flex-wrap:wrap"><button class="btn btn--small" data-read>Read the links</button><span class="muted" style="font-family:var(--ui);font-size:.9rem">${editor.questions.length} question${editor.questions.length === 1 ? '' : 's'}${editor.questions.length && editor.questions.length !== 10 ? ' (the game is planned for 10)' : ''}</span></div>
      <div data-parse-errors></div>
      <div class="rows qlist" data-qlist style="margin-top:.8rem">${editor.questions.map((q, i) => `
        <div class="row" draggable="true" data-qrow="${i}">
          <span class="handle" title="Drag to reorder" aria-hidden="true">\u2630</span><span class="num">${i + 1}</span>
          <div class="grow"><input type="text" value="${esc(q.label)}" data-qlabel="${i}" placeholder="Private label (only you see it)" maxlength="80" aria-label="Label for question ${i + 1}">
            <div class="meta">Facing ${Math.round(q.heading)}\u00b0, tilt ${Math.round(q.pitch)}\u00b0</div>${q.warning ? `<div class="warn">${esc(q.warning)}</div>` : ''}
            <div class="preview" data-preview="${i}" ${previews.has(i) ? '' : 'hidden'}></div></div>
          <div class="minis"><button class="btn btn--ghost btn--small" data-qprev="${i}">${previews.has(i) ? 'Hide' : 'Preview'}</button>
            <button class="btn btn--ghost btn--small" data-qup="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>\u2191</button>
            <button class="btn btn--ghost btn--small" data-qdown="${i}" aria-label="Move down" ${i < editor.questions.length - 1 ? '' : 'disabled'}>\u2193</button>
            <button class="btn btn--ghost btn--small" data-qdel="${i}" aria-label="Remove question ${i + 1}">\u2715</button></div>
        </div>`).join('')}</div>
    </div>
    <div class="card"><button class="btn btn--big" data-save ${setupDirty ? '' : 'disabled'}>${S.setup ? 'Save changes' : 'Save and open the lobby'}</button>
      <p class="muted" style="font-size:.9rem;margin:.6rem 0 0">${S.setup ? 'Saved. Teams can join at anastasiaahani.com/quiz.' : 'Not saved yet.'}</p></div>
    </fieldset>
    <div class="card"><button class="linkish" data-logout>Sign out of host on this device</button>
      <p class="muted" style="font-size:.9rem;margin:.3rem 0 0">Do this on the laptop before it shows the TV page, then sign in on your phone.</p></div>`;
  bindSetup(pane);
  for (const i of previews.keys()) drawPreview(pane, i);
}

function bindSetup(pane) {
  $$('[data-team-name]', pane).forEach((inp) => inp.addEventListener('input', () => { editor.teams[+inp.dataset.teamName].name = inp.value; markDirty(); }));
  $$('[data-team-del]', pane).forEach((b) => b.addEventListener('click', () => {
    if (editor.teams.length <= 1) return toast('You need at least one team.');
    editor.teams.splice(+b.dataset.teamDel, 1); markDirty(); redraw();
  }));
  $('[data-team-add]', pane).addEventListener('click', () => {
    const used = new Set(editor.teams.map((t) => t.name));
    let i = editor.teams.length + 1; while (used.has(`Team ${i}`)) i++;
    editor.teams.push({ name: `Team ${String.fromCharCode(64 + Math.min(26, i))}` }); markDirty(); redraw();
  });
  $('[data-read]', pane).addEventListener('click', () => readLinks(pane));
  $$('[data-qlabel]', pane).forEach((inp) => inp.addEventListener('input', () => { editor.questions[+inp.dataset.qlabel].label = inp.value; markDirty(); }));
  $$('[data-qdel]', pane).forEach((b) => b.addEventListener('click', () => { editor.questions.splice(+b.dataset.qdel, 1); previews.clear(); syncLinks(); markDirty(); redraw(); }));
  $$('[data-qup]', pane).forEach((b) => b.addEventListener('click', () => move(+b.dataset.qup, +b.dataset.qup - 1)));
  $$('[data-qdown]', pane).forEach((b) => b.addEventListener('click', () => move(+b.dataset.qdown, +b.dataset.qdown + 1)));
  $$('[data-qprev]', pane).forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.qprev; previews.has(i) ? previews.delete(i) : previews.set(i, null); redraw(); }));
  // drag to reorder (laptop)
  let from = null;
  $$('[data-qrow]', pane).forEach((row) => {
    row.addEventListener('dragstart', (e) => { from = +row.dataset.qrow; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-before'); });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before'));
    row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drop-before'); if (from !== null) move(from, +row.dataset.qrow); from = null; });
  });
  $('[data-save]', pane).addEventListener('click', saveSetup);
  $('[data-logout]', pane).addEventListener('click', async () => {
    if (await ask({ title: 'Sign out of host here?', body: 'This device will need the password again to host.', yes: 'Sign out' })) be.call('hostLogout', {}, { maxTries: 4 });
  });
}
function redraw() { const pane = $('[data-pane=setup]'); delete pane.dataset.drawn; document.activeElement && document.activeElement.blur(); renderSetup(); }
function move(a, b) {
  if (b < 0 || b >= editor.questions.length || a === b) return;
  const [q] = editor.questions.splice(a, 1);
  editor.questions.splice(b, 0, q);
  previews.clear(); syncLinks(); markDirty(); redraw();
}
function syncLinks() { const ta = $('[data-links]'); if (ta) ta.value = editor.questions.map((q) => q.url || '').join('\n'); }

function readLinks(pane) {
  const lines = $('[data-links]', pane).value.split('\n').map((l) => l.trim()).filter(Boolean);
  const errors = [], qs = [];
  const old = new Map(editor.questions.map((q) => [q.url, q]));
  lines.forEach((line, i) => {
    try {
      const p = parseStreetViewLink(line);
      qs.push({ ...p, url: line, label: old.has(line) ? old.get(line).label : '' });
    } catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  });
  if (qs.length > 20) errors.push('At most 20 questions.');
  if (errors.length) {
    $('[data-parse-errors]', pane).innerHTML = `<div class="err" style="margin-top:.6rem">${errors.map(esc).join('<br>')}</div><p class="muted" style="font-size:.9rem">Fix those lines and read the links again.</p>`;
    return;
  }
  editor.questions = qs.slice(0, 20);
  previews.clear(); markDirty(); redraw();
  toast(`${qs.length} link${qs.length === 1 ? '' : 's'} read.`);
}

async function drawPreview(pane, i) {
  const el = $(`[data-preview="${i}"]`, pane);
  if (!el) return;
  try { const v = await sceneView(el); await v.show(editor.questions[i]); }
  catch (e) { el.innerHTML = `<div class="scene-error"><p>${esc(friendly(e))}</p></div>`; }
}

async function saveSetup() {
  const n = editor.questions.length;
  if (!n) return toast('Paste the Street View links and read them first.', 'error');
  if (n !== 10 && !(await ask({ title: `Save ${n} question${n === 1 ? '' : 's'}?`, body: 'The game was planned for 10. Teams will see \u201cQuestion 1 of ' + n + '\u201d.', yes: 'Save anyway' }))) return;
  const res = await call('saveSetup', { teams: editor.teams.map((t) => ({ id: t.id, name: t.name })), questions: editor.questions.map(({ lat, lng, heading, pitch, zoom, label, url }) => ({ lat, lng, heading, pitch, zoom, label, url })) });
  if (res && res.ok) { setupDirty = false; toast('Saved. The lobby is open.'); loadEditor(); redraw(); }
}
