// Screenshot -> results. OCR runs in the browser (Tesseract.js); nothing is
// uploaded. parseWrappedText is pure so it can be tested in node.

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

let tesseractPromise;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  tesseractPromise ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = TESSERACT;
    s.onload = () => res(window.Tesseract);
    s.onerror = () => { tesseractPromise = null; rej(new Error('Couldn’t load the screenshot reader.')); };
    document.head.appendChild(s);
  });
  return tesseractPromise;
}

// Wrapped cards are often light text on loud backgrounds. Upscale, grayscale,
// and invert dark images so Tesseract sees dark text on light.
async function preprocess(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(2, 2400 / Math.max(bmp.width, bmp.height)) || 1;
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = y;
    sum += y;
  }
  if (sum / (d.length / 4) < 128) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function readScreenshots(files, onProgress = () => {}) {
  const T = await loadTesseract();
  const texts = [];
  for (let i = 0; i < files.length; i++) {
    const canvas = await preprocess(files[i]);
    const { data } = await T.recognize(canvas, 'eng', {
      logger: (m) => {
        if (m.status === 'recognizing text') onProgress((i + m.progress) / files.length);
      },
    });
    texts.push(data.text);
  }
  return mergeResults(texts.map(parseWrappedText));
}

export function mergeResults(results) {
  const out = { songs: ['', '', '', '', ''], artists: ['', '', '', '', ''], album: '', minutes: null };
  for (const r of results) {
    for (const k of ['songs', 'artists']) r[k].forEach((v, i) => { if (v && !out[k][i]) out[k][i] = v; });
    if (r.album && !out.album) out.album = r.album;
    if (r.minutes !== null && out.minutes === null) out.minutes = r.minutes;
  }
  return out;
}

// ---------- parsing ----------

const HEAD = {
  artists: /top\s*artists?/i,
  songs: /top\s*(songs?|tracks?)/i,
  album: /top\s*albums?/i,
  minutes: /minutes?\s*(listened)?/i,
  stop: /top\s*(genres?|podcasts?|audiobooks?)|listening\s*age|share|spotify\.com|wrapped\s*20\d\d/i,
};

function tidy(s) {
  return s
    .replace(/[|_~«»“”"*•·►▶©®]/g, ' ')
    .replace(/^[^A-Za-z0-9$¥(¡¿!']+|[^A-Za-z0-9)!?'.$]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Split "1 Sabrina Carpenter 1 Espresso" -> [{n:1,t:'Sabrina Carpenter'},{n:1,t:'Espresso'}]
function numbered(line) {
  const re = /(?:^|\s)#?([1-5])(?:[.):]|\s)\s*(?=\S)/g;
  const marks = [];
  let m;
  while ((m = re.exec(line))) marks.push({ n: Number(m[1]), at: m.index, end: re.lastIndex });
  // Only keep marks that start the line or are followed by a letter-ish title
  const items = marks.map((mk, i) => ({ n: mk.n, t: tidy(line.slice(mk.end, marks[i + 1]?.at ?? line.length)) }))
    .filter((x) => x.t && /[A-Za-z]/.test(x.t));
  if (!items.length || marks[0].at > 2) return [];
  return items;
}

function minutesIn(line) {
  const m = line.replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0').match(/\d{1,3}(?:[,.\s]\d{3})+|\d{3,7}/);
  if (!m) return null;
  const n = Number(m[0].replace(/[,.\s]/g, ''));
  return n >= 100 && n <= 600000 ? n : null;
}

export function parseWrappedText(text) {
  const out = { songs: ['', '', '', '', ''], artists: ['', '', '', '', ''], album: '', minutes: null };
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let section = null;   // 'artists' | 'songs' | 'album' | 'minutes' | 'cols' | null
  let cols = null;      // e.g. ['artists','songs'] when headers sit side by side

  for (const line of lines) {
    const hits = ['artists', 'songs', 'album']
      .map((k) => ({ k, i: line.search(HEAD[k]) }))
      .filter((h) => h.i !== -1)
      .sort((a, b) => a.i - b.i);

    if (hits.length >= 2) { cols = hits.map((h) => h.k); section = 'cols'; continue; }
    if (hits.length === 1 && !numbered(line).length) {
      section = hits[0].k; cols = null;
      if (section === 'album') { const rest = tidy(line.slice(line.search(HEAD.album)).replace(HEAD.album, '')); if (rest) { out.album ||= rest; section = null; } }
      continue;
    }
    if (HEAD.minutes.test(line)) {
      const n = minutesIn(line);
      if (n !== null) { out.minutes ??= n; section = cols ? 'cols' : null; } else section = 'minutes';
      continue;
    }
    if (HEAD.stop.test(line)) { section = null; cols = null; continue; }

    if (section === 'minutes') {
      const n = minutesIn(line);
      if (n !== null) { out.minutes ??= n; section = null; }
      continue;
    }
    if (section === 'album') {
      const t = tidy(line.replace(/^#?1[.)]?\s+/, ''));
      if (t && /[A-Za-z]/.test(t)) { out.album ||= t; section = null; }
      continue;
    }

    const items = numbered(line);
    if (!items.length) continue;
    if (section === 'cols' && cols) {
      if (items.length >= 2) items.slice(0, cols.length).forEach((it, i) => place(out, cols[i], it));
      else { const k = cols.find((c) => c !== 'album' && !out[c][items[0].n - 1]); if (k) place(out, k, items[0]); }
    } else if (section === 'artists' || section === 'songs') {
      place(out, section, items[0]);
    }
  }
  return out;
}

function place(out, key, { n, t }) {
  if (key === 'album') { out.album ||= t; return; }
  if (out[key] && !out[key][n - 1]) out[key][n - 1] = t;
}
