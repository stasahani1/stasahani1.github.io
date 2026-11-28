// Data layer. Uses Firestore when config.js has a FIREBASE_CONFIG,
// otherwise falls back to a local, this-browser-only demo mode.
//
// Firestore layout: /{SEASON}/{uid}
//   { name, platform, guesses: {songs[5], artists[5], album, minutes},
//     actual: null | {songs[5], artists[5], album, minutes},
//     createdAt, updatedAt }
// Each player signs in anonymously; the security rules only let a uid write
// its own doc, and freeze `guesses` once `actual` has been filled in.

import { FIREBASE_CONFIG, SEASON } from './config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2';

export async function createStore() {
  return FIREBASE_CONFIG ? firestoreStore() : localStore();
}

async function firestoreStore() {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(`${FB}/firebase-app.js`),
    import(`${FB}/firebase-auth.js`),
    import(`${FB}/firebase-firestore.js`),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  const a = auth.getAuth(app);
  const db = fs.getFirestore(app);
  const user = a.currentUser || (await new Promise((res, rej) => {
    const off = auth.onAuthStateChanged(a, (u) => {
      if (u) { off(); res(u); }
    });
    auth.signInAnonymously(a).catch(rej);
  }));
  const uid = user.uid;
  const ref = fs.doc(db, SEASON, uid);

  return {
    mode: 'live',
    uid,
    subscribe(cb, onError) {
      return fs.onSnapshot(fs.collection(db, SEASON),
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...toPlain(d.data()) }))),
        onError);
    },
    async saveGuesses({ name, platform, guesses }) {
      const snap = await fs.getDoc(ref);
      if (snap.exists()) {
        await fs.updateDoc(ref, { name, platform, guesses, updatedAt: fs.serverTimestamp() });
      } else {
        await fs.setDoc(ref, { name, platform, guesses, actual: null,
          createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
      }
    },
    async saveActual(actual) {
      await fs.updateDoc(ref, { actual, updatedAt: fs.serverTimestamp() });
    },
  };
}

function toPlain(d) {
  const ts = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t || 0);
  return { ...d, createdAt: ts(d.createdAt), updatedAt: ts(d.updatedAt) };
}

function localStore() {
  const KEY = `gyw:${SEASON}:demo`;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  let uid;
  try { uid = localStorage.getItem('gyw:uid'); } catch {}
  if (!uid) { uid = 'me'; try { localStorage.setItem('gyw:uid', uid); } catch {} }
  const listeners = new Set();
  const emit = () => {
    const all = read();
    const list = Object.entries(all).map(([id, v]) => ({ id, ...v }));
    listeners.forEach((cb) => cb(list));
  };
  return {
    mode: 'demo',
    uid,
    subscribe(cb) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async saveGuesses({ name, platform, guesses }) {
      const all = read();
      const prev = all[uid];
      if (prev?.actual) throw new Error('Guesses are locked once your real Wrapped is in.');
      all[uid] = { ...(prev || { actual: null, createdAt: Date.now() }), name, platform, guesses, updatedAt: Date.now() };
      write(all); emit();
    },
    async saveActual(actual) {
      const all = read();
      all[uid] = { ...all[uid], actual, updatedAt: Date.now() };
      write(all); emit();
    },
  };
}
