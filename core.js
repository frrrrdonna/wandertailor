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
  { name: 'Tokyo Tower', aliases: ['东京电视台', '東京タワー'], area: 'Minato', cost: 9, hours: '9:00–22:30', tag: 'landmark', pref: 16,
    source: { name: 'Tokyo Tower official', url: 'https://www.tokyotower.co.jp/en/' } },
  { name: 'Zojo-ji Temple', area: 'Minato', cost: 0, hours: '9:00–17:00', tag: 'culture', pref: 10,
    source: { name: 'Zojo-ji official', url: 'https://www.zojoji.or.jp/en/' } },
  { name: 'Tsukiji Outer Market', area: 'Chuo', cost: 25, hours: '5:00–14:00', tag: 'food', pref: 9,
    source: { name: 'Tsukiji Outer Market', url: 'https://www.tsukiji.or.jp/english/' } },
  { name: 'teamLab Planets', area: 'Toyosu', cost: 26, hours: '9:00–22:00', tag: 'art', pref: 13,
    source: { name: 'teamLab Planets official', url: 'https://www.teamlab.art/e/planets/' } },
  { name: 'Senso-ji Temple', area: 'Asakusa', cost: 0, hours: '6:00–17:00', tag: 'culture', pref: 10,
    source: { name: 'Senso-ji official', url: 'https://www.senso-ji.jp/english/' } },
  { name: 'Ueno Park & museums', area: 'Ueno', cost: 7, hours: '9:30–17:00', tag: 'culture', pref: 13,
    source: { name: 'Tokyo National Museum', url: 'https://www.tnm.jp/?lang=en' } },
  { name: 'Meiji Jingu', area: 'Harajuku', cost: 0, hours: 'sunrise–sunset', tag: 'nature', pref: 10,
    source: { name: 'Meiji Jingu official', url: 'https://www.meijijingu.or.jp/en/' } },
  { name: 'Shibuya Crossing & Sky', area: 'Shibuya', cost: 15, hours: '10:00–22:30', tag: 'landmark', pref: 16,
    source: { name: 'Shibuya Sky official', url: 'https://www.shibuya-scramble-square.com/sky/' } },
  { name: 'Shinjuku Gyoen', area: 'Shinjuku', cost: 4, hours: '9:00–16:30', tag: 'nature', pref: 10,
    source: { name: 'Shinjuku Gyoen (env. ministry)', url: 'https://fng.or.jp/shinjuku/en/' } },
  { name: 'Akihabara arcades', area: 'Akihabara', cost: 15, hours: '10:00–22:00', tag: 'shopping', pref: 15,
    source: { name: 'Go Tokyo guide', url: 'https://www.gotokyo.org/en/' } },
  { name: 'Ginza', aliases: ['银座'], area: 'Chuo', cost: 0, hours: 'open all day', tag: 'shopping', pref: 15,
    source: { name: 'Go Tokyo Ginza', url: 'https://www.gotokyo.org/en/destinations/central-tokyo/ginza/index.html' } },
  { name: 'Imperial Palace East Gardens', aliases: ['皇居东御苑', '皇居'], area: 'Chiyoda', cost: 0, hours: '9:00–16:30', tag: 'nature', pref: 10,
    source: { name: 'Imperial Household Agency', url: 'https://www.kunaicho.go.jp/e-about/facilities/higashigyoen.html' } },
  { name: 'Harajuku Takeshita Street', aliases: ['原宿竹下通', '竹下通'], area: 'Harajuku', cost: 10, hours: 'daytime', tag: 'shopping', pref: 14,
    source: { name: 'Go Tokyo Harajuku', url: 'https://www.gotokyo.org/en/destinations/western-tokyo/harajuku/index.html' } },
  { name: 'Yanaka Ginza', aliases: ['谷中银座'], area: 'Yanaka', cost: 10, hours: 'daytime', tag: 'food', pref: 15,
    source: { name: 'Go Tokyo Yanaka', url: 'https://www.gotokyo.org/en/destinations/northern-tokyo/yanaka/index.html' } },
  { name: 'Nakameguro', aliases: ['中目黑'], area: 'Meguro', cost: 0, hours: 'open all day', tag: 'nature', pref: 16,
    source: { name: 'Go Tokyo Nakameguro', url: 'https://www.gotokyo.org/en/destinations/southern-tokyo/nakameguro/index.html' } },
  { name: 'Odaiba Seaside Park', aliases: ['台场海滨公园', '台场'], area: 'Odaiba', cost: 0, hours: 'open all day', tag: 'viewpoint', pref: 18,
    source: { name: 'Go Tokyo Odaiba', url: 'https://www.gotokyo.org/en/destinations/southern-tokyo/odaiba/index.html' } },
];

