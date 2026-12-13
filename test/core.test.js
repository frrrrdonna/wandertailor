'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const DEMO = { city: 'Tokyo', anchors: 'Tokyo Tower', budget: 1000, days: 3,
  preferences: 'food lover', pace: 'relaxed' };

test('itinerary: demo preset, anchor first on day 1, 3 days', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'sketch' });
  assert.equal(plan.days.length, 3);
  assert.equal(plan.days[0].stops[0].name, 'Tokyo Tower');
  plan.days.forEach(d => assert.equal(d.stops.length, 3)); // relaxed = 3/day
});

test('sketch tier: everything labeled estimate, no sources', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'sketch' });
  plan.days.flatMap(d => d.stops).forEach(s => {
    assert.equal(s.estimate, true);
    assert.equal(s.source, null);
  });
  assert.match(plan.disclaimer, /not verified/);
});

test('verified tier: source-linked not live-verified, generated time, rain backup', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'verified' }, new Date('2026-12-13T00:00:00Z'));
  const sourced = plan.days.flatMap(d => d.stops).filter(s => s.source);
  assert.ok(sourced.length >= 5);
  sourced.forEach(s => {
    assert.ok(C.safeUrl(s.source.url));
    assert.equal(s.generatedAt, '2026-12-13T00:00:00.000Z');
    assert.equal(s.sourceLinked, true);
    assert.equal(s.verified, false);
    assert.equal(s.estimate, true);
  });
  plan.days.forEach(d => assert.ok(d.rainBackup));
  assert.match(plan.disclaimer, /Source-linked, not live-verified/);
  assert.equal(plan.generatedAt, '2026-12-13T00:00:00.000Z');
});

test('concierge tier: multi-anchor, restaurants, booking links https only', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'concierge', anchors: 'Tokyo Tower, Senso-ji Temple' });
  const all = plan.days.flatMap(d => d.stops.map(s => s.name));
  assert.ok(all.includes('Tokyo Tower') && all.includes('Senso-ji Temple'));
  assert.equal(plan.days[0].stops[0].name, 'Tokyo Tower');
  assert.ok(plan.restaurants.length >= 1);
  plan.days.flatMap(d => d.stops).forEach(s => assert.ok(C.safeUrl(s.bookingUrl)));
});

test('budget: totals add up, over-budget gives cuts', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'verified' });
  const b = plan.budget;
  assert.equal(b.total, b.tickets + b.food + b.transport + b.stay);
  assert.equal(b.remaining, b.budget - b.total);
  const tight = C.generateItinerary({ ...DEMO, budget: 100, tier: 'sketch' });
  assert.ok(tight.budget.over > 0);
  assert.ok(tight.budget.cuts.length >= 1);
});

test('ics: valid skeleton, one event per stop, escaped text', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'verified', startDate: '2026-12-24' });
  const ics = C.buildIcs(plan, new Date('2026-12-13T00:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  const events = ics.match(/BEGIN:VEVENT/g).length;
  assert.equal(events, plan.days.reduce((n, d) => n + d.stops.length, 0));
  assert.match(ics, /DTSTART:20261224T100000/);
});

