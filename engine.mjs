// COUNTER∀LGORITHM engine — a recommender that runs backwards.
//
// A normal feed learns what holds your attention and gives you more of it.
// This one reads the same signals and inverts them:
//   - what you cross out at the start is where the feed refuses to go
//   - a like is a vote to see LESS of that field (and a little less of its neighbours)
//   - lingering on a post pushes its field away; scrolling straight past pulls it closer
//   - places are ranked by how far they are from you, times by how opposite they are to yours
// Pure functions, no dependencies, no network. The page and the tests import the same file.

export const VERSION = '1.0.0';

// ---------- the map of interests ----------
// Every field sits on a 2D plane: x = people & culture (-1) … nature & matter (+1),
//                                 y = hands & senses (-1) … abstract ideas (+1).
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// how far a field is from the nearest thing you love
export function nearest(d, loved) { return loved.length ? Math.min(...loved.map((x) => dist(x, d))) : 1; }

// the thing you love that this field is farthest from (shown as "crossed-out X → this")
export function opposite(d, loved) { return loved.reduce((m, x) => (dist(x, d) > dist(m, d) ? x : m), loved[0]); }

// The inverse ranking. Weight grows with the cube of distance from everything you love,
// so far fields dominate but near-ish ones still surface now and then (no dead ends).
// pen is the learned "see less" factor per field (1 = neutral, <1 = pushed away, up to 1.5 = pulled in).
export function weights(domains, likes, pen = {}, { floor = 0.35, power = 3 } = {}) {
  const loved = domains.filter((d) => likes.includes(d.id));
  return domains
    .filter((d) => !likes.includes(d.id))
    .map((d) => { const n = nearest(d, loved); return { d, n, w: n > floor ? n ** power * (pen[d.id] ?? 1) : 0 }; })
    .filter((x) => x.w > 0);
}

export function draw(list, rnd = Math.random) {
  const total = list.reduce((a, b) => a + b.w, 0);
  let r = rnd() * total;
  for (const x of list) if ((r -= x.w) <= 0) return x.d;
  return list[0]?.d ?? null;
}

// ---------- learning, reversed ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A signal about field d nudges d strongly and its neighbours on the map a little.
// factor < 1 pushes away, > 1 pulls closer.
export function nudge(pen, domains, d, factor, radius = 0.5) {
  const out = { ...pen };
  for (const o of domains) {
    const k = o.id === d.id ? factor : dist(o, d) < radius ? 1 + (factor - 1) * 0.35 : 1;
    out[o.id] = +clamp((out[o.id] ?? 1) * k, 0.05, 1.5).toFixed(3);
  }
  return out;
}

// Like = see less. Undo restores exactly.
export const LIKE = 0.3;
export function like(pen, domains, d, on = true) { return nudge(pen, domains, d, on ? LIKE : 1 / LIKE); }

// Dwell time, the signal every engagement algorithm feeds on, used the other way round.
// Linger (> 2.5 s) and the field drifts away; flick past (< 0.9 s) and it drifts back.
export function dwell(pen, domains, d, ms) {
  if (ms >= 2500) return { pen: nudge(pen, domains, d, ms >= 6000 ? 0.7 : 0.85), verdict: 'linger' };
  if (ms > 0 && ms < 900) return { pen: nudge(pen, domains, d, 1.08), verdict: 'skip' };
  return { pen, verdict: 'neutral' };
}

// ---------- the world, reversed ----------
const rad = (x) => (x * Math.PI) / 180;
export function km(a, b) {
  return Math.round(12742 * Math.asin(Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2)));
}

// the point on the other side of the planet
export function antipode({ lat, lon }) { const r = (v) => Math.round(v * 1e4) / 1e4; return { lat: r(-lat), lon: r(lon > 0 ? lon - 180 : lon + 180) }; }

// local solar hour from longitude: 0..24 (good enough to tell day from night anywhere)
export function solarHour(lon, now = new Date()) { return ((now.getUTCHours() + now.getUTCMinutes() / 60 + lon / 15) % 24 + 24) % 24; }
export const isDay = (lon, now) => { const h = solarHour(lon, now); return h >= 6.5 && h < 18.5; };