/* Curated New York seed data. Prices/hours are estimates; sources are official links. */
const NYC = [
  { name: 'Statue of Liberty', aliases: ['自由女神像', '自由女神'], area: 'Liberty Island', zone: 'harbor', cost: 25, hours: '9:00–17:00', tag: 'landmark', pref: 9,
    source: { name: 'Statue of Liberty NPS', url: 'https://www.nps.gov/stli/index.htm' } },
  { name: 'Central Park', aliases: ['中央公园'], area: 'Manhattan', zone: 'uptown', cost: 0, hours: '6:00–1:00', tag: 'nature', pref: 10,
    source: { name: 'Central Park Conservancy', url: 'https://www.centralparknyc.org/' } },
  { name: 'The Metropolitan Museum of Art', aliases: ['大都会博物馆', '大都会艺术博物馆', 'Met Museum'], area: 'Upper East Side', zone: 'uptown', cost: 30, hours: '10:00–17:00', tag: 'culture', pref: 13,
    source: { name: 'The Met official', url: 'https://www.metmuseum.org/' } },
  { name: 'Brooklyn Bridge', aliases: ['布鲁克林大桥'], area: 'Brooklyn Heights', zone: 'harbor', cost: 0, hours: 'open all day', tag: 'landmark', pref: 16,
    source: { name: 'NYC DOT Brooklyn Bridge', url: 'https://www.nyc.gov/html/dot/html/infrastructure/brooklyn-bridge.shtml' } },
  { name: 'Times Square', aliases: ['时代广场', '時報廣場'], area: 'Midtown', zone: 'midtown', cost: 0, hours: 'open all day', tag: 'landmark', pref: 18,
    source: { name: 'Times Square Alliance', url: 'https://www.timessquarenyc.org/' } },
  { name: '9/11 Memorial & Museum', aliases: ['911纪念馆', '9/11纪念馆', '世贸中心纪念馆'], area: 'Financial District', zone: 'harbor', cost: 33, hours: '9:00–19:00', tag: 'culture', pref: 13,
    source: { name: '9/11 Memorial official', url: 'https://www.911memorial.org/' } },
  { name: 'The High Line', aliases: ['高线公园', '高架公园'], area: 'Chelsea', zone: 'chelsea', cost: 0, hours: '7:00–22:00', tag: 'nature', pref: 16,
    source: { name: 'The High Line official', url: 'https://www.thehighline.org/' } },
  { name: 'Chelsea Market', aliases: ['切尔西市场'], area: 'Chelsea', zone: 'chelsea', cost: 25, hours: '7:00–22:00', tag: 'food', pref: 9,
    source: { name: 'Chelsea Market official', url: 'https://www.chelseamarket.com/' } },
  { name: 'Brooklyn Museum', aliases: ['布鲁克林博物馆'], area: 'Prospect Heights', zone: 'brooklyn', cost: 20, hours: '11:00–18:00', tag: 'culture', pref: 13,
    source: { name: 'Brooklyn Museum official', url: 'https://www.brooklynmuseum.org/' } },
  { name: 'Roosevelt Island Tramway', aliases: ['罗斯福岛缆车', '罗斯福岛'], area: 'Roosevelt Island', zone: 'uptown', cost: 3, hours: '6:00–2:00', tag: 'landmark', pref: 12,
    source: { name: 'Roosevelt Island Tram', url: 'https://rioc.ny.gov/302/Tram' } },
  { name: 'Grand Central Terminal', aliases: ['中央车站', '大中央车站'], area: 'Midtown East', zone: 'midtown', cost: 0, hours: '5:30–2:00', tag: 'landmark', pref: 12,
    source: { name: 'Grand Central official', url: 'https://grandcentralterminal.com/' } },
  { name: 'Top of the Rock', aliases: ['洛克菲勒观景台', '岩石之巅'], area: 'Rockefeller Center', zone: 'midtown', cost: 40, hours: '9:00–23:00', tag: 'viewpoint', pref: 18,
    source: { name: 'Top of the Rock official', url: 'https://www.rockefellercenter.com/attractions/top-of-the-rock-observation-deck/' } },
  { name: 'Fifth Avenue', aliases: ['第五大道'], area: 'Midtown', zone: 'midtown', cost: 0, hours: 'open all day', tag: 'shopping', pref: 11,
    source: { name: 'Fifth Avenue Association', url: 'https://fifthavenue.nyc/' } },
  { name: 'Rockefeller Center', aliases: ['洛克菲勒中心'], area: 'Midtown', zone: 'midtown', cost: 0, hours: 'open all day', tag: 'landmark', pref: 14,
    source: { name: 'Rockefeller Center official', url: 'https://www.rockefellercenter.com/' } },
  { name: 'Ellis Island', aliases: ['埃利斯岛'], area: 'New York Harbor', zone: 'harbor', cost: 0, hours: '9:00–17:00', tag: 'culture', pref: 11,
    source: { name: 'Ellis Island NPS', url: 'https://www.nps.gov/elis/index.htm' } },
  { name: 'Wall Street', aliases: ['华尔街'], area: 'Financial District', zone: 'harbor', cost: 0, hours: 'open all day', tag: 'landmark', pref: 15,
    source: { name: 'NYC Tourism Wall Street', url: 'https://www.nyctourism.com/new-york/manhattan/financial-district/' } },
  { name: 'American Museum of Natural History', aliases: ['美国自然历史博物馆', '自然历史博物馆'], area: 'Upper West Side', zone: 'uptown', cost: 28, hours: '10:00–17:30', tag: 'culture', pref: 14,
    source: { name: 'AMNH official', url: 'https://www.amnh.org/' } },
];

