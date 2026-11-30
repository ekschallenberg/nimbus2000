/* Shared code for index.html, browse.html and trends.html.
   Loads data/history.csv + data/status.json in the browser and does all the
   calculations here. No libraries; charts are plain SVG. */
const App = (() => {
  const NUMERIC = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m", "precipitation",
    "pressure_msl", "us_aqi", "pm2_5", "pm10", "ozone"];
  const LABEL = {
    temperature_2m: "Temperature", relative_humidity_2m: "Humidity", wind_speed_10m: "Wind speed",
    precipitation: "Precipitation", pressure_msl: "Pressure", us_aqi: "US AQI",
    pm2_5: "PM2.5", pm10: "PM10", ozone: "Ozone",
  };
  const UNIT = {
    temperature_2m: "°C", relative_humidity_2m: "%", wind_speed_10m: "km/h", precipitation: "mm",
    pressure_msl: "hPa", us_aqi: "", pm2_5: "µg/m³", pm10: "µg/m³", ozone: "µg/m³",
  };
  const MOVE_LIMIT = 10;
  const PALETTE = ["#1769aa", "#e6550d", "#2ca02c", "#9467bd", "#d62728", "#8c564b",
    "#e377c2", "#17becf", "#b8860b", "#4b5563", "#0f766e", "#c026d3"];

  // ------------------------------------------------------------ utilities
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));

  function fmt(v, digits = 1) {
    if (v == null || isNaN(v)) return "–";
    const n = Number(v.toFixed(digits));  // avoid "-0" for tiny negatives
    return (n === 0 ? 0 : n).toLocaleString("en-US", { maximumFractionDigits: digits });
  }
  const withUnit = (col, v, d = 1) => (v == null ? "–" : fmt(v, d) + (UNIT[col] ? " " + UNIT[col] : ""));
  const signed = (v, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v), d);

  function parseCSV(text) {
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = ""; if (row.length > 1 || row[0] !== "") rows.push(row); row = [];
      } else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    const head = rows.shift() || [];
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
  }


  // ------------------------------------------------------------ Fahrenheit
  // history.csv only stores the measured Celsius value; Fahrenheit is derived
  // here:  F = C * 9/5 + 32  (a temperature *difference* is just C * 9/5).
  const toF = (c) => (c == null ? null : (c * 9) / 5 + 32);
  const deltaF = (c) => (c == null ? null : (c * 9) / 5);
  const tempBoth = (c, d = 1) => (c == null ? "–" : `${fmt(c, d)} °C / ${fmt(toF(c), d)} °F`);
  const deltaBoth = (c, d = 1) => (c == null ? "–" : `${signed(c, d)} °C / ${signed(deltaF(c), d)} °F`);
  // like withUnit, but temperatures show both scales
  const valueText = (col, v, d = 1) => (col === "temperature_2m" ? tempBoth(v, d) : withUnit(col, v, d));
  const changeText = (col, ch, d = 1) => (col === "temperature_2m" ? deltaBoth(ch, d) : signed(ch, d) + (UNIT[col] ? " " + UNIT[col] : ""));


  // ------------------------------------------------------------ conditions + icons (Today cards)
  // We do not record cloud cover or forecasts, so the "condition" is derived from
  // the recorded values only (first rule that matches wins):
  //   precipitation > 0  -> Rainy / Heavy rain (>= 2 mm), or Snow / Heavy snow when <= 0 °C
  //   US AQI > 100       -> Hazy        wind >= 40 km/h -> Windy      humidity >= 90% -> Humid
  //   temperature <= 0 °C -> Freezing   temperature >= 28 °C -> Hot   otherwise -> Fair
  function condition(r) {
    const t = r.temperature_2m, p = r.precipitation, w = r.wind_speed_10m, h = r.relative_humidity_2m, a = r.us_aqi;
    if (p != null && p > 0) {
      if (t != null && t <= 0) return p >= 2 ? { key: "snow", label: "Heavy snow" } : { key: "snow", label: "Snow" };
      return p >= 2 ? { key: "heavyrain", label: "Heavy rain" } : { key: "rain", label: "Rainy" };
    }
    if (a != null && a > 100) return { key: "hazy", label: "Hazy" };
    if (w != null && w >= 40) return { key: "windy", label: "Windy" };
    if (h != null && h >= 90) return { key: "humid", label: "Humid" };
    if (t == null) return { key: "nodata", label: "No weather data" };
    if (t <= 0) return { key: "cold", label: "Freezing" };
    if (t >= 28) return { key: "hot", label: "Hot" };
    return { key: "fair", label: "Fair" };
  }
  const CLOUD = "M7 16a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 6.5a4.5 4.5 0 0 1 .5 9.5H7z";
  const ICON_PATHS = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    rain: `<path d="${CLOUD}"/><path d="M8 19l-1 3M12 19l-1 3M16 19l-1 3"/>`,
    snow: `<path d="${CLOUD}"/><circle cx="8" cy="20" r=".8"/><circle cx="12" cy="21" r=".8"/><circle cx="16" cy="20" r=".8"/>`,
    hazy: '<path d="M4 8h16M6 12h12M4 16h16M8 20h8"/>',
    windy: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
    humid: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    cold: '<path d="M12 2v20M4.3 7l15.4 10M19.7 7L4.3 17"/>',
    nodata: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16v.5"/>',
    cloud: `<path d="${CLOUD}"/>`,
    storm: `<path d="${CLOUD}"/><path d="M12.5 14l-2.5 4h3.5l-2 4"/>`,
  };
  const ICON_FOR = { fair: "sun", hot: "sun", rain: "rain", heavyrain: "rain", snow: "snow", hazy: "hazy", windy: "windy", humid: "humid", cold: "cold", nodata: "nodata", sun: "sun", clouds: "cloud", storm: "storm", wind: "windy" };
  const icon = (key, size = 18) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[ICON_FOR[key] || "sun"]}</svg>`;
  const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const weekday = (iso) => WEEKDAYS[new Date(iso + "T00:00:00Z").getUTCDay()];

  // ------------------------------------------------------------ data
  async function load() {
    let offline = false;
    const get = async (url) => {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(url + " -> HTTP " + res.status);
      return res;
    };
    const [hRes, sRes] = await Promise.all([get("data/history.csv"), get("data/status.json")]);
    const rows = parseCSV(await hRes.text());
    for (const r of rows) for (const c of NUMERIC) r[c] = num(r[c]);
    const status = await sRes.json();
    // The service worker answers from its cache when the network is down.
    offline = !navigator.onLine;
    return { rows, status, offline };
  }

  const dates = (rows) => [...new Set(rows.map((r) => r.date))].sort();
  function splitLastTwo(rows) {
    const d = dates(rows);
    if (!d.length) return { prev: [], latest: [], prevDate: null, latestDate: null };
    return {
      latest: rows.filter((r) => r.date === d[d.length - 1]),
      prev: d.length > 1 ? rows.filter((r) => r.date === d[d.length - 2]) : [],
      latestDate: d[d.length - 1], prevDate: d.length > 1 ? d[d.length - 2] : null,
    };
  }

  // The move rule (same as scripts/tracker.py compute_moves):
  // score = |new - old| / population sd of that column across the latest day.
  function computeMoves(prev, latest, limit = MOVE_LIMIT) {
    const P = new Map(prev.map((r) => [r.item_id, r])), C = new Map(latest.map((r) => [r.item_id, r]));
    const sd = {};
    for (const col of NUMERIC) {
      const v = latest.map((r) => r[col]).filter((x) => x != null);
      if (v.length < 2) { sd[col] = 1; continue; }
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
      sd[col] = s > 0 ? s : 1;
    }
    const moves = [];
    for (const id of [...C.keys()].filter((k) => P.has(k)).sort()) {
      for (const col of NUMERIC) {
        const o = P.get(id)[col], n = C.get(id)[col];
        if (o == null || n == null) continue;
        moves.push({ item_id: id, item: C.get(id).item, column: col, old: o, new: n, change: n - o, score: Math.abs(n - o) / sd[col] });
      }
    }
    moves.sort((a, b) => b.score - a.score || (a.item_id < b.item_id ? -1 : a.item_id > b.item_id ? 1 : 0) || (a.column < b.column ? -1 : a.column > b.column ? 1 : 0));
    return {
      moves: moves.slice(0, limit),
      appeared: prev.length ? [...C.keys()].filter((k) => !P.has(k)).sort() : [],
      gone: prev.length ? [...P.keys()].filter((k) => !C.has(k)).sort() : [],
    };
  }

  function aqiBand(v) {
    if (v == null) return "No data";
    if (v <= 50) return "Good";
    if (v <= 100) return "Moderate";
    if (v <= 150) return "Unhealthy for sensitive groups";
    if (v <= 200) return "Unhealthy";
    if (v <= 300) return "Very unhealthy";
    return "Hazardous";
  }


  // ------------------------------------------------------------ background weather effects
  // A fixed canvas *behind* the page content. Click a header button to start an effect,
  // click it again to stop. The choice is remembered (localStorage) across pages.
  const FX = (() => {
    const api = { kind: null, set, onChange };
    let canvas, ctx, tint, raf = 0, parts = [], w = 0, h = 0, last = 0, t = 0, bolt = null, flash = 0, nextBolt = 2;
    const listeners = [];
    const reduce = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    const rnd = (a, b) => a + Math.random() * (b - a);
    function onChange(fn) { listeners.push(fn); fn(api.kind); }
    function ensure() {
      if (canvas) return;
      tint = document.createElement("div"); tint.id = "fx-tint"; tint.setAttribute("aria-hidden", "true");
      canvas = document.createElement("canvas"); canvas.id = "fx-canvas"; canvas.setAttribute("aria-hidden", "true");
      document.body.prepend(canvas); document.body.prepend(tint);
      ctx = canvas.getContext("2d");
      addEventListener("resize", () => { resize(); if (api.kind) { seed(); if (reduce()) frame(0); } });
      resize();
    }
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = innerWidth; h = innerHeight; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function seed() {
      const k = Math.min(1.6, Math.max(0.5, (w * h) / (1280 * 720))), kind = api.kind; parts = [];
      const n = { rain: 170, storm: 260, snow: 150, wind: 46, clouds: 7, sun: 45 }[kind];
      const count = kind === "clouds" ? Math.round(5 + k * 2) : Math.round(n * k);
      for (let i = 0; i < count; i++) {
        if (kind === "rain" || kind === "storm") { const l = rnd(10, 24) * (kind === "storm" ? 1.3 : 1); parts.push({ x: rnd(-50, w + 50), y: rnd(-h, h), l, v: rnd(650, 950) * (kind === "storm" ? 1.25 : 1) }); }
        else if (kind === "snow") parts.push({ x: rnd(0, w), y: rnd(-h, h), r: rnd(2, 5.2), v: rnd(28, 80), ph: rnd(0, 6.28), sway: rnd(14, 40) });
        else if (kind === "wind") parts.push({ x: rnd(-200, w), y: rnd(0, h), len: rnd(70, 190), v: rnd(420, 880), ph: rnd(0, 6.28), amp: rnd(4, 14) });
        else if (kind === "clouds") parts.push({ x: rnd(-200, w), y: rnd(10, h * 0.7), s: rnd(0.8, 1.9), v: rnd(10, 26) });
        else if (kind === "sun") parts.push({ x: rnd(0, w), y: rnd(0, h), r: rnd(1.2, 3.4), v: rnd(10, 26), ph: rnd(0, 6.28) });
      }
    }
    function cloud(x, y, s) {
      ctx.beginPath();
      [[0, 0, 34], [38, -14, 42], [82, 0, 34], [40, 8, 38]].forEach(([dx, dy, r]) => { ctx.moveTo(x + dx * s + r * s, y + dy * s); ctx.arc(x + dx * s, y + dy * s, r * s, 0, 6.2832); });
      ctx.fill();
    }
    function makeBolt() {
      const pts = [[rnd(w * 0.15, w * 0.85), 0]]; let [x, y] = pts[0];
      while (y < h * rnd(0.45, 0.8)) { y += rnd(30, 60); x += rnd(-40, 40); pts.push([x, y]); }
      return pts;
    }
    function frame(dt) {
      t += dt; ctx.clearRect(0, 0, w, h);
      const kind = api.kind;
      if (kind === "rain" || kind === "storm") {
        ctx.strokeStyle = kind === "storm" ? "rgba(150,175,230,.6)" : "rgba(110,150,215,.55)"; ctx.lineWidth = kind === "storm" ? 1.6 : 1.2; ctx.lineCap = "round"; ctx.beginPath();
        for (const p of parts) { p.y += p.v * dt; p.x -= p.v * 0.18 * dt; if (p.y > h + 30) { p.y = -30; p.x = rnd(0, w + 120); } ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.l * 0.18, p.y - p.l); }
        ctx.stroke();
        if (kind === "storm") {
          nextBolt -= dt; if (nextBolt <= 0) { bolt = makeBolt(); flash = 1; nextBolt = rnd(2.5, 6); }
          if (flash > 0) {
            ctx.fillStyle = `rgba(255,255,255,${flash * 0.28})`; ctx.fillRect(0, 0, w, h);
            if (bolt) { ctx.strokeStyle = `rgba(255,250,200,${Math.min(1, flash * 1.4)})`; ctx.lineWidth = 2.6; ctx.shadowColor = "rgba(255,240,150,.9)"; ctx.shadowBlur = 14; ctx.beginPath(); bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.shadowBlur = 0; }
            flash -= dt * 2.4; if (flash <= 0) bolt = null;
          }
        }
      } else if (kind === "snow") {
        ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.strokeStyle = "rgba(110,160,215,.55)"; ctx.lineWidth = 0.8;
        for (const p of parts) { p.y += p.v * dt; p.x += Math.sin(t * 0.9 + p.ph) * p.sway * dt; if (p.y > h + 10) { p.y = -10; p.x = rnd(0, w); } ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill(); ctx.stroke(); }
      } else if (kind === "wind") {
        ctx.strokeStyle = "rgba(95,140,175,.45)"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
        for (const p of parts) { p.x += p.v * dt; if (p.x - p.len > w) { p.x = -20; p.y = rnd(0, h); } const wob = Math.sin(t * 2 + p.ph) * p.amp; ctx.beginPath(); ctx.moveTo(p.x - p.len, p.y); ctx.quadraticCurveTo(p.x - p.len / 2, p.y + wob, p.x, p.y); ctx.stroke(); }
      } else if (kind === "clouds") {
        ctx.fillStyle = "rgba(140,160,195,.34)";
        for (const p of parts) { p.x += p.v * dt; if (p.x > w + 60) { p.x = -260 * p.s; p.y = rnd(10, h * 0.7); } cloud(p.x, p.y, p.s); }
      } else if (kind === "sun") {
        const cx = Math.max(70, w * 0.1), cy = 90, pulse = 1 + Math.sin(t * 1.4) * 0.05;
        const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 230 * pulse); g.addColorStop(0, "rgba(255,215,90,.8)"); g.addColorStop(0.35, "rgba(255,200,80,.28)"); g.addColorStop(1, "rgba(255,200,80,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 230 * pulse, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = "rgba(255,196,60,.5)"; ctx.lineWidth = 3; ctx.lineCap = "round";
        for (let i = 0; i < 14; i++) { const a = t * 0.25 + (i * 6.2832) / 14, r0 = 62, r1 = 92 + (i % 2) * 18; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke(); }
        ctx.fillStyle = "#ffcf3f"; ctx.beginPath(); ctx.arc(cx, cy, 48, 0, 6.2832); ctx.fill();
        ctx.fillStyle = "rgba(255,205,70,.55)";
        for (const p of parts) { p.y -= p.v * dt; p.x += Math.sin(t + p.ph) * 8 * dt; if (p.y < -10) { p.y = h + 10; p.x = rnd(0, w); } ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill(); }
      }
    }
    function loop(ts) {
      const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts; frame(dt); raf = requestAnimationFrame(loop);
    }
    function set(kind, silent) {
      ensure(); cancelAnimationFrame(raf); raf = 0; api.kind = kind || null; bolt = null; flash = 0; nextBolt = 2; ctx.clearRect(0, 0, w, h);
      if (api.kind) tint.dataset.kind = api.kind; else delete tint.dataset.kind;
      if (api.kind) { seed(); if (reduce()) frame(0); else { last = performance.now(); raf = requestAnimationFrame(loop); } }
      if (!silent) { try { api.kind ? localStorage.setItem("nimbus-fx", api.kind) : localStorage.removeItem("nimbus-fx"); } catch (e) {} }
      listeners.forEach((fn) => fn(api.kind));
    }
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (api.kind && !reduce() && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } });
    return api;
  })();

  // ------------------------------------------------------------ page chrome
  const FX_BUTTONS = [["sun", "Sunshine"], ["clouds", "Clouds"], ["rain", "Rain"], ["storm", "Thunderstorm"], ["snow", "Snow"], ["wind", "Wind"]];

  function nav(active) {
    const links = [["index.html", "Today"], ["browse.html", "Browse"], ["trends.html", "Trends"]];
    const el = document.createElement("nav");
    el.className = "top";
    el.innerHTML = `<div class="wrap"><a class="brand" href="index.html">☁ Nimbus 2000</a>` +
      links.map(([h, t]) => `<a class="link" href="${h}"${h === active ? ' aria-current="page"' : ""}>${t}</a>`).join("") +
      `<span class="fx" role="group" aria-label="Background weather effects">` +
      FX_BUTTONS.map(([k, t]) => `<button type="button" class="fxbtn" data-fx="${k}" aria-pressed="false" title="${t} (click again to turn off)" aria-label="${t} background effect">${icon(k, 20)}</button>`).join("") +
      `</span><span class="spacer"></span><span class="hdr-temp" id="hdr-temp"></span><span class="net" id="net"></span></div>`;
    document.body.prepend(el);
    const net = () => { $("#net").textContent = navigator.onLine ? "" : "Offline: showing last data"; };
    addEventListener("online", net); addEventListener("offline", net); net();
    el.querySelector(".fx").addEventListener("click", (e) => {
      const b = e.target.closest(".fxbtn"); if (!b) return;
      FX.set(FX.kind === b.dataset.fx ? null : b.dataset.fx);
    });
    FX.onChange((k) => el.querySelectorAll(".fxbtn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fx === k))));
    let saved = null; try { saved = localStorage.getItem("nimbus-fx"); } catch (e) {}
    if (saved && FX_BUTTONS.some(([k]) => k === saved)) FX.set(saved, true);
  }

  // Fayetteville, AR on the day of the latest run, shown at the right of the header
  function headerTemp(rows) {
    const el = $("#hdr-temp"); if (!el || !rows.length) return;
    const latest = dates(rows).slice(-1)[0];
    const r = rows.find((x) => x.date === latest && x.item_id === "fayetteville-ar");
    if (!r) return;
    el.innerHTML = `<b>${esc(r.item)}</b> ${r.temperature_2m == null ? "no weather data" : esc(tempBoth(r.temperature_2m, 1))}<small>latest run: ${esc(shortDate(latest))}</small>`;
    el.title = "Temperature recorded for " + r.item + " on " + latest;
  }

  function footer() {
    const f = document.createElement("footer");
    f.innerHTML = `Weather data by <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0).`;
    $("main").parentElement.appendChild(f);  // the page's own .wrap, not the header's
  }

  function registerSW() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  async function boot(active, render) {
    nav(active); registerSW();
    const main = $("main");
    try {
      const data = await load();
      headerTemp(data.rows);
      if (!data.rows.length) { main.insertAdjacentHTML("beforeend", `<p class="muted">No data yet. Run the daily workflow first.</p>`); }
      else render(data, main);
    } catch (e) {
      main.insertAdjacentHTML("beforeend", `<p class="err">Could not load data: ${esc(e.message)}</p>`);
    }
    footer();
  }

  // ------------------------------------------------------------ charts (SVG)
  const W = 640, H = 300, M = { l: 52, r: 14, t: 24, b: 34 };

  function niceTicks(lo, hi, n = 5) {
    if (!isFinite(lo) || !isFinite(hi)) return [0, 1];
    if (lo === hi) { const d = Math.abs(lo) * 0.1 || 1; lo -= d; hi += d; }
    const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0)), r = step0 / mag;
    const step = (r >= 5 ? 10 : r >= 2 ? 5 : r >= 1 ? 2 : 1) * mag;
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
    for (let v = a; v <= b + step / 2; v += step) t.push(Number(v.toFixed(10)));
    return t;
  }

  function axes(ticks, y, innerW) {
    return ticks.map((t) => `<line class="grid" x1="${M.l}" x2="${M.l + innerW}" y1="${y(t)}" y2="${y(t)}"/><text x="${M.l - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t, 2))}</text>`).join("");
  }

  function setChart(el, svg, label) {
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayNumber = (iso) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; };
  const isoFromDay = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  const shortDate = (iso) => { const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(iso); return m ? MONTHS[+m[1] - 1] + " " + +m[2] : iso; };

  /* series: [{name, color, points:[{x: index into labels, y: number|null}]}].
     labels are ISO dates; points are placed by real date, so missing days
     leave a gap instead of being squeezed together.
     altAxis: {unit, f} draws a second axis on the right (e.g. °C -> °F). */
  function lineChart(el, { labels, series, unit = "", label = "Line chart", altAxis = null }) {
    const R = altAxis ? 46 : M.r, iw = W - M.l - R, ih = H - M.t - M.b;
    const ys = series.flatMap((s) => s.points.map((p) => p.y).filter((v) => v != null));
    if (!ys.length) { el.innerHTML = `<p class="muted">No data to show.</p>`; return; }
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const nums = labels.map(dayNumber), byDate = nums.every((n) => n != null);
    const d0 = byDate ? Math.min(...nums) : 0, d1 = byDate ? Math.max(...nums) : 0;
    const x = (i) => M.l + (labels.length < 2 || (byDate && d1 === d0) ? iw / 2
      : byDate ? ((nums[i] - d0) / (d1 - d0)) * iw : (i / (labels.length - 1)) * iw);
    const y = (v) => M.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
    let svg = axes(ticks, y, iw) + `<line class="axis" x1="${M.l}" x2="${M.l + iw}" y1="${M.t + ih}" y2="${M.t + ih}"/>`;
    if (altAxis) svg += ticks.map((t) => `<text x="${M.l + iw + 6}" y="${y(t) + 4}" text-anchor="start">${esc(fmt(altAxis.f(t), 0))}</text>`).join("") +
      `<text x="${M.l + iw + 6}" y="${M.t - 12}" style="font-size:10px">${esc(altAxis.unit)}</text>`;
    // x tick labels: evenly spaced whole days, always ending on the last date
    if (byDate) {
      const span = d1 - d0, step = [1, 2, 3, 5, 7, 14, 30, 60, 90].find((st) => span / st <= 7) || 90, at = [];
      for (let d = d0; d <= d1; d += step) at.push(d);
      if (d1 - at[at.length - 1] >= step * 0.6) at.push(d1);
      
      const pos = (d) => (d1 === d0 ? M.l + iw / 2 : M.l + ((d - d0) / (d1 - d0)) * iw);
      at.forEach((d) => { svg += `<line class="axis" x1="${pos(d)}" x2="${pos(d)}" y1="${M.t + ih}" y2="${M.t + ih + 4}"/><text x="${pos(d)}" y="${H - 12}" text-anchor="middle">${esc(shortDate(isoFromDay(d)))}</text>`; });
    } else {
      const step = Math.max(1, Math.ceil(labels.length / 7));
      labels.forEach((l, i) => { if (i % step === 0 || i === labels.length - 1) svg += `<text x="${x(i)}" y="${H - 12}" text-anchor="middle">${esc(l)}</text>`; });
    }
    for (const s of series) {
      const seg = []; let cur = [];
      s.points.forEach((p) => { if (p.y == null) { if (cur.length) seg.push(cur); cur = []; } else cur.push(p); });
      if (cur.length) seg.push(cur);
      for (const g of seg) if (g.length > 1) svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" points="${g.map((p) => x(p.x) + "," + y(p.y)).join(" ")}"/>`;
      for (const p of s.points) if (p.y != null) svg += `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="3.2" fill="${s.color}"><title>${esc(s.name)}, ${esc(labels[p.x])}: ${esc(fmt(p.y, 2))} ${esc(unit)}${altAxis ? " (" + esc(fmt(altAxis.f(p.y), 1)) + " " + esc(altAxis.unit) + ")" : ""}</title></circle>`;
    }
    if (unit) svg += `<text x="${M.l - 6}" y="${M.t - 12}" text-anchor="end" style="font-size:10px">${esc(unit)}</text>`;
    setChart(el, svg, label);
  }

  /* bars: [{label, value, color?}] ; horizontal bars so long names fit */
  function barChart(el, { bars, unit = "", label = "Bar chart", digits = 1, format = null, right = 70 }) {
    const items = bars.filter((b) => b.value != null);
    if (!items.length) { el.innerHTML = `<p class="muted">No data to show.</p>`; return; }
    const rowH = 24, h = items.length * rowH + 30, left = 120, iw = W - left - right;
    const show = (v) => (format ? format(v) : fmt(v, digits));
    const vals = items.map((b) => b.value), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    const x = (v) => left + ((v - lo) / (hi - lo || 1)) * iw, zero = x(0);
    let svg = `<line class="axis" x1="${zero}" x2="${zero}" y1="4" y2="${h - 22}"/>`;
    items.forEach((b, i) => {
      const yy = 6 + i * rowH, x0 = Math.min(zero, x(b.value)), w = Math.max(1.5, Math.abs(x(b.value) - zero));
      svg += `<text x="${left - 8}" y="${yy + 13}" text-anchor="end">${esc(b.label)}</text>` +
        `<rect x="${x0}" y="${yy}" width="${w}" height="${rowH - 7}" rx="3" fill="${b.color || PALETTE[0]}"><title>${esc(b.label)}: ${esc(show(b.value))} ${format ? "" : esc(unit)}</title></rect>` +
        `<text class="bar-label" x="${b.value >= 0 ? x0 + w + 5 : zero + 5}" y="${yy + 13}" text-anchor="start">${esc(show(b.value))}</text>`;
    });
    if (unit) svg += `<text x="${left}" y="${h - 6}">${esc(unit)}</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
  }

  /* points: [{x, y, label}] */
  function scatterChart(el, { points, xLabel, yLabel, label = "Scatter chart" }) {
    const pts = points.filter((p) => p.x != null && p.y != null);
    if (!pts.length) { el.innerHTML = `<p class="muted">No data to show.</p>`; return; }
    const iw = W - M.l - M.r, ih = H - M.t - M.b;
    const ty = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)));
    const tx = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)));
    const x = (v) => M.l + ((v - tx[0]) / (tx[tx.length - 1] - tx[0] || 1)) * iw;
    const y = (v) => M.t + ih - ((v - ty[0]) / (ty[ty.length - 1] - ty[0] || 1)) * ih;
    let svg = axes(ty, y, iw) + `<line class="axis" x1="${M.l}" x2="${M.l + iw}" y1="${M.t + ih}" y2="${M.t + ih}"/>`;
    tx.forEach((t) => { svg += `<text x="${x(t)}" y="${H - 18}" text-anchor="middle">${esc(fmt(t, 2))}</text>`; });
    svg += `<text x="${M.l + iw / 2}" y="${H - 3}" text-anchor="middle">${esc(xLabel)}</text>` +
      `<text x="${M.l}" y="${M.t}" dy="-2" style="font-size:10px">${esc(yLabel)}</text>`;
    for (const p of pts) svg += `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="4" fill="${PALETTE[0]}" fill-opacity=".55"><title>${esc(p.label)}: ${esc(fmt(p.x, 2))}, ${esc(fmt(p.y, 2))}</title></circle>`;
    setChart(el, svg, label);
  }

  return { NUMERIC, LABEL, UNIT, PALETTE, MOVE_LIMIT, $, esc, num, fmt, withUnit, signed, toF, deltaF, tempBoth, deltaBoth, valueText, changeText, shortDate, condition, icon, weekday, FX, parseCSV, load, dates,
    splitLastTwo, computeMoves, aqiBand, boot, lineChart, barChart, scatterChart };
})();
if (typeof module !== "undefined") module.exports = App;
