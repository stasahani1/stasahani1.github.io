// Data layer. Firestore when config.js has a FIREBASE_CONFIG, otherwise (or
// with ?demo in the URL) a this-browser-only sandbox with pretend players.
// ?demo=done opens the sandbox with both rounds already judged.
//
// Firestore layout, all in one collection (COLLECTION):
//   /event   { title, judge, teams: [{id, name, members}], teamIds: [id],
//              locked, results: {guac: [id]|null, entree: [id]|null},
//              createdAt, updatedAt }
//   /{auto}  a bet: { name, team ('' or a team id), guac: [id], entree: [id],
//              createdAt, updatedAt }
//
// Honor system, no sign-in: you tap your name to edit your bet. The rules
// validate shapes, only take bets while the market is open, and forbid deletes.

import { FIREBASE_CONFIG, COLLECTION } from './config.js?v=202612051200';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2';
const EVENT = 'event';

export async function createStore() {
  const demo = new URLSearchParams(location.search).get('demo');
  return FIREBASE_CONFIG && demo === null ? firestoreStore() : localStore(demo === 'done' ? 'done' : 'open');
}

async function firestoreStore() {
  const [{ initializeApp }, fs] = await Promise.all([
    import(`${FB}/firebase-app.js`),
    import(`${FB}/firebase-firestore.js`),
  ]);
  const db = fs.getFirestore(initializeApp(FIREBASE_CONFIG));
  const col = fs.collection(db, COLLECTION);
  const now = () => fs.serverTimestamp();

  return {
    mode: 'live',
    subscribe(cb, onError) {
      return fs.onSnapshot(col, (snap) => {
        let event = null;
        const bets = [];
        snap.docs.forEach((d) => {
          const v = { id: d.id, ...toPlain(d.data()) };
          if (d.id === EVENT) event = v; else bets.push(v);
        });
        cb({ event, bets });
      }, onError);
    },
    async createEvent(data) {
      await fs.setDoc(fs.doc(db, COLLECTION, EVENT), { ...blankEvent(), ...data, createdAt: now(), updatedAt: now() });
    },
    async updateEvent(patch) {
      await fs.updateDoc(fs.doc(db, COLLECTION, EVENT), { ...patch, updatedAt: now() });
    },
    // Returns the bet id (new or existing).
    async saveBet(id, { name, team, guac, entree }) {
      if (id) {
        await fs.updateDoc(fs.doc(db, COLLECTION, id), { name, team, guac, entree, updatedAt: now() });
        return id;
      }
      const ref = await fs.addDoc(col, { name, team, guac, entree, createdAt: now(), updatedAt: now() });
      return ref.id;
    },
  };
}

function blankEvent() {
  return { title: '', judge: '', teams: [], teamIds: [], locked: false, results: { guac: null, entree: null } };
}

function toPlain(d) {
  const ts = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t || 0);
  return { ...d, createdAt: ts(d.createdAt), updatedAt: ts(d.updatedAt) };
}

// ---------- sandbox ----------
function localStore(variant) {
  const KEY = `reparations:demo:${variant}`;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  if (!read()) write(pretend(variant));
  const listeners = new Set();
  const emit = () => {
    const all = read();
    const event = all.event ? { id: EVENT, ...all.event } : null;
    const bets = Object.entries(all.bets).map(([id, v]) => ({ id, ...v }));
    listeners.forEach((cb) => cb({ event, bets }));
  };
  const mutate = (fn) => { const all = read(); fn(all); write(all); setTimeout(emit, 0); };
  return {
    mode: 'demo',
    subscribe(cb) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async createEvent(data) { mutate((all) => { all.event = { ...blankEvent(), ...data, createdAt: Date.now(), updatedAt: Date.now() }; }); },
    async updateEvent(patch) { mutate((all) => { all.event = { ...all.event, ...patch, updatedAt: Date.now() }; }); },
    async saveBet(id, bet) {
      if (read().event?.locked) throw new Error('The market is closed.');
      id ||= Math.random().toString(36).slice(2, 12);
      mutate((all) => { all.bets[id] = { ...(all.bets[id] || { createdAt: Date.now() }), ...bet, updatedAt: Date.now() }; });
      return id;
    },
  };
}

// A made-up party so the sandbox shows what a full market looks like.
function pretend(variant) {
  const teams = [
    { id: 't1', name: 'Salsa Sisters', members: 'Maya & Priya' },
    { id: 't2', name: 'Team Cilantro', members: 'Theo & Jordan' },
    { id: 't3', name: 'Lime Crime', members: 'Lena & Sofia' },
    { id: 't4', name: 'Marcus', members: 'solo' },
    { id: 't5', name: 'Dev’s Kitchen', members: 'Dev & Sam' },
  ];
  const t = Date.now() - 4 * 3600e3;
  const b = (name, team, guac, entree, i) => ({ name, team, guac, entree, createdAt: t + i * 9e5, updatedAt: t + i * 9e5 });
  const bets = {
    d1: b('Maya', 't1', ['t1', 't3', 't2', 't5', 't4'], ['t1', 't2', 't3', 't5', 't4'], 0),
    d2: b('Theo', 't2', ['t2', 't1', 't3', 't4', 't5'], ['t2', 't1', 't5', 't3', 't4'], 1),
    d3: b('Priya', 't1', ['t1', 't2', 't3', 't5', 't4'], ['t1', 't3', 't2', 't4', 't5'], 2),
    d4: b('Marcus', 't4', ['t4', 't1', 't2', 't3', 't5'], ['t4', 't1', 't2', 't3', 't5'], 3),
    d5: b('Lena', 't3', ['t3', 't1', 't2', 't5', 't4'], ['t1', 't3', 't2', 't5', 't4'], 4),
    d6: b('Jordan', 't2', ['t1', 't2', 't3', 't4', 't5'], ['t2', 't1', 't3', 't5', 't4'], 5),
    d7: b('Sofia', 't3', ['t1', 't3', 't2', 't4', 't5'], ['t3', 't1', 't2', 't4', 't5'], 6),
    d8: b('Rosa', '', ['t1', 't2', 't5', 't3', 't4'], ['t1', 't2', 't3', 't5', 't4'], 7),
    d9: b('Sam', 't5', ['t5', 't1', 't2', 't3', 't4'], ['t1', 't5', 't2', 't3', 't4'], 8),
  };
  const done = variant === 'done';
  return {
    event: {
      title: 'Reparations Cook-Off', judge: 'Nate', teams, teamIds: teams.map((x) => x.id),
      locked: done,
      results: done ? { guac: ['t3', 't1', 't5', 't2', 't4'], entree: ['t5', 't3', 't1', 't4', 't2'] } : { guac: null, entree: null },
      createdAt: t, updatedAt: t,
    },
    bets,
  };
}
