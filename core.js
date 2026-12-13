'use strict';
/* WanderTailor core logic — pure functions, shared by browser UI and Node tests.
   No credentials, no network here. Unverified data is always labeled estimate. */

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeUrl(u) {
  try {
    const url = new URL(String(u));
    return url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function validIsoDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return null;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? v : null;
}

function normalizeInput(raw) {
  raw = raw || {};
  const anchors = String(raw.anchors || raw.anchor || '')
    .split(/[,，;；]/).map(s => s.trim()).filter(Boolean).slice(0, 5);
  return {
    city: String(raw.city || '').trim().slice(0, 60) || 'Tokyo',
    anchors: anchors.length ? anchors : ['Tokyo Tower'],
    budget: clampInt(raw.budget, 50, 100000, 1000),
    days: clampInt(raw.days, 1, 14, 3),
    preferences: String(raw.preferences || '').trim().slice(0, 120),
    pace: ['relaxed', 'balanced', 'packed'].includes(raw.pace) ? raw.pace : 'relaxed',
    constraints: String(raw.constraints || '').trim().slice(0, 160),
    tier: ['sketch', 'verified', 'concierge'].includes(raw.tier) ? raw.tier : 'sketch',
    startDate: validIsoDate(raw.startDate),
  };
}

/* Curated Tokyo seed data. Prices/hours are estimates unless a source is attached;
   Verified tier surfaces source links; v0.1 does not live-fetch them, so hours/prices stay estimates. */
const TOKYO = [
  { name: 'Tokyo Tower', area: 'Minato', cost: 9, hours: '9:00–22:30', tag: 'landmark',
    source: { name: 'Tokyo Tower official', url: 'https://www.tokyotower.co.jp/en/' } },
  { name: 'Zojo-ji Temple', area: 'Minato', cost: 0, hours: '9:00–17:00', tag: 'culture',
    source: { name: 'Zojo-ji official', url: 'https://www.zojoji.or.jp/en/' } },
  { name: 'Tsukiji Outer Market', area: 'Chuo', cost: 25, hours: '5:00–14:00', tag: 'food',
    source: { name: 'Tsukiji Outer Market', url: 'https://www.tsukiji.or.jp/english/' } },
  { name: 'teamLab Planets', area: 'Toyosu', cost: 26, hours: '9:00–22:00', tag: 'art',
    source: { name: 'teamLab Planets official', url: 'https://www.teamlab.art/e/planets/' } },
  { name: 'Senso-ji Temple', area: 'Asakusa', cost: 0, hours: '6:00–17:00', tag: 'culture',
    source: { name: 'Senso-ji official', url: 'https://www.senso-ji.jp/english/' } },
  { name: 'Ueno Park & museums', area: 'Ueno', cost: 7, hours: '9:30–17:00', tag: 'culture',
    source: { name: 'Tokyo National Museum', url: 'https://www.tnm.jp/?lang=en' } },
  { name: 'Meiji Jingu', area: 'Harajuku', cost: 0, hours: 'sunrise–sunset', tag: 'nature',
    source: { name: 'Meiji Jingu official', url: 'https://www.meijijingu.or.jp/en/' } },
  { name: 'Shibuya Crossing & Sky', area: 'Shibuya', cost: 15, hours: '10:00–22:30', tag: 'landmark',
    source: { name: 'Shibuya Sky official', url: 'https://www.shibuya-scramble-square.com/sky/' } },
  { name: 'Shinjuku Gyoen', area: 'Shinjuku', cost: 4, hours: '9:00–16:30', tag: 'nature',
    source: { name: 'Shinjuku Gyoen (env. ministry)', url: 'https://fng.or.jp/shinjuku/en/' } },
  { name: 'Akihabara arcades', area: 'Akihabara', cost: 15, hours: '10:00–22:00', tag: 'shopping',
    source: { name: 'Go Tokyo guide', url: 'https://www.gotokyo.org/en/' } },
];

const RAIN_BACKUPS = {
  tokyo: 'Rain backup: teamLab Planets or Tokyo National Museum (indoor), then a department-store food hall.',
  generic: 'Rain backup: swap outdoor stops for the nearest museum / covered market and keep the anchor if it is indoor-friendly.',
};

const RESTAURANTS = [
  { name: 'Standing sushi near Tsukiji', note: 'Budget-friendly, fast turnover', cost: 18 },
  { name: 'Ramen street (Tokyo Station)', note: 'Many regional styles in one place', cost: 14 },
  { name: 'Izakaya alley, Yurakucho', note: 'Evening small plates under the tracks', cost: 30 },
];

function isTokyo(city) { return /tokyo|东京|東京/i.test(city); }

function genericStops(input, dayIdx) {
  const base = [
    { name: input.city + ' old town walk', area: 'center', cost: 0, hours: 'daytime', tag: 'culture', source: null },
    { name: input.city + ' main market', area: 'center', cost: 20, hours: 'morning', tag: 'food', source: null },
    { name: input.city + ' museum / gallery', area: 'center', cost: 12, hours: '10:00–17:00', tag: 'culture', source: null },
    { name: input.city + ' viewpoint at sunset', area: 'center', cost: 8, hours: 'sunset', tag: 'landmark', source: null },
    { name: 'Neighborhood food street', area: 'local', cost: 22, hours: 'evening', tag: 'food', source: null },
  ];
  return base.slice(dayIdx * 2 % base.length).concat(base.slice(0, dayIdx * 2 % base.length));
}

function stopsPerDay(pace) { return pace === 'packed' ? 5 : pace === 'balanced' ? 4 : 3; }

function generateItinerary(rawInput, now) {
  const input = normalizeInput(rawInput);
  const generatedAt = (now instanceof Date ? now : new Date()).toISOString();
  const perDay = stopsPerDay(input.pace);
  const tokyo = isTokyo(input.city);
  const pool = tokyo ? TOKYO.slice() : genericStops(input, 0);

  // Anchor-first: matching curated stops keep their source; unknown anchors become custom stops.
  const anchorStops = [];
  for (const a of input.anchors) {
    const hit = tokyo && pool.find(p => p.name.toLowerCase().includes(a.toLowerCase()) || a.toLowerCase().includes(p.name.toLowerCase()));
    if (hit) { anchorStops.push(hit); pool.splice(pool.indexOf(hit), 1); }
    else anchorStops.push({ name: a, area: input.city, cost: 10, hours: 'check official site', tag: 'anchor', source: null });
  }
  if (tokyo && /food|吃|美食/i.test(input.preferences)) {
    pool.sort((x, y) => (y.tag === 'food') - (x.tag === 'food'));
  }

  // Spread anchors across days (balanced, respecting pace when capacity allows).
  const anchorsByDay = Array.from({ length: input.days }, () => []);
  anchorStops.forEach((stop, i) => {
    let dayIdx = Math.min(input.days - 1, Math.floor(i * input.days / anchorStops.length));
    while (dayIdx < input.days - 1 && anchorsByDay[dayIdx].length >= perDay) dayIdx++;
    anchorsByDay[dayIdx].push(stop);
  });

  const fillerAreas = tokyo
    ? ['Yanaka', 'Kichijoji', 'Shimokitazawa', 'Kagurazaka', 'Daikanyama', 'Nakameguro']
    : ['old town', 'riverside', 'local neighborhoods', 'parks', 'markets', 'viewpoints'];
  let fillerIdx = 0;
  const days = [];
  for (let d = 0; d < input.days; d++) {
    const stops = anchorsByDay[d].slice();
    while (stops.length < perDay) {
      if (pool.length) stops.push(pool.shift());
      else {
        const area = fillerAreas[fillerIdx++ % fillerAreas.length];
        stops.push({ name: 'Free exploration — ' + area, area, cost: 0,
          hours: 'flexible', tag: 'template', source: null, template: true });
      }
    }
    const startHour = input.pace === 'relaxed' ? 10 : 9;
    const spacing = stops.length > perDay ? Math.max(1, Math.floor(11 / stops.length)) : 3;
    const timed = stops.map((s, i) => ({
      ...s,
      time: String(Math.min(21, startHour + i * spacing)).padStart(2, '0') + ':00',
      // v0.1 links sources but does not live-fetch/verify them.
      verified: false,
      sourceLinked: input.tier !== 'sketch' && !!s.source,
      estimate: true,
      source: input.tier === 'sketch' ? null : s.source,
      generatedAt: input.tier === 'sketch' ? null : generatedAt,
      bookingUrl: input.tier === 'concierge'
        ? 'https://www.google.com/maps/search/' + encodeURIComponent(s.name + ' ' + input.city) : null,
    }));
    days.push({
      day: d + 1,
      date: input.startDate ? addDays(input.startDate, d) : null,
      stops: timed,
      rainBackup: input.tier === 'sketch' ? null : (tokyo ? RAIN_BACKUPS.tokyo : RAIN_BACKUPS.generic),
    });
  }

  const budget = computeBudget(input, days);
  return {
    input, days, budget, generatedAt,
    restaurants: input.tier === 'concierge' && tokyo ? RESTAURANTS : [],
    restaurantNote: input.tier === 'concierge' && !tokyo
      ? 'Generic dining guidance for ' + input.city + ': try the main market and neighborhood food streets; no restaurant has been matched or verified for this city yet.'
      : null,
    disclaimer: input.tier === 'sketch'
      ? 'Estimates, not verified. Hours and prices can change — check before you go.'
      : 'Source-linked, not live-verified: official source links are provided and this plan was generated at ' +
        generatedAt + ', but hours/prices were not fetched or confirmed in real time and remain estimates. Weather via Open-Meteo.',
  };
}

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function computeBudget(input, days) {
  const tickets = days.reduce((sum, d) => sum + d.stops.reduce((s, x) => s + (x.cost || 0), 0), 0);
  const foodPerDay = /food|吃|美食/i.test(input.preferences) ? 55 : 40;
  const food = foodPerDay * input.days;
  const transport = 8 * input.days;
  const stay = 70 * Math.max(0, input.days - 1) + (input.days === 1 ? 0 : 0);
  const total = tickets + food + transport + stay;
  const over = total - input.budget;
  return {
    tickets, food, transport, stay, total,
    budget: input.budget, remaining: input.budget - total, over: Math.max(0, over),
    cuts: over > 0 ? [
      'Drop one paid attraction per day (saves roughly $10–25/day, estimate).',
      'Swap one restaurant meal for market / convenience-store food (estimate).',
      'Stay one stop further from the center on the metro line (estimate).',
    ] : [],
  };
}

function icsEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

function contentHash(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    h1 = Math.imul(h1 ^ str.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + str.charCodeAt(i), 31) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function buildIcs(plan, now) {
  const stamp = (now instanceof Date ? now : new Date()).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WanderTailor//EN'];
  plan.days.forEach(d => {
    const date = (d.date || addDays(new Date().toISOString().slice(0, 10), d.day - 1)).replace(/-/g, '');
    d.stops.forEach((s, i) => {
      const hh = s.time.slice(0, 2);
      lines.push('BEGIN:VEVENT',
        'UID:wandertailor-' + contentHash(JSON.stringify([plan.input.city, plan.input.anchors, plan.input.startDate, plan.input.tier, date, d.day, i, s.name, s.time])) + '-' + i + '@wandertailor.local',
        'DTSTAMP:' + stamp,
        'DTSTART:' + date + 'T' + hh + '0000',
        'SUMMARY:' + icsEscape(s.name + ' (' + plan.input.city + ')'),
        'DESCRIPTION:' + icsEscape('Hours: ' + s.hours + (s.estimate ? ' (estimate, not verified)' : '') +
          (s.source ? ' Source: ' + s.source.url : '')),
        'END:VEVENT');
    });
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

const api = { escapeHtml, safeUrl, normalizeInput, validIsoDate, generateItinerary, computeBudget, buildIcs, icsEscape, addDays, TOKYO };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.WanderCore = api;
