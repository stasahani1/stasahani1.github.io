import { createStore } from './store.js?v=202611281216';
import { GUESS_DEADLINE } from './config.js?v=202611281216';
import { rank, scoreEntry, parseMinutes, MAX_SCORE } from './scoring.js?v=202611281216';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMin = (v) => { const n = parseMinutes(v); return n === null ? '—' : n.toLocaleString('en-US'); };
const PLATFORMS = { spotify: 'Spotify', apple: 'Apple Music' };
const DEADLINE = Date.parse(GUESS_DEADLINE);
const guessesOpen = () => Date.now() < DEADLINE;
const DEADLINE_LABEL = 'Mon Nov 30, 9 pm PST';

let store;
let entries = [];
let selectedId = null;      // who's playing right now (memory only, never saved to the browser)
let mode = 'auto';          // auto | new | editGuesses | enterActual
let lastPlayKey = null;     // re-render the play panel only when what it shows changes
let justGraded = false;
const openRows = new Set();

// ---------- boot ----------
(async function boot() {
  try {
    store = await createStore();
  } catch (err) {
    console.error(err);
    $('#playBody').innerHTML = `<p class="error">Couldn’t connect to the database. Refresh and try again?</p>`;
    $('#boardBody').innerHTML = '';
    return;
  }
  if (store.mode === 'demo') $('#demoBanner').hidden = false;
  store.subscribe((list) => {
    entries = list.filter((e) => e && e.guesses);
    renderStats();
    renderBoard();
    renderPlay();
  }, (err) => {
    console.error(err);
    toast('Lost connection to the board. Refresh?');
  });
})();

const me = () => entries.find((e) => e.id === selectedId);

function select(id, nextMode = 'auto') {
  selectedId = id;
  mode = nextMode;
  renderPlay(true);
  renderBoard();
  $('#play').scrollIntoView({ behavior: 'smooth' });
}

// ---------- deadline countdown ----------
let wasOpen = guessesOpen();
function tickDeadline() {
  const el = $('#deadline'), cta = $('#heroCta');
  const ms = DEADLINE - Date.now();
  if (ms > 0) {
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, sec = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    el.innerHTML = `<span class="lbl">Guesses lock in</span> <b>${d ? `${d}d ` : ''}${pad(h)}h ${pad(m)}m ${pad(sec)}s</b> <span class="when">${DEADLINE_LABEL}</span>`;
    el.classList.toggle('urgent', ms < 6 * 3600e3);
  } else {
    el.innerHTML = `<b>Guesses are locked 🔒</b> <span class="when">now we wait for Wrapped</span>`;
    el.classList.add('closed');
    cta.textContent = 'Enter my results';
  }
  if (wasOpen && ms <= 0) { wasOpen = false; if (mode !== 'enterActual') mode = 'auto'; renderPlay(true); renderBoard(); }
}
tickDeadline();
setInterval(tickDeadline, 1000);

// ---------- stats ----------
function renderStats() {
  const ranked = rank(entries);
  const graded = ranked.filter((e) => e.result);
  $('#statPlayers').textContent = entries.length;
  $('#statGraded').textContent = graded.length;
  $('#statLeader').textContent = graded.length ? graded[0].name : 'TBD';
}

// ---------- play panel ----------
function playView() {
  const mine = me();
  const open = guessesOpen();
  if (mode === 'new' && open) return 'guess';
  if (!mine) return entries.length || !open ? 'pick' : 'guess';
  if (mode === 'editGuesses') return mine.actual || !open ? (mine.actual ? 'graded' : 'locked') : 'guess';
  if (mode === 'enterActual') return 'enterActual';
  return mine.actual ? 'graded' : 'locked';
}

