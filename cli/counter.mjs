#!/usr/bin/env node
// counteralgorithm for code — your GitHub, read backwards.
//   npx github:parang1928-code/counter-algorithm <github-username>
// Reads the languages you actually write, places them on a map of languages,
// and recommends well-loved repos from the far side of that map. Zero dependencies.
// Set GITHUB_TOKEN to lift GitHub's anonymous rate limit (60 requests an hour).
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { weights, draw, nearest, opposite } from '../engine.mjs';

// The map of languages. x: close to the metal (-1) … close to the user (+1)
//                      y: data, science & proof (-1) … products & tools (+1)
export const LANGS = [
  ['Assembly', -1, 0.1], ['C', -0.9, 0.3], ['C++', -0.75, 0.25], ['Rust', -0.7, 0.45], ['Zig', -0.85, 0.5], ['Go', -0.4, 0.6], ['Nim', -0.55, 0.2],
  ['Fortran', -0.8, -0.85], ['Julia', -0.3, -0.85], ['R', 0.1, -0.95], ['MATLAB', -0.2, -0.75], ['Python', 0.15, -0.4], ['Jupyter Notebook', 0.2, -0.9],
  ['Haskell', -0.2, -0.6], ['OCaml', -0.35, -0.5], ['Lean', -0.4, -1], ['Coq', -0.45, -0.95], ['Agda', -0.3, -1], ['Prolog', -0.1, -0.7], ['Scheme', 0, -0.55], ['Racket', 0.05, -0.5], ['Common Lisp', -0.05, -0.4],
  ['Erlang', -0.35, 0.05], ['Elixir', -0.05, 0.3], ['Clojure', 0.05, -0.2], ['Scala', -0.15, -0.15], ['F#', 0, -0.3],
  ['Java', -0.1, 0.4], ['Kotlin', 0.25, 0.65], ['C#', 0.05, 0.55], ['Swift', 0.45, 0.8], ['Objective-C', 0.2, 0.75], ['Dart', 0.6, 0.85],
  ['JavaScript', 0.75, 0.7], ['TypeScript', 0.7, 0.75], ['HTML', 0.95, 0.9], ['CSS', 1, 0.95], ['Vue', 0.85, 0.9], ['Svelte', 0.85, 0.85], ['PHP', 0.6, 0.55], ['Ruby', 0.5, 0.45],
  ['Shell', -0.5, 0.75], ['PowerShell', -0.3, 0.7], ['Lua', 0, 0.7], ['GDScript', 0.65, 0.2], ['GLSL', -0.6, -0.1], ['HLSL', -0.6, -0.05], ['Verilog', -1, -0.3], ['VHDL', -1, -0.35],
  ['Solidity', 0.3, 0.1], ['Perl', -0.2, 0.55], ['Smalltalk', 0.3, -0.25], ['Elm', 0.6, -0.1], ['PureScript', 0.5, -0.35], ['Crystal', 0.1, 0.4], ['V', -0.6, 0.55],
].map(([en, x, y]) => ({ id: en.toLowerCase(), en, x, y }));

let TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
async function gh(path) {
  let r = await fetch(`https://api.github.com${path}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'counter-algorithm-cli', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) } });
  if (r.status === 401 && TOKEN) { TOKEN = null; return gh(path); }   // a stale token should not block a public read
  if (r.status === 404) throw new Error('No such GitHub user.');
  if (r.status === 403 || r.status === 429) throw new Error('GitHub rate limit reached. Set GITHUB_TOKEN, or try again within the hour.');
  if (!r.ok) throw new Error(`GitHub answered ${r.status}.`);
  return r.json();
}

// languages you write, weighted by the size of your own (non-fork) repos
export function profile(repos) {
  const bytes = {};
  for (const r of repos) if (!r.fork && !r.archived && r.language) bytes[r.language] = (bytes[r.language] || 0) + Math.max(1, Math.log2(2 + (r.size || 0)));
  const total = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(bytes).map(([k, v]) => ({ lang: k, share: v / total })).sort((a, b) => b.share - a.share);
}

export function farLanguages(mine, n = 3, rnd = Math.random) {
  const likes = mine.filter((m) => m.share >= 0.08).map((m) => m.lang.toLowerCase()).filter((id) => LANGS.some((l) => l.id === id));
  if (!likes.length) return [];
  const picked = [];
  const all = weights(LANGS, likes, {}, { floor: 0.6, power: 3 });
  let list = all;
  // three different directions, not three neighbours of the same far corner
  while (picked.length < n && list.length) { const d = draw(list, rnd); picked.push(d); list = list.filter((x) => Math.hypot(x.d.x - d.x, x.d.y - d.y) > 0.4); }
  // if the far side is small, allow neighbours rather than come back short
  for (const x of [...all].sort((a, b) => b.w - a.w)) if (picked.length < n && !picked.includes(x.d)) picked.push(x.d);
  const loved = LANGS.filter((l) => likes.includes(l.id));
  const max = Math.max(...LANGS.map((l) => nearest(l, loved)));
  return picked.map((d) => ({ lang: d, away: nearest(d, loved) / max, from: opposite(d, loved) }));
}

async function main() {
  const user = process.argv[2];
  if (!user || user.startsWith('-')) {
    console.log(`counteralgorithm for code — your GitHub, read backwards

  usage   counter-algorithm <github-username>

  Reads the languages in your public repos, finds the languages farthest from
  them on a map (metal ↔ user, science ↔ product), and shows well-loved,
  recently active repos from over there. Set GITHUB_TOKEN to avoid rate limits.`);
    process.exit(user ? 0 : 1);
  }
  const tty = process.stdout.isTTY && !process.env.NO_COLOR;
  const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
  const Y = (s) => c('38;2;255;232;0', s), P = (s) => c('38;2;255;72;176', s), dim = (s) => c(2, s), b = (s) => c(1, s), strike = (s) => c('9;38;2;255;72;176', s);
  try {
    const repos = await gh(`/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed`);
    const mine = profile(repos);
    if (!mine.length) throw new Error('No public repos with a language yet.');
    const far = farLanguages(mine);
    if (!far.length) throw new Error(`Your languages (${mine.map((m) => m.lang).join(', ')}) are not on the map yet.`);
    const since = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
    console.log(`\n  ${Y('∀')} ${b('COUNTER∀LGORITHM')} ${dim('for')} ${b('@' + user)}\n`);
    console.log(`  ${dim('You write')}  ${mine.slice(0, 4).map((m) => strike(m.lang)).join('  ')}\n`);
    for (const f of far) {
      const q = `language:"${f.lang.en}" stars:>300 pushed:>${since}`;
      const res = await gh(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=30`);
      const items = res.items.filter((r) => !r.fork && r.description).sort(() => Math.random() - 0.5).slice(0, 2);
      console.log(`  ${strike(mine[0].lang)} ${dim("→")} ${b(f.lang.en)}  ${Y(`${Math.round(f.away * 100)}% away`)}`);
      for (const r of items) console.log(`    ${b(r.full_name)} ${dim(`★ ${r.stargazers_count.toLocaleString('en-US')}`)}\n    ${dim(r.description.slice(0, 96))}\n    ${dim(r.html_url)}\n`);
    }
    console.log(dim('  Run it again: it never gives the same answer twice.\n'));
  } catch (e) { console.error(`counter-algorithm: ${e.message}`); process.exit(1); }
}
// run when started as a command (npx links the bin, so compare real paths), not when imported by the tests
const isMain = (() => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) main();
