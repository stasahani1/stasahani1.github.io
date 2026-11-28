// Data layer. Uses Firestore when config.js has a FIREBASE_CONFIG,
// otherwise (or with ?demo in the URL) a local, this-browser-only sandbox.
//
// Firestore layout: /{SEASON}/{autoId}
//   { name, platform, guesses: {songs[5], artists[5], album, minutes},
//     actual: null | {songs[5], artists[5], album, minutes},
//     createdAt, updatedAt }
//
// Honor system, no sign-in: you pick your name and play from any device.
// The Firestore rules still validate the shape, freeze `guesses` once
// `actual` is filled in, and forbid deletes.

import { FIREBASE_CONFIG, SEASON } from './config.js?v=202611281216';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2';

export async function createStore() {
  const demo = new URLSearchParams(location.search).has('demo');
  return FIREBASE_CONFIG && !demo ? firestoreStore() : localStore();
}

async function firestoreStore() {
  const [{ initializeApp }, fs] = await Promise.all([
    import(`${FB}/firebase-app.js`),
    import(`${FB}/firebase-firestore.js`),
  ]);
  const db = fs.getFirestore(initializeApp(FIREBASE_CONFIG));
  const col = fs.collection(db, SEASON);

  return {
    mode: 'live',
    subscribe(cb, onError) {
      return fs.onSnapshot(col,
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...toPlain(d.data()) }))),
        onError);
    },
    // Returns the entry id (new or existing).
    async saveGuesses(id, { name, platform, guesses }) {
      if (id) {
        await fs.updateDoc(fs.doc(db, SEASON, id), { name, platform, guesses, updatedAt: fs.serverTimestamp() });
        return id;
      }
      const ref = await fs.addDoc(col, { name, platform, guesses, actual: null,
        createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
      return ref.id;
    },
    async saveActual(id, actual) {
      await fs.updateDoc(fs.doc(db, SEASON, id), { actual, updatedAt: fs.serverTimestamp() });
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
  if (!Object.keys(read()).length) write(pretendPlayers());
  const listeners = new Set();
  const emit = () => {
    const list = Object.entries(read()).map(([id, v]) => ({ id, ...v }));
    listeners.forEach((cb) => cb(list));
  };
  return {
    mode: 'demo',
    subscribe(cb) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async saveGuesses(id, { name, platform, guesses }) {
      const all = read();
      if (id && all[id]?.actual) throw new Error('Guesses are locked once the real Wrapped is in.');
      id ||= Math.random().toString(36).slice(2, 12);
      all[id] = { ...(all[id] || { actual: null, createdAt: Date.now() }), name, platform, guesses, updatedAt: Date.now() };
      write(all); emit();
      return id;
    },
    async saveActual(id, actual) {
      const all = read();
      all[id] = { ...all[id], actual, updatedAt: Date.now() };
      write(all); emit();
    },
  };
}

// A made-up group chat so the sandbox (?demo) shows what a full board looks like.
function pretendPlayers() {
  const S = ['Espresso', 'APT.', 'Birds of a Feather', 'luther', 'Good Luck, Babe!'];
  const A = ['Sabrina Carpenter', 'Kendrick Lamar', 'SZA', 'Chappell Roan', 'Billie Eilish'];
  const real = (songs, artists, album, minutes) => ({ songs, artists, album, minutes });
  const p = (name, platform, guesses, actual, t) => ({ name, platform, guesses, actual, createdAt: t, updatedAt: t });
  const t = Date.now();
  return {
    d1: p('Maya', 'spotify', real(S, A, 'GNX', 61000), real(S, A, 'GNX', 62400), t - 9e6),
    d2: p('Theo', 'spotify', real(['APT.', 'Espresso', 'luther', 'Birds of a Feather', 'Juno'], ['Kendrick Lamar', 'Sabrina Carpenter', 'SZA', 'Chappell Roan', 'Billie Eilish'], 'Short n\' Sweet', 40000),
      real(S, A, 'Short n\' Sweet', 41800), t - 8e6),
    d3: p('Priya', 'apple', real(['Pink Pony Club', 'HOT TO GO!', 'Femininomenon', 'Casual', 'Red Wine Supernova'], ['Chappell Roan', 'Charli xcx', 'Lorde', 'Troye Sivan', 'Robyn'], 'Brat', 35000),
      real(['Pink Pony Club', 'Femininomenon', 'HOT TO GO!', 'Good Luck, Babe!', 'Casual'], ['Chappell Roan', 'Charli xcx', 'Lorde', 'Troye Sivan', 'Robyn'], 'brat', 36500), t - 7e6),
    d4: p('Marcus', 'spotify', real(['Not Like Us', 'HUMBLE.', 'DNA.', 'Money Trees', 'Alright'], ['Kendrick Lamar', 'Drake', 'J. Cole', 'Travis Scott', 'Future'], 'GNX', 80000),
      real(['Not Like Us', 'squabble up', 'tv off', 'Money Trees', 'luther'], ['Kendrick Lamar', 'SZA', 'Doechii', 'Tyler, The Creator', 'J. Cole'], 'GNX', 91000), t - 6e6),
    d5: p('Lena', 'spotify', real(['Espresso', 'Taste', 'Please Please Please', 'Bed Chem', 'Juno'], ['Sabrina Carpenter', 'Taylor Swift', 'Olivia Rodrigo', 'Gracie Abrams', 'Phoebe Bridgers'], 'Short n\' Sweet', 22000),
      real(['Taste', 'Espresso', 'That\'s So True', 'Please Please Please', 'Bed Chem'], ['Taylor Swift', 'Sabrina Carpenter', 'Gracie Abrams', 'Noah Kahan', 'Olivia Rodrigo'], 'The Tortured Poets Department', 30500), t - 5e6),
    d6: p('Dev', 'apple', real(['Pink + White', 'Nights', 'Ivy', 'Self Control', 'Solo'], ['Frank Ocean', 'Daniel Caesar', 'SZA', 'Steve Lacy', 'Kali Uchis'], 'Blonde', 50000),
      real(['Saturn', 'Nights', 'Get You', 'Ivy', 'Snooze'], ['SZA', 'Frank Ocean', 'Daniel Caesar', 'Kali Uchis', 'Brent Faiyaz'], 'SOS', 57000), t - 4e6),
    d7: p('Jordan', 'spotify', real(['Die With A Smile', 'BIRDS OF A FEATHER', 'APT.', 'Too Sweet', 'A Bar Song'], ['Billie Eilish', 'Lady Gaga', 'Hozier', 'Zach Bryan', 'Noah Kahan'], 'HIT ME HARD AND SOFT', 45000), null, t - 3e6),
    d8: p('Sofia', 'spotify', real(['Timeless', 'Not Like Us', 'Saturn', 'Si Antes Te Hubiera Conocido', 'DtMF'], ['Bad Bunny', 'The Weeknd', 'Karol G', 'SZA', 'Kendrick Lamar'], 'DeBÍ TiRAR MáS FOToS', 70000), null, t - 2e6),
  };
}
