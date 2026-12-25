// Small shared helpers for the three quiz pages.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Team badge: the team's letter in its colour. Same everywhere, all game.
export function badge(t, cls = '') {
  return `<span class="badge ${cls}" style="--c:${esc(t.color)}" aria-hidden="true">${esc(t.letter)}</span>`;
}
export function teamTag(t, cls = '') {
  return `<span class="team-tag ${cls}">${badge(t)}<span class="team-tag__name">${esc(t.name)}</span></span>`;
}

export function km(d) {
  if (d === null || d === undefined) return 'no answer';
  if (d < 1) return `${Math.round(d * 1000)} m`;
  if (d < 100) return `${d.toFixed(1)} km`;
  return `${Math.round(d).toLocaleString('en-GB')} km`;
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Connection banner, shared by all pages.
export function statusBanner() {
  const el = document.createElement('div');
  el.className = 'conn';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  document.body.appendChild(el);
  let t;
  return (state) => {
    clearTimeout(t);
    if (state === 'reconnecting') {
      // Brief blips are normal; only show after a moment.
      t = setTimeout(() => { el.textContent = 'Reconnecting\u2026'; el.classList.add('is-on'); }, 700);
    } else { el.classList.remove('is-on'); }
  };
}

// In-page message (never alert()).
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-on'));
  setTimeout(() => { el.classList.remove('is-on'); setTimeout(() => el.remove(), 400); }, kind === 'error' ? 5000 : 2600);
}

// In-page confirm sheet (never confirm()). Resolves true/false.
export function ask({ title, body = '', yes = 'Yes', no = 'Cancel', danger = false, extra = '' }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
      <h2 id="sheet-t">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}${extra}
      <div class="sheet__btns"><button class="btn btn--ghost" data-no>${esc(no)}</button><button class="btn ${danger ? 'btn--danger' : ''}" data-yes>${esc(yes)}</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const done = (v) => { wrap.remove(); resolve(v ? (extra ? wrap : true) : false); };
    wrap.querySelector('[data-yes]').addEventListener('click', () => done(true));
    wrap.querySelector('[data-no]').addEventListener('click', () => done(false));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) done(false); });
    wrap.querySelector('[data-yes]').focus();
  });
}

// Keep the screen awake where the browser allows it (TV, host phone, team phones).
export function keepAwake() {
  let lock = null;
  const get = async () => { try { if (!lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch { /* not supported */ } };
  get();
  document.addEventListener('visibilitychange', get);
  addEventListener('pointerdown', get, { once: true });
}

export function friendly(e) {
  // The live SDK appends the HTTP status, e.g. "Wrong password. [403]": drop it.
  return ((e && e.message) || '').replace(/\s*\[\d{3}\]\s*$/, '') || 'Something went wrong. Try again.';
}
