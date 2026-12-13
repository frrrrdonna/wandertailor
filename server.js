'use strict';
/* Tiny static server + guide search — zero dependencies, fits a 512MB VPS.
   Static: explicit allow-list only. /api/guides: server-side Wikivoyage API
   search on fixed hosts (zh/en.wikivoyage.org) so the browser never needs
   search API keys and user input can never steer requests to arbitrary
   hosts (SSRF-safe). Bing was dropped in v0.3.1: from datacenter IPs it
   returned junk results unrelated to the destination. */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const port = parseInt(process.env.PORT || '8080', 10);
const FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/core.js', ['core.js', 'text/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
]);

/* ---------- guide search helpers (pure, unit-tested) ---------- */

function clampParam(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

/* Search plan: zh Wikivoyage first (Chinese guides first), then en; each
   language is queried with the city and, when given, the anchor. */
function guideQueries(city, anchor) {
  const c = clampParam(city, 60);
  const a = clampParam(anchor, 60);
  const plan = [];
  for (const lang of ['zh', 'en']) {
    // intitle: keeps city search to guides actually about the city;
    // plain full-text city search returns every page that mentions it.
    if (c) plan.push({ lang, query: 'intitle:' + c });
    if (a && a !== c) plan.push({ lang, query: a });
  }
  return plan;
}

/* Relevance keywords: the city/anchor themselves plus their word tokens,
   so "New York City" also matches a guide titled just "New York". */
function guideKeywords(city, anchor) {
  const words = new Set();
  for (const raw of [city, anchor]) {
    const v = clampParam(raw, 60).toLowerCase();
    if (!v) continue;
    words.add(v);
    for (const tok of v.split(/[^a-z0-9\u4e00-\u9fff]+/)) {
      if (tok.length >= 2 && tok !== 'city' && tok !== 'the') words.add(tok);
    }
  }
  return [...words];
}

/* zh Wikivoyage titles/snippets are often Traditional Chinese （紐約） while
   user input is Simplified （纽约） — normalize common Traditional chars to
   Simplified before keyword matching so title hits are not missed. */
const TRAD_TO_SIMP = { '紐':'纽','約':'约','東':'东','國':'国','島':'岛','橋':'桥','園':'园',
  '場':'场','館':'馆','廟':'庙','灣':'湾','樂':'乐','遊':'游','歷':'历','華':'华','爾':'尔',
  '頓':'顿','魯':'鲁','倫':'伦','羅':'罗','馬':'马','維':'维','納':'纳','蘇':'苏','內':'内',
  '爾':'尔','磯':'矶','舊':'旧','圖':'图','關':'关','繩':'绳','岡':'冈','戶':'户','濱':'滨',
  '門':'门','區':'区','縣':'县','鎮':'镇','鄉':'乡','裡':'里','這':'这','裡':'里','點':'点',
  '觀':'观','覽':'览','線':'线','鐵':'铁','車':'车','機':'机','飛':'飞','飯':'饭','館':'馆',
  '購':'购','買':'买','賣':'卖','價':'价','錢':'钱','幣':'币','時':'时','間':'间','開':'开',
  '閉':'闭','週':'周','節':'节','慶':'庆','燈':'灯','塔':'塔','宮':'宫','殿':'殿','城':'城' };
function normalizeZh(s) {
  return String(s || '').replace(/[\u4e00-\u9fff]/g, ch => TRAD_TO_SIMP[ch] || ch);
}

const TRAVEL_WORDS = ['旅游', '旅行', '攻略', '景点', '指南', '游记', '必去',
  'travel', 'guide', 'itinerary', 'sights', 'attractions', 'visit', 'tourism', 'destination'];

/* A guide is relevant only if its title or snippet mentions the city, the
   anchor, or a travel-related word — anything else is search noise. */
function isRelevantGuide(guide, keywords) {
  const hay = ((guide && guide.title) || '') + ' ' + ((guide && guide.snippet) || '');
  const lower = normalizeZh(hay).toLowerCase();
  return (keywords || []).some(k => k && lower.includes(k)) ||
    TRAVEL_WORDS.some(w => lower.includes(w));
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ');
}

/* Rank merged lists: keyword in title (3) > keyword in snippet (2) >
   travel word only (1). Travel-only noise (e.g. a continent page that merely
   mentions flights) is dropped when at least 3 keyword matches exist. */
function relevanceScore(guide, keywords) {
  const title = normalizeZh((guide && guide.title) || '').toLowerCase();
  const snippet = normalizeZh((guide && guide.snippet) || '').toLowerCase();
  if ((keywords || []).some(k => k && title.includes(k))) return 3;
  if ((keywords || []).some(k => k && snippet.includes(k))) return 2;
  return isRelevantGuide(guide, keywords) ? 1 : 0;
}

function rankGuides(lists, keywords, limit) {
  const max = limit || 8;
  const seen = new Set();
  const scored = [];
  for (const list of lists) {
    for (const g of list) {
      if (seen.has(g.url) || seen.has('t:' + g.title)) continue;
      seen.add(g.url);
      seen.add('t:' + g.title);
      const score = relevanceScore(g, keywords);
      if (score > 0) scored.push({ g, score, i: scored.length });
    }
  }
  const keywordMatches = scored.filter(s => s.score >= 2).length;
  const hasTitleMatch = scored.some(s => s.score === 3);
  return scored
    // Quality over quantity: when title matches exist, snippet-only
    // mentions (other places that merely mention the city) are noise.
    .filter(s => hasTitleMatch ? s.score === 3 : (keywordMatches < 3 || s.score >= 2))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map(s => s.g);
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/* Wikivoyage MediaWiki search API: action=query&list=search returns
   {query:{search:[{title, snippet(with <span class="searchmatch"> tags)}]}}.
   Links are built on the fixed per-language host, never taken from input. */
function wikivoyageUrl(lang, title) {
  const host = lang === 'en' ? 'en.wikivoyage.org' : 'zh.wikivoyage.org';
  return 'https://' + host + '/wiki/' + encodeURIComponent(String(title).trim().replace(/\s+/g, '_'));
}

function parseWikivoyageResults(data, lang, limit) {
  const max = limit || 8;
  let json = data;
  if (typeof data === 'string') {
    try { json = JSON.parse(data); } catch { return []; }
  }
  const items = json && json.query && Array.isArray(json.query.search) ? json.query.search : [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (out.length >= max) break;
    const title = stripTags(item && item.title).slice(0, 160);
    if (!title || seen.has(title)) continue;
    // Skip meta namespaces (Wikivoyage:, Help:, Category:, 帮助:, 分类:) —
    // they are not destination guides.
    if (/^(wikivoyage|help|category|special|帮助|分类|特殊)[:：]/i.test(title)) continue;
    if (/消歧义|disambiguation/i.test(title)) continue;
    seen.add(title);
    out.push({
      title,
      url: wikivoyageUrl(lang, title),
      snippet: stripTags(item && item.snippet).slice(0, 300),
      source: (lang === 'en' ? 'en' : 'zh') + '.wikivoyage.org',
    });
  }
  return out;
}

function mergeGuides(lists, limit) {
  const max = limit || 8;
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const g of list) {
      if (out.length >= max) return out;
      const key = g.url + '|' + g.title;
      if (seen.has(g.url) || seen.has('t:' + g.title)) continue;
      seen.add(g.url);
      seen.add('t:' + g.title);
      out.push(g);
    }
  }
  return out;
}

