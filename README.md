<p align="center"><img src="logo.svg" alt="COUNTER∀LGORITHM" width="560"></p>

<p align="center"><b>A feed that does the opposite of you.</b><br>
<a href="https://parang1928-code.github.io/counter-algorithm">parang1928-code.github.io/counter-algorithm</a></p>

Every feed you use watches what holds your attention and gives you more of it. COUNTER∀LGORITHM watches the same signals and runs them backwards.

- **Cross out what you love.** That is where the feed will not go.
- **Like something and it leaves.** A like is a vote to see less of that field, and a little less of its neighbours.
- **Stare at a post and it drifts away.** Linger for a few seconds and that field gets pushed back. Scroll straight past and it returns.
- **The far side of the planet comes first.** Stories are ranked by distance from you, and when it is night where you are, the places in daylight move up.

What fills the feed: photos of plants, fungi, birds, sea life, space and 20 more fields, picked by how far they sit from your interests. Short summaries of real news from the countries farthest from you. What is on the exact opposite side of the Earth from you, right now. The weather in the opposite season. Things that happened on today's date, centuries ago.

No account and no tracking. Everything you teach it stays in your browser's local storage.

## The engine

[`engine.mjs`](engine.mjs) is a small recommender that runs in reverse. It has no dependencies and works in the browser and in Node.

Every field sits on a map with two axes: people and culture ↔ nature and matter, and hands and senses ↔ abstract ideas.

```
weight(field) = nearest_distance(field, what you crossed out) ³  ×  pen(field)
```

The cube makes the far side dominate while keeping a path back to the middle, so the feed never hits a dead end. `pen` is the learned part, and every signal moves it the opposite way an engagement feed would:

| Signal | Engagement feed | COUNTER∀LGORITHM |
| --- | --- | --- |
| Like | more of this | `pen × 0.3`, neighbours `× 0.76` |
| Dwell over 2.5 s | more of this | `pen × 0.85` (`× 0.7` past 6 s) |
| Scroll past in under 0.9 s | less of this | `pen × 1.08`, capped at 1.5 |
| Where you are | local first | farthest first, daylight first when it is night at home |

```js
import { weights, draw, like, dwell, antipode, farthest } from './engine.mjs';

const next = draw(weights(fields, ['tech', 'economics'], pen));   // what to show
pen = like(pen, fields, next);                                    // liked it → see less
({ pen } = dwell(pen, fields, next, 7200));                       // stared at it → push it away
antipode({ lat: 37.57, lon: 126.98 });                            // → { lat: -37.57, lon: -53.02 }
```

### Or just say who you are

Instead of crossing out fields, you can write about yourself, in any language and at any length. A multilingual embedding model ([multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small), 118 MB, cached after the first time) reads it **in your browser**; the text is never sent anywhere.

Plain cosine similarity does not work here: every sentence is about 0.8 similar to every field. So the engine scores each sentence by how much more it matches a field than it matches fields in general (a z-score across fields), keeps the best sentence per field as evidence, and subtracts each field's pull on sentences that say nothing ("hello, nice to meet you"). On self-descriptions in Korean and English the fields a person actually names land at 2.5 to 3.5; the rest stay under 2. Fields you only brushed against are not crossed out, but they are pushed back a little.

```js
import { sentences, readScores, hubBias, decide, lexicon } from './engine.mjs';

const s = sentences('요즘 AI랑 코딩에 빠짐. I bake on weekends');      // → ['요즘 AI랑 코딩에 빠짐.', 'I bake on weekends']
const { loves, pen } = decide(fields, readScores(embed(s), fieldVecs, hubBias(embed(neutral), fieldVecs)));
lexicon(text, fields);                                                 // the instant reading while the model loads
```

```
node --test
```

## For your code: your GitHub, read backwards

```
npx github:parang1928-code/counter-algorithm <github-username>
```

```
  ∀ COUNTER∀LGORITHM for @you

  You write  TypeScript  JavaScript  CSS

  TypeScript → Lean      96% away
  TypeScript → Verilog   88% away
  TypeScript → Erlang    53% away
    …two well-loved, recently active repos from each
```

It places about 60 languages on a map with two axes (close to the metal ↔ close to the user, science and proof ↔ products and tools), reads the languages in your public repos, and walks to three different far corners. Run it again and you get different answers. Set `GITHUB_TOKEN` if you hit GitHub's anonymous rate limit.

## Where the content comes from

Every item is openly licensed and credited on the post itself.

| Source | Used for | Licence |
| --- | --- | --- |
| Wikipedia, Current events portal | one-sentence news summaries, with the original outlets named and linked | CC BY-SA |
| Wikipedia | articles, photos, on-this-day events, places at your antipode | CC BY-SA |
| iNaturalist | photos of living things (research grade, open licences only) | CC0 / CC BY / CC BY-SA |
| NASA Image and Video Library | space photos and video | public domain |
| Open-Meteo | live weather | CC BY 4.0 |

A GitHub Action rebuilds the content pool every four hours ([`tools/build.mjs`](tools/build.mjs)), so the site is fast and stays static. Stories about killings, attacks and disasters are filtered out. The feed is meant to widen your world, not to frighten you.

## Run it locally

```
node tools/build.mjs .     # optional: prebuild the pool into ./data
python3 -m http.server     # any static server
```

MIT · made by Junik Park
