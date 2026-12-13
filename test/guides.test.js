'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const server = require('../server.js');
const G = server.guides;
const C = require('../core.js');

/* Shape of the real Wikivoyage MediaWiki search API response. */
const ZH_SAMPLE = JSON.stringify({
  batchcomplete: '',
  query: {
    searchinfo: { totalhits: 42 },
    search: [
      { ns: 0, title: '纽约市', pageid: 123,
        snippet: '<span class="searchmatch">纽约</span>是美国最大的城市，自由女神像 &amp; 布鲁克林大桥是必去景点。' },
      { ns: 0, title: '纽约市/曼哈顿', pageid: 124,
        snippet: '曼哈顿的<span class="searchmatch">旅游</span>指南：中央公园 &lt;必去&gt;。' },
      { ns: 0, title: '纽约市', pageid: 123, snippet: 'duplicate title should be dropped' },
      { ns: 4, title: 'Wikivoyage:关于', pageid: 5, snippet: 'meta page, not a guide' },
      { ns: 14, title: '分类:美国', pageid: 6, snippet: 'category page, not a guide' },
      { ns: 0, title: '纽约 (消歧义)', pageid: 8, snippet: 'disambiguation, not a guide' },
      { ns: 0, title: '', pageid: 7, snippet: 'no title' },
    ],
  },
});

const EN_SAMPLE = {
  query: { search: [
    { title: 'New York City', snippet: 'A <span class="searchmatch">travel</span> guide to NYC sights.' },
    { title: 'Statue of Liberty', snippet: 'Take the first ferry to Liberty Island.' },
  ] },
};

test('parseWikivoyageResults: parses JSON, strips snippet tags/entities, dedupes, skips meta namespaces', () => {
  const guides = G.parseWikivoyageResults(ZH_SAMPLE, 'zh', 8);
  assert.equal(guides.length, 2);
  assert.equal(guides[0].title, '纽约市');
  assert.equal(guides[0].snippet, '纽约是美国最大的城市，自由女神像 & 布鲁克林大桥是必去景点。');
  assert.equal(guides[0].source, 'zh.wikivoyage.org');
  assert.equal(guides[1].snippet, '曼哈顿的旅游指南：中央公园 <必去>。');
});

test('parseWikivoyageResults: accepts object input, en host, empty/garbage returns []', () => {
  const guides = G.parseWikivoyageResults(EN_SAMPLE, 'en', 8);
  assert.equal(guides.length, 2);
  assert.equal(guides[0].source, 'en.wikivoyage.org');
  assert.deepEqual(G.parseWikivoyageResults('', 'zh', 8), []);
  assert.deepEqual(G.parseWikivoyageResults('not json', 'zh', 8), []);
  assert.deepEqual(G.parseWikivoyageResults({}, 'zh', 8), []);
  assert.deepEqual(G.parseWikivoyageResults(null, 'zh', 8), []);
});

test('wikivoyageUrl: fixed host, title encoded, spaces become underscores', () => {
  assert.equal(G.wikivoyageUrl('zh', '纽约市'),
    'https://zh.wikivoyage.org/wiki/' + encodeURIComponent('纽约市'));
  assert.equal(G.wikivoyageUrl('en', 'New York City'),
    'https://en.wikivoyage.org/wiki/New_York_City');
  // Unknown lang falls back to zh host — never an attacker-controlled host.
  assert.ok(G.wikivoyageUrl('evil.example.com', 'x').startsWith('https://zh.wikivoyage.org/'));
  const guides = G.parseWikivoyageResults(ZH_SAMPLE, 'zh', 8);
  assert.equal(guides[1].url, 'https://zh.wikivoyage.org/wiki/' + encodeURIComponent('纽约市/曼哈顿'));
});

test('guideQueries + clampParam: zh before en, city and anchor, clamped', () => {
  const long = 'x'.repeat(200);
  assert.equal(G.clampParam(long, 60).length, 60);
  assert.equal(G.clampParam(null, 60), '');
  assert.deepEqual(G.guideQueries('纽约', '自由女神像'), [
    { lang: 'zh', query: 'intitle:纽约' }, { lang: 'zh', query: '自由女神像' },
    { lang: 'en', query: 'intitle:纽约' }, { lang: 'en', query: '自由女神像' },
  ]);
  assert.deepEqual(G.guideQueries('巴黎', ''), [
    { lang: 'zh', query: 'intitle:巴黎' }, { lang: 'en', query: 'intitle:巴黎' },
  ]);
  assert.deepEqual(G.guideQueries('Tokyo', 'Tokyo'), [
    { lang: 'zh', query: 'intitle:Tokyo' }, { lang: 'en', query: 'intitle:Tokyo' },
  ]);
});