/* 1-hour in-memory cache + simple per-IP rate limit (20/min). */
const CACHE_TTL_MS = 60 * 60 * 1000;
const guideCache = new Map();
function cacheGet(key, now) {
  const hit = guideCache.get(key);
  if (!hit) return null;
  if ((now || Date.now()) - hit.at > CACHE_TTL_MS) { guideCache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value, now) {
  if (guideCache.size > 200) guideCache.clear();
  guideCache.set(key, { at: now || Date.now(), value });
}

const rateBuckets = new Map();
function rateLimited(ip, now) {
  const t = now || Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter(ts => t - ts < 60000);
  if (bucket.length >= 20) { rateBuckets.set(ip, bucket); return true; }
  bucket.push(t);
  rateBuckets.set(ip, bucket);
  if (rateBuckets.size > 1000) rateBuckets.clear();
  return false;
}

function fetchWikivoyage(lang, query) {
  return new Promise(resolve => {
    const host = lang === 'en' ? 'en.wikivoyage.org' : 'zh.wikivoyage.org';
    const url = 'https://' + host + '/w/api.php?action=query&list=search&format=json' +
      '&srlimit=8&srprop=snippet&srsearch=' + encodeURIComponent(query);
    const req = https.get(url, {
      headers: { 'User-Agent': 'WanderTailor/0.3.1 (travel planner; guide search)', 'Accept': 'application/json' },
      timeout: 5000,
    }, res => {
      if (res.statusCode !== 200) { res.resume(); return resolve(''); }
      let size = 0;
      const chunks = [];
      res.on('data', c => {
        size += c.length;
        if (size > 1024 * 1024) { req.destroy(); return resolve(''); }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', () => resolve(''));
    });
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.on('error', () => resolve(''));
  });
}

async function searchGuides(city, anchor) {
  const queries = guideQueries(city, anchor);
  const key = queries.map(q => q.lang + ':' + q.query).join('|');
  const cached = cacheGet(key);
  if (cached) return { guides: cached, queries, cached: true };
  const keywords = guideKeywords(city, anchor);
  // zh lists come first in the plan, so mergeGuides keeps Chinese guides
  // ahead of English ones; relevance filter drops off-topic noise.
  const lists = await Promise.all(queries.map(async q =>
    parseWikivoyageResults(await fetchWikivoyage(q.lang, q.query), q.lang, 8)));
  const guides = rankGuides(lists, keywords, 8);
  if (guides.length) cacheSet(key, guides);
  return { guides, queries, cached: false };
}

/* ---------- HTTP server ---------- */

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  let urlPath;
  try { urlPath = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end('Method not allowed');
  }
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(req.method === 'HEAD' ? undefined : 'ok');
  }
  if (urlPath === '/api/guides') {
    const sendJson = (status, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body), 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const city = clampParam(url.searchParams.get('city'), 60);
    const anchor = clampParam(url.searchParams.get('anchor'), 60);
    if (!city) return sendJson(400, { guides: [], error: 'city required' });
    if (rateLimited(req.socket.remoteAddress || 'unknown')) {
      return sendJson(429, { guides: [], error: 'rate limited, retry in a minute' });
    }
    try {
      const result = await searchGuides(city, anchor);
      return sendJson(200, result);
    } catch {
      return sendJson(200, { guides: [], queries: guideQueries(city, anchor), cached: false });
    }
  }

  const entry = FILES.get(urlPath);
  if (!entry) { res.writeHead(404); return res.end('Not found'); }

  fs.readFile(path.join(__dirname, entry[0]), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Server error'); }
    res.writeHead(200, {
      'Content-Type': entry[1],
      'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'public, max-age=300',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

if (require.main === module) {
  server.listen(port, () => console.log('WanderTailor listening on http://localhost:' + port));
}
server.guides = { clampParam, guideQueries, guideKeywords, isRelevantGuide, parseWikivoyageResults, wikivoyageUrl, mergeGuides, rankGuides, relevanceScore, normalizeZh, cacheGet, cacheSet, rateLimited, stripTags };
module.exports = server;
