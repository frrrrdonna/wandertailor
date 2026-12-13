# WanderTailor · 随心定制行

Custom travel plans from a **city**, a **must-visit anchor**, a **budget (USD)** and your **days** —
plus preferences, pace and constraints. Anchor-first: the route is built around the place you must see.

v0.3.1 — self-built edition. Pure static + vanilla JS, zero dependencies, sized for a 512MB VPS.
No credentials anywhere in this repo. No template itineraries: curated real sights for
Tokyo/New York, and `GET /api/guides?city=&anchor=` searches the Wikivoyage travel-guide
API server-side (fixed zh/en.wikivoyage.org hosts, Chinese first, relevance-filtered,
1h cache, 20 req/min/IP), shown in the 攻略来源 section alongside
Xiaohongshu/Mafengwo/Ctrip search entrances. (v0.3 used Bing; from datacenter IPs it
returned junk, so v0.3.1 switched to Wikivoyage.) Unknown cities show anchor + searched
guides only — no invented sights.

## Run locally

```bash
cd wandertailor
node server.js          # http://localhost:8080  (PORT env to change)
# or simply open index.html in a browser
```

## Test

```bash
node --test "test/*.test.js"       # itinerary, budget, .ics, XSS escaping, tier rules
```

## Tiers

| Tier | What you get | Verification |
|---|---|---|
| **Sketch** (Free) | Instant day-by-day plan from curated real sights (Tokyo/New York), 1 anchor | Every price/hour labeled **estimate, not verified** |
| **Verified** | Official source link per stop + generated time, live weather (Open-Meteo), budget breakdown vs your budget, rain backup per day, calendar `.ics` download | Source-linked, **not live-verified** yet; hours/prices remain estimates |
| **Concierge** | Everything in Verified + multiple anchors, restaurant picks, map/booking search links per stop | Same as Verified |

Why Verified costs money in the product model: real live checking (fetching sources, weather, route feasibility)
is the expensive part; Sketch runs on cached data at near-zero cost. The current build links sources without live-fetching them and labels this honestly.

Demo preset: Tokyo · Tokyo Tower · USD 1000 · 3 days · food lover · relaxed pace.

## Deploy (512MB VPS)

```bash
# copy this folder to the server, then:
PORT=8080 node server.js
# put nginx/Caddy in front for HTTPS; /healthz returns "ok"
```

Static files only; the server serves an explicit allow-list (`index.html`, `styles.css`, `core.js`, `app.js`, `/healthz`) and nothing else — no tests, docs, dotfiles, or sibling-directory traversal.
Weather is fetched client-side from the Open-Meteo public API (no key); failure degrades gracefully.

## Security notes

- All user input is HTML-escaped before rendering (XSS).
- External links are allow-listed to `https:` only.
- Unverified hours/prices are always labeled estimates — never presented as facts. Source-linked stops show the plan's generated time, not a fake check time.

## Known limitations (v0.3.1)

- Curated data covers Tokyo and New York (aliases: 美国/纽约/NYC, 东京); other cities show only your anchor plus Wikivoyage guide search results and social-guide search links （小红书/马蜂窝/携程） until curated data is built.
- Guide search is Wikivoyage only (zh/en); Xiaohongshu notes cannot be fetched server-side (login wall/anti-bot), so they remain outbound search entrances.
- No real booking/payment, no accounts, no saved trips yet.
- Route feasibility is pace-based (stops/day), not live transit routing yet.
- Verified tier does not yet live-fetch source pages; that is the planned Luxor Sandbox step.
