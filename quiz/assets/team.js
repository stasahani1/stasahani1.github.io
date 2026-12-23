// Team page (/quiz): pick a team, wait, then for each question look around the scene,
// drop a pin and submit. Teams never see answers, distances or scores.
import { connect } from './backend.js';
import { sceneView, guessMap } from './maps.js';
import { $, esc, badge, teamTag, statusBanner, toast, ask, keepAwake, friendly } from './ui.js';

const screenEl = $('#screen');
const setStatus = statusBanner();
keepAwake();

let be;
try { be = await connect({ onStatus: setStatus }); }
catch (e) { screenEl.innerHTML = `<div class="screen"><h2>Can\u2019t connect</h2><p class="muted">${esc(friendly(e))}</p><button class="btn" onclick="location.reload()">Try again</button></div>`; throw e; }
window.__quiz = be; // lets the automated tests check what this page can and can't read

let game, role, team, scene;
let teamId = null, unsubTeam = null, unsubScene = null;
let playEl = null, pano = null, map = null, playQ = null, sending = false, sentFor = null;

be.watch('public/game', (g) => { game = g; render(); });
be.watch(`roles/${be.uid}`, (r) => { role = r; follow(); render(); });

// Follow this phone's team: its own record (what it has answered) and the current scene.
function follow() {
  const id = role && role.role === 'team' ? role.teamId : null;
  if (id === teamId) return;
  if (unsubTeam) unsubTeam();
  if (unsubScene) unsubScene();
  unsubTeam = unsubScene = null;
  team = scene = undefined;
  teamId = id;
  if (!id) return;
  unsubTeam = be.watch(`teams/${id}`, (t) => { team = t; render(); }, () => {});
  unsubScene = be.watch('current/scene', (s) => { scene = s; render(); }, () => {});
}

// ---- answers waiting to be sent survive refreshes and dropped signal
const PENDING = 'quiz:pending', DRAFT = 'quiz:pin';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* private mode */ } };
const sameQ = (p) => p && game && p.gen === game.gen && p.q === game.qIndex && p.teamId === teamId;

function view() {
  if (game === undefined || role === undefined) return 'loading';
  if (!game || game.phase === 'setup') return 'notopen';
  const mine = teamId && game.teams.find((t) => t.id === teamId);
  if (!mine) return game.phase === 'finished' ? 'done' : 'pick';
  if (team === undefined) return 'loading';
  if (game.phase === 'lobby') return 'lobby';
  if (game.phase === 'finished') return 'done';
  const q = game.qIndex;
  const answered = team && team.submitted && team.submitted[q];
  if (answered) { if (sameQ(load(PENDING))) save(PENDING, null); return 'answered'; }
  if (sentFor === `${game.gen}:${q}:${teamId}`) return 'answered'; // server has it; our record is catching up
  if (game.phase === 'closed') return 'missed';
  if (sameQ(load(PENDING))) return 'sending';
  if (!scene || scene.q !== q) return 'loading';
  return 'play';
}

let lastKey = '';
function render() {
  const v = view();
  const mine = game && game.teams && game.teams.find((t) => t.id === teamId);
  const key = `${v}|${game && game.qIndex}|${game && game.gen}|${v === 'pick' ? JSON.stringify(game.teams) : ''}|${mine ? mine.name : ''}`;
  if (v === 'sending') send();
  if (key === lastKey) return;
  lastKey = key;
  document.body.classList.toggle('is-playing', v === 'play');
  if (playEl) playEl.hidden = v !== 'play';
  const qLine = game && game.qIndex >= 0 ? `Question ${game.qIndex + 1} of ${game.qCount}` : '';
  const head = mine ? `<header class="top"><h1>Where in the world?</h1>${teamTag(mine)}</header>` : '<header class="top"><h1>Where in the world?</h1></header>';
  const screens = {
    loading: () => '<div class="screen"><div class="spinner" aria-label="Loading"></div></div>',
    notopen: () => `<div class="screen"><p class="fell">New Year\u2019s Eve 2026</p><h2>Where in the world?</h2><p class="muted">The quiz isn\u2019t open yet. Keep this page open.</p></div>`,
    pick: () => pickHtml(),
    lobby: () => `${head}<div class="screen"><p class="fell">You are</p>${badge(mine)}<h2>${esc(mine && mine.name)}</h2><p><span class="pulse-dot"></span> Waiting for the host to start\u2026</p><p class="muted">Keep this page open. One phone per team.</p></div>`,
    sending: () => `${head}<div class="screen"><div class="spinner"></div><h2>Sending your answer\u2026</h2><p class="muted">${qLine}. Don\u2019t worry if the signal drops: it keeps trying, and it only counts once.</p></div>`,
    answered: () => `${head}<div class="screen"><p class="fell">${qLine}</p><h2>Answer in \u2713</h2><p><span class="pulse-dot"></span> Waiting for the others\u2026</p></div>`,
    missed: () => `${head}<div class="screen"><p class="fell">${qLine}</p><h2>Time\u2019s up</h2><p class="muted">This question has closed. Get ready for the next one.</p></div>`,
    done: () => `${head}<div class="screen"><p class="fell">That\u2019s the last question</p><h2>Eyes on the TV</h2><p class="muted">The results are about to be revealed.</p></div>`,
  };
  if (v === 'play') { screenEl.innerHTML = ''; showPlay(); return; }
  screenEl.innerHTML = screens[v]();
  if (v === 'pick') bindPick();
}

