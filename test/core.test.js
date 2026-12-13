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

test('generic city: plan still generated, estimates labeled', () => {
  const plan = C.generateItinerary({ city: 'Kyoto', anchors: 'Fushimi Inari', budget: 800, days: 2, tier: 'verified' });
  assert.equal(plan.days.length, 2);
  assert.equal(plan.days[0].stops[0].name, 'Fushimi Inari');
  plan.days.flatMap(d => d.stops).forEach(s => assert.equal(s.estimate, true));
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

test('long Tokyo trip: no empty days after curated pool exhausted', () => {
  const plan = C.generateItinerary({ ...DEMO, days: 14, tier: 'verified' });
  plan.days.forEach(d => assert.equal(d.stops.length, 3));
  const filler = plan.days.flatMap(d => d.stops).filter(s => s.template);
  assert.ok(filler.length > 0);
  filler.forEach(s => { assert.equal(s.cost, 0); assert.equal(s.estimate, true); assert.equal(s.source, null); });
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

test('concierge restaurants: Tokyo curated, other cities generic guidance only', () => {
  const kyoto = C.generateItinerary({ city: 'Kyoto', anchors: 'Fushimi Inari', days: 2, tier: 'concierge' });
  assert.deepEqual(kyoto.restaurants, []);
  assert.match(kyoto.restaurantNote, /Generic dining guidance for Kyoto/);
  assert.match(kyoto.restaurantNote, /not.*verified|no restaurant has been matched/);
  const tokyo = C.generateItinerary({ ...DEMO, tier: 'concierge' });
  assert.ok(tokyo.restaurants.length >= 1);
  assert.equal(tokyo.restaurantNote, null);
});
