// TV page (/quiz/tv). No controls, no private information: it can only read tv/state,
// which holds exactly what the host has revealed, plus the public game status.
// It connects by showing a code that the host types on their phone, and stays connected
// after a refresh (same device, same anonymous sign-in).
import { connect } from './backend.js';
import { resultsMap } from './maps.js';
import { $, esc, badge, km, ordinal, statusBanner, keepAwake } from './ui.js';

const root = $('#tv');
const setStatus = statusBanner();
keepAwake();

let be;
for (let i = 0; !be; i++) {
  try { be = await connect({ onStatus: setStatus }); }
  catch { root.innerHTML = '<div class="tv-screen"><p class="kicker">Connecting\u2026</p></div>'; await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * 2 ** i))); }
}
window.__quiz = be;

let paired = false, tv = null, game = null, subs = [], codeTimer = null;
let mapEl = null, map = null, mapKey = '';

be.watch(`roles/${be.uid}`, (r) => {
  const now = !!(r && r.role === 'tv');
  if (now === paired && (now || codeTimer)) return;
  paired = now;
  subs.forEach((u) => u()); subs = [];
  clearInterval(codeTimer); codeTimer = null;
  if (paired) {
    subs = [be.watch('tv/state', (t) => { tv = t; render(); }), be.watch('public/game', (g) => { game = g; render(); })];
  } else {
    tv = null; showCode();
    codeTimer = setInterval(showCode, 20 * 60 * 1000); // codes last 30 minutes
  }
});

async function showCode() {
  root.innerHTML = '<div class="tv-screen"><p class="kicker">Where in the world?</p><p class="sub">Getting a code\u2026</p></div>';
  try {
    const res = await be.call('tvCode');
    if (res.paired) return;
    root.innerHTML = `<div class="tv-screen"><p class="kicker">Connect this screen</p>
      <p class="sub">On the host page, under TV, enter</p><div class="code" data-code>${esc(res.code)}</div>
      <p class="sub muted">For full screen press \u2303\u2318F (Mac) or F11 (Windows)</p></div>`;
  } catch {
    setTimeout(showCode, 5000);
  }
}

