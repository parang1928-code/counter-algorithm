// Builds the feed pool from open sources so the app opens instantly and stays fresh.
// Runs in GitHub Actions on a schedule. Output: <out>/data/pool-ko.json and pool-en.json
// Sources: Wikipedia (CC BY-SA), iNaturalist (CC0 / CC BY / CC BY-SA photos only), NASA (public domain), GDELT (headlines + links only).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseDay, countriesOf } from './events.mjs';

const OUT = process.argv[2] || '_site';
const cfg = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const UA = { 'User-Agent': 'alterithm-build/1.0 (+https://github.com/alterithm)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    // a stuck request must not stall the whole build: give up after 15 s and try again
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); if (r.status === 429) await sleep(3000 * (i + 1)); }
    catch { await sleep(1500); }
  }
  return null;
}
const clip = (s, n) => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; };

async function wiki(lang, term) {
  const u = `https://${lang}.wikipedia.org/w/api.php?format=json&action=query&generator=search&gsrsearch=${encodeURIComponent(term)}&gsrlimit=40&prop=pageimages|extracts|info&inprop=url&piprop=thumbnail&pithumbsize=1080&exintro=1&explaintext=1&exsentences=4`;
  const j = await json(u); await sleep(250);
  return Object.values(j?.query?.pages || {})
    .filter((p) => p.thumbnail && p.thumbnail.width >= 360 && !/\.svg/i.test(p.thumbnail.source) && (p.extract || '').length > 60 && !/목록|List of|동음이의|disambiguation/i.test(p.title))
    .map((p) => ({ id: `w:${lang}:${p.pageid}`, k: 'wiki', title: p.title, text: clip(p.extract, 360), img: p.thumbnail.source, w: p.thumbnail.width, h: p.thumbnail.height, url: p.fullurl, src: 'Wikipedia · CC BY-SA' }));
}
// the alive-only annotation exists for animals; plants and fungi never carry it, so filtering them would empty the feed
const ALIVE = (taxon) => ([47126, 47170].includes(+taxon) ? '' : '&term_id=17&term_value_id=18');
async function nat(lang, taxon, page) {
  const u = `https://api.inaturalist.org/v1/observations?photos=true&quality_grade=research&photo_license=cc0,cc-by,cc-by-sa${ALIVE(taxon)}&taxon_id=${taxon}&per_page=40&page=${page}&locale=${lang}&order_by=votes`;
  const j = await json(u); await sleep(1100);
  return (j?.results || []).filter((o) => o.photos?.[0] && o.taxon).map((o) => {
    const ph = o.photos[0], d = ph.original_dimensions || {};
    return { id: `n:${o.id}`, k: 'nat', title: o.taxon.preferred_common_name || o.taxon.name, sub: o.taxon.name, place: clip((o.place_guess || '').split(',').slice(-2).join(',').trim(), 60), date: o.observed_on || '', img: ph.url.replace('square', 'large'), w: d.width || 1, h: d.height || 1, url: o.uri, src: `iNaturalist · ${ph.attribution}` };
  });
}
async function nasa(term) {
  const out = [];
  for (const type of ['image', 'video']) {
    const j = await json(`https://images-api.nasa.gov/search?q=${encodeURIComponent(term)}&media_type=${type}&page_size=24`); await sleep(300);
    for (const it of (j?.collection?.items || []).slice(0, type === 'video' ? 6 : 14)) {
      const m = it.data?.[0]; if (!m || !it.links) continue;
      const prev = (it.links.find((l) => /~medium\.jpg$/.test(l.href)) || it.links.find((l) => /~large\.jpg$/.test(l.href)) || it.links[0]).href;
      let vid = null;
      if (type === 'video') { const f = await json(it.href); await sleep(200); vid = (f || []).find((x) => /~mobile\.mp4$/.test(x)) || (f || []).find((x) => /~small\.mp4$/.test(x)) || null; if (!vid) continue; }
      out.push({ id: `a:${m.nasa_id}`, k: 'nasa', title: clip(m.title, 90), text: clip((m.description || '').replace(/<[^>]+>/g, ' '), 300), img: prev.replace(/^http:/, 'https:'), vid: vid && vid.replace(/^http:/, 'https:'), w: 16, h: type === 'video' ? 9 : 12, url: `https://images.nasa.gov/details/${encodeURIComponent(m.nasa_id)}`, src: 'NASA · public domain' });
    }
  }
  return out;
}
async function news(c) {
  const j = await json(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`sourcecountry:${c.g} sourcelang:${c.lang}`)}&mode=artlist&format=json&maxrecords=60&sort=hybridrel&timespan=1d`);
  await sleep(5500);  // GDELT asks for one request every 5 seconds
  const seen = new Set(), out = [];
  for (const a of j?.articles || []) {
    const t = a.title.replace(/\s+-\s+[^-]{2,40}$/, '').replace(/\s+([,.?!:;])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    if (t.length < 24 || seen.has(t)) continue; seen.add(t);
    out.push({ title: t, url: a.url, src: a.domain, at: a.seendate });
    if (out.length >= 15) break;
  }
  return out;
}
async function cityPhotos(c) {
  // open-licensed photos of the city itself, shown with their own caption, never as news photos
  const u = `https://en.wikipedia.org/w/api.php?format=json&action=query&generator=search&gsrsearch=${encodeURIComponent(c.city)}&gsrlimit=25&prop=pageimages|info&inprop=url&piprop=thumbnail&pithumbsize=1080`;
  const j = await json(u); await sleep(250);
  return Object.values(j?.query?.pages || {}).filter((p) => p.thumbnail && p.thumbnail.width >= 600 && !/\.svg/i.test(p.thumbnail.source) && !/(flag|coat of arms|logo|map)/i.test(p.thumbnail.source))
    .slice(0, 6).map((p) => ({ img: p.thumbnail.source, w: p.thumbnail.width, h: p.thumbnail.height, caption: p.title, url: p.fullurl }));
}

