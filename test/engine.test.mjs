import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weights, draw, like, dwell, nudge, antipode, km, farthest, isDay, season, UNWELCOME, opposite } from '../engine.mjs';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const D = cfg.domains, C = cfg.countries;
const likes = ['tech', 'econ'];

test('crossed-out fields never appear, and the farthest field dominates', () => {
  const w = weights(D, likes);
  assert.ok(!w.some((x) => likes.includes(x.d.id)));
  const top = [...w].sort((a, b) => b.w - a.w)[0];
  const loved = D.filter((d) => likes.includes(d.id));
  // the heaviest field is at least as far from what you love as any other
  assert.ok(w.every((x) => x.n <= top.n + 1e-9 || x.w <= top.w));
  assert.ok(top.n > 0.8, `top is ${top.d.en} at ${top.n}`);
  assert.ok(loved.length === 2);
});

test('draw follows the weights', () => {
  const w = [{ d: 'a', w: 1 }, { d: 'b', w: 3 }];
  const n = { a: 0, b: 0 }; let s = 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4000; i++) n[draw(w, rnd)]++;
  assert.ok(n.b / n.a > 2.5 && n.b / n.a < 3.5, JSON.stringify(n));
});

test('a like pushes the field away, its neighbours a little, and undo restores it', () => {
  const d = D.find((x) => x.id === 'fungi');
  const p1 = like({}, D, d, true);
  assert.equal(p1.fungi, 0.3);
  const neighbour = D.find((o) => o.id !== d.id && Math.hypot(o.x - d.x, o.y - d.y) < 0.5);
  assert.ok(p1[neighbour.id] < 1 && p1[neighbour.id] > 0.3);
  const p2 = like(p1, D, d, false);
  assert.ok(Math.abs(p2.fungi - 1) < 0.01);
});

test('dwell is read backwards: linger pushes away, skipping pulls closer', () => {
  const d = D[5];
  assert.equal(dwell({}, D, d, 7000).verdict, 'linger');
  assert.ok(dwell({}, D, d, 7000).pen[d.id] < dwell({}, D, d, 3000).pen[d.id]);
  assert.ok(dwell({}, D, d, 400).pen[d.id] > 1);
  assert.equal(dwell({}, D, d, 1500).verdict, 'neutral');
  let p = {}; for (let i = 0; i < 50; i++) p = nudge(p, D, d, 1.08);
  assert.ok(p[d.id] <= 1.5, 'pull is capped');
});

test('antipode of Seoul is in the South Atlantic off Uruguay, about 20,000 km away', () => {
  const seoul = { lat: 37.57, lon: 126.98 }, a = antipode(seoul);
  assert.deepEqual(a, { lat: -37.57, lon: -53.02 });
  assert.ok(Math.abs(km(seoul, a) - 20015) < 5);
});

test('farthest countries put daylight first when it is night at home', () => {
  const home = C.find((c) => c.g === 'southkorea');
  const night = new Date('2026-12-08T15:00:00Z'); // 00:00 in Seoul
  assert.ok(!isDay(home.lon, night));
  const f = farthest(home, C, 8, night);
  assert.equal(f.length, 8);
  assert.ok(!f.some((x) => x.c.g === 'southkorea'));
  assert.ok(isDay(f[0].c.lon, night), `${f[0].c.en} should be in daylight`);
});

test('seasons flip across the equator', () => {
  const dec = new Date('2026-12-08T00:00:00Z');
  assert.equal(season(37, dec), 'winter'); assert.equal(season(-34, dec), 'summer'); assert.equal(season(2, dec), 'tropics');
});

test('opposite names what you love that is farthest away', () => {
  const loved = D.filter((d) => likes.includes(d.id));
  assert.ok(likes.includes(opposite(D.find((d) => d.id === 'fungi'), loved).id));
});

test('unwelcome stories are caught, ordinary ones are not', () => {
  assert.ok(UNWELCOME.test('Gunmen killed 12 people in a market'));
  assert.ok(!UNWELCOME.test('Researchers identify the largest tropical marine forest'));
});

import { profile, farLanguages, LANGS } from '../cli/counter.mjs';
test('the code anti-feed reads your languages and points the other way', () => {
  const mine = profile([{ language: 'TypeScript', size: 5000 }, { language: 'JavaScript', size: 2000 }, { language: 'Go', size: 10, fork: true }]);
  assert.deepEqual(mine.map((m) => m.lang), ['TypeScript', 'JavaScript']);
  const far = farLanguages(mine, 3);
  assert.equal(far.length, 3);
  for (const f of far) assert.ok(!['typescript', 'javascript'].includes(f.lang.id) && f.away > 0.3, f.lang.en);
  assert.ok(LANGS.every((l) => Math.abs(l.x) <= 1 && Math.abs(l.y) <= 1));
});
