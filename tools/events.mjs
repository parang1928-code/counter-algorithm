// Real news, legally: Wikipedia's "Current events" portal is written by editors as one-sentence summaries,
// each citing its original reporting (Reuters, AFP, AP...), and published under CC BY-SA.
// We keep the summary (with attribution), the link to the original report, and tag the countries it is about.

const SKIP_CATS = /armed conflicts|attacks|law and crime/i;   // the feed is for discovery, not doomscrolling

export function stripWiki(s) {
  return s
    .replace(/<ref[^>]*>.*?<\/ref>|<ref[^>]*\/>/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '')
    .replace(/'''?/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
const linksOf = (s) => [...s.matchAll(/\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].trim());
const sourcesOf = (s) => [...s.matchAll(/\[(https?:\/\/\S+)\s+\(([^)]+)\)\]/g)].map((m) => ({ url: m[1], name: m[2] }));

// returns [{ text, topic, cat, links, sources, date }]
export function parseDay(wikitext, date) {
  const out = []; let cat = ''; const stack = [];
  for (const raw of wikitext.split('\n')) {
    const line = raw.trim();
    const h = line.match(/^'''(.+?)'''$/); if (h) { cat = h[1]; stack.length = 0; continue; }
    const m = line.match(/^(\*+)\s*(.*)$/); if (!m) continue;
    const depth = m[1].length, body = m[2];
    stack.length = depth - 1; stack[depth - 1] = body;
    const sources = sourcesOf(body);
    if (!sources.length) continue;                   // topic headings have no sources; items do
    if (SKIP_CATS.test(cat)) continue;
    const text = stripWiki(body);
    if (text.length < 40) continue;
    const topic = stack.slice(0, depth - 1).map(stripWiki).filter(Boolean).pop() || '';
    const links = [...stack.slice(0, depth - 1).flatMap(linksOf), ...linksOf(body)];
    out.push({ text, topic, cat, links, sources, date });
  }
  return out;
}

// which of our countries an item is about: by linked article or by name in the text
export function countriesOf(item, countries) {
  const hay = item.links.join(' | ') + ' | ' + item.text;
  return countries.filter((c) => (c.match || [c.en]).some((n) => new RegExp(`\\b${n}`, 'i').test(hay))).map((c) => c.g);
}