function renderPlay(force = false) {
  const body = $('#playBody');
  const view = playView();
  const mine = view === 'guess' && mode === 'new' ? null : me();
  const isForm = view === 'guess' || view === 'enterActual';

  // Don't wipe a half-filled form just because someone else submitted.
  const key = isForm ? `${view}:${selectedId}:${mode}`
    : view === 'pick' ? `pick:${guessesOpen()}:${entries.map((e) => e.id + e.name + !!e.actual).join('|')}`
    : `${view}:${guessesOpen()}:${JSON.stringify(mine)}:${entries.filter((e) => e.actual).length}`;
  if (!force && key === lastPlayKey) return;
  lastPlayKey = key;

  const titles = {
    pick: 'Who’s playing?',
    guess: mine ? 'Edit your guesses' : 'Lock in your guesses',
    locked: 'You’re locked in',
    enterActual: 'The moment of truth',
    graded: 'Your results',
  };
  $('#playTitle').textContent = titles[view];

  if (view === 'pick') body.innerHTML = pickHTML();
  else if (view === 'guess') body.innerHTML = formHTML('guess', mine);
  else if (view === 'enterActual') body.innerHTML = formHTML('actual', mine);
  else if (view === 'locked') body.innerHTML = lockedHTML(mine);
  else body.innerHTML = gradedHTML(mine);

  wirePlay(view);
  if (view === 'graded' && justGraded) {
    justGraded = false;
    const r = scoreEntry(mine.guesses, mine.actual);
    countUp($('#bigScore'), r.total);
    if (r.total >= 15) confetti();
    $('#play').scrollIntoView({ behavior: 'smooth' });
  }
}

function pickHTML() {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  return `
    <div class="card">
      <p class="lede" style="margin:0 0 18px">${entries.length ? (guessesOpen() ? 'Already locked in? Tap your name to change your guesses or drop your real results.' : 'Tap your name to drop your real results.') : 'Nobody locked in before the deadline.'}</p>
      <div class="chips">
        ${sorted.map((e) => `
          <button class="chip ${e.actual ? 'done' : ''}" data-pick="${esc(e.id)}">
            ${esc(e.name)}<small>${e.actual ? 'graded' : 'locked in'}</small>
          </button>`).join('')}
      </div>
      ${guessesOpen() ? `
      <div class="new-player">
        <span>New here?</span>
        <button class="btn btn-lime" data-act="new">Lock in my guesses</button>
      </div>` : `
      <div class="new-player closed">
        <span>Guesses closed ${DEADLINE_LABEL}. 🔒</span>
        <small>Missed it? There’s always next year.</small>
      </div>`}
    </div>`;
}

function switchLink(mine) {
  return `<button class="linkish" data-act="switch">not ${esc(mine.name)}? switch player</button>`;
}

function listInputs(kind, label, values, placeholderFn) {
  return `
    <div class="top5 ${kind}">
      <h3>Top 5 ${label}</h3>
      <ol>
        ${[0, 1, 2, 3, 4].map((i) => `
          <li><span>${i + 1}</span>
            <input class="input" name="${kind}${i}" autocomplete="off" maxlength="120"
              aria-label="${label} #${i + 1}" placeholder="${esc(placeholderFn(i))}" value="${esc(values?.[i] || '')}">
          </li>`).join('')}
      </ol>
    </div>`;
}

const SONG_PH = ['the one you looped all summer', 'the shower song', 'the gym one', 'the 2am one', 'the one you won’t admit to'];
const ARTIST_PH = ['your #1, obviously', 'the runner-up', 'the comfort pick', 'the phase', 'the wildcard'];