const RAIN_BACKUPS = {
  tokyo: 'Rain backup: teamLab Planets or Tokyo National Museum (indoor), then a department-store food hall.',
  nyc: 'Rain backup: The Met or 9/11 Memorial & Museum (indoor), then Chelsea Market for food.',
};

const RESTAURANTS = {
  tokyo: [
    { name: 'Standing sushi near Tsukiji', note: 'Budget-friendly, fast turnover', cost: 18 },
    { name: 'Ramen street (Tokyo Station)', note: 'Many regional styles in one place', cost: 14 },
    { name: 'Izakaya alley, Yurakucho', note: 'Evening small plates under the tracks', cost: 30 },
  ],
  nyc: [
    { name: 'Chelsea Market food hall', note: 'Many vendors, easy group choice', cost: 25 },
    { name: 'Katz’s Delicatessen (Lower East Side)', note: 'Classic pastrami, expect a queue', cost: 28 },
    { name: 'Joe’s Pizza (Greenwich Village)', note: 'By-the-slice New York staple', cost: 12 },
  ],
};

function resolveCity(city) {
  const c = String(city || '').trim().toLowerCase();
  if (/tokyo|东京|東京/.test(c)) return 'tokyo';
  // Lan's 美国 input means the New York trip in this product; map it to NYC data.
  if (/new york|nyc|manhattan|纽约|紐約|美国|美國/.test(c)) return 'nyc';
  return 'generic';
}
function isTokyo(city) { return resolveCity(city) === 'tokyo'; }

/* Preferred start hour by activity type: sunset in the evening, markets in
   the morning, food streets at meal times, museums in the daytime. */