// ---------------------------------------------------------------- pick a team
function pickHtml() {
  if (!game || !game.teams) return '';
  return `<header class="top"><h1>Where in the world?</h1></header><div class="wrap">
    <p class="fell center" style="margin-top:1rem">One phone per team</p>
    <h2 class="center" style="font-size:2.2rem">Which team are you?</h2>
    <div class="pick">${game.teams.map((t) => `<button data-team="${esc(t.id)}" ${t.taken ? 'disabled' : ''}>${badge(t)}<span>${esc(t.name)}</span>${t.taken ? '<small>taken</small>' : ''}</button>`).join('')}</div>
    <p class="muted center" style="font-size:.95rem;margin-top:1rem">Taken teams already have a phone. If yours is stuck, ask the host to release it.</p></div>`;
}
function bindPick() {
  screenEl.querySelectorAll('[data-team]').forEach((b) => b.addEventListener('click', async () => {
    const t = game.teams.find((x) => x.id === b.dataset.team);
    if (!(await ask({ title: `Play as ${t.name}?`, body: 'This phone becomes your team\u2019s only phone for the whole game.', yes: 'Join team' }))) return;
    b.disabled = true;
    try { await be.call('claimTeam', { teamId: t.id }, { maxTries: 8 }); }
    catch (e) { toast(e.code === 'already-exists' ? 'Another phone just took that team.' : friendly(e), 'error'); b.disabled = false; }
  }));
}

// ---------------------------------------------------------------- play a question
async function showPlay() {
  const mine = game.teams.find((t) => t.id === teamId);
  if (!playEl) {
    playEl = document.createElement('div');
    playEl.className = 'play';
    playEl.innerHTML = `
      <div class="play__head"><span class="q" data-qline></span><span data-tag></span></div>
      <div class="play__views">
        <section class="view" aria-label="Street scene"><div class="view__fill" data-pano></div>
          <button class="btn btn--ghost btn--small view__swap" data-big="scene-big" aria-label="Make the scene bigger">\u2922</button></section>
        <section class="view" aria-label="World map"><div class="view__fill" data-map></div>
          <button class="btn btn--ghost btn--small view__swap" data-big="map-big" aria-label="Make the map bigger">\u2922</button>
          <div class="view__hint" data-hint>Tap the map to drop your pin</div></section>
      </div>
      <div class="play__foot"><button class="btn btn--big" data-submit disabled>Submit answer</button></div>`;
    document.body.appendChild(playEl);
    const views = playEl.querySelector('.play__views');
    playEl.querySelectorAll('[data-big]').forEach((b) => b.addEventListener('click', () => {
      const c = b.dataset.big, on = views.classList.contains(c);
      views.classList.remove('map-big', 'scene-big');
      if (!on) views.classList.add(c);
    }));
    playEl.querySelector('[data-submit]').addEventListener('click', confirmSubmit);
    try {
      [pano, map] = await Promise.all([
        sceneView(playEl.querySelector('[data-pano]')),
        guessMap(playEl.querySelector('[data-map]'), { onChange: onPin }),
      ]);
    } catch (e) { playEl.querySelector('[data-pano]').innerHTML = `<div class="scene-error"><p>${esc(friendly(e))}</p></div>`; return; }
  }
  playEl.hidden = false;
  playEl.querySelector('[data-qline]').textContent = `Question ${game.qIndex + 1} of ${game.qCount}`;
  playEl.querySelector('[data-tag]').innerHTML = teamTag(mine);
  if (!pano || !map) return;
  if (playQ !== `${game.gen}:${game.qIndex}`) {
    playQ = `${game.gen}:${game.qIndex}`;
    map.reset();
    const draft = load(DRAFT);
    if (sameQ(draft)) map.setPin({ lat: draft.lat, lng: draft.lng });
    onPin(map.getPin(), true);
    try { await pano.show(scene); }
    catch (e) { playEl.querySelector('[data-pano]').insertAdjacentHTML('beforeend', `<div class="scene-error"><p>${esc(friendly(e))} Ask the host.</p></div>`); }
  }
}

function onPin(p, quiet) {
  if (!playEl) return;
  playEl.querySelector('[data-submit]').disabled = !p;
  playEl.querySelector('[data-hint]').textContent = p ? 'Drag the pin to move it' : 'Tap the map to drop your pin';
  if (p && !quiet) save(DRAFT, { gen: game.gen, q: game.qIndex, teamId, lat: p.lat, lng: p.lng });
}

async function confirmSubmit() {
  const p = map && map.getPin();
  if (!p) return;
  const q = game.qIndex;
  if (!(await ask({ title: 'Lock in your answer?', body: 'You can\u2019t change it after this.', yes: 'Lock it in', no: 'Keep looking' }))) return;
  if (!game || game.phase !== 'question' || game.qIndex !== q) { toast('Too late: that question has closed.', 'error'); return; }
  save(PENDING, { gen: game.gen, q, teamId, lat: p.lat, lng: p.lng });
  render();
}

// Sends the saved answer until the server has it. Safe to repeat: the server keeps one
// answer per team per question.
async function send() {
  if (sending) return;
  const p = load(PENDING);
  if (!sameQ(p)) return;
  sending = true;
  try {
    await be.call('submitGuess', { q: p.q, lat: p.lat, lng: p.lng });
    sentFor = `${p.gen}:${p.q}:${p.teamId}`;
    save(PENDING, null);
  } catch (e) {
    save(PENDING, null);
    toast(e.code === 'failed-precondition' ? 'Too late: that question closed before your answer arrived.' : friendly(e), 'error');
  } finally {
    sending = false;
    lastKey = '';
    render();
  }
}
