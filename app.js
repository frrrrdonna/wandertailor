'use strict';
/* WanderTailor UI — renders core.js plans; weather via Open-Meteo public API with graceful fallback. */
(function () {
  const C = window.WanderCore;
  let tier = 'sketch';
  let lastPlan = null;
  let requestSeq = 0;

  document.querySelectorAll('.tier').forEach(btn => {
    btn.addEventListener('click', () => {
      tier = btn.dataset.tier;
      document.querySelectorAll('.tier').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  const form = document.getElementById('plan-form');
  const result = document.getElementById('result');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const input = Object.fromEntries(fd.entries());
    input.tier = tier;
    const seq = ++requestSeq;
    lastPlan = C.generateItinerary(input);
    const plan = lastPlan;
    let weather = null;
    let guidesState = { status: 'loading', guides: [] };
    render(plan, weather, guidesState);
    fetchGuides(plan.input.city, plan.input.anchors[0]).then(gs => {
      guidesState = gs;
      if (seq === requestSeq && lastPlan === plan) render(plan, weather, guidesState);
    });
    if (tier !== 'sketch') {
      weather = await fetchWeather(plan.input.city, plan.input.startDate, plan.input.days).catch(() => null);
      if (seq === requestSeq && lastPlan === plan) render(plan, weather, guidesState);
    }
  });

  async function fetchGuides(city, anchor) {
    try {
      const r = await fetch('/api/guides?city=' + encodeURIComponent(city) +
        '&anchor=' + encodeURIComponent(anchor || ''));
      if (!r.ok) return { status: 'error', guides: [] };
      const data = await r.json();
      const guides = Array.isArray(data.guides) ? data.guides : [];
      return { status: guides.length ? 'ok' : 'empty', guides };
    } catch {
      return { status: 'error', guides: [] };
    }
  }

  async function fetchWeather(city, startDate, days) {
    const geo = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' +
      encodeURIComponent(city)).then(r => r.json());
    const place = geo && geo.results && geo.results[0];
    if (!place) return null;
    const base = 'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude +
      '&longitude=' + place.longitude +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto';
    let fc = null;
    if (startDate) {
      fc = await fetch(base + '&start_date=' + startDate + '&end_date=' + C.addDays(startDate, days - 1))
        .then(r => r.json()).catch(() => null);
      if (!fc || !fc.daily || !fc.daily.time || !fc.daily.time.length) fc = null;
    }
    if (!fc) {
      fc = await fetch(base + '&forecast_days=7').then(r => r.json());
    }
    const dates = (fc.daily && fc.daily.time) || [];
    return { place: place.name, daily: fc.daily, checkedAt: new Date().toISOString(),
      forecastStart: dates[0] || null, forecastEnd: dates[dates.length - 1] || null,
      requestedStart: startDate || null };
  }

  function money(n) { return '$' + Math.round(n); }

  function render(plan, weather, guidesState) {
    const esc = C.escapeHtml;
    let html = '<section class="card"><h2>' + esc(plan.input.city) + ' · ' + plan.input.days +
      ' day(s) · ' + esc(plan.input.tier) + '</h2>';
    html += '<p class="disclaimer">' + esc(plan.disclaimer) + '</p>';
    if (plan.notice) html += '<p class="rain">' + esc(plan.notice) + '</p>';
    if (plan.guideLinks && plan.guideLinks.length) {
      html += '<div class="weather"><strong>攻略来源 · Real travel guides</strong><br>' +
        plan.guideLinks.map(g => {
          const u = C.safeUrl(g.url);
          return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(g.name) + '</a>' : '';
        }).filter(Boolean).join(' · ') +
        '<br><span class="src">下方条目来自 Wikivoyage 旅行指南实时搜索（中文优先）；真实游记点上方小红书/马蜂窝/携程入口看。本站行程只用精选真实景点+官方来源。</span>';
      if (!guidesState || guidesState.status === 'loading') {
        html += '<p class="src">正在 Wikivoyage 搜旅行指南…</p>';
      } else if (guidesState.status === 'ok') {
        html += '<ul>' + guidesState.guides.map(g => {
          const u = C.safeUrl(g.url);
          if (!u) return '';
          return '<li><a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(g.title) + '</a>' +
            (g.source ? ' <span class="src">' + esc(g.source) + '</span>' : '') +
            (g.snippet ? '<br><span class="src">' + esc(g.snippet) + '</span>' : '') + '</li>';
        }).filter(Boolean).join('') + '</ul>';
      } else if (guidesState.status === 'empty') {
        html += '<p class="src">Wikivoyage 没搜到相关指南，先点上方小红书/马蜂窝/携程入口看真实游记。</p>';
      } else {
        html += '<p class="src">Wikivoyage 搜索暂时失败，先点上方小红书/马蜂窝/携程入口看真实游记。</p>';
      }
      html += '</div>';
    }
    if (plan.input.constraints) html += '<p>Constraints noted: ' + esc(plan.input.constraints) + '</p>';

    if (plan.input.tier !== 'sketch') {
      if (weather && weather.daily && weather.daily.time && weather.daily.time.length) {
        const byDate = {};
        weather.daily.time.forEach((d, i) => { byDate[d] = i; });
        const tripDates = plan.days.map(d => d.date).filter(Boolean);
        const covered = tripDates.filter(d => d in byDate);
        html += '<div class="weather"><strong>Forecast — ' + esc(weather.place) + '</strong> ' +
          '<span class="src">Source: Open-Meteo · checked ' + esc(weather.checkedAt.slice(0, 16).replace('T', ' ')) + ' UTC · forecast ' +
          esc(weather.forecastStart || '') + ' to ' + esc(weather.forecastEnd || '') + '</span>';
        if (tripDates.length && !covered.length) {
          html += '<p>Forecast dates do not cover your trip dates (' + esc(tripDates[0]) + ' to ' +
            esc(tripDates[tripDates.length - 1]) + ') — shown for reference only, not matched to itinerary days.</p>';
        }
        html += '<ul>';
        const showDates = covered.length ? covered : weather.daily.time.slice(0, plan.input.days);
        showDates.forEach(d => {
          const i = byDate[d];
          html += '<li>' + esc(d) + ': ' + Math.round(weather.daily.temperature_2m_min[i]) + '–' +
            Math.round(weather.daily.temperature_2m_max[i]) + '°C, rain ' +
            (weather.daily.precipitation_probability_max[i] ?? '—') + '%</li>';
        });
        html += '</ul></div>';
      } else {
        html += '<p class="weather">Weather unavailable right now (Open-Meteo fetch failed) — plan still usable.</p>';
      }
    }

    plan.days.forEach(d => {
      html += '<h3>Day ' + d.day + (d.date ? ' · ' + esc(d.date) : '') +
        (d.zone ? ' · ' + esc(d.zone) : '') + '</h3>';
      if (!d.stops.length) html += '<p class="disclaimer">该城市精选数据建设中，这天先看上方攻略来源，不编造景点。</p>';
      html += '<ol class="stops">';
      d.stops.forEach(s => {
        html += '<li><span class="time">' + esc(s.time) + '</span> <strong>' + esc(s.name) + '</strong> ' +
          '<span class="area">' + esc(s.area) + '</span><br>' +
          'Hours ' + esc(s.hours) + ' · ' + (s.cost == null ? 'cost unknown' : money(s.cost)) +
          (s.estimate ? ' <span class="est">estimate, not verified</span>' : '');
        const src = s.source && C.safeUrl(s.source.url);
        if (src) html += '<br><a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">' +
          esc(s.source.name) + '</a> <span class="src">source linked · generated ' + esc((s.generatedAt || '').slice(0, 10)) + ' · not live-verified</span>';
        const book = s.bookingUrl && C.safeUrl(s.bookingUrl);
        if (book) html += ' · <a href="' + esc(book) + '" target="_blank" rel="noopener noreferrer">Map / booking search</a>';
        html += '</li>';
      });
      html += '</ol>';
      if (d.rainBackup) html += '<p class="rain">' + esc(d.rainBackup) + '</p>';
    });

    const b = plan.budget;
    html += '<h3>Budget (estimates)</h3><table>' +
      '<tr><td>Tickets</td><td>' + money(b.tickets) + '</td></tr>' +
      '<tr><td>Food</td><td>' + money(b.food) + '</td></tr>' +
      '<tr><td>Transport</td><td>' + money(b.transport) + '</td></tr>' +
      '<tr><td>Stay</td><td>' + money(b.stay) + '</td></tr>' +
      '<tr class="total"><td>Total vs ' + money(b.budget) + '</td><td>' + money(b.total) +
      ' (' + (b.remaining >= 0 ? money(b.remaining) + ' left' : money(b.over) + ' over') + ')</td></tr></table>';
    if (b.cuts.length) html += '<ul>' + b.cuts.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul>';

    if (plan.restaurantNote) {
      html += '<h3>Dining guidance</h3><p>' + esc(plan.restaurantNote) + '</p>';
    }
    if (plan.restaurants.length) {
      html += '<h3>Restaurant picks</h3><ul>' + plan.restaurants.map(r =>
        '<li><strong>' + esc(r.name) + '</strong> — ' + esc(r.note) + ' · ' + money(r.cost) +
        ' <span class="est">estimate</span></li>').join('') + '</ul>';
    }

    if (plan.input.tier !== 'sketch') {
      html += '<button type="button" id="ics-btn" class="primary">Download calendar (.ics)</button>';
    }
    html += '</section>';
    result.innerHTML = html;

    const btn = document.getElementById('ics-btn');
    if (btn) btn.addEventListener('click', () => {
      const blob = new Blob([C.buildIcs(lastPlan)], { type: 'text/calendar' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'wandertailor-' + plan.input.city.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.ics';
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  // Render demo preset immediately (Sketch) so first screen is useful.
  lastPlan = C.generateItinerary({ city: 'Tokyo', anchors: 'Tokyo Tower', budget: 1000, days: 3,
    preferences: 'food lover', pace: 'relaxed', tier: 'sketch' });
  const demoPlan = lastPlan;
  render(demoPlan, null, { status: 'loading', guides: [] });
  fetchGuides('Tokyo', 'Tokyo Tower').then(gs => {
    if (lastPlan === demoPlan) render(demoPlan, null, gs);
  });
})();
