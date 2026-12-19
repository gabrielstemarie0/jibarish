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
  function pickCards(lv, day) {
    const words = LEVELS[lv], r = rngFor("jibarish-" + lv + "-" + day), idx = words.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    return idx.slice(0, ROUNDS).map((i) => { const [a, gib] = words[i], accept = a.split("|"); return { answer: accept[0], accept, gib }; });
  }

  // ----- scoring: 100 points per card, minus 1 for every full second spent -----
  const pointsFor = (ms) => Math.max(0, MAX - Math.floor(ms / 1000));
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const isRight = (card, guess) => { const g = norm(guess); return g !== "" && card.accept.some((a) => norm(a) === g); };

  const today = dayKey();
  // each level is its own daily puzzle with its own progress and leaderboard
  let level, cards, state;
  const save = () => store.set("jb-state-" + level, state);
  function loadLevel(lv) {
    level = lv; store.set("jb-level", lv);
    cards = pickCards(lv, today);
    state = store.get("jb-state-" + lv);
    if (!state || state.day !== today) state = { day: today, rounds: [], startedAt: null };
    result = null; busy = false; clearInterval(timer);
  }
  let pid = store.get("jb-pid");
  if (!pid) { pid = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now().toString(16); store.set("jb-pid", pid); }
  let name = store.get("jb-name") || "Player" + Math.floor(1000 + Math.random() * 9000);
  var result = null;
  async function api(method, body, query = "") {
    const res = await fetch("/api/jibarish" + query, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) throw new Error("api " + res.status);
    return res.json();
  }
  var timer = null, busy = false;

  // ----- playing -----
  function show(view) { for (const id of ["start", "play-view", "end"]) $(id).hidden = id !== view; }
  function tick() {
    const p = pointsFor(Date.now() - state.startedAt);
    $("pts").textContent = p;
    $("pts").classList.toggle("low", p <= 20);
  }
  function showCard() {
    const i = state.rounds.length;
    $("round").textContent = `Card ${i + 1} of ${ROUNDS}`;
    [...$("dots").children].forEach((d, n) => { d.className = n < i ? "done" : n === i ? "now" : ""; });
    $("gib").textContent = cards[i].gib;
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
  async function finishCard(skipped) {
    if (busy || state.startedAt == null) return;
    busy = true;
    clearInterval(timer);
    const card = cards[state.rounds.length], ms = Date.now() - state.startedAt;
    const pts = skipped ? 0 : pointsFor(ms);
    state.rounds.push({ pts, ms, skipped });
    state.startedAt = null; save();
    $("answer").disabled = true; $("skip").disabled = true;
    $("pts").textContent = pts;
    $("reveal").textContent = skipped ? `It was “${card.answer}”` : `✓ ${card.answer}  +${pts}`;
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
  if ("speechSynthesis" in window) {
    $("hear").hidden = false;
    $("hear").addEventListener("click", () => {
      const u = new SpeechSynthesisUtterance(cards[state.rounds.length].gib.toLowerCase());
      u.rate = 1.1; speechSynthesis.cancel(); speechSynthesis.speak(u);
      $("answer").focus();
    });
  }

  // ----- results -----
  const total = () => state.rounds.reduce((s, r) => s + r.pts, 0);
  function shareText() {
    const line = state.rounds.map((r) => (r.skipped ? "⬛" : r.pts >= 80 ? "🟩" : r.pts >= 50 ? "🟨" : "🟧") + " " + r.pts).join("  ");
    const pct = result && result.me ? ` · beat ${result.me.beaten}%` : "";
    return `Jibarish ${level} ${today}\n${total()}/${ROUNDS * MAX}${pct}\n${line}\n${location.origin}${location.pathname}`;
  }
  function showEnd() {
    clearInterval(timer);
    $("beat").hidden = true; $("lbh").hidden = true; $("name-form").hidden = true; $("lb").textContent = "";
    $("end-level").textContent = level;
    $("total").textContent = total();
    $("cards").innerHTML = "";
    state.rounds.forEach((r, i) => {
      const li = document.createElement("li"), w = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"), p = document.createElement("div");
      w.className = "w"; p.className = "p";
      b.textContent = cards[i].answer; s.textContent = cards[i].gib + (r.skipped ? " · skipped" : ` · ${(r.ms / 1000).toFixed(1)}s`);
      p.textContent = r.pts; w.append(b, s); li.append(w, p); $("cards").append(li);
    });
    show("end");
    countdown();
    leaderboard();
  }
  function renderLeaderboard() {
    const ol = $("lb"); ol.textContent = "";
    const add = (cls, r, n, t) => {
      const li = document.createElement("li"); li.className = cls;
      for (const [c, v] of [["r", r], ["n", n], ["t", t]]) { const x = document.createElement("span"); x.className = c; x.textContent = v; li.append(x); }
      ol.append(li);
    };
    let youShown = false;
    result.top.forEach((row, i) => { if (row.you) youShown = true; add(row.you ? "you" : "", String(i + 1), row.you ? "You" : row.name, String(row.pts)); });
    if (!youShown && result.me) {
      const gap = document.createElement("li"); gap.className = "gap"; gap.textContent = "···"; ol.append(gap);
      add("you", String(result.me.rank), "You", String(result.me.pts));
    }
  }
  async function leaderboard() {
    try {
      result = state.submitted ? await api("GET", null, `?level=${level}&pid=${encodeURIComponent(pid)}`)
        : await api("POST", { day: state.day, level, pid, name, rounds: state.rounds.map((r) => ({ pts: r.pts, ms: Math.round(r.ms) })) });
      if (!result.me) { result = null; return; }
      state.submitted = true; save();
    } catch { result = null; return; }       // no backend configured: the game still works, just without a leaderboard
    $("pct").textContent = result.me.beaten;
    $("beat").hidden = false; $("lbh").hidden = false; $("name-form").hidden = false;
    $("name").value = name;
    renderLeaderboard();
  }
  $("name-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = $("name").value.trim().slice(0, 16); if (!n) return;
    name = n; store.set("jb-name", n);
    try { const r = await api("POST", { day: state.day, level, pid, name, rename: true }); if (r.me) result = r; } catch {}
    renderLeaderboard();
  });
  let cdTimer = null;
  function countdown() {
    const el = $("countdown");
    const upd = () => {
      const n = new Date(), next = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1), s = Math.max(0, Math.floor((next - n) / 1000));
      el.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, "0")).join(":");
      if (s === 0) location.reload();
    };
    upd(); if (!cdTimer) cdTimer = setInterval(upd, 1000);
  }
  $("share").addEventListener("click", async () => {
    const t = shareText(), btn = $("share");
    try { await navigator.clipboard.writeText(t); btn.textContent = "Copied"; }
    catch { prompt("Copy your result:", t); }
    setTimeout(() => { btn.textContent = "Share"; }, 1600);
  });

  // ----- level picker (on the start screen and the end screen) -----
  function renderPickers() {
    for (const id of ["levels-start", "levels-end"]) {
      const box = $(id); box.textContent = "";
      for (const lv of Object.keys(LEVELS)) {
        const b = document.createElement("button"), done = (store.get("jb-state-" + lv) || {}).day === today && (store.get("jb-state-" + lv).rounds || []).length >= ROUNDS;
        b.type = "button"; b.className = "lv" + (lv === level ? " on" : "");
        const t = document.createElement("b"); t.textContent = lv[0].toUpperCase() + lv.slice(1) + (done ? " ✓" : "");
        const d = document.createElement("span"); d.textContent = LEVEL_INFO[lv];
        b.append(t, d); b.addEventListener("click", () => go(lv)); box.append(b);
      }
    }
  }
  function go(lv) {
    loadLevel(lv); renderPickers();
    if (state.rounds.length >= ROUNDS) showEnd();
    else if (state.startedAt) showCard();          // resume mid-card after a refresh; the clock kept running
    else { $("play").textContent = state.rounds.length > 0 ? "Continue" : "Play " + lv; show("start"); }
  }

  // ----- boot -----
  const want = new URLSearchParams(location.search).get("level") || store.get("jb-level");
  go(LEVELS[want] ? want : "easy");
})();
