// Guess Your Wrapped — scoring rules (per Nate Jones, resident Spotify guru)
//
// BASIC (per item, songs and artists scored separately)
//   +1  item is in your actual top 5, but in a different slot
//   +2  item is in your actual top 5, in the exact slot
// BONUS
//   +2  top album
//   +3  minutes listened within ±2,000
//   +5  all five songs (or artists) appear in your top 5, order off
//   +8  all five songs (or artists) appear in your top 5, perfect order
//       (+5 and +8 don't stack; you get one or the other, per list)
//
// Pure functions only, so this file can be unit-tested in node.

export const POINTS = {
  wrongSlot: 1,
  rightSlot: 2,
  album: 2,
  minutes: 3,
  minutesTolerance: 2000,
  allFive: 5,
  perfectFive: 8,
};

export const MAX_SCORE =
  2 * (5 * POINTS.rightSlot + POINTS.perfectFive) + POINTS.album + POINTS.minutes; // 41

// ---------- fuzzy matching ----------

export function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ')                          // (feat. X), [Remastered]
    .replace(/\s+(feat|ft|featuring|with)\.?\s+.*$/g, ' ')            // trailing feat. X
    .replace(/\s+-\s+(remaster|live|radio|single|acoustic|from|sped|slowed|version).*$/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/^the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// "Espresso - Sabrina Carpenter" / "Espresso by Sabrina" -> also try "espresso"
function variants(s) {
  const raw = String(s ?? '');
  const out = new Set([normalize(raw)]);
  const parts = raw.split(/\s+[-–—]\s+|\s+by\s+/i);
  if (parts.length > 1) out.add(normalize(parts[0]));
  out.delete('');
  return [...out];
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function isMatch(guess, actual) {
  const gs = variants(guess), as = variants(actual);
  for (const g of gs) for (const a of as) {
    if (g === a) return true;
    const longest = Math.max(g.length, a.length);
    if (Math.min(g.length, a.length) >= 4 && 1 - levenshtein(g, a) / longest >= 0.85) return true; // typo tolerance
    if (g.replace(/ /g, '') === a.replace(/ /g, '')) return true;                                   // "tyler the creator" vs "tylerthecreator"
  }
  return false;
}

// ---------- scoring ----------

const clean = (list) => (list || []).slice(0, 5).map((x) => String(x ?? '').trim());

// Returns per-slot results: { guess, status: 'exact'|'moved'|'miss'|'empty', actualIndex, points }
export function scoreList(guessList, actualList) {
  const guesses = clean(guessList);
  const actual = clean(actualList);
  const used = new Set();
  const slots = guesses.map((g) => ({ guess: g, status: g ? 'miss' : 'empty', actualIndex: -1, points: 0 }));

  // Pass 1: exact slots first, so a guess never "steals" another guess's exact match.
  slots.forEach((s, i) => {
    if (s.guess && actual[i] && isMatch(s.guess, actual[i])) {
      Object.assign(s, { status: 'exact', actualIndex: i, points: POINTS.rightSlot });
      used.add(i);
    }
  });
  // Pass 2: right item, wrong slot.
  slots.forEach((s) => {
    if (s.status !== 'miss') return;
    const j = actual.findIndex((a, k) => a && !used.has(k) && isMatch(s.guess, a));
    if (j !== -1) {
      Object.assign(s, { status: 'moved', actualIndex: j, points: POINTS.wrongSlot });
      used.add(j);
    }
  });

  const exact = slots.filter((s) => s.status === 'exact').length;
  const found = exact + slots.filter((s) => s.status === 'moved').length;
  let bonus = 0, bonusLabel = null;
  if (found === 5) {
    bonus = exact === 5 ? POINTS.perfectFive : POINTS.allFive;
    bonusLabel = exact === 5 ? 'Perfect five' : 'All five';
  }
  const base = slots.reduce((t, s) => t + s.points, 0);
  return { slots, exact, found, base, bonus, bonusLabel, total: base + bonus };
}

export function parseMinutes(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && String(v).match(/\d/) ? Math.round(n) : null;
}

export function scoreEntry(guesses, actual) {
  if (!guesses || !actual) return null;
  const songs = scoreList(guesses.songs, actual.songs);
  const artists = scoreList(guesses.artists, actual.artists);

  const albumHit = !!(guesses.album && actual.album && isMatch(guesses.album, actual.album));
  const gm = parseMinutes(guesses.minutes), am = parseMinutes(actual.minutes);
  const minutesDiff = gm !== null && am !== null ? Math.abs(gm - am) : null;
  const minutesHit = minutesDiff !== null && minutesDiff <= POINTS.minutesTolerance;

  const album = albumHit ? POINTS.album : 0;
  const minutes = minutesHit ? POINTS.minutes : 0;
  return {
    songs, artists,
    album: { hit: albumHit, points: album },
    minutes: { hit: minutesHit, diff: minutesDiff, points: minutes },
    total: songs.total + artists.total + album + minutes,
  };
}

// Sort: score desc, then closest minutes guess as the tiebreaker.
export function rank(entries) {
  return entries
    .map((e) => ({ ...e, result: scoreEntry(e.guesses, e.actual) }))
    .sort((a, b) => {
      const ra = a.result, rb = b.result;
      if (!!ra !== !!rb) return ra ? -1 : 1;
      if (!ra) return (a.createdAt || 0) - (b.createdAt || 0);
      if (rb.total !== ra.total) return rb.total - ra.total;
      return (ra.minutes.diff ?? Infinity) - (rb.minutes.diff ?? Infinity);
    });
}