test('relevance filter: city/anchor keyword or travel word required', () => {
  const kw = G.guideKeywords('纽约', '自由女神像');
  assert.ok(G.isRelevantGuide({ title: '纽约市', snippet: '' }, kw));
  assert.ok(G.isRelevantGuide({ title: '美国', snippet: '自由女神像位于纽约港' }, kw));
  assert.ok(G.isRelevantGuide({ title: '某地', snippet: '一份旅游攻略' }, kw));
  assert.ok(G.isRelevantGuide({ title: 'Somewhere', snippet: 'a travel guide' }, kw));
  // The v0.3 Bing failure mode: anime junk for a New York query.
  assert.equal(G.isRelevantGuide({ title: 'Lucy 动漫角色', snippet: '妖精的尾巴女主角' }, kw), false);
  assert.equal(G.isRelevantGuide({ title: '', snippet: '' }, kw), false);
  const enKw = G.guideKeywords('New York City', 'Statue of Liberty');
  assert.ok(enKw.includes('new york city') && enKw.includes('york') && enKw.includes('liberty'));
  assert.ok(!enKw.includes('city'));
  assert.ok(G.isRelevantGuide({ title: 'New York', snippet: '' }, enKw));
});

test('mergeGuides: zh first, dedupe across lists, cap 8', () => {
  const zh = G.parseWikivoyageResults(ZH_SAMPLE, 'zh', 8);
  const en = G.parseWikivoyageResults(EN_SAMPLE, 'en', 8);
  const merged = G.mergeGuides([zh, en], 8);
  assert.equal(merged[0].source, 'zh.wikivoyage.org');
  assert.equal(merged.length, 4);
  const many = Array.from({ length: 6 }, (_, i) => ({ title: 't' + i, url: 'https://zh.wikivoyage.org/wiki/' + i, snippet: '', source: 'zh.wikivoyage.org' }));
  assert.equal(G.mergeGuides([many, many], 8).length, 6);
});

test('cache: hit within TTL, miss after expiry', () => {
  const t0 = 1000000;
  G.cacheSet('k-test', [{ title: 't' }], t0);
  assert.deepEqual(G.cacheGet('k-test', t0 + 1000), [{ title: 't' }]);
  assert.equal(G.cacheGet('k-test', t0 + 61 * 60 * 1000), null);
});

test('rate limit: 20/min per IP then blocked', () => {
  const ip = '203.0.113.99';
  const t0 = 5000000;
  for (let i = 0; i < 20; i++) assert.equal(G.rateLimited(ip, t0 + i), false);
  assert.equal(G.rateLimited(ip, t0 + 100), true);
  assert.equal(G.rateLimited(ip, t0 + 61000), false);
});

test('XSS: guide title/snippet escaped by core escapeHtml, safeUrl https only', () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const escaped = C.escapeHtml(evil);
  assert.ok(!escaped.includes('<script>'));
  assert.ok(!escaped.includes('<img'));
  assert.equal(C.safeUrl('javascript:alert(1)'), null);
  assert.equal(C.safeUrl('http://example.com'), null);
  assert.ok(C.safeUrl('https://zh.wikivoyage.org/wiki/' + encodeURIComponent('纽约市')));
});

test('rankGuides: title match first, travel-only noise dropped when keyword matches exist', () => {
  const kw = G.guideKeywords('纽约', '自由女神像');
  const lists = [[
    { title: '印度', url: 'https://zh.wikivoyage.org/wiki/x1', snippet: '有飞往纽约的航班，旅游资讯', source: 'zh.wikivoyage.org' },
    { title: '美国', url: 'https://zh.wikivoyage.org/wiki/x2', snippet: '纽约是最大城市', source: 'zh.wikivoyage.org' },
    { title: '紐約', url: 'https://zh.wikivoyage.org/wiki/x3', snippet: '特大城市', source: 'zh.wikivoyage.org' },
    { title: '西非', url: 'https://zh.wikivoyage.org/wiki/x4', snippet: '旅行指南', source: 'zh.wikivoyage.org' },
    { title: 'Lucy', url: 'https://zh.wikivoyage.org/wiki/x5', snippet: '动漫角色', source: 'zh.wikivoyage.org' },
  ]];
  const ranked = G.rankGuides(lists, kw, 8);
  assert.deepEqual(ranked.map(g => g.title), ['紐約']); // title match exists: snippet-only noise dropped
  // With fewer than 3 keyword matches, travel-only guides are kept as filler.
  const sparse = G.rankGuides([[{ title: '西非', url: 'https://zh.wikivoyage.org/wiki/x4', snippet: '旅行指南', source: 'zh.wikivoyage.org' }]], kw, 8);
  assert.equal(sparse.length, 1);
});

test('normalizeZh: Traditional Wikivoyage titles match Simplified keywords', () => {
  assert.equal(G.normalizeZh('紐約市'), '纽约市');
  const kw = G.guideKeywords('纽约', '自由女神像');
  assert.equal(G.relevanceScore({ title: '紐約', snippet: '特大城市' }, kw), 3);
});
