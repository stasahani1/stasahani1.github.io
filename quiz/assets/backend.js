// Connection to Firebase: anonymous sign-in (kept across refreshes), live reads, and the
// `quiz` function for every change. Tracks whether we are connected so pages can show
// a clear "Reconnecting" state on weak wifi.
import { FIREBASE_CONFIG, DATABASE, REGION, USE_EMULATORS } from './config.js';

const FB = 'https://www.gstatic.com/firebasejs/12.19.0';
// Network-type failures worth retrying. Everything else is a real answer from the server.
const RETRYABLE = new Set(['unavailable', 'deadline-exceeded', 'internal', 'unknown', 'cancelled']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect({ onStatus = () => {} } = {}) {
  const [appM, authM, fsM, fnM] = await Promise.all([
    import(`${FB}/firebase-app.js`), import(`${FB}/firebase-auth.js`),
    import(`${FB}/firebase-firestore.js`), import(`${FB}/firebase-functions.js`),
  ]);
  const app = appM.initializeApp(FIREBASE_CONFIG);
  const auth = authM.getAuth(app);
  const db = fsM.getFirestore(app, DATABASE);
  const fns = fnM.getFunctions(app, REGION);
  if (USE_EMULATORS) {
    authM.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    fsM.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    fnM.connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  }

  // ---- connection state: offline if the browser says so, a live listener is serving
  // from cache, or a call is retrying.
  const stale = new Set();
  let retrying = 0;
  const report = () => onStatus(!navigator.onLine || stale.size > 0 || retrying > 0 ? 'reconnecting' : 'online');
  addEventListener('online', report);
  addEventListener('offline', report);

  for (let i = 0; ; i++) {
    try {
      await auth.authStateReady();
      if (!auth.currentUser) await authM.signInAnonymously(auth);
      break;
    } catch (e) {
      onStatus('reconnecting');
      await sleep(Math.min(8000, 1000 * 2 ** i));
    }
  }
  report();
  const fn = fnM.httpsCallable(fns, 'quiz', { timeout: 20000 });

  // Calls the server. With retry, network failures are retried until they get through.
  // Only use retry for operations that are safe to repeat (all of ours are: guesses are
  // stored once per team per question, TV steps carry a sequence number).
  async function call(op, data = {}, { retry = true, maxTries = Infinity } = {}) {
    for (let i = 0; ; i++) {
      try {
        const res = (await fn({ op, ...data })).data;
        if (i > 0) { retrying--; report(); }
        return res;
      } catch (e) {
        const code = String(e.code || '').replace(/^functions\//, '');
        if (!retry || !RETRYABLE.has(code) || i + 1 >= maxTries) {
          if (i > 0) { retrying--; report(); }
          throw Object.assign(new Error(e.message || 'Something went wrong.'), { code });
        }
        if (i === 0) { retrying++; report(); }
        await sleep(Math.min(6000, 600 * 2 ** i));
      }
    }
  }

  // Live read of one document. cb(data | null). Returns an unsubscribe function.
  function watch(path, cb, onError) {
    const key = Symbol(path);
    return trackUnsub(key, fsM.onSnapshot(fsM.doc(db, path), { includeMetadataChanges: true }, (snap) => {
      snap.metadata.fromCache ? stale.add(key) : stale.delete(key);
      report();
      cb(snap.exists() ? snap.data() : null);
    }, (err) => { stale.delete(key); report(); onError ? onError(err) : console.warn(path, err.code); }));
  }
  // Live read of a whole collection. cb([{id, ...data}]).
  function watchAll(path, cb, onError) {
    const key = Symbol(path);
    return trackUnsub(key, fsM.onSnapshot(fsM.collection(db, path), { includeMetadataChanges: true }, (snap) => {
      snap.metadata.fromCache ? stale.add(key) : stale.delete(key);
      report();
      cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, (err) => { stale.delete(key); report(); onError ? onError(err) : console.warn(path, err.code); }));
  }
  function trackUnsub(key, unsub) {
    return () => { stale.delete(key); report(); unsub(); };
  }
  // One-off read (for tests: proves what a page is or isn't allowed to read).
  async function read(path) {
    const snap = await fsM.getDoc(fsM.doc(db, path));
    return snap.exists() ? snap.data() : null;
  }
  async function readAll(path) {
    return (await fsM.getDocs(fsM.collection(db, path))).docs.map((d) => d.data());
  }

  return { uid: auth.currentUser.uid, call, watch, watchAll, read, readAll };
}