test('xss: escapeHtml neutralizes markup; safeUrl rejects non-https', () => {
  assert.equal(C.escapeHtml('<script>alert("x")</script>'),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(C.safeUrl('javascript:alert(1)'), null);
  assert.equal(C.safeUrl('http://example.com'), null);
  assert.equal(C.safeUrl('https://example.com/a'), 'https://example.com/a');
  const plan = C.generateItinerary({ city: '<img src=x onerror=alert(1)>', anchors: '<b>X</b>',
    budget: 500, days: 2, tier: 'concierge' });
  assert.ok(!C.escapeHtml(plan.input.city).includes('<img'));
  plan.days.flatMap(d => d.stops).forEach(s => assert.ok(C.safeUrl(s.bookingUrl)));
});

test('input clamping: days/budget bounded, defaults sane', () => {
  const n = C.normalizeInput({ days: 999, budget: -5, pace: 'wild', tier: 'gold' });
  assert.equal(n.days, 14);
  assert.equal(n.budget, 50);
  assert.equal(n.pace, 'relaxed');
  assert.equal(n.tier, 'sketch');
});

test('unknown city: anchor only, no invented sights, guide links present', () => {
  const plan = C.generateItinerary({ city: 'Kyoto', anchors: 'Fushimi Inari', budget: 800, days: 3, tier: 'verified' });
  assert.equal(plan.dataStatus, 'building');
  assert.match(plan.notice, /建设中/);
  assert.deepEqual(plan.days.flatMap(d => d.stops.map(s => s.name)), ['Fushimi Inari']);
  assert.equal(plan.days[0].stops[0].cost, null);
  assert.equal(plan.guideLinks.length, 3);
  plan.guideLinks.forEach(g => assert.ok(C.safeUrl(g.url)));
  assert.ok(plan.guideLinks[0].url.startsWith('https://www.xiaohongshu.com/search_result?keyword='));
  assert.ok(decodeURIComponent(plan.guideLinks[0].url).includes('Kyoto旅游攻略'));
});


test('ics escape: CR/LF cannot inject calendar lines', () => {
  assert.equal(C.icsEscape('a\r\nBEGIN:VEVENT\rb\nc'), 'a\\nBEGIN:VEVENT\\nb\\nc');
  const plan = C.generateItinerary({ city: 'Tokyo', anchors: 'X\r\nBEGIN:VEVENT', days: 1, tier: 'verified', startDate: '2026-12-24' });
  const ics = C.buildIcs(plan, new Date('2026-12-13T00:00:00Z'));
  assert.equal(ics.split('\r\n').filter(l => l === 'BEGIN:VEVENT').length, plan.days[0].stops.length);
  assert.ok(ics.includes('\\nBEGIN:VEVENT')); // payload survives only as escaped text
});

test('ics UID: unique per stop and content-sensitive', () => {
  const plan = C.generateItinerary({ ...DEMO, tier: 'verified', startDate: '2026-12-24' });
  const uids = C.buildIcs(plan).match(/^UID:.+$/gm);
  assert.equal(new Set(uids).size, uids.length);
  const other = C.generateItinerary({ ...DEMO, city: 'Kyoto', anchors: 'Fushimi Inari', tier: 'verified', startDate: '2026-12-24' });
  assert.notDeepEqual(C.buildIcs(other).match(/^UID:.+$/gm), uids);
});

test('invalid dates rejected, real dates kept', () => {
  assert.equal(C.normalizeInput({ startDate: '2026-99-99' }).startDate, null);
  assert.equal(C.normalizeInput({ startDate: '2026-02-30' }).startDate, null);
  assert.equal(C.normalizeInput({ startDate: '2024-02-29' }).startDate, '2024-02-29');
  const plan = C.generateItinerary({ ...DEMO, startDate: '2026-99-99' });
  assert.equal(plan.days[0].date, null);
});

test('long Tokyo trip: curated stops only, no filler when data runs out', () => {
  const plan = C.generateItinerary({ ...DEMO, days: 14, tier: 'verified' });
  const all = plan.days.flatMap(d => d.stops);
  assert.ok(all.length <= C.TOKYO.length);
  assert.ok(!all.some(s => s.template || s.name.startsWith('Free exploration')));
  assert.ok(plan.days.some(d => d.stops.length === 0));
});

test('anchors: all scheduled across days, pace respected', () => {
  const anchors = 'Tokyo Tower, Senso-ji Temple, Meiji Jingu, Shibuya Crossing & Sky, Akihabara arcades';
  for (const tier of ['sketch', 'verified', 'concierge']) {
    const plan = C.generateItinerary({ ...DEMO, tier, anchors, days: 3 });
    const names = plan.days.flatMap(d => d.stops.map(s => s.name));
    ['Tokyo Tower', 'Senso-ji Temple', 'Meiji Jingu', 'Shibuya Crossing & Sky', 'Akihabara arcades']
      .forEach(a => assert.ok(names.includes(a), tier + ' missing ' + a));
    plan.days.forEach(d => {
      assert.ok(d.stops.length <= 3, tier + ' pace exceeded');
      d.stops.forEach(s => assert.ok(s.time <= '21:00'));
    });
    const anchorDays = plan.days.filter(d => d.stops.some(s => s.tag === 'anchor' || anchors.includes(s.name))).length;
    assert.ok(anchorDays >= 2, tier + ' anchors not spread');
  }
});

test('concierge restaurants: curated cities only, unknown city none', () => {
  const kyoto = C.generateItinerary({ city: 'Kyoto', anchors: 'Fushimi Inari', days: 2, tier: 'concierge' });
  assert.deepEqual(kyoto.restaurants, []);
  assert.equal(kyoto.restaurantNote, null);
  const tokyo = C.generateItinerary({ ...DEMO, tier: 'concierge' });
  assert.ok(tokyo.restaurants.length >= 1);
  const nyc = C.generateItinerary({ city: '纽约', anchors: '自由女神像', days: 3, tier: 'concierge' });
  assert.ok(nyc.restaurants.length >= 1);
});

test('nyc aliases: 美国/纽约/New York/NYC hit curated NYC data, anchor alias matched', () => {
  for (const city of ['美国', '纽约', 'New York', 'NYC']) {
    assert.equal(C.resolveCity(city), 'nyc');
    const plan = C.generateItinerary({ city, anchors: '自由女神像', budget: 1000, days: 3, pace: 'balanced', tier: 'verified' });
    assert.equal(plan.days[1].stops[0].name, 'Statue of Liberty', city);
    assert.ok(plan.days[1].stops[0].source, city + ' anchor source');
    const names = plan.days.flatMap(d => d.stops.map(s => s.name));
    assert.ok(names.includes('Central Park'), city);
    assert.ok(!names.some(n => n.includes('old town walk')), city + ' generic template leaked');
  }
  assert.equal(C.resolveCity('东京'), 'tokyo');
  const tokyo = C.generateItinerary({ city: '东京', anchors: '东京电视台', days: 3, tier: 'sketch' });
  assert.equal(tokyo.days[0].stops[0].name, 'Tokyo Tower');
});

test('scheduling: sunset evening, market morning, museum daytime', () => {
  const nyc = C.generateItinerary({ city: '美国', anchors: '自由女神像', days: 3, pace: 'balanced', tier: 'sketch', budget: 1000 });
  const all = nyc.days.flatMap(d => d.stops);
  assert.ok(all.find(s => s.name === 'Top of the Rock').time >= '16:00');
  assert.ok(all.find(s => s.name === 'Brooklyn Bridge').time >= '16:00');
  assert.ok(all.find(s => s.name === 'Statue of Liberty').time <= '09:00');
  all.filter(s => /Museum/.test(s.name)).forEach(s =>
    assert.ok(s.time >= '09:00' && s.time <= '15:00', s.name + ' at ' + s.time));
  const tokyo = C.generateItinerary({ ...DEMO, days: 5, pace: 'balanced', tier: 'sketch' });
  tokyo.days.flatMap(d => d.stops).filter(s => /Market/.test(s.name)).forEach(s =>
    assert.ok(s.time <= '12:00', s.name + ' at ' + s.time));
});

test('nyc partition: midtown / harbor / central park routes', () => {
  const plan = C.generateItinerary({ city: '美国', anchors: '自由女神像', days: 3, pace: 'packed', tier: 'sketch', budget: 1000 });
  assert.match(plan.days[0].zone, /Midtown/);
  assert.deepEqual(plan.days[0].stops.map(s => s.name),
    ['Times Square', 'Fifth Avenue', 'Rockefeller Center', 'Grand Central Terminal', 'Top of the Rock']);
  assert.match(plan.days[1].zone, /Harbor/);
  assert.deepEqual(plan.days[1].stops.map(s => s.name),
    ['Statue of Liberty', 'Ellis Island', '9/11 Memorial & Museum', 'Wall Street', 'Brooklyn Bridge']);
  assert.match(plan.days[2].zone, /Central Park/);
  assert.ok(plan.days[2].stops.map(s => s.name).includes('Central Park'));
  assert.ok(plan.days[2].stops.map(s => s.name).includes('The Metropolitan Museum of Art'));
  assert.ok(plan.guideLinks.some(g => g.url.includes('xiaohongshu.com')));
  assert.ok(plan.guideLinks.some(g => g.url.includes('mafengwo.cn')));
  assert.ok(plan.guideLinks.some(g => g.url.includes('ctrip.com')));
});

test('no templates anywhere: known and unknown cities', () => {
  for (const city of ['美国', 'Kyoto', 'Tokyo']) {
    const plan = C.generateItinerary({ city, anchors: city === '美国' ? '自由女神像' : 'Main sight',
      budget: 1000, days: 3, pace: 'balanced', tier: 'sketch' });
    const all = plan.days.flatMap(d => d.stops);
    assert.ok(!all.some(s => s.template), city);
    assert.ok(!all.some(s => s.name.startsWith('Free exploration')), city);
    assert.ok(!all.some(s => /old town walk|main market|viewpoint at sunset/.test(s.name)), city);
  }
});
