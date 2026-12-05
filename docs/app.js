/* US Flight Delays 2025: Operations + Traveler dashboard.
   Reads pre-summarised counts from data/ and recalculates every KPI
   for the chosen filters, using the same definitions as the SQL views:
     On-time %          = on-time arrivals / operated (not cancelled or diverted)
     Cancellation rate  = cancelled / scheduled flights
     Avg delay when late = average arrival delay of flights 15+ min late */
(function () {
  "use strict";

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  const MON = MONTHS.map(m => m.slice(0, 3));
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const CAUSES = [
    ["m_late_aircraft", "Late-arriving aircraft"],
    ["m_carrier", "Airline operations"],
    ["m_nas", "Air traffic and airports"],
    ["m_weather", "Extreme weather"],
    ["m_security", "Security"]
  ];
  const CANCEL_CAUSES = [
    ["c_weather", "Weather"],
    ["c_carrier", "Airline operations"],
    ["c_nas", "Air traffic and airports"],
    ["c_security", "Security"]
  ];

  const D = { monthly: [], hourly: [], weekday: [], carriers: {}, airports: {}, meta: {} };
  const state = {
    view: "ops", page: "overview",
    ops: { month: 0, carrier: "", airport: "" },
    trav: { month: 0, airport: "" },
    sort: { airlines: ["onTime", 1], airports: ["depOnTime", 1] },
    airportSearch: ""
  };

  const $ = sel => document.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Formatting ---------- */
  const ok = x => typeof x === "number" && isFinite(x);
  const pct = (x, d = 1) => ok(x) ? (x * 100).toFixed(d) + "%" : "–";
  const pts = x => ok(x) ? (x * 100).toFixed(1) : "–";
  const int = n => ok(n) ? Math.round(n).toLocaleString("en-US") : "–";
  const big = n => !ok(n) ? "–" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : int(n);
  const mins = x => ok(x) ? Math.round(x) + " min" : "–";
  const hourLabel = h => h === 0 ? "12am" : h < 12 ? h + "am" : h === 12 ? "12pm" : (h - 12) + "pm";
  const carrierName = code => (D.carriers[code] || code)
    .replace(/\s+(Inc\.?|Co\.?|Corporation|LLC)$/i, "");
  const airportShort = code => {
    const a = D.airports[code];
    return a ? `${code} · ${a.city_state}` : code;
  };

  /* ---------- Data ---------- */
  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/);
    const head = lines[0].split(",");
    return lines.slice(1).map(line => {
      const v = line.split(",");
      const row = {};
      head.forEach((h, i) => { row[h] = (h === "carrier" || h === "origin") ? v[i] : +v[i]; });
      return row;
    });
  }

  function sum(rows) {
    const s = {};
    for (const r of rows) for (const k in r) if (typeof r[k] === "number") s[k] = (s[k] || 0) + r[k];
    return s;
  }

  function groupSum(rows, keyFn) {
    const map = new Map();
    for (const r of rows) {
      const k = keyFn(r);
      let s = map.get(k);
      if (!s) { s = {}; map.set(k, s); }
      for (const f in r) if (typeof r[f] === "number") s[f] = (s[f] || 0) + r[f];
    }
    return map;
  }

  function metrics(s) {
    return {
      flights: s.flights || 0,
      onTime: s.operated ? s.on_time / s.operated : NaN,
      cancel: s.flights ? s.cancelled / s.flights : NaN,
      avgLate: s.late ? s.late_min / s.late : NaN,
      late3h: s.operated ? s.late3h / s.operated : NaN,
      depOnTime: s.dep_ops ? s.dep_on_time / s.dep_ops : NaN
    };
  }

  // Month only applies to the monthly cube; hourly and weekday cubes cover all months.
  function select(cube, f, useMonth = true) {
    return cube.filter(r =>
      (!useMonth || !f.month || r.m === f.month) &&
      (!f.carrier || r.carrier === f.carrier) &&
      (!f.airport || r.origin === f.airport));
  }

  /* ---------- Charts ---------- */
  const ro = new ResizeObserver(entries => entries.forEach(e => e.target._draw && e.target._draw()));
  function mount(el, draw) { el._draw = () => draw(el.clientWidth, el.clientHeight); el._draw(); ro.observe(el); }

  // One plot, two y-axes: on-time % line on the left axis (50-100%), cancellation-rate
  // columns on the right axis (0% to a round maximum). Both share the same five gridlines.
  // The selected month (from the filter, or a click on the chart) is highlighted in amber.
  function monthChart(el, data, { selected = 0, onPick } = {}) {
    mount(el, (W, H) => {
      const narrow = W < 520;
      const L = 46, R = narrow ? 40 : 46, T = 30, B = 24;
      const PH = H - T - B;
      const cw = (W - L - R) / 12, x = i => L + (i + 0.5) * cw, bw = Math.max(4, cw * 0.5);
      const yOn = v => T + PH - (v - 0.5) / 0.5 * PH;               // left axis: 50%..100%
      const rawMax = Math.max(0, ...data.map(d => (ok(d.cancel) ? d.cancel : 0)));
      const rTop = Math.max(0.05, Math.ceil(rawMax * 2 / 0.05) * 0.05); // right axis: bars use at most half the height
      const yC = v => T + PH - v / rTop * PH;
      const sel = selected ? selected - 1 : -1;
      const valid = data.map((d, i) => [i, d.onTime]).filter(p => ok(p[1]));
      const worst = valid.reduce((a, b) => (b[1] < a[1] ? b : a), valid[0] || [0, NaN]);
      const maxIdx = data.reduce((a, d, i) => (ok(d.cancel) && d.cancel > (data[a].cancel || 0) ? i : a), 0);
      let s = "";
      if (sel >= 0) s += `<rect x="${L + sel * cw}" y="${T - 6}" width="${cw}" height="${PH + 12}" rx="6" fill="var(--surf2)"/>`;
      // Shared gridlines, labelled on both sides
      for (let k = 0; k <= 5; k++) {
        const gy = T + PH - k / 5 * PH;
        s += `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" stroke="var(--line)"/>`;
        s += `<text x="${L - 8}" y="${gy + 4}" text-anchor="end" style="fill:var(--good)">${50 + k * 10}%</text>`;
        s += `<text x="${W - R + 8}" y="${gy + 4}" text-anchor="start">${+(rTop * k / 5 * 100).toFixed(1)}%</text>`;
      }
      s += `<text x="2" y="${T - 14}" text-anchor="start" style="fill:var(--good)">On time</text>`;
      s += `<text x="${W - 2}" y="${T - 14}" text-anchor="end">Cancelled</text>`;
      // Cancellation columns (behind the line)
      data.forEach((d, i) => {
        if (!ok(d.cancel)) return;
        const fill = i === sel ? "var(--warn)" : "var(--mut)";
        const op = i === sel ? 1 : (sel >= 0 ? 0.3 : 0.5);
        s += `<rect x="${x(i) - bw / 2}" y="${yC(d.cancel)}" width="${bw}" height="${Math.max(1, T + PH - yC(d.cancel))}" rx="2" fill="${fill}" opacity="${op}"/>`;
      });
      // On-time line
      const line = valid.map(([i, v]) => `${x(i).toFixed(1)},${yOn(v).toFixed(1)}`).join(" ");
      if (line) s += `<polyline points="${line}" fill="none" stroke="var(--good)" stroke-width="2.5" stroke-linejoin="round"/>`;
      valid.forEach(([i, v]) => { s += `<circle cx="${x(i)}" cy="${yOn(v)}" r="${i === sel ? 6 : 3}" fill="${i === sel ? "var(--warn)" : "var(--good)"}"/>`; });
      // Value labels only for the selected month.
      if (sel >= 0) {
        const anchor = sel === 0 ? "start" : sel === 11 ? "end" : "middle";
        const lx = sel === 0 ? x(sel) - bw / 2 : sel === 11 ? x(sel) + bw / 2 : x(sel);
        const onV = data[sel].onTime, cV = data[sel].cancel;
        if (ok(onV)) s += `<text class="lbl" x="${lx}" y="${yOn(onV) - 12}" text-anchor="${anchor}">${pct(onV, 0)}</text>`;
        if (ok(cV)) s += `<text class="lbl" x="${lx}" y="${yC(cV) - 7}" text-anchor="${anchor}">${pct(cV)}</text>`;
      }
      const step = narrow ? 2 : 1;
      data.forEach((d, i) => {
        if (i % step === 0 || i === sel) s += `<text x="${x(i)}" y="${H - 4}" text-anchor="middle"${i === sel ? ' style="fill:var(--ink);font-weight:600"' : ""}>${MON[i]}</text>`;
      });
      data.forEach((d, i) => {
        s += `<rect class="hit" data-i="${i}" x="${L + i * cw}" y="0" width="${cw}" height="${H}" fill="transparent" style="cursor:${onPick ? "pointer" : "default"}"><title>${MONTHS[i]}: ${pct(d.onTime)} on time, ${pct(d.cancel)} cancelled</title></rect>`;
      });
      el.innerHTML = `<svg role="img" aria-label="On-time percentage (left axis) and cancellation rate (right axis) by month">${s}</svg>`;
      if (onPick) el.querySelectorAll(".hit").forEach(r => r.addEventListener("click", () => onPick(+r.dataset.i + 1)));
    });
  }

  // Columns for on-time % by hour. min..1 scale; highlights best and worst.
  function hourChart(el, items) {
    mount(el, (W, H) => {
      const L = 56, R = 8, T = 22, B = 42;
      const vals = items.map(d => d.v).filter(ok);
      const lo = Math.max(0, Math.floor((Math.min(...vals) - 0.08) * 10) / 10);
      const y = v => T + (H - T - B) - (v - lo) / (1 - lo) * (H - T - B);
      const n = items.length, cw = (W - L - R) / n, bw = Math.min(56, Math.max(3, cw * 0.7));
      const best = items.reduce((a, d) => (d.v > a.v ? d : a), items[0]);
      const worst = items.reduce((a, d) => (d.v < a.v ? d : a), items[0]);
      let s = "";
      [lo, (lo + 1) / 2, 1].forEach(g => {
        s += `<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" stroke="var(--line)"/>`;
        s += `<text x="${L - 6}" y="${y(g) + 4}" text-anchor="end">${Math.round(g * 100)}%</text>`;
      });
      // Axis titles
      const midY = (T + H - B) / 2;
      s += `<text x="12" y="${midY}" text-anchor="middle" transform="rotate(-90 12 ${midY})">On time</text>`;
      s += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">Scheduled departure time</text>`;
      const step = cw < 26 ? 3 : cw < 40 ? 2 : 1;
      items.forEach((d, i) => {
        const cx = L + (i + 0.5) * cw;
        const isBest = d === best, isWorst = d === worst && n > 1;
        const col = isWorst ? "var(--warn)" : "var(--good)";
        const op = isBest || isWorst ? 1 : 0.45;
        s += `<rect x="${cx - bw / 2}" y="${y(d.v)}" width="${bw}" height="${Math.max(1, y(lo) - y(d.v))}" rx="2" fill="${col}" opacity="${op}"><title>${hourLabel(d.h)}: ${pct(d.v)} on time (${int(d.n)} flights)</title></rect>`;
        if (isBest || isWorst) s += `<text class="lbl" x="${cx}" y="${y(d.v) - 6}" text-anchor="middle">${pct(d.v, 0)}</text>`;
        if (i % step === 0) s += `<text x="${cx}" y="${H - B + 18}" text-anchor="middle">${hourLabel(d.h)}</text>`;
      });
      el.innerHTML = `<svg role="img" aria-label="On-time percentage by scheduled departure hour">${s}</svg>`;
    });
  }

  function barList(items, { max, base = 0, fmt = pct, cls } = {}) {
    const top = (max || Math.max(...items.map(d => d.v).filter(ok), 0.0001)) - base;
    return `<div class="bars">${items.map(d => `
      <div class="bar"><span>${esc(d.label)}</span>
        <span class="track"><span class="fill ${d.cls || cls || ""}" style="width:${ok(d.v) ? Math.max(2, (d.v - base) / top * 100) : 0}%"></span></span>
        <span class="v">${d.display != null ? esc(d.display) : fmt(d.v)}</span></div>`).join("")}</div>`;
  }

  /* ---------- Shared calculations ---------- */
  function byMonth(rows) {
    const g = groupSum(rows, r => r.m);
    return MONTHS.map((_, i) => metrics(g.get(i + 1) || {}));
  }

  // On-time % by departure hour. Uses the airport x month x hour file when a month is
  // picked and no airline is filtered (that file has no airline column); otherwise the
  // full-year file. The result's monthApplied flag says which was used.
  function byHour(f) {
    const useMonth = !!(f.month && !f.carrier && D.hourlyMonth);
    const rows = useMonth
      ? D.hourlyMonth.filter(r => r.m === f.month && (!f.airport || r.origin === f.airport))
      : select(D.hourly, f, false);
    const total = rows.reduce((a, r) => a + r.flights, 0);
    const g = groupSum(rows, r => r.h);
    const out = [...g.entries()]
      .filter(([, s]) => s.operated >= Math.max(15, total * 0.004))   // skip hours with too few flights
      .map(([h, s]) => ({ h, v: s.on_time / s.operated, n: s.flights }))
      .sort((a, b) => a.h - b.h);
    out.monthApplied = useMonth;
    return out;
  }

  // First hour in the preference list that has data, e.g. 6am, else 5am, else 7am.
  function hourNear(hours, prefs) {
    for (const h of prefs) { const d = hours.find(x => x.h === h); if (d && ok(d.v)) return d; }
    return null;
  }

  function scopeText(f) {
    const parts = [];
    parts.push(f.month ? MONTHS[f.month - 1] + " 2025" : "All of 2025");
    if (f.carrier) parts.push(carrierName(f.carrier));
    if (f.airport) parts.push("from " + airportShort(f.airport));
    return parts.join(" · ");
  }

  const minSample = f => (f.month ? 100 : 1000);

  /* ---------- Operations pages ---------- */
  const OPS = {
    overview(f) {
      const rows = select(D.monthly, f);
      const m = metrics(sum(rows));
      const months = byMonth(select(D.monthly, { ...f, month: 0 }));
      const late = 1 - m.onTime;
      const oneIn = ok(late) && late > 0 ? Math.max(2, Math.round(1 / late)) : null;
      const validMonths = months.map((d, i) => [i, d.onTime]).filter(p => ok(p[1]));
      const worst = validMonths.reduce((a, b) => (b[1] < a[1] ? b : a), validMonths[0] || [0, NaN]);
      const head = oneIn
        ? (f.month ? `1 in ${oneIn} flights arrived late in ${MONTHS[f.month - 1]}`
          : `1 in ${oneIn} flights arrived late in 2025, and ${MONTHS[worst[0]]} was the pressure point`)
        : "No flights match these filters";
      return {
        html: `
        <h1>${esc(head)}</h1>
        <p class="scope">${esc(scopeText(f))}</p>
        <div class="kpis">
          <div class="kpi"><b>${big(m.flights)}</b><span>Domestic flights, 14 reporting airlines</span></div>
          <div class="kpi"><b style="color:var(--good)">${pct(m.onTime)}</b><span>Arrived on time</span></div>
          <div class="kpi"><b style="color:var(--bad)">${pct(m.cancel)}</b><span>Cancelled</span></div>
          <div class="kpi"><b style="color:var(--warn)">${mins(m.avgLate)}</b><span>Average delay when late</span></div>
        </div>
        <div class="panel">
          <h2>Cancellations peak in winter, delays peak in summer</h2>
          <p class="note">Click a month, or pick one in the Month filter, to highlight it. Click it again to show the whole year.</p>
          <div class="legend"><span><i class="lg-line"></i>On-time % (left axis)</span><span><i class="lg-bar"></i>Cancellation rate (right axis)</span><span><i class="lg-sel"></i>Selected month</span></div>
          <div class="fig" id="c-month"></div>
        </div>
        <div class="target"><b>Where to target:</b> ${[5, 6, 7].includes(worst[0])
          ? `summer is the bigger delay problem. On-time bottoms out in ${esc(MONTHS[worst[0]])} (${pct(worst[1])}). Add schedule buffer to June–August afternoon and evening rotations.`
          : `${esc(MONTHS[worst[0]])} is the weakest month (${pct(worst[1])} on time). Plan extra schedule buffer and spare crew for that period.`}</div>
        <p class="footnote">November's cancellation rise coincides with FAA-ordered flight reductions during the autumn 2025 government shutdown.
          ${(late3h => ok(late3h) ? `${pct(late3h)} of operated flights arrived 3+ hours late.` : "")(m.late3h)}</p>`,
        after() {
          monthChart($("#c-month"), months, {
            selected: f.month,
            onPick: m => { state.ops.month = state.ops.month === m ? 0 : m; $("#f-month").value = String(state.ops.month); renderOps(); }
          });
        }
      };
    },

    causes(f) {
      const s = sum(select(D.monthly, f));
      const totalMin = CAUSES.reduce((a, [k]) => a + (s[k] || 0), 0);
      const causes = CAUSES.map(([k, label]) => ({ label, v: totalMin ? (s[k] || 0) / totalMin : NaN, mins: s[k] || 0 }))
        .sort((a, b) => b.v - a.v);
      const totalC = CANCEL_CAUSES.reduce((a, [k]) => a + (s[k] || 0), 0);
      const canc = CANCEL_CAUSES.map(([k, label]) => ({ label, v: totalC ? (s[k] || 0) / totalC : NaN }))
        .sort((a, b) => b.v - a.v);
      const top = causes[0];
      const knock = causes.find(c => c.label === "Late-arriving aircraft");
      const airlineShare = (knock ? knock.v : 0) + (causes.find(c => c.label === "Airline operations") || { v: 0 }).v;
      return {
        html: `
        <h1>${esc(top.label)} cause the most delay minutes</h1>
        <p class="scope">${esc(scopeText(f))}</p>
        <div class="grid2">
          <div class="panel">
            <h2>Share of delay minutes by cause</h2>
            <p class="note">${int(totalMin)} delay minutes, flights 15+ minutes late.</p>
            ${barList(causes.map((c, i) => ({ ...c, display: pct(c.v), cls: i === 0 ? "" : "mut" })))}
          </div>
          <div class="panel">
            <h2>Share of cancellations by cause</h2>
            <p class="note">${int(totalC)} cancelled flights.</p>
            ${barList(canc.map((c, i) => ({ ...c, display: pct(c.v), cls: i === 0 ? "bad" : "mut" })))}
          </div>
        </div>
        <div class="target"><b>Where to target:</b> break the knock-on chain. Late-arriving aircraft and airline operations together
          make up ${pct(airlineShare, 0)} of delay minutes, both largely within an airline's control. Protect turn times and keep spare aircraft and crew at hubs.</div>
        <p class="footnote">BTS counts only extreme weather as "weather"; everyday weather that slows air traffic is counted under air traffic and airports.
          14 Southwest flights in late 2025 have no delay cause recorded and are left out of the cause totals.</p>`
      };
    },

    time(f) {
      const hours = byHour(f);
      const wrows = select(D.weekday, f, false);
      const wg = groupSum(wrows, r => r.wd);
      const days = WEEKDAYS.map((label, i) => {
        const s = wg.get(i + 1) || {};
        return { label, v: s.operated ? s.on_time / s.operated : NaN };
      });
      // Most and least reliable departure hour for the current filters
      const bestH = hours.length ? hours.reduce((a, d) => (d.v > a.v ? d : a), hours[0]) : null;
      const worstH = hours.length > 1 ? hours.reduce((a, d) => (d.v < a.v ? d : a), hours[0]) : null;
      const buildsUp = !!(bestH && worstH && bestH.h <= 9 && worstH.h >= 14);   // the usual knock-on pattern
      const bestDay = days.reduce((a, d) => (d.v > a.v ? d : a), days[0]);
      const worstDay = days.reduce((a, d) => (d.v < a.v ? d : a), days[0]);
      const head = bestH && worstH && worstH !== bestH
        ? `On-time falls from ${pct(bestH.v, 0)} at ${hourLabel(bestH.h)} to ${pct(worstH.v, 0)} at ${hourLabel(worstH.h)}`
        : "How on-time performance changes through the day";
      return {
        html: `
        <h1>${esc(head)}</h1>
        <p class="scope">${esc(scopeText(hours.monthApplied ? f : { ...f, month: 0 }))}${f.month && !hours.monthApplied ? (f.carrier ? " · the month filter can't be combined with an airline on this page" : " · month filter not available yet") : ""}</p>
        <div class="kpis">
          <div class="kpi"><b style="color:var(--good)">${bestH ? hourLabel(bestH.h) : "–"}</b><span>Most reliable hour (${bestH ? pct(bestH.v, 0) : "–"} on time)</span></div>
          <div class="kpi"><b style="color:var(--warn)">${worstH ? hourLabel(worstH.h) : "–"}</b><span>Least reliable hour (${worstH ? pct(worstH.v, 0) : "–"} on time)</span></div>
          <div class="kpi"><b>${esc(bestDay.label.slice(0, 3))}</b><span>Most reliable weekday (${pct(bestDay.v, 0)})</span></div>
          <div class="kpi"><b>${esc(worstDay.label.slice(0, 3))}</b><span>Least reliable weekday (${pct(worstDay.v, 0)})</span></div>
        </div>
        <div class="panel">
          <h2>On-time % by scheduled departure hour</h2>
          <p class="note">Hours with very few flights are left out.${buildsUp ? " Delays build as planes carry earlier delays into later flights." : ""}</p>
          <div class="fig" id="c-hour"></div>
        </div>
        <div class="panel">
          <h2>On-time % by day of the week</h2>
          ${f.month ? '<p class="note">Covers the full year; the weekday chart isn\'t split by month.</p>' : ""}
          ${barList(days.map(d => ({ ...d, cls: d === worstDay ? "warn" : d === bestDay ? "" : "mut" })), { max: 1, base: 0.5 })}
        </div>
        <div class="target"><b>Where to target:</b> ${buildsUp
          ? `later flights inherit the day's delays, bottoming out at ${hourLabel(worstH.h)}. Protect the first wave of the morning and add buffer to afternoon and evening rotations.`
          : worstH
            ? `${hourLabel(worstH.h)} departures are the weakest here (${pct(worstH.v, 0)} on time). Look at what is scheduled around that time: tight turns, connection banks or local weather patterns.`
            : "not enough flights in this selection to compare departure times."}</div>`,
        after() { if (hours.length) hourChart($("#c-hour"), hours); }
      };
    },

    airlines(f) {
      const rows = select(D.monthly, { ...f, carrier: "" });
      const g = groupSum(rows, r => r.carrier);
      const min = minSample(f) / 2;
      let list = [...g.entries()].map(([code, s]) => ({ code, name: carrierName(code), ...metrics(s) }))
        .filter(d => d.flights >= min);
      const [key, dir] = state.sort.airlines;
      list.sort((a, b) => (key === "name" ? a.name.localeCompare(b.name) : (a[key] - b[key])) * dir);
      const ranked = [...list].sort((a, b) => b.onTime - a.onTime);
      const best = ranked[0], worst = ranked[ranked.length - 1];
      const gap = best && worst ? (best.onTime - worst.onTime) * 100 : NaN;
      const cols = [["name", "Airline"], ["flights", "Flights"], ["onTime", "On time"], ["cancel", "Cancelled"], ["avgLate", "Avg delay when late"]];
      const head = best && worst ? `${worst.name} trails and ${best.name} leads, a ${gap.toFixed(1)}-point gap` : "No airlines match these filters";
      return {
        html: `
        <h1>${esc(head)}</h1>
        <p class="scope">${esc(scopeText({ ...f, carrier: "" }))}${f.carrier ? " · airline filter doesn't apply to this ranking" : ""}</p>
        <div class="panel"><div class="scroll"><table id="t-airlines">
          <thead><tr>${cols.map(([k, l]) => `<th data-key="${k}" ${k === key ? `aria-sort="${dir > 0 ? "ascending" : "descending"}"` : ""}>${l}${k === key ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
          <tbody>${list.map(d => `<tr${d.code === f.carrier ? ' style="background:var(--surf2)"' : ""}>
            <td>${esc(d.name)}</td><td class="num">${int(d.flights)}</td>
            <td class="num"><span class="cellbar" style="width:${Math.max(4, (d.onTime - 0.5) * 120)}px"></span>${pct(d.onTime)}</td>
            <td class="num" ${d.cancel > 0.03 ? 'style="color:var(--bad)"' : ""}>${pct(d.cancel)}</td>
            <td class="num">${mins(d.avgLate)}</td></tr>`).join("")}</tbody></table></div>
          <p class="note" style="margin-top:10px">Click a column to sort. Airlines with fewer than ${int(min)} flights in this selection are hidden.</p></div>
        <div class="target"><b>Where to target:</b> benchmark against ${best ? esc(best.name) : "the leader"}. The ${ok(gap) ? gap.toFixed(1) : "–"}-point gap to ${worst ? esc(worst.name) : "the last place"} is the size of the prize for the weakest operators.</div>
        <p class="footnote">PSA Airlines' late-January cancellations include the aftermath of the January 29, 2025 accident near Reagan National Airport (DCA).</p>`,
        after() { sortable("#t-airlines", "airlines"); }
      };
    },

    airports(f) {
      const rows = select(D.monthly, { ...f, airport: "" });
      const g = groupSum(rows, r => r.origin);
      const min = minSample(f);
      let list = [...g.entries()].map(([code, s]) => {
        const a = D.airports[code] || {};
        return { code, name: a.airport_name || code, city: a.city_state || "", ...metrics(s) };
      }).filter(d => d.flights >= min);
      const q = state.airportSearch.trim().toLowerCase();
      const shown = q ? list.filter(d => (d.code + " " + d.name + " " + d.city).toLowerCase().includes(q)) : list;
      const [key, dir] = state.sort.airports;
      shown.sort((a, b) => (key === "name" ? a.city.localeCompare(b.city) : (a[key] - b[key])) * dir);
      const worst = [...list].sort((a, b) => a.depOnTime - b.depOnTime)[0];
      const cols = [["name", "Airport"], ["flights", "Departures"], ["depOnTime", "On-time departures"], ["onTime", "On-time arrivals"], ["cancel", "Cancelled"]];
      return {
        html: `
        <h1>${worst ? `${esc(worst.code)} has the lowest on-time departure rate of ${list.length} busy airports` : "No airports match these filters"}</h1>
        <p class="scope">${esc(scopeText({ ...f, airport: "" }))} · airports with ${int(min)}+ departures</p>
        <div class="panel">
          <input class="search" id="ap-search" placeholder="Search airports" value="${esc(state.airportSearch)}" autocomplete="off">
          <div class="scroll"><table id="t-airports">
          <thead><tr>${cols.map(([k, l]) => `<th data-key="${k}" ${k === key ? `aria-sort="${dir > 0 ? "ascending" : "descending"}"` : ""}>${l}${k === key ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
          <tbody>${shown.slice(0, 60).map(d => `<tr${d.code === f.airport ? ' style="background:var(--surf2)"' : ""}>
            <td><b>${esc(d.code)}</b> ${esc(d.city)}<br><span class="note" style="font-size:12px;color:var(--mut)">${esc(d.name)}</span></td>
            <td class="num">${int(d.flights)}</td><td class="num">${pct(d.depOnTime)}</td>
            <td class="num">${pct(d.onTime)}</td><td class="num">${pct(d.cancel)}</td></tr>`).join("")}</tbody></table></div>
          <p class="note" style="margin-top:10px">Showing ${Math.min(60, shown.length)} of ${shown.length}. Click a column to sort. On-time departures measure what the airport and airline control at departure.</p></div>
        <div class="target"><b>Where to target:</b> start with the busiest airports at the bottom of this list. Improving departures there affects the most passengers.</div>`,
        after() {
          sortable("#t-airports", "airports");
          const inp = $("#ap-search");
          inp.addEventListener("input", () => { state.airportSearch = inp.value; renderOps(); const n = $("#ap-search"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
        }
      };
    }
  };

  function sortable(sel, name) {
    document.querySelectorAll(sel + " th").forEach(th => th.addEventListener("click", () => {
      const k = th.dataset.key;
      const [cur, dir] = state.sort[name];
      state.sort[name] = [k, cur === k ? -dir : (k === "name" ? 1 : -1)];
      renderOps();
    }));
  }

  function renderOps() {
    document.querySelectorAll(".nav button").forEach(b => b.setAttribute("aria-current", b.dataset.page === state.page ? "page" : "false"));
    const page = (OPS[state.page] || OPS.overview)(state.ops);
    $("#ops-main").innerHTML = page.html;
    if (page.after) page.after();
  }

  /* ---------- Traveler view ---------- */
  function grade(diff) {
    if (diff >= 0.04) return "A";
    if (diff >= 0.015) return "B";
    if (diff > -0.015) return "C";
    if (diff > -0.04) return "D";
    return "F";
  }

  function renderTraveler() {
    const f = state.trav;
    const nat = metrics(sum(select(D.monthly, { month: f.month })));
    const here = metrics(sum(select(D.monthly, f)));
    const where = f.airport ? airportShort(f.airport) : "the US";
    const when = f.month ? MONTHS[f.month - 1] : "2025";

    // Report card
    let report;
    if (f.airport && here.flights) {
      const g = grade(here.onTime - nat.onTime);
      const diff = (here.onTime - nat.onTime) * 100;
      report = `
        <div class="report">
          <div class="grade g-${g}">${g}</div>
          <div>
            <p style="color:var(--ink);margin:0 0 10px">${esc(D.airports[f.airport].airport_name)} is
              <b>${Math.abs(diff).toFixed(1)} points ${diff >= 0 ? "better" : "worse"}</b> than the national average for ${esc(when)}.</p>
            <div class="stats">
              <div><b>${pct(here.onTime)}</b><span>arrive on time</span></div>
              <div><b>${pct(here.cancel)}</b><span>cancelled</span></div>
              <div><b>${big(here.flights)}</b><span>departures</span></div>
            </div>
          </div>
        </div>`;
    } else {
      report = `
        <div class="stats">
          <div><b>${pct(nat.onTime)}</b><span>of US domestic flights arrive on time</span></div>
          <div><b>${pct(nat.cancel)}</b><span>are cancelled</span></div>
          <div><b>${big(nat.flights)}</b><span>flights</span></div>
        </div>
        <p style="margin-top:12px">Pick your airport above to see its grade.</p>`;
    }

    // Airlines from here
    const ag = groupSum(select(D.monthly, { ...f, carrier: "" }), r => r.carrier);
    const minA = f.month ? 30 : 200;
    const airlines = [...ag.entries()].map(([code, s]) => ({ label: carrierName(code), ...metrics(s) }))
      .filter(d => d.flights >= minA).sort((a, b) => b.onTime - a.onTime);
    const airlineBars = airlines.length
      ? barList(airlines.slice(0, 8).map((d, i) => ({ label: d.label, v: d.onTime, cls: i === 0 ? "" : (i === airlines.length - 1 && airlines.length > 2 ? "warn" : "mut") })), { max: 1, base: 0.5 })
      : `<p>Not enough flights from this airport in ${esc(when)} to compare airlines.</p>`;

    // Time of day
    const hours = byHour({ airport: f.airport, month: f.month });
    const early = hourNear(hours, [6, 5, 7]);
    // Best and worst departure hour for this airport and month (not always 6am)
    const bestH = hours.length ? hours.reduce((a, d) => (d.v > a.v ? d : a), hours[0]) : null;
    const worstH = hours.length > 1 ? hours.reduce((a, d) => (d.v < a.v ? d : a), hours[0]) : null;
    const hourN = hours.reduce((a, d) => a + d.n, 0);
    const flyHead = bestH ? `Fly at ${hourLabel(bestH.h)}` : "Best time to fly";
    let flyText;
    if (!bestH) flyText = "Not enough flights in this selection to compare times of day.";
    else {
      flyText = `${pct(bestH.v, 0)} of ${hourLabel(bestH.h)} flights${f.airport ? " from " + f.airport : ""} arrived on time, the most reliable departure time.`;
      if (worstH && worstH !== bestH) flyText += ` ${hourLabel(worstH.h)} was the least reliable, at ${pct(worstH.v, 0)}.`;
      if (worstH && bestH.h <= 9 && worstH.h >= 14) flyText += " Delays build up through the day, so earlier flights are the safer bet.";
      else if (early && bestH.h >= 12 && early.v < bestH.v) flyText += " Unlike most airports, later flights here did better than early ones.";
    }
    const bigH = bestH;
    const flyNotes = [];
    if (f.airport && hours.length && hours.length <= 4) flyNotes.push(`${f.airport} only has scheduled departures at ${hours.length} time${hours.length > 1 ? "s" : ""} of day${hours.monthApplied ? " in " + MONTHS[f.month - 1] : ""}, so the chart shows just those.`);
    if (hours.length && hourN < 500) flyNotes.push(`Based on about ${int(hourN)} flights, so small differences may be chance.`);
    const hourScope = (hours.monthApplied ? MONTHS[f.month - 1] + " 2025" : "All of 2025")
      + (f.airport ? ", flights departing " + f.airport : ", all US airports")
      + (f.month && !hours.monthApplied ? ". Month-by-hour data isn't available yet, so this shows the full year." : ".");

    // Months
    const months = byMonth(select(D.monthly, { airport: f.airport }));
    const ranked = months.map((d, i) => ({ label: MONTHS[i], v: d.onTime })).filter(d => ok(d.v));
    const bestM = ranked.reduce((a, d) => (d.v > a.v ? d : a), ranked[0] || { v: NaN, label: "" });
    const worstM = ranked.reduce((a, d) => (d.v < a.v ? d : a), ranked[0] || { v: NaN, label: "" });

    $("#trav-main").innerHTML = `
      <section class="tsec">
        <div><h2>${f.airport ? "Your airport's report card" : "How reliable is flying?"}</h2>
          <p>${f.airport ? "Graded against every US airport for the same period." : "The national picture for " + esc(when) + "."}</p></div>
        <div class="card">${report}</div>
      </section>
      <section class="tsec">
        <div><h2>${airlines[0] ? esc(airlines[0].label) + " is the most reliable airline from " + esc(where) : "Most reliable airlines"}</h2>
          <p>Share of flights arriving on time, ${esc(when)}${f.airport ? ", departing " + esc(f.airport) : ""}.</p></div>
        <div class="card">${airlineBars}</div>
      </section>
      <section class="tsec">
        <div><h2>${esc(flyHead)}</h2>
          <p>${esc(flyText)}</p>
          ${bigH ? `<div class="big">${pct(bigH.v, 0)}</div><p>on time at ${hourLabel(bigH.h)}</p>` : ""}
          <p style="font-size:13px">${esc(hourScope)}${flyNotes.length ? " " + esc(flyNotes.join(" ")) : ""}</p></div>
        <div class="card"><div class="fig short" id="t-hour"></div></div>
      </section>
      <section class="tsec">
        <div><h2>${bestM.label ? esc(bestM.label) + " is the most reliable month to fly" : "Best months to fly"}</h2>
          <p>${worstM.label ? `${esc(worstM.label)} is the least reliable (${pct(worstM.v, 0)} on time). Summer storms and crowds cause delays; winter storms cause cancellations.` : ""}</p></div>
        <div class="card">${barList(ranked.map(d => ({ label: d.label, v: d.v, cls: d === bestM ? "" : d === worstM ? "warn" : "mut" })), { max: 1, base: 0.5 })}</div>
      </section>
      <section class="tsec">
        <div><h2>Tips for an on-time trip</h2></div>
        <ol class="tips">
          <li>${bestH ? `<b>Book a ${hourLabel(bestH.h)} departure</b> when it matters, especially for connections: it was the most reliable time${f.airport ? " from " + esc(f.airport) : ""}.` : "<b>Book the first flight of the day</b> when it matters, especially for connections."}</li>
          ${airlines[0] ? `<li><b>Choose ${esc(airlines[0].label)}</b> from ${esc(where)} if you can: ${pct(airlines[0].onTime, 0)} of its flights arrived on time.</li>` : ""}
          ${bestM.label ? `<li><b>Travel in ${esc(bestM.label)}</b> if your dates are flexible, and leave extra time in ${esc(worstM.label)}.</li>` : ""}
          <li><b>In winter, watch for storms.</b> Bad weather is the main reason flights get cancelled outright.</li>
        </ol>
      </section>`;
    if (hours.length) hourChart($("#t-hour"), hours); else $("#t-hour").closest(".card").hidden = true;
  }

  /* ---------- View switching and routing ---------- */
  function render() {
    document.body.dataset.view = state.view;
    $("#ops").hidden = state.view !== "ops";
    $("#traveler").hidden = state.view !== "traveler";
    document.querySelectorAll(".toggle button").forEach(b => b.setAttribute("aria-selected", b.dataset.view === state.view ? "true" : "false"));
    movePill();
    if (state.view === "ops") renderOps(); else renderTraveler();
  }

  // Slide the toggle's pill under the selected button
  function movePill() {
    const btn = document.querySelector('.toggle button[aria-selected="true"]');
    if (!btn) return;
    const t = btn.parentElement;
    t.style.setProperty("--pill-x", btn.offsetLeft + "px");
    t.style.setProperty("--pill-w", btn.offsetWidth + "px");
    if (!t.classList.contains("ready")) requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("ready")));
  }
  window.addEventListener("resize", movePill);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(movePill);

  function fromHash() {
    const h = location.hash.replace("#", "");
    if (h === "traveler") state.view = "traveler";
    else if (h.startsWith("ops-")) { state.view = "ops"; state.page = OPS[h.slice(4)] ? h.slice(4) : "overview"; }
    else if (h === "ops") state.view = "ops";
  }
  function toHash() {
    const h = state.view === "traveler" ? "traveler" : "ops-" + state.page;
    if (location.hash !== "#" + h) history.replaceState(null, "", "#" + h);
  }

  function airportFromInput(value) {
    const code = value.trim().slice(0, 3).toUpperCase();
    return D.airports[code] ? code : "";
  }

  // Airport search: a custom dropdown. Clicking the box or the arrow always opens
  // the full list; typing filters it; arrow keys + Enter pick; Escape closes.
  // Leaving the box without picking keeps the current airport.
  let AIRPORT_OPTS = [];
  const airportLabel = code => {
    const a = D.airports[code];
    return a ? `${code} · ${a.city_state} · ${a.airport_name}` : "";
  };

  function airportCombo(input, getCode, apply) {
    const box = input.parentElement, list = box.querySelector(".combo-list"), arrow = box.querySelector(".combo-arrow");
    let items = [], active = -1, filtering = false;

    function open(showAll) {
      const q = showAll ? "" : input.value.trim().toLowerCase();
      // Rank: exact code, then code prefix, then city prefix, then anywhere in the name
      const rank = o => (o.code.toLowerCase() === q ? 0 : o.code.toLowerCase().startsWith(q) ? 1
        : o.city.toLowerCase().startsWith(q) ? 2 : 3);
      const matches = q ? AIRPORT_OPTS.filter(o => o.search.includes(q)).sort((a, b) => rank(a) - rank(b)) : AIRPORT_OPTS;
      items = (getCode() ? [{ code: "", all: true }] : []).concat(matches);
      list.innerHTML = items.length ? items.map((o, i) => o.all
        ? `<li role="option" class="all" data-i="${i}">All airports</li>`
        : `<li role="option" data-i="${i}"${o.code === getCode() ? ' aria-selected="true"' : ""}><b>${esc(o.code)}</b>${esc(o.city)} <span>${esc(o.name)}</span></li>`).join("")
        : `<li class="none">No airports match</li>`;
      active = -1; list.hidden = false; input.setAttribute("aria-expanded", "true");
      const cur = list.querySelector('[aria-selected="true"]');
      if (cur && showAll) cur.scrollIntoView({ block: "nearest" });
    }
    function close() { list.hidden = true; input.setAttribute("aria-expanded", "false"); filtering = false; }
    function pick(i) {
      const o = items[i]; if (!o) return;
      input.value = o.all ? "" : airportLabel(o.code);
      close(); apply(o.code);
    }
    function highlight(n) {
      const lis = list.querySelectorAll("li[data-i]");
      if (!lis.length) return;
      active = (n + lis.length) % lis.length;
      lis.forEach((li, i) => li.classList.toggle("active", i === active));
      lis[active].scrollIntoView({ block: "nearest" });
    }

    // Select the current text (after the browser places the caret) so typing replaces it
    const selectAll = () => setTimeout(() => input.select(), 0);
    input.addEventListener("focus", () => { selectAll(); open(true); });
    input.addEventListener("click", () => { if (list.hidden) { selectAll(); open(true); } });
    input.addEventListener("input", () => { filtering = true; open(false); });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { e.preventDefault(); if (list.hidden) open(true); highlight(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); highlight(active - 1); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const i = active >= 0 ? active : (filtering ? (items[0] && items[0].all ? 1 : 0) : -1);
        if (items[i]) pick(i); else { input.value = airportLabel(getCode()); close(); }
      }
      else if (e.key === "Escape") { input.value = airportLabel(getCode()); close(); input.blur(); }
    });
    // mousedown (not click) so the choice lands before the box loses focus
    list.addEventListener("mousedown", e => {
      const li = e.target.closest("li[data-i]"); if (!li) return;
      e.preventDefault(); pick(+li.dataset.i);
    });
    arrow.addEventListener("mousedown", e => {
      e.preventDefault();
      if (list.hidden) { input.focus(); selectAll(); open(true); } else close();
    });
    input.addEventListener("blur", () => {
      if (!input.value.trim() && getCode()) { close(); apply(""); return; }  // text deleted: all airports
      input.value = airportLabel(getCode());                               // otherwise keep the current choice
      close();
    });
  }

  function setupControls() {
    const monthOpts = `<option value="0">All months</option>` + MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("");
    $("#f-month").innerHTML = monthOpts;
    $("#t-month").innerHTML = monthOpts;
    const codes = [...new Set(D.monthly.map(r => r.carrier))].sort((a, b) => carrierName(a).localeCompare(carrierName(b)));
    $("#f-carrier").innerHTML = `<option value="">All airlines</option>` + codes.map(c => `<option value="${esc(c)}">${esc(carrierName(c))}</option>`).join("");
    const used = new Set(D.monthly.map(r => r.origin));
    AIRPORT_OPTS = Object.values(D.airports)
      .filter(a => used.has(a.airport_code))
      .sort((a, b) => a.city_state.localeCompare(b.city_state))
      .map(a => ({ code: a.airport_code, city: a.city_state, name: a.airport_name,
                   search: (a.airport_code + " " + a.city_state + " " + a.airport_name).toLowerCase() }));

    document.querySelectorAll(".toggle button").forEach(b => b.addEventListener("click", () => { state.view = b.dataset.view; toHash(); render(); window.scrollTo(0, 0); }));
    document.querySelectorAll(".nav button").forEach(b => b.addEventListener("click", () => { state.page = b.dataset.page; toHash(); renderOps(); }));
    $("#f-month").addEventListener("change", e => { state.ops.month = +e.target.value; renderOps(); });
    $("#f-carrier").addEventListener("change", e => { state.ops.carrier = e.target.value; renderOps(); });
    airportCombo($("#f-airport"), () => state.ops.airport, code => { state.ops.airport = code; renderOps(); });
    $("#f-reset").addEventListener("click", () => {
      state.ops = { month: 0, carrier: "", airport: "" };
      $("#f-month").value = "0"; $("#f-carrier").value = ""; $("#f-airport").value = "";
      renderOps();
    });
    $("#t-month").addEventListener("change", e => { state.trav.month = +e.target.value; renderTraveler(); });
    airportCombo($("#t-airport"), () => state.trav.airport, code => { state.trav.airport = code; renderTraveler(); });
    window.addEventListener("hashchange", () => { fromHash(); render(); });
  }

  /* ---------- Load ---------- */
  async function load() {
    const get = async (name, kind) => {
      const res = await fetch("data/" + name);
      if (!res.ok) throw new Error(name + " (" + res.status + ")");
      return kind === "csv" ? parseCSV(await res.text()) : res.json();
    };
    try {
      const [monthly, hourly, weekday, carriers, airports, meta] = await Promise.all([
        get("monthly.csv", "csv"), get("hourly.csv", "csv"), get("weekday.csv", "csv"),
        get("carriers.json"), get("airports.json"), get("meta.json")
      ]);
      Object.assign(D, { monthly, hourly, weekday, carriers, meta });
      // Optional: airport x month x hour summary. Without it, hour charts show the full year.
      D.hourlyMonth = await fetch("data/hourly_month.csv")
        .then(r => (r.ok ? r.text() : null)).then(t => (t ? parseCSV(t) : null)).catch(() => null);
      airports.forEach(a => { D.airports[a.airport_code] = a; });
      $("#status").hidden = true;
      setupControls();
      fromHash();
      render();
    } catch (err) {
      const s = $("#status");
      s.classList.add("err");
      s.textContent = "Couldn't load the data files (" + err.message + "). If you opened index.html directly, run a local server instead: python -m http.server, then open http://localhost:8000.";
    }
  }

  load();
})();