// Countries ranked by distance; if it is night where you are, places in daylight move up, and vice versa.
export function farthest(home, countries, n = 8, now = new Date()) {
  const mine = isDay(home.lon, now);
  return countries
    .filter((c) => c !== home && c.g !== home.g)
    .map((c) => { const k = km(home, c); return { c, k, score: k * (isDay(c.lon, now) !== mine ? 1.25 : 1) }; })
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// the opposite season: hemispheres swap
export function season(lat, now = new Date()) {
  const m = now.getUTCMonth(), north = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][m];
  if (Math.abs(lat) < 15) return 'tropics';
  if (lat >= 0) return north;
  return { winter: 'summer', summer: 'winter', spring: 'autumn', autumn: 'spring' }[north];
}

// ---------- a few things the feed should never be ----------
// No gore, no disasters dressed up as discovery.
export const UNWELCOME = /\b(killed|kills|dead|deaths?|massacre|murder\w*|execut\w+|bomb\w*|terror\w*|shooting|suicide|genocide|war crimes?|beheaded|stabbed|raped?|tortur\w+)\b/i;

// ---------- reading what you wrote about yourself ----------
// You can describe yourself in your own words instead of picking fields. A small multilingual
// embedding model (run in the browser) turns each sentence into a vector; these functions are the
// pure part: split, score, decide. Nothing here needs the network.

// sentences and clauses, in any language: a long run-on line still yields its separate interests
export function sentences(text) {
  return String(text || '').slice(0, 4000)
    .split(/(?<=[.!?。！？])\s+|[\n;]+|,\s+|，|、|\s(?:and|but|also|그리고|근데|하지만|또)\s/i)
    .map((s) => s.trim().replace(/^(?:and|but|also|so|그리고|근데|하지만|또)\s+/i, '')).filter((s) => s.replace(/\s/g, '').length >= 4).slice(0, 60);
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
// how much more a sentence matches each field than it matches fields in general
function zrow(v, fieldVecs) {
  const r = fieldVecs.map((vs) => Math.max(...vs.map((f) => dot(v, f))));
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length) || 1;
  return r.map((x) => (x - m) / sd);
}

// Some fields sit near the middle of the space and match everything a little. Reading a few
// sentences that say nothing measures that pull, so it can be taken off.
export function hubBias(neutralVecs, fieldVecs) {
  const zs = neutralVecs.map((v) => zrow(v, fieldVecs));
  return fieldVecs.map((_, k) => 0.5 * zs.reduce((s, z) => s + z[k], 0) / (zs.length || 1));
}

// score = the best sentence's z-score for that field, minus the field's pull on nothing.
// Tested on self-descriptions in Korean and English: the fields a person names land around 2.5-3.5,
// everything else stays under 2.
export function readScores(sentenceVecs, fieldVecs, bias = []) {
  const Z = sentenceVecs.map((v) => zrow(v, fieldVecs));
  return fieldVecs.map((_, k) => {
    let best = -Infinity, at = -1;
    Z.forEach((z, i) => { if (z[k] > best) { best = z[k]; at = i; } });
    return { score: best - (bias[k] || 0), at };
  });
}

// what to cross out for you (2 to 5 fields), and how hard to push away the ones you only brushed against
export function decide(domains, scores, { strong = 2.0, near = 1.2, min = 2, max = 5 } = {}) {
  const ranked = domains.map((d, k) => ({ id: d.id, ...scores[k] })).sort((a, b) => b.score - a.score);
  let loves = ranked.filter((r) => r.score >= strong).slice(0, max);
  if (loves.length < min) loves = ranked.slice(0, min);
  const ids = new Set(loves.map((r) => r.id));
  const pen = {};
  for (const r of ranked) if (!ids.has(r.id) && r.score >= near) pen[r.id] = +Math.max(0.35, 1 - (r.score - near) * 0.6).toFixed(2);
  return { loves, pen };
}

// the instant reading, before the model has loaded: words from each field's description, found in the text
export function lexicon(text, domains) {
  const t = String(text || '').toLowerCase(), out = [];
  for (const d of domains) {
    const words = [d.en, d.ko, ...(d.about || []).flatMap((a) => a.split(/,\s*|\s+and\s+|\s+or\s+|와\s|과\s/))]
      .map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2 && !/^(the|how|why|and|of|in|a|an)\b/.test(w) || /^[가-힣]{2,}$/.test(w));
    // latin words must stand alone ("ai" is not in "said"); Korean words may carry particles (코딩에, 주식을)
    const found = (w) => /^[\x00-\x7f]+$/.test(w) ? new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(t) : t.includes(w);
    const hits = [...new Set(words.filter((w) => w.length >= 2 && found(w)))];
    if (hits.length) out.push({ id: d.id, hits, score: hits.length });
  }
  return out.sort((a, b) => b.score - a.score);
}