let lastKey = '', lastRows = { id: '', n: 0 };
function render() {
  if (!paired) return;
  const t = tv || { screen: 'idle' };
  const answered = t.screen === 'waiting' && game && game.qIndex === t.q && game.phase === 'question' ? `${game.answered}/${game.joined}` : '';
  const key = JSON.stringify([t.seq, t.screen, answered]);
  if (key === lastKey) return;
  lastKey = key;
  if (mapEl) mapEl.remove();
  stopConfetti();

  if (t.screen === 'idle') {
    root.innerHTML = '<div class="tv-screen"><p class="kicker">New Year\u2019s Eve 2026</p><h1>Where in the world?</h1></div>';
  } else if (t.screen === 'waiting') {
    const n = game ? game.answered : 0, of = game ? game.joined : 0;
    root.innerHTML = `<div class="tv-screen"><p class="kicker">Question</p><div class="huge">${t.q + 1}<span style="font-size:.4em;color:var(--cream-3)"> of ${t.qCount}</span></div>
      <p class="sub">${game && game.phase === 'question' && game.qIndex === t.q ? `${n} of ${of} teams have answered` : 'Answers are in'}</p>
      ${game && game.qIndex === t.q ? `<div class="answered" aria-hidden="true">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>`;
  } else if (t.screen === 'reveal') {
    root.innerHTML = `<div class="tv-reveal"><div class="tv-reveal__map" data-slot></div>
      <aside class="tv-reveal__side"><p class="kicker" style="margin:0">Question ${t.q + 1} of ${t.qCount}</p><h2>The answer</h2>
        ${t.pins.map((p) => `<div class="tv-row ${t.winners && t.winners.some((w) => w.teamId === p.teamId) ? 'is-win' : ''}">${badge(p)}<span class="grow">${esc(p.name)}</span><span class="km">${km(p.km)}</span></div>`).join('')}
        ${t.pins.length < t.total ? `<p class="sub muted" style="margin-top:auto">${t.total - t.pins.length} to go\u2026</p>` : ''}</aside></div>
      ${t.winners ? winnerHtml(t) : ''}`;
    placeMap(t);
  } else if (t.screen === 'grand') {
    root.innerHTML = `<div class="tv-stand"><p class="kicker">The final standings</p><h1>Who knows the world best?</h1>
      <div class="tv-stand__list">${t.groups.map((g) => `<div class="tv-row"><span class="place">${ordinal(g.place)}</span>
        <span class="group">${g.teams.map((x) => `<span class="team-tag">${badge(x)}<span>${esc(x.name)}</span></span>`).join('')}</span>
        <span class="km">${g.wins} win${g.wins === 1 ? '' : 's'}</span></div>`).join('')}</div>
      ${t.groups.length < t.total ? `<p class="sub muted" style="margin-top:auto">${t.total - t.groups.length} place${t.total - t.groups.length === 1 ? '' : 's'} to go\u2026</p>` : ''}</div>`;
  } else if (t.screen === 'winner') {
    root.innerHTML = `<div class="tv-winner"><p class="kicker">${t.winners.length > 1 ? 'Our joint champions' : 'Our champions'}</p>
      <div class="names">${t.winners.map((w) => `<div>${badge(w)}<h2>${esc(w.name)}</h2></div>`).join('')}</div>
      <p class="sub">${t.wins} question${t.wins === 1 ? '' : 's'} won</p></div>`;
    startConfetti(t.winners.map((w) => w.color));
  }
  // Only the row that was just revealed slides in; earlier rows stay put.
  const rows = [...root.querySelectorAll('.tv-row')];
  const id = `${t.screen}:${t.q}`;
  const before = lastRows.id === id ? lastRows.n : 0;
  rows.slice(before).forEach((r) => r.classList.add('is-new'));
  lastRows = { id, n: rows.length };
}

function winnerHtml(t) {
  if (!t.winners.length) return '<div class="tv-winner tv-winner--q"><p class="kicker">Question ' + (t.q + 1) + '</p><h2>No answers!</h2></div>';
  return `<div class="tv-winner tv-winner--q"><p class="kicker">Question ${t.q + 1} goes to</p>
    <div class="names">${t.winners.map((w) => `<div>${badge(w)}<h2>${esc(w.name)}</h2></div>`).join('')}</div>
    <p class="sub">${km(t.winners[0].km)} away</p></div>`;
}

// One Google map for the whole night, moved into place for each reveal.
async function placeMap(t) {
  if (!mapEl) { mapEl = document.createElement('div'); mapEl.style.cssText = 'position:absolute;inset:0'; }
  const slot = $('[data-slot]', root);
  if (!slot) return;
  slot.appendChild(mapEl);
  if (!map) map = await resultsMap(mapEl, { big: true }).catch(() => null);
  if (!map) return;
  const key = JSON.stringify([t.q, t.pins.length]);
  if (key !== mapKey) { mapKey = key; map.show({ correct: t.correct, pins: t.pins }); }
}

// ---- confetti in the winners' colours
let raf = null, canvas = null;
function startConfetti(colors) {
  canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const W = (canvas.width = innerWidth * devicePixelRatio), H = (canvas.height = innerHeight * devicePixelRatio);
  const pal = [...colors, '#e8cf96', '#f6eedd', '#e7a3a6'];
  const bits = Array.from({ length: 260 }, () => ({
    x: Math.random() * W, y: -Math.random() * H, w: (6 + Math.random() * 10) * devicePixelRatio, h: (10 + Math.random() * 14) * devicePixelRatio,
    vy: (2 + Math.random() * 4) * devicePixelRatio, vx: (Math.random() - 0.5) * 2 * devicePixelRatio, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.2, c: pal[Math.floor(Math.random() * pal.length)],
  }));
  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.r += b.vr;
      if (b.y > H + 20) { b.y = -20; b.x = Math.random() * W; }
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
}
function stopConfetti() { if (raf) cancelAnimationFrame(raf); raf = null; if (canvas) canvas.remove(); canvas = null; }