function formHTML(kind, mine) {
  const isGuess = kind === 'guess';
  const v = isGuess ? mine?.guesses : mine?.actual;
  return `
    <form class="card" id="entryForm" novalidate>
      ${isGuess ? `
        <div class="form-grid" style="margin-bottom:20px">
          <div class="field">
            <label for="name">Your name</label>
            <input class="input" id="name" name="name" required maxlength="40" autocomplete="given-name"
              placeholder="what the group chat calls you" value="${esc(mine?.name || '')}">
          </div>
          <div class="field">
            <span class="label">Playing on</span>
            <div class="seg" role="radiogroup" aria-label="Platform">
              ${Object.entries(PLATFORMS).map(([k, l]) => `
                <input type="radio" id="pf-${k}" name="platform" value="${k}" ${(mine?.platform || 'spotify') === k ? 'checked' : ''}>
                <label for="pf-${k}">${l}</label>`).join('')}
            </div>
          </div>
        </div>` : `
        <label class="shot-drop" id="shotDrop">
          <input type="file" id="shotInput" accept="image/*" multiple hidden>
          <span class="shot-icon">📸</span>
          <span class="shot-copy">
            <b>Upload your Wrapped screenshots</b>
            <small id="shotStatus">The summary card works best. Add the top-songs, top-artists or top-album slides too if you like. We’ll fill in the form for you to check.</small>
          </span>
          <span class="shot-bar" id="shotBar" hidden><i></i></span>
        </label>
        <p class="or-type">or type it in</p>`}
      <div class="form-grid">
        ${listInputs('songs', 'Songs', v?.songs, (i) => isGuess ? SONG_PH[i] : `actual #${i + 1} song`)}
        ${listInputs('artists', 'Artists', v?.artists, (i) => isGuess ? ARTIST_PH[i] : `actual #${i + 1} artist`)}
        <div class="field">
          <label for="album">Top album</label>
          <input class="input" id="album" name="album" maxlength="120" autocomplete="off"
            placeholder="${isGuess ? 'worth +2' : 'your actual #1 album'}" value="${esc(v?.album || '')}">
        </div>
        <div class="field">
          <label for="minutes">Minutes listened</label>
          <input class="input" id="minutes" name="minutes" inputmode="numeric" maxlength="12" autocomplete="off"
            placeholder="${isGuess ? 'e.g. 48,000 (±2,000 = +3)' : 'the big number'}" value="${esc(v?.minutes ?? '')}">
        </div>
      </div>
      <div class="form-foot">
        <button class="btn ${isGuess ? 'btn-lime' : 'btn-pink'}" type="submit">${isGuess ? 'Lock it in 🔒' : 'Grade me 🎯'}</button>
        ${mine || entries.length ? `<button class="linkish" type="button" data-act="cancel">cancel</button>` : ''}
        <span class="hint">${isGuess ? `You can edit until ${DEADLINE_LABEL}.` : 'Heads up: this locks your guesses for good.'}</span>
        <span class="error" id="formError" role="alert"></span>
      </div>
    </form>`;
}

function readForm(form, kind) {
  const fd = new FormData(form);
  const list = (k) => [0, 1, 2, 3, 4].map((i) => String(fd.get(`${k}${i}`) || '').trim());
  const data = {
    songs: list('songs'),
    artists: list('artists'),
    album: String(fd.get('album') || '').trim(),
    minutes: parseMinutes(fd.get('minutes')),
  };
  if (kind === 'guess') {
    return { name: String(fd.get('name') || '').trim(), platform: fd.get('platform') || 'spotify', guesses: data };
  }
  return data;
}

function lockedHTML(mine) {
  return `
    <div class="card locked">
      <div class="locked-head">
        <div>
          <h3>Locked in, ${esc(mine.name)}.</h3>
          <p>Here’s what you’re betting on. Now we wait for ${PLATFORMS[mine.platform] === 'Apple Music' ? 'Replay' : 'Wrapped'}.</p>
        </div>
        <span class="stamp">Locked 🔒</span>
      </div>
      ${guessListsHTML(mine.guesses)}
      <div class="drop-callout">
        <h4>Did it drop?? 👀</h4>
        <p>Once your ${PLATFORMS[mine.platform] === 'Apple Music' ? 'Replay' : 'Wrapped'} is out, drop in a screenshot (or type it) and get graded instantly.</p>
        <button class="btn btn-pink" data-act="enterActual">Enter my real results</button>
      </div>
      <div class="actions">
        ${guessesOpen() ? `<button class="btn btn-ghost btn-small" data-act="editGuesses">Change my guesses</button><span class="hint-inline">until ${DEADLINE_LABEL}</span>` : `<span class="hint-inline">Guesses locked ${DEADLINE_LABEL} 🔒</span>`}
        ${switchLink(mine)}
      </div>
    </div>`;
}

function guessListsHTML(g) {
  const col = (title, items) => `
    <div class="list-box">
      <h4>${title}</h4>
      <ol>${items.map((t, i) => `<li class="row ${t ? '' : 'empty'}"><span class="n">${i + 1}</span><span class="t">${esc(t || 'no guess')}</span><span></span></li>`).join('')}</ol>
    </div>`;
  return `
    <div class="lists">${col('Songs', g.songs || [])}${col('Artists', g.artists || [])}</div>
    <div class="extras">
      <div class="extra"><span class="k">Album</span><span class="v">${esc(g.album || '—')}</span></div>
      <div class="extra"><span class="k">Minutes</span><span class="v">${fmtMin(g.minutes)}</span></div>
    </div>`;
}

function verdict(score) {
  if (score === MAX_SCORE) return 'Perfect score. Are you the algorithm?';
  if (score >= 34) return 'Nate is shaking.';
  if (score >= 26) return 'Certified Spotify guru.';
  if (score >= 17) return 'You know yourself pretty well.';
  if (score >= 9) return 'Casual listener behavior.';
  if (score >= 1) return 'Do you… know you?';
  return 'Zero. Who’s been on your account??';
}

function gradedHTML(mine) {
  const r = scoreEntry(mine.guesses, mine.actual);
  const ranked = rank(entries).filter((e) => e.result);
  const pos = ranked.findIndex((e) => e.id === mine.id) + 1;
  return `
    <div class="card">
      <div class="reveal">
        <div class="big-score"><span id="bigScore">${r.total}</span><sub>/${MAX_SCORE}</sub></div>
        <div>
          <div class="verdict">${esc(verdict(r.total))}</div>
          <div class="verdict-sub">#${pos} of ${ranked.length} graded so far · ${r.songs.found + r.artists.found}/10 picks landed</div>
        </div>
      </div>
      ${breakdownHTML(mine, r)}
      <div class="actions">
        <a class="btn btn-lime btn-small" href="#board">See where you rank</a>
        <button class="linkish" data-act="enterActual">typo in the real results? fix it</button>
        ${switchLink(mine)}
      </div>
    </div>`;
}

function breakdownHTML(entry, r) {
  const col = (title, res, actual) => `
    <div class="list-box">
      <h4>${title} <b>+${res.total}</b></h4>
      <ol>
        ${res.slots.map((s, i) => {
          const pill = s.status === 'exact' ? `<span class="pill exact">+2</span>`
            : s.status === 'moved' ? `<span class="pill moved">+1 · was #${s.actualIndex + 1}</span>`
            : s.status === 'miss' ? `<span class="pill miss">✕</span>` : '';
          const real = actual?.[i] && s.status !== 'exact' ? `<small>actual #${i + 1}: ${esc(actual[i])}</small>` : '';
          return `<li class="row ${s.status}"><span class="n">${i + 1}</span><span class="t">${esc(s.guess || 'no guess')}${real}</span>${pill}</li>`;
        }).join('')}
      </ol>
      ${res.bonus ? `<div class="bonus-line">★ ${res.bonusLabel} bonus +${res.bonus}</div>` : ''}
    </div>`;
  const g = entry.guesses, a = entry.actual;
  return `
    <div class="lists">${col('Songs', r.songs, a.songs)}${col('Artists', r.artists, a.artists)}</div>
    <div class="extras">
      <div class="extra">
        <span><span class="k">Album</span><span class="v">${esc(g.album || 'no guess')}<small>actual: ${esc(a.album || '—')}</small></span></span>
        <span class="pill ${r.album.hit ? 'exact' : 'miss'}">${r.album.hit ? '+2' : '✕'}</span>
      </div>
      <div class="extra">
        <span><span class="k">Minutes</span><span class="v">${fmtMin(g.minutes)}<small>actual: ${fmtMin(a.minutes)}${r.minutes.diff !== null ? ` · off by ${r.minutes.diff.toLocaleString('en-US')}` : ''}</small></span></span>
        <span class="pill ${r.minutes.hit ? 'exact' : 'miss'}">${r.minutes.hit ? '+3' : '✕'}</span>
      </div>
    </div>`;
}

function wirePlay(m) {
  const body = $('#playBody');
  body.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => select(b.dataset.pick)));
  body.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    const act = b.dataset.act;
    if (act === 'switch') return select(null);
    if (act === 'new') return select(null, 'new');
    if (act === 'cancel') return select(mode === 'new' ? null : selectedId);
    select(selectedId, act);
  }));

  const form = $('#entryForm');
  if (!form) return;
  const kind = m === 'guess' ? 'guess' : 'actual';
  if (kind === 'actual') wireScreenshots(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#formError');
    err.textContent = '';
    const data = readForm(form, kind);
    const lists = kind === 'guess' ? data.guesses : data;

    if (kind === 'guess' && !guessesOpen()) { err.textContent = `Too late! Guesses locked ${DEADLINE_LABEL}.`; return; }
    if (kind === 'guess') {
      if (!data.name) { err.textContent = 'Need a name for the leaderboard.'; $('#name').focus(); return; }
      if (![...lists.songs, ...lists.artists].some(Boolean)) { err.textContent = 'Guess at least something, come on.'; return; }
      const editingId = mode === 'new' ? null : selectedId;
      const clash = entries.find((x) => x.id !== editingId && x.name.trim().toLowerCase() === data.name.toLowerCase());
      if (clash) { err.textContent = `“${data.name}” is already on the board. If that’s you, hit cancel and tap your name. Otherwise add a last initial.`; return; }
    } else {
      const missing = [...lists.songs, ...lists.artists].filter((x) => !x).length;
      if (missing) { err.textContent = `Fill in all 5 songs and all 5 artists (${missing} missing).`; return; }
    }

    const btn = form.querySelector('button[type=submit]');
    if (kind === 'actual' && !me()?.actual && form.dataset.armed !== 'true') {
      form.dataset.armed = 'true';
      btn.textContent = 'Sure? Tap again to lock + grade';
      return;
    }
    btn.disabled = true;
    try {
      if (kind === 'guess') {
        selectedId = await store.saveGuesses(mode === 'new' ? null : selectedId, data);
        toast('Locked in 🔒 Good luck.');
      } else {
        justGraded = true;
        await store.saveActual(selectedId, data);
      }
      mode = 'auto';
      renderPlay(true);
      renderBoard();
    } catch (ex) {
      console.error(ex);
      justGraded = false;
      err.textContent = ex?.message?.includes('permission') ? 'Your guesses are locked now.' : (ex?.message || 'Something broke. Try again?');
      btn.disabled = false;
    }
  });
}
// ---------- screenshot -> form ----------
function wireScreenshots(form) {
  const drop = $('#shotDrop'), input = $('#shotInput'), status = $('#shotStatus'), bar = $('#shotBar');
  if (!drop) return;
  const run = async (files) => {
    files = [...files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    drop.classList.add('busy');
    bar.hidden = false;
    const setP = (p) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; };
    setP(0.03);
    status.textContent = `Reading ${files.length > 1 ? `${files.length} screenshots` : 'your screenshot'}… (first time takes a few seconds)`;
    try {
      const { readScreenshots } = await import('./ocr.js?v=202611281216');
      const r = await readScreenshots(files, (p) => { setP(Math.max(0.03, p)); status.textContent = `Reading… ${Math.round(p * 100)}%`; });
      let filled = 0;
      const fill = (name, val) => {
        if (val === null || val === undefined || val === '') return;
        const el = form.elements[name];
        el.value = typeof val === 'number' ? val.toLocaleString('en-US') : val;
        el.classList.remove('ocr-filled'); void el.offsetWidth; el.classList.add('ocr-filled');
        filled++;
      };
      r.songs.forEach((v, i) => fill(`songs${i}`, v));
      r.artists.forEach((v, i) => fill(`artists${i}`, v));
      fill('album', r.album);
      fill('minutes', r.minutes);
      setP(1);
      status.textContent = filled
        ? `Filled ${filled} of 12 fields ✨ Give them a once-over (OCR isn’t perfect), then hit Grade me.`
        : 'Couldn’t read anything useful from that one. Try the summary card, a cleaner crop, or type it in.';
      drop.classList.toggle('ok', filled > 0);
    } catch (ex) {
      console.error(ex);
      status.textContent = ex?.message || 'Something went wrong reading that. Type it in instead?';
    } finally {
      drop.classList.remove('busy');
      input.value = '';
    }
  };
  input.addEventListener('change', () => run(input.files));
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => run(e.dataTransfer.files));
}

// ---------- board ----------
function renderBoard() {
  const body = $('#boardBody');
  if (!entries.length) {
    body.innerHTML = `
      <div class="card empty-board">
        <div class="big">The aux is empty.</div>
        ${guessesOpen() ? `<p>Nobody’s locked in yet. Be first, set the tone.</p>
        <div class="ctas" style="justify-content:center"><a class="btn btn-lime" href="#play" data-go-first>I’ll go first</a></div>` : '<p>Nobody locked in before the deadline.</p>'}
      </div>`;
    return;
  }
  const ranked = rank(entries);
  const graded = ranked.filter((e) => e.result);
  const waiting = ranked.filter((e) => !e.result);

  let html = `<div class="board-banner"><span>${entries.length} player${entries.length === 1 ? '' : 's'} · ${graded.length} graded</span><span>Updates live, no refresh needed.</span></div>`;

  if (graded.length >= 3) {
    const medals = ['🥇', '🥈', '🥉'];
    html += `<div class="podium">${graded.slice(0, 3).map((e, i) => `
      <div class="pod p${i + 1}"><div class="medal">${medals[i]}</div><div class="nm">${esc(e.name)}</div><div class="sc">${e.result.total}<small>pts</small></div></div>`).join('')}</div>`;
  }

  if (graded.length) {
    let prev = null, place = 0;
    html += `<ol class="ranks">${graded.map((e, i) => {
      if (!prev || prev.result.total !== e.result.total || prev.result.minutes.diff !== e.result.minutes.diff) place = i + 1;
      prev = e;
      const open = openRows.has(e.id);
      return `
        <li class="rank r${place}" data-id="${esc(e.id)}" data-open="${open}" style="animation-delay:${Math.min(i, 10) * 0.05}s">
          <button type="button" aria-expanded="${open}">
            <span class="pos">${place}</span>
            <span class="who">
              <b>${esc(e.name)}${e.id === selectedId ? '<span class="me-tag">you</span>' : ''}</b>
              <span class="plat">${PLATFORMS[e.platform] || 'Spotify'} · ${e.result.songs.found + e.result.artists.found}/10 picks</span>
              <span class="bar"><i data-w="${(e.result.total / MAX_SCORE) * 100}"></i></span>
            </span>
            <span class="pts">${e.result.total}<small>pts</small></span>
            <span class="chev">▾</span>
          </button>
          <div class="detail">${open ? breakdownHTML(e, e.result) : ''}</div>
        </li>`;
    }).join('')}</ol>`;
  }

  if (waiting.length) {
    html += `<h3 class="subhead">${graded.length ? 'Still waiting on their Wrapped' : 'Locked in · guesses are public, judge accordingly'}</h3>
      <div class="waiting">${waiting.map((e, i) => `
        <div class="wcard" style="animation-delay:${Math.min(i, 10) * 0.05}s">
          <div class="wcard-head"><b>${esc(e.name)}${e.id === selectedId ? '<span class="me-tag">you</span>' : ''}</b><span class="plat">${PLATFORMS[e.platform] || 'Spotify'}</span></div>
          <h5>Songs</h5><ol>${(e.guesses.songs || []).map((s) => `<li>${esc(s || '—')}</li>`).join('')}</ol>
          <h5>Artists</h5><ol class="artists-ol">${(e.guesses.artists || []).map((s) => `<li>${esc(s || '—')}</li>`).join('')}</ol>
          <div class="misc">album: ${esc(e.guesses.album || '—')} · minutes: ${fmtMin(e.guesses.minutes)}</div>
        </div>`).join('')}</div>`;
  }

  body.innerHTML = html;
  requestAnimationFrame(() => body.querySelectorAll('.bar i').forEach((b) => { b.style.width = `${b.dataset.w}%`; }));
  body.querySelectorAll('.rank > button').forEach((btn) => btn.addEventListener('click', () => {
    const li = btn.parentElement, id = li.dataset.id;
    const open = li.dataset.open !== 'true';
    open ? openRows.add(id) : openRows.delete(id);
    li.dataset.open = open;
    btn.setAttribute('aria-expanded', open);
    const e = graded.find((x) => x.id === id);
    if (open && e) li.querySelector('.detail').innerHTML = breakdownHTML(e, e.result);
  }));
}

// ---------- fx ----------
function countUp(el, to) {
  if (!el) return;
  const start = performance.now(), dur = 1400;
  const step = (t) => {
    const p = Math.min(1, (t - start) / dur);
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const wrap = document.createElement('div');
  wrap.className = 'confetti';
  const colors = ['#c8ff3d', '#ff4fb8', '#4d6bff', '#ff7a2f', '#ffd23d', '#a77bff'];
  for (let i = 0; i < 120; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.setProperty('--dx', `${(Math.random() - 0.5) * 200}px`);
    c.style.setProperty('--rot', `${Math.random() * 1080}deg`);
    c.style.animationDuration = `${2 + Math.random() * 2}s`;
    c.style.animationDelay = `${Math.random() * 0.6}s`;
    wrap.appendChild(c);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 5000);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}