// real news: the last 14 days of Wikipedia's Current events portal
const KEEP = /business|economy|health|environment|international|politics|elections|science|technology|arts|culture|sports/i;
async function events() {
  const out = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.now() - i * 864e5);
    const page = `Portal:Current_events/${d.getUTCFullYear()}_${d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })}_${d.getUTCDate()}`;
    const j = await json(`https://en.wikipedia.org/w/api.php?format=json&action=parse&prop=wikitext&page=${encodeURIComponent(page)}`); await sleep(300);
    const w = j?.parse?.wikitext?.['*']; if (!w) continue;
    for (const it of parseDay(w, d.toISOString().slice(0, 10))) if (KEEP.test(it.cat)) out.push(it);
  }
  // one picture per story: the lead image of the most specific article it links to (not a country page)
  const countryNames = new Set(cfg.countries.flatMap((c) => [c.en, ...(c.match || [])]));
  // only the article the story is filed under: a photo from some other linked page can show the wrong thing
  const want = [...new Set(out.map((it) => it.topic).filter((t) => t && !countryNames.has(t)))];
  const img = {};
  for (let i = 0; i < want.length; i += 40) {
    const j = await json(`https://en.wikipedia.org/w/api.php?format=json&action=query&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=1080&titles=${encodeURIComponent(want.slice(i, i + 40).join('|'))}`); await sleep(300);
    const norm = Object.fromEntries([...(j?.query?.normalized || []), ...(j?.query?.redirects || [])].map((x) => [x.to, x.from]));
    for (const pg of Object.values(j?.query?.pages || {})) if (pg.thumbnail && !/\.svg/i.test(pg.thumbnail.source) && !/flag|coat_of_arms|logo|map/i.test(pg.thumbnail.source)) { img[pg.title] = pg.thumbnail.source; if (norm[pg.title]) img[norm[pg.title]] = pg.thumbnail.source; }
  }
  return out.map((it, k) => {
    const key = it.topic && img[it.topic] ? it.topic : null;
    return { id: `e:${it.date}:${k}`, text: it.text, topic: it.topic, cat: it.cat, date: it.date, url: it.sources[0].url, src: it.sources.map((x) => x.name.replace(/''/g, '')).join(', '), img: key ? img[key] : null, countries: countriesOf(it, cfg.countries) };
  });
}

const pools = { ko: { items: {}, world: {} }, en: { items: {}, world: {} } };
for (const d of cfg.domains) {
  for (const lang of ['en', 'ko']) {   // English first: space photos are built once in English and reused
    let list = [];
    if (d.src.w) for (const t of d.src.w[lang]) list.push(...await wiki(lang, t));
    else if (d.src.i) for (const t of d.src.i) for (const p of [1, 2]) list.push(...await nat(lang, t, p + Math.floor(Math.random() * 8)));
    else if (d.src.n && lang === 'en') for (const t of d.src.n) list.push(...await nasa(t));
    else if (d.src.n) list = pools.en.items[d.id] || [];
    const uniq = new Map(list.map((x) => [x.id, x]));
    pools[lang].items[d.id] = [...uniq.values()].slice(0, 80);
    console.log(lang, d.id, pools[lang].items[d.id].length);
  }
}
const ev = await events();
const T0 = Date.now();
console.log('events', ev.length, 'with photos', ev.filter((x) => x.img).length);
for (const c of cfg.countries) {
  const real = ev.filter((x) => x.countries.includes(c.g));
  // fill up with local headlines only when the summaries are thin for that country
  // GDELT is slow, so it only fills in for countries with almost no summaries, within a 4-minute budget
  const local = real.length >= 3 || Date.now() - T0 > 240000 ? [] : await news(c);
  const photos = await cityPhotos(c);
  pools.ko.world[c.g] = pools.en.world[c.g] = { items: [...real, ...local], photos };
  console.log('world', c.g, real.length, local.length, photos.length);
}
pools.ko.events = pools.en.events = ev;

// on this day, for today and the next two days (the site falls back to the live API)
pools.ko.onthisday = pools.en.onthisday = {};
for (let i = 0; i < 3; i++) {
  const d = new Date(Date.now() + i * 864e5), mm = String(d.getUTCMonth() + 1).padStart(2, '0'), dd = String(d.getUTCDate()).padStart(2, '0');
  const j = await json(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${mm}/${dd}`); await sleep(300);
  pools.en.onthisday[`${mm}-${dd}`] = (j?.events || []).map((e) => ({ year: e.year, text: e.text, pages: (e.pages || []).slice(0, 3).map((p) => ({ title: p.titles?.normalized || p.title, thumbnail: p.thumbnail, content_urls: p.content_urls })) }));
  console.log('onthisday', mm, dd, pools.en.onthisday[`${mm}-${dd}`].length);
}
mkdirSync(`${OUT}/data`, { recursive: true });
for (const lang of ['ko', 'en']) writeFileSync(`${OUT}/data/pool-${lang}.json`, JSON.stringify({ built: new Date().toISOString(), ...pools[lang] }));
console.log('done');
