(() => {
  const $ = (id) => document.getElementById(id);
  const ROUNDS = 3, MAX = 100;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? Math.min(ms, 50) : ms));

  // ----- daily cards (same for everyone, picked by UTC date) -----
  const dayKey = () => new Date().toISOString().slice(0, 10);
  const hash = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  function rngFor(seed) {
    let a = hash(seed);
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // three cards that get harder: the first is easy, the second medium, the last hard
  const ORDER = ["easy", "medium", "hard"];
  function pickCards(day) {
    return ORDER.map((lv) => {
      const words = LEVELS[lv], r = rngFor("jibarish-" + lv + "-" + day), [a, gib] = words[Math.floor(r() * words.length)], accept = a.split("|");
      return { level: lv, answer: accept[0], accept, gib };
    });
  }

  // ----- scoring: 100 points per card, minus 1 for every full second spent -----
  const pointsFor = (ms) => Math.max(0, MAX - Math.floor(ms / 1000));
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const isRight = (card, guess) => { const g = norm(guess); return g !== "" && card.accept.some((a) => norm(a) === g); };

  const today = dayKey();
  const cards = pickCards(today);
  let state = store.get("jb-state");
  if (!state || state.day !== today) state = { day: today, rounds: [], startedAt: null };
  const save = () => store.set("jb-state", state);
  let pid = store.get("jb-pid");
  if (!pid) { pid = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now().toString(16); store.set("jb-pid", pid); }
  let name = store.get("jb-name") || "Player" + Math.floor(1000 + Math.random() * 9000);
  let result = null;
  const filterReady = import("../namefilter.js").catch(() => null); // same name check the server uses
  async function api(method, body, query = "") {
    const res = await fetch("/api/jibarish" + query, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) { let m = "api " + res.status; try { m = (await res.json()).error || m; } catch {} throw new Error(m); }
    return res.json();
  }
  let timer = null, busy = false;

  // ----- playing -----
  function show(view) { for (const id of ["start", "play-view", "end"]) $(id).hidden = id !== view; }
  function tick() {
    if (busy || state.startedAt == null) return;
    const ms = Date.now() - state.startedAt, p = pointsFor(ms);
    $("pts").textContent = p;
    $("pts").classList.toggle("low", p <= 20);
    if (p <= 0) finishCard(true, true); // out of time: counts as a skip, then on to the next card (or the end screen)
  }
  function showCard() {
    const i = state.rounds.length;
    $("round").textContent = `Card ${i + 1} of ${ROUNDS}`;
    [...$("dots").children].forEach((d, n) => { d.className = n < i ? "done" : n === i ? "now" : ""; });
    $("gib").textContent = cards[i].gib;
    $("tag").textContent = cards[i].level; $("tag").className = "tag " + cards[i].level;
    $("hint").textContent = cards[i].level === "hard" ? "Scrambled! The sounds are out of order, so unjumble them." : "";
    $("reveal").textContent = "";
    const inp = $("answer"); inp.value = ""; inp.disabled = false; inp.classList.remove("wrong");
    $("skip").disabled = false;
    show("play-view");
    tick(); clearInterval(timer); timer = setInterval(tick, 200);
    inp.focus();
  }
  function beginCard() {
    if (!state.startedAt) { state.startedAt = Date.now(); save(); }
    showCard();
  }
  async function finishCard(skipped, timedOut) {
    if (busy || state.startedAt == null) return;
    busy = true;
    clearInterval(timer);
    const card = cards[state.rounds.length], ms = timedOut ? MAX * 1000 : Date.now() - state.startedAt;
    const pts = skipped ? 0 : pointsFor(ms);
    state.rounds.push({ pts, ms, skipped });
    state.startedAt = null; save();
    $("answer").disabled = true; $("skip").disabled = true;
    $("pts").textContent = pts;
    $("reveal").textContent = skipped ? (timedOut ? "Time’s up! " : "") + `It was “${card.answer}”` : `✓ ${card.answer}  +${pts}`;
    if (!skipped) document.body.classList.add("win");
    await wait(1500);
    document.body.classList.remove("win");
    busy = false;
    if (state.rounds.length < ROUNDS) beginCard(); else showEnd();
  }
  $("play").addEventListener("click", beginCard);
  $("skip").addEventListener("click", () => finishCard(true));
  $("answer-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    const inp = $("answer");
    if (!inp.value.trim()) return;
    if (isRight(cards[state.rounds.length], inp.value)) return finishCard(false);
    inp.classList.remove("wrong"); void inp.offsetWidth; inp.classList.add("wrong");
    inp.select();
  });
  // ----- results -----
  const total = () => state.rounds.reduce((s, r) => s + r.pts, 0);
  function shareText() {
    const line = state.rounds.map((r) => (r.skipped ? "⬛" : r.pts >= 80 ? "🟩" : r.pts >= 50 ? "🟨" : "🟧") + " " + r.pts).join("  ");
    const pct = result && result.me ? ` · beat ${result.me.beaten}%` : "";
    return `Jibarish ${today}\n${total()}/${ROUNDS * MAX}${pct}\n${line}\n${location.origin}${location.pathname}`;
  }
  function showEnd() {
    clearInterval(timer);
    $("total").textContent = total();
    $("cards").innerHTML = "";
    state.rounds.forEach((r, i) => {
      const li = document.createElement("li"), w = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"), p = document.createElement("div");
      w.className = "w"; p.className = "p";
      b.textContent = cards[i].answer; s.textContent = cards[i].level + " · " + cards[i].gib + (r.skipped ? " · skipped" : ` · ${(r.ms / 1000).toFixed(1)}s`);
      p.textContent = r.pts; w.append(b, s); li.append(w, p); $("cards").append(li);
    });
    show("end");
    countdown();
    recordRun();
    renderRuns();
    leaderboard();
  }

  // ----- your runs: every finished daily in this browser, ranked best to worst -----
  const getRuns = () => (store.get("jb-runs") || []).filter((x) => x && typeof x.day === "string" && Number.isInteger(x.pts));
  function recordRun() {
    const runs = getRuns();
    if (!runs.some((x) => x.day === state.day)) { runs.push({ day: state.day, pts: total() }); store.set("jb-runs", runs.slice(-365)); }
  }
  function renderRuns() {
    const runs = getRuns().map((x) => ({ day: x.day, pts: x.pts }));
    if (!runs.some((x) => x.day === state.day)) runs.push({ day: state.day, pts: total() });
    const ranked = [...runs].sort((a, b) => b.pts - a.pts || b.day.localeCompare(a.day));
    const rankOf = (pts) => 1 + ranked.filter((x) => x.pts > pts).length; // ties share a rank
    const mineAt = ranked.findIndex((x) => x.day === state.day), rank = rankOf(total()), best = Math.max(1, ranked[0].pts);
    $("runs-sub").textContent = runs.length === 1 ? "First run: today's score sets the bar to beat."
      : rank === 1 ? `New personal best! #1 of ${runs.length} runs.` : `Today ranks #${rank} of ${runs.length} runs.`;
    const ol = $("runs"); ol.textContent = "";
    const niceDay = (d) => d === state.day ? "Today" : new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const add = (x) => {
      const li = document.createElement("li"); li.className = x.day === state.day ? "me" : "";
      const r = document.createElement("span"); r.className = "r"; r.textContent = "#" + rankOf(x.pts);
      const d = document.createElement("span"); d.className = "d"; d.textContent = niceDay(x.day);
      const bar = document.createElement("span"); bar.className = "bar"; const f = document.createElement("i"); f.style.width = Math.max(4, Math.round((100 * x.pts) / best)) + "%"; bar.append(f);
      const t = document.createElement("b"); t.className = "t"; t.textContent = x.pts;
      li.append(r, d, bar, t); ol.append(li);
    };
    const SHOW = 5;
    if (mineAt < SHOW) ranked.slice(0, SHOW).forEach(add);
    else { ranked.slice(0, SHOW - 1).forEach(add); const gap = document.createElement("li"); gap.className = "gap"; gap.textContent = "···"; ol.append(gap); add(ranked[mineAt]); }
    $("runs-box").hidden = false;
  }

  // ----- where you placed: score distribution of everyone who played today -----
  const BUCKETS = 12;
  function curvePath(pts) { // smooth curve through the bar tops
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6}, ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6}, ${p2[0]} ${p2[1]}`;
    }
    return d;
  }
  function buildChart(host, hist, pts, max) {
    const L = 16, R = 304, W = R - L, base = 124, top = 24, maxBar = Math.max(1, ...hist);
    const bars = hist.map((v, i) => [L + ((i + 0.5) / BUCKETS) * W, base - (v / maxBar) * (base - top)]);
    const area = `${curvePath([[L, base], ...bars, [R, base]])} L${R} ${base} L${L} ${base} Z`;
    const target = L + (pts / max) * W;
    host.innerHTML = `<svg viewBox="0 0 320 160" width="100%" aria-hidden="true">
      <defs><clipPath id="chart-clip"><rect id="chart-clip-rect" x="0" y="0" width="${L}" height="160"/></clipPath></defs>
      <path d="${area}" fill="#fff" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
      <path d="${area}" fill="#6dff6d" stroke="#000" stroke-width="3" stroke-linejoin="round" clip-path="url(#chart-clip)"/>
      <path d="M${L} ${base} H${R}" stroke="#000" stroke-width="3"/>
      <g font-family="Space Grotesk,system-ui,sans-serif" font-size="10" font-weight="700" fill="#000" text-anchor="middle"><text x="${L}" y="141">0</text><text x="${(L + R) / 2}" y="141">${max / 2}</text><text x="${R}" y="141">${max}</text></g>
      <g id="chart-line" transform="translate(${L} 0)"><line x1="0" y1="14" x2="0" y2="${base}" stroke="#000" stroke-width="3"/><circle cx="0" cy="14" r="5" fill="#ff5ea8" stroke="#000" stroke-width="3"/>
        <g id="chart-bubble"><rect x="-30" y="-14" width="60" height="20" fill="#ffe14d" stroke="#000" stroke-width="3"/><text id="chart-bubble-text" x="0" y="0" text-anchor="middle" font-family="Space Grotesk,system-ui,sans-serif" font-size="12" font-weight="700" fill="#000">0%</text></g></g></svg>`;
    return { L, target, setX(x, pct) {
      host.querySelector("#chart-line").setAttribute("transform", `translate(${x} 0)`);
      host.querySelector("#chart-clip-rect").setAttribute("width", String(x));
      host.querySelector("#chart-bubble-text").textContent = pct + "%";
      host.querySelector("#chart-bubble").setAttribute("transform", `translate(${x < 33 ? 33 - x : x > 287 ? 287 - x : 0} 14)`); // keep the label inside the graph
    } };
  }
  function showStanding(animate) {
    const me = result.me, chart = buildChart($("chart"), result.hist, me.pts, result.max || 300);
    $("standing").hidden = false;
    if (!animate || reduced) { chart.setX(chart.target, me.beaten); $("pct").textContent = me.beaten; return; }
    $("pct").textContent = "0"; chart.setX(chart.L, 0);
    const t0 = performance.now(), dur = 1800;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in and out
      chart.setX(chart.L + (chart.target - chart.L) * e, Math.round(me.beaten * e));
      $("pct").textContent = Math.round(me.beaten * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function renderLeaderboard() {
    const ol = $("lb"); ol.textContent = "";
    const add = (cls, r, n, t, you) => {
      const li = document.createElement("li"); li.className = cls;
      const rank = document.createElement("span"); rank.className = "r"; rank.textContent = r;
      const who = document.createElement("span"); who.className = "n";
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = n; who.append(nm);
      if (you) { const tag = document.createElement("small"); tag.className = "you-tag"; tag.textContent = "(YOU)"; who.append(tag); } // your name, then a lighter (YOU)
      const pts = document.createElement("span"); pts.className = "t"; pts.textContent = t;
      li.append(rank, who, pts); ol.append(li);
    };
    const myName = (result.me && result.me.name) || name;
    let youShown = false;
    result.top.forEach((row, i) => { if (row.you) youShown = true; add(row.you ? "you" : "", String(i + 1), row.you ? myName : row.name, String(row.pts), row.you); });
    if (!youShown && result.me) {
      const gap = document.createElement("li"); gap.className = "gap"; gap.textContent = "···"; ol.append(gap);
      add("you", String(result.me.rank), myName, String(result.me.pts), true);
    }
  }
  async function leaderboard() {
    const fresh = !state.submitted;
    const nf = await filterReady;
    if (nf && nf.isBadName(name)) { name = "Player" + Math.floor(1000 + Math.random() * 9000); store.set("jb-name", name); } // a name saved earlier that is no longer allowed
    try {
      result = state.submitted ? await api("GET", null, `?pid=${encodeURIComponent(pid)}`)
        : await api("POST", { day: state.day, pid, name, rounds: state.rounds.map((r) => ({ pts: r.pts, ms: Math.round(r.ms) })) });
      if (!result.me) { result = null; return; }
      state.submitted = true; save();
    } catch { result = null; return; }       // no backend configured: the game still works, just without a leaderboard
    if (result.hist) showStanding(fresh);
    $("lbh").hidden = false; $("name-form").hidden = false;
    $("name").value = name;
    renderLeaderboard();
  }
  $("name-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = (m) => { $("name-err").textContent = m || ""; };
    const n = $("name").value.trim().slice(0, 16); if (!n) return;
    err("");
    const nf = await filterReady;
    if (nf && nf.isBadName(n)) { err(nf.NAME_ERROR); return; }
    try { const r = await api("POST", { day: state.day, pid, name: n, rename: true }); if (r.me) result = r; }
    catch (ex) { if (!/^api \d+$/.test(ex.message)) { err(ex.message); return; } } // rejected by the server filter
    name = n; store.set("jb-name", n);
    renderLeaderboard();
  });
  function countdown() {
    const el = $("countdown");
    const upd = () => {
      const n = new Date(), next = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1), s = Math.max(0, Math.floor((next - n) / 1000));
      el.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, "0")).join(":");
      if (s === 0) location.reload();
    };
    upd(); setInterval(upd, 1000);
  }
  $("share").addEventListener("click", async () => {
    const t = shareText(), btn = $("share");
    try { await navigator.clipboard.writeText(t); btn.textContent = "Copied"; }
    catch { prompt("Copy your result:", t); }
    setTimeout(() => { btn.textContent = "Share"; }, 1600);
  });

  // ----- boot -----
  if (state.rounds.length >= ROUNDS) showEnd();
  else if (state.startedAt) showCard();          // resume mid-card after a refresh; the clock kept running
  else if (state.rounds.length > 0) { $("play").textContent = "Continue"; show("start"); }
})();