function preferredHour(stop) {
  if (typeof stop.pref === 'number') return stop.pref;
  const text = (stop.name + ' ' + stop.hours + ' ' + stop.tag).toLowerCase();
  if (/sunset|night|evening|izakaya/.test(text) && !/food street|market/.test(text)) return 18;
  if (/market|bakery|breakfast/.test(text)) return 9;
  if (/food street|food hall|restaurant|ramen|sushi/.test(text)) return 12;
  if (/museum|gallery|art/.test(text)) return 13;
  if (/park|garden|shrine|temple|nature/.test(text)) return 10;
  if (/shopping|arcade|akihabara/.test(text)) return 15;
  if (/viewpoint|sky|tower|rock/.test(text)) return 16;
  return 10;
}

function slotTimes(pace, count) {
  const base = pace === 'packed' ? [9, 11, 13, 16, 18]
    : pace === 'balanced' ? [9, 12, 15, 18]
    : [10, 14, 18];
  if (count <= base.length) return base.slice(0, count);
  const extra = [];
  for (let h = 9; extra.length < count - base.length && h <= 21; h++) {
    if (!base.includes(h)) extra.push(h);
  }
  return base.concat(extra).sort((a, b) => a - b).slice(0, count);
}

/* Assign each stop the slot closest to its preferred hour (most constrained
   first), then present the day in chronological order. */
function scheduleDay(stops, pace) {
  const slots = slotTimes(pace, stops.length);
  if (stops.length && stops.every(s => typeof s.routeOrder === 'number')) {
    return stops.slice().sort((a, b) => a.routeOrder - b.routeOrder)
      .map((s, i) => ({ ...s, time: String(slots[i]).padStart(2, '0') + ':00' }));
  }
  const order = stops.map((s, i) => ({ s, i, pref: preferredHour(s) }))
    .sort((a, b) => Math.abs(b.pref - 13) - Math.abs(a.pref - 13));
  const taken = new Set();
  const assigned = new Array(stops.length);
  for (const item of order) {
    let best = null;
    for (const slot of slots) {
      if (taken.has(slot)) continue;
      if (best === null || Math.abs(slot - item.pref) < Math.abs(best - item.pref)) best = slot;
    }
    taken.add(best);
    assigned[item.i] = { ...item.s, time: String(best).padStart(2, '0') + ':00', _slot: best };
  }
  return assigned.sort((a, b) => a._slot - b._slot).map(({ _slot, ...s }) => s);
}

function stopsPerDay(pace) { return pace === 'packed' ? 5 : pace === 'balanced' ? 4 : 3; }

/* Social-guide search entrances. Real user guides live on these platforms;
   we link to search results instead of inventing itinerary content. */
function guideLinks(input, cityKey) {
  const cityName = cityKey === 'nyc' ? '纽约' : cityKey === 'tokyo' ? '东京' : input.city;
  const kw = encodeURIComponent(cityName + '旅游攻略');
  return [
    { name: '小红书攻略', url: 'https://www.xiaohongshu.com/search_result?keyword=' + kw },
    { name: '马蜂窝攻略', url: 'https://www.mafengwo.cn/search/q.php?q=' + kw },
    { name: '携程攻略', url: 'https://you.ctrip.com/searchsite/?query=' + kw },
  ];
}

/* New York routes by neighborhood, following common real-guide partitioning. */
const NYC_ROUTES = [
  { zone: 'Midtown 中城', stops: ['Times Square', 'Fifth Avenue', 'Rockefeller Center', 'Grand Central Terminal', 'Top of the Rock'] },
  { zone: 'Harbor & Downtown 港湾下城', stops: ['Statue of Liberty', 'Ellis Island', '9/11 Memorial & Museum', 'Wall Street', 'Brooklyn Bridge'] },
  { zone: 'Central Park & Museums 中央公园+博物馆', stops: ['Central Park', 'The Metropolitan Museum of Art', 'American Museum of Natural History'] },
];

function pickRouteStops(routeStops, perDay, anchorNames) {
  if (routeStops.length <= perDay) {
    return routeStops.map((s, i) => ({ ...s, routeOrder: i }));
  }
  const chosen = new Set();
  routeStops.forEach((s, i) => { if (anchorNames.includes(s.name)) chosen.add(i); });
  chosen.add(routeStops.length - 1); // keep the sunset finale
  for (let i = 0; i < routeStops.length && chosen.size < perDay; i++) chosen.add(i);
  return routeStops.filter((_, i) => chosen.has(i))
    .map((s, i) => ({ ...s, routeOrder: i }));
}

function generateItinerary(rawInput, now) {
  const input = normalizeInput(rawInput);
  const generatedAt = (now instanceof Date ? now : new Date()).toISOString();
  const perDay = stopsPerDay(input.pace);
  const cityKey = resolveCity(input.city);
  const curated = cityKey === 'tokyo' ? TOKYO : cityKey === 'nyc' ? NYC : [];
  const known = curated.length > 0;
  const pool = curated.slice();

  // Anchor-first: matching curated stops (incl. Chinese aliases) keep their
  // source; unknown anchors are the user's own must-visit, kept as-is.
  const anchorStops = [];
  for (const a of input.anchors) {
    const needle = a.toLowerCase();
    const hit = pool.find(p => [p.name].concat(p.aliases || []).some(n =>
      n.toLowerCase().includes(needle) || needle.includes(n.toLowerCase())));
    if (hit) {
      anchorStops.push({ ...hit, anchor: true, pref: /sunset/i.test(hit.name) ? 18 : Math.min(preferredHour(hit), 10) });
      pool.splice(pool.indexOf(hit), 1);
    } else anchorStops.push({ name: a, area: input.city, cost: null, hours: 'check official site', tag: 'anchor', anchor: true, pref: 9, source: null });
  }
  if (/food|吃|美食/i.test(input.preferences)) {
    pool.sort((x, y) => (y.tag === 'food') - (x.tag === 'food'));
  }

  const anchorNames = anchorStops.map(s => s.name);
  const dayPlans = []; // {zone, stops[]}
  if (cityKey === 'nyc') {
    const byName = Object.fromEntries(curated.map(s => [s.name, s]));
    let routes = NYC_ROUTES.map(r => ({
      zone: r.zone,
      stops: r.stops.map(n => {
        const base = byName[n];
        const anch = anchorStops.find(a => a.name === n);
        return anch || base;
      }),
    }));
    const used = new Set(routes.flatMap(r => r.stops.map(s => s.name)));
    // Anchors outside the three routes get their own first slot of day 1.
    const extraAnchors = anchorStops.filter(a => !used.has(a.name));
    if (input.days < routes.length) {
      const anchorRoute = routes.findIndex(r => r.stops.some(s => anchorNames.includes(s.name)));
      const order = routes.map((_, i) => i).sort((a, b) =>
        (a === anchorRoute ? -1 : b === anchorRoute ? 1 : a - b));
      routes = order.slice(0, input.days).map(i => routes[i]);
    }
    routes.slice(0, input.days).forEach(r =>
      dayPlans.push({ zone: r.zone, stops: pickRouteStops(r.stops, perDay, anchorNames) }));
    if (extraAnchors.length && dayPlans.length) {
      dayPlans[0].stops = extraAnchors.concat(dayPlans[0].stops).slice(0, Math.max(perDay, extraAnchors.length));
    }
    // Days beyond the researched routes: remaining curated stops only, no filler.
    const rest = pool.filter(s => !used.has(s.name));
    while (dayPlans.length < input.days) {
      dayPlans.push({ zone: rest.length ? 'More curated stops 更多精选' : null,
        stops: rest.splice(0, perDay) });
    }
  } else {
    // Tokyo: curated pool by preferred hour. Unknown city: anchors only.
    const anchorsByDay = Array.from({ length: input.days }, () => []);
    anchorStops.forEach((stop, i) => {
      let dayIdx = Math.min(input.days - 1, Math.floor(i * input.days / anchorStops.length));
      while (dayIdx < input.days - 1 && anchorsByDay[dayIdx].length >= perDay) dayIdx++;
      anchorsByDay[dayIdx].push(stop);
    });
    for (let d = 0; d < input.days; d++) {
      const stops = anchorsByDay[d].slice();
      while (known && stops.length < perDay && pool.length) {
        const slots = slotTimes(input.pace, perDay);
        const uncovered = slots.filter(slot =>
          !stops.some(s => Math.abs(preferredHour(s) - slot) <= 1));
        let bestIdx = 0, bestScore = Infinity;
        pool.forEach((cand, idx) => {
          const targets = uncovered.length ? uncovered : slots;
          const pref = preferredHour(cand);
          const score = Math.min(...targets.map(t =>
            Math.abs(pref - t) * 10 +
            (t >= 18 && pref < 15 ? 40 : 0) +
            (pref <= 9 && t >= 15 ? 40 : 0))) + idx * 0.01;
          if (score < bestScore) { bestScore = score; bestIdx = idx; }
        });
        stops.push(pool.splice(bestIdx, 1)[0]);
      }
      dayPlans.push({ zone: null, stops });
    }
  }

  const plannedNames = new Set(dayPlans.flatMap(p => p.stops.map(s => s.name)));
  for (let i = pool.length - 1; i >= 0; i--) {
    if (plannedNames.has(pool[i].name)) pool.splice(i, 1);
  }
  const days = dayPlans.map((plan, d) => {
    const stops = plan.stops.slice();
    // Swap a badly-timed stop for a pool candidate that fits (curated only).
    for (let guard = 0; guard < 2 && stops.length; guard++) {
      const scheduled = scheduleDay(stops, input.pace);
      const badIdx = scheduled.findIndex(s => !s.anchor &&
        ((s.time >= '18:00' && preferredHour(s) < 15) ||
         (s.time >= '15:00' && preferredHour(s) <= 9)));
      if (badIdx < 0) break;
      const bad = scheduled[badIdx];
      const candIdx = pool.findIndex(c => bad.time >= '18:00' ? preferredHour(c) >= 16 : preferredHour(c) >= 12);
      if (candIdx < 0) break;
      const [cand] = pool.splice(candIdx, 1);
      const origIdx = stops.findIndex(s => s.name === bad.name);
      pool.push(stops[origIdx]);
      stops[origIdx] = cand;
    }
    const timed = scheduleDay(stops, input.pace).map(s => ({
      ...s,
      verified: false,
      sourceLinked: input.tier !== 'sketch' && !!s.source,
      estimate: true,
      source: input.tier === 'sketch' ? null : s.source,
      generatedAt: input.tier === 'sketch' ? null : generatedAt,
      bookingUrl: input.tier === 'concierge'
        ? 'https://www.google.com/maps/search/' + encodeURIComponent(s.name + ' ' + input.city) : null,
    }));
    return {
      day: d + 1,
      date: input.startDate ? addDays(input.startDate, d) : null,
      zone: plan.zone,
      stops: timed,
      rainBackup: input.tier === 'sketch' || !known ? null : RAIN_BACKUPS[cityKey],
    };
  });

  const budget = computeBudget(input, days);
  return {
    input, days, budget, generatedAt, cityKey,
    dataStatus: known ? 'curated' : 'building',
    notice: known ? null
      : input.city + ' 的精选数据建设中：这里只放你的必去锚点，不编造景点。先看下方攻略来源的真实游记，再回来生成。',
    guideLinks: guideLinks(input, cityKey),
    restaurants: input.tier === 'concierge' ? (RESTAURANTS[cityKey] || []) : [],
    restaurantNote: null,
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

const api = { escapeHtml, safeUrl, normalizeInput, validIsoDate, generateItinerary, computeBudget, buildIcs, icsEscape, addDays, resolveCity, guideLinks, TOKYO, NYC };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.WanderCore = api;
