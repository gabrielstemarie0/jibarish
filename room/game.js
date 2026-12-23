(() => {
  const $ = (id) => document.getElementById(id);
  const API = "/api/room";
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const LV = ["easy", "medium", "hard"], levelAt = (turn) => LV[Math.floor(turn / 2)];   // cards 1-2 easy, 3-4 medium, 5-6 hard
  const wordOf = (i, turn) => { const lv = levelAt(turn), [a, gib] = LEVELS[lv][i], accept = a.split("|"); return { answer: accept[0], accept, gib }; };

  // same browser id + name as the daily game
  let pid = store.get("jb-pid");
  if (!pid) { pid = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now().toString(16); store.set("jb-pid", pid); }
  let nf = null; import("../namefilter.js").then((m) => { nf = m; }).catch(() => {}); // same name check the server uses
  let name = store.get("jb-name") || "";
  $("name").value = name;

  let view = null, code = null, offset = 0, poll = null, ticker = null, busy = false, key = "", ended = false;

  async function api(method, body, query = "") {
    const res = await fetch(API + query, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    let data = {}; try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new Error(data.error || "something went wrong (" + res.status + ")"); e.status = res.status; throw e; }
    return data;
  }
  const act = (action, extra = {}) => api("POST", { action, code, pid, name, ...extra });
  const section = (id) => { for (const s of ["entry", "lobby", "game", "end"]) $(s).hidden = s !== id; $("goback").hidden = id !== "lobby"; if (id !== "lobby") $("mode").hidden = true; if (id !== "end") $("again-pop").hidden = true; };
  // Leaving from the lobby forgets the room, so coming back shows create/join, not the old code.
  $("goback").addEventListener("click", (e) => { e.preventDefault(); leave(""); });
  document.querySelector(".back").addEventListener("click", () => { if (!$("lobby").hidden || !$("end").hidden) store.del("jb-room"); });
  const entryErr = (m) => { $("entry-err").textContent = m || ""; };

  // ----- getting into a room -----
  function myName() {
    name = $("name").value.trim().slice(0, 16);
    if (!name) { entryErr("Type your name first."); $("name").focus(); return null; }
    if (nf && nf.isBadName(name)) { entryErr(nf.NAME_ERROR); $("name").focus(); return null; }
    store.set("jb-name", name); return name;
  }
  async function enter(v) {
    code = v.code; store.set("jb-room", code);
    history.replaceState(null, "", "?code=" + code);
    apply(v);
    clearInterval(poll); poll = setInterval(refresh, 900);
    clearInterval(ticker); ticker = setInterval(paint, 200);
  }
  $("create").addEventListener("click", async () => {
    if (!myName()) return; entryErr("");
    try { await enter(await api("POST", { action: "create", pid, name, ns: LV.map((l) => LEVELS[l].length) })); } catch (e) { entryErr(e.message); }
  });
  $("join-form").addEventListener("submit", async (e) => {
    e.preventDefault(); if (!myName()) return; entryErr("");
    const c = $("code").value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c)) { entryErr("Room codes are 4 letters."); return; }
    code = c;
    try { await enter(await act("join")); } catch (e2) { code = null; entryErr(e2.message); }
  });
  $("code").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); });
  $("copy").addEventListener("click", async () => {
    const link = location.origin + location.pathname + "?code=" + code;
    try { await navigator.clipboard.writeText(link); $("copy").textContent = "Copied"; } catch { prompt("Send this link to your friend:", link); }
    setTimeout(() => { $("copy").textContent = "Copy invite link"; }, 1600);
  });
  // Start asks the host how to play first: together (one team score) or V.S. (separate scores)
  $("start").addEventListener("click", () => { $("mode").hidden = false; });
  $("m-cancel").addEventListener("click", () => { $("mode").hidden = true; });
  for (const [id, mode] of [["m-together", "together"], ["m-vs", "vs"]]) {
    $(id).addEventListener("click", async () => {
      $("mode").hidden = true;
      try { apply(await act("start", { mode })); } catch (e) { $("lobby-msg").textContent = e.message; }
    });
  }

  // ----- keeping in sync -----
  async function refresh() {
    try { apply(await api("GET", null, `?code=${code}&pid=${encodeURIComponent(pid)}`)); }
    catch (e) { if (e.status === 404) leave("That room has expired."); }
  }
  function leave(msg) {
    clearInterval(poll); clearInterval(ticker); store.del("jb-room"); history.replaceState(null, "", location.pathname);
    view = null; code = null; section("entry"); entryErr(msg);
  }
  function apply(v) {
    if (v.you < 0) { leave("You're not in that room."); return; }
    offset = v.now - Date.now();
    const before = view ? view.results.length : v.results.length;
    if (view && view.status === "done" && v.status === "playing") resetEnd(); // a rematch started
    view = v;
    if (v.results.length > before && !v.results[v.results.length - 1].skipped) {   // the screen flashes green when a card is solved
      document.body.classList.add("win"); setTimeout(() => document.body.classList.remove("win"), 900);
    }
    paint();
  }

  // ----- drawing -----
  const READY = ["for the money", "for the show", "to get ready and...", "to GO!!!"];
  const TEAM_MAX = 2 * (CARD_MAX.easy + CARD_MAX.medium + CARD_MAX.hard);
  const vsScores = (v) => v.results.reduce((s, r, i) => { s[1 - (i % 2)] += r.pts; return s; }, [0, 0]); // the typist keeps the points
  function paint() {
    const v = view; if (!v) return;
    if (v.status === "lobby") return paintLobby(v);
    if (v.status === "done") return paintEnd(v);
    paintGame(v);
  }
  function paintLobby(v) {
    section("lobby");
    $("room-code").textContent = v.code;
    const ul = $("players"); ul.textContent = "";
    v.players.forEach((p, i) => { const li = document.createElement("li"); li.textContent = p.name + (i === v.you ? " (you)" : "") + (i === 0 ? " · host" : ""); ul.append(li); });
    if (v.players.length < 2) { const li = document.createElement("li"); li.className = "wait"; li.textContent = "Waiting for your friend…"; ul.append(li); }
    const host = v.you === 0;
    $("start").hidden = !(host && v.players.length === 2);
    $("lobby-msg").textContent = v.players.length < 2 ? "Send them the code or the invite link." : host ? "Ready when you are." : "Waiting for the host to start…";
  }
  function resultLine(r, i) {
    const w = wordOf(r.card, i);
    return r.skipped ? `It was “${w.answer}”` : `✓ ${w.answer}  +${r.pts}`;
  }
  function paintGame(v) {
    section("game");
    $("modeline").textContent = v.mode === "vs" ? "V.S.: you score for the words you type" : "Together: one team score";
    const now = Date.now() + offset, giving = v.giver === v.you, other = v.players[1 - v.you].name, giver = v.players[v.giver].name;
    const dots = $("dots");
    if (dots.children.length !== v.turns) { dots.textContent = ""; for (let i = 0; i < v.turns; i++) dots.append(document.createElement("i")); }
    [...dots.children].forEach((d, n) => { d.className = n < v.turn ? "done" : n === v.turn ? "now" : ""; });
    $("round").textContent = `Card ${v.turn + 1} of ${v.turns}`;
    $("tag").textContent = levelAt(v.turn); $("tag").className = "tag " + levelAt(v.turn);

    if (now < v.startsAt) {                                   // short countdown between cards
      if (v.turn === 0) {                                     // before the game: 1 for the money, 2 for the show...
        const n = Math.min(4, Math.max(1, Math.floor((now - (v.startsAt - 4000)) / 1000) + 1));
        $("pts").textContent = n; $("cap").textContent = READY[n - 1];
      } else { $("pts").textContent = Math.max(1, Math.ceil((v.startsAt - now) / 1000)); $("cap").textContent = ""; }
      $("pts").className = "pts count";
      $("role").textContent = giving ? "Next: you read the card out loud" : `Next: ${giver} reads, you type`;
      $("gib").textContent = ""; $("answer-form").hidden = true; $("skip").hidden = true;
      $("reveal").textContent = v.results.length ? resultLine(v.results[v.results.length - 1], v.results.length - 1) : "";
      key = "";
      return;
    }
    $("cap").textContent = "";
    const lv = levelAt(v.turn), p = pointsFor(now - v.startsAt, CARD_MAX[lv]);
    $("pts").textContent = p; $("pts").className = "pts" + (p <= CARD_MAX[lv] * 0.2 ? " low" : "");
    $("reveal").textContent = "";
    $("skip").hidden = false;
    if (giving) {
      $("role").textContent = v.turn >= 4 ? "Read it out loud exactly as written. It's scrambled, so your friend has to unjumble it!" : "Read this out loud. Don't spell it!";
      $("gib").textContent = wordOf(v.card, v.turn).gib; $("answer-form").hidden = true;
    } else {
      $("role").textContent = v.turn >= 4 ? `${giver} is reading you a card. Heads up: it's scrambled, so rearrange the sounds in your head.` : `${giver} is reading you a card. Type the word.`;
      $("gib").textContent = "🎧"; $("answer-form").hidden = false;
      if (key !== v.turn + "-on") { const inp = $("answer"); inp.value = ""; inp.disabled = false; inp.focus(); }
    }
    key = v.turn + "-on";
  }
  let endDrawn = false;
  function paintEnd(v) {
    section("end");
    if (endDrawn) return; endDrawn = true;
    const total = v.results.reduce((s, r) => s + r.pts, 0), vs = v.mode === "vs";
    $("total").textContent = total;
    $("team").hidden = vs; $("vs").hidden = !vs; $("vs-verdict").hidden = !vs;
    const ol = $("cards"); ol.textContent = "";
    v.results.forEach((r, i) => {
      const w = wordOf(r.card, i), li = document.createElement("li"), d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"), pt = document.createElement("div");
      d.className = "w"; pt.className = "p";
      b.textContent = w.answer; s.textContent = `${levelAt(i)} · ${v.players[i % 2].name} read “${w.gib}”` + (vs ? ` · ${v.players[1 - (i % 2)].name} typed it` : "") + (r.skipped ? " · skipped" : ` · ${(r.ms / 1000).toFixed(1)}s`);
      pt.textContent = r.pts; d.append(b, s); li.append(d, pt); ol.append(li);
    });
    if (vs) playVs(v);
    $("share").onclick = async () => {
      const sc = vsScores(v), mark = (r, i) => (r.skipped ? "⬛" : r.pts >= 0.8 * CARD_MAX[levelAt(i)] ? "🟩" : r.pts >= 0.5 * CARD_MAX[levelAt(i)] ? "🟨" : "🟧");
      const t = `${vs ? `Jibarish V.S.: ${v.players[0].name} ${sc[0]} - ${sc[1]} ${v.players[1].name}` : `Jibarish with a friend: ${total}/${TEAM_MAX}`}\n${v.results.map(mark).join("")}\n${location.origin}/room/`;
      try { await navigator.clipboard.writeText(t); $("share").textContent = "Copied"; } catch { prompt("Copy your result:", t); }
      setTimeout(() => { $("share").textContent = "Share"; }, 1600);
    };
  }
  // V.S. ending: both scores build up together, the lower one stops first, the winner keeps climbing alone
  function playVs(v) {
    const sc = vsScores(v), win = sc[0] === sc[1] ? -1 : sc[0] > sc[1] ? 0 : 1, board = $("vs");
    [0, 1].forEach((i) => { $("vs-name" + i).textContent = v.players[i].name + (i === v.you ? " (you)" : ""); });
    const set = (i, val) => { $("vs-sc" + i).textContent = Math.round(val); $("vs-bar" + i).style.height = Math.min(100, val) + "%"; };
    const done = () => {
      [0, 1].forEach((i) => set(i, sc[i]));
      board.classList.remove("tense"); board.classList.add("over");
      if (win >= 0) { $("vs-s" + win).classList.add("won"); $("vs-s" + (1 - win)).classList.add("lost"); }
      $("vs-verdict").textContent = win < 0 ? "It's a tie!" : win === v.you ? "You win!" : v.players[win].name + " wins!";
      if (win >= 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches) confetti(board);
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    $("vs-verdict").textContent = "";
    const dur = sc.map((s) => 2200 + 60 * s), end = Math.max(...dur), t0 = performance.now(), stopped = [false, false];
    const ease = (k) => 1 - Math.pow(1 - k, 4); // crawls toward the end, that is the suspense
    const step = (now) => {
      const t = now - t0;
      [0, 1].forEach((i) => {
        set(i, sc[i] * ease(Math.min(1, t / dur[i])));
        if (t >= dur[i] && !stopped[i]) { stopped[i] = true; $("vs-s" + i).classList.add("stopped"); if (win >= 0 && i !== win) board.classList.add("tense"); }
      });
      if (t < end) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  }
  function confetti(host) {
    const colors = ["#ff5ea8", "#6dff6d", "#ffe14d", "#ff3b30", "#fff"];
    for (let i = 0; i < 48; i++) {
      const c = document.createElement("i"); c.className = "confetti";
      c.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};animation-delay:${Math.random() * 0.6}s;animation-duration:${1.6 + Math.random() * 1.4}s`;
      host.append(c); setTimeout(() => c.remove(), 4000);
    }
  }
  // a rematch puts the end screen back to its blank state
  function resetEnd() {
    endDrawn = false; key = "";
    $("vs").className = "vs"; $("vs-verdict").textContent = "";
    for (const i of [0, 1]) { $("vs-s" + i).className = "vs-side"; $("vs-sc" + i).textContent = "0"; $("vs-bar" + i).style.height = "0"; }
    $("again-pop").hidden = true;
  }
  // Play again: same mode or the other one, same two players, new cards
  $("again").addEventListener("click", () => {
    const cur = view && view.mode === "vs" ? "vs" : "together", other = cur === "vs" ? "together" : "vs", nm = (m) => (m === "vs" ? "V.S." : "Together");
    for (const [id, m, label] of [["a-same", cur, "Same mode"], ["a-other", other, "Other mode"]]) {
      const b = $(id); b.dataset.mode = m; b.className = "opt " + (m === "vs" ? "versus" : "together"); b.firstChild.textContent = `${label} (${nm(m)})`;
    }
    $("again-pop").hidden = false;
  });
  $("again-pop").addEventListener("click", async (e) => {
    if (e.target === e.currentTarget) { $("again-pop").hidden = true; return; }
    const b = e.target.closest(".opt"); if (!b) return;
    $("again-pop").hidden = true;
    try { apply(await act("rematch", { mode: b.dataset.mode, ns: LV.map((l) => LEVELS[l].length) })); } catch (e2) { $("reveal").textContent = e2.message; }
  });

  // ----- playing -----
  $("answer-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = view, inp = $("answer"), g = norm(inp.value);
    if (!v || busy || !g || v.status !== "playing") return;
    if (wordOf(v.card, v.turn).accept.some((a) => norm(a) === g)) {
      busy = true; inp.disabled = true;
      try { apply(await act("solve", { turn: v.turn })); } catch (e2) { $("reveal").textContent = e2.message; inp.disabled = false; }
      busy = false;
    } else { inp.classList.remove("wrong"); void inp.offsetWidth; inp.classList.add("wrong"); inp.select(); }
  });
  $("skip").addEventListener("click", async () => {
    const v = view; if (!v || busy || v.status !== "playing") return;
    busy = true;
    try { apply(await act("skip", { turn: v.turn })); } catch {}
    busy = false;
  });

  // ----- boot: ?code=ABCD links, or resume the room this browser was in -----
  (async () => {
    const q = (new URLSearchParams(location.search).get("code") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    const saved = store.get("jb-room");
    if (q) $("code").value = q;
    const target = q || saved;
    if (!target) { section("entry"); return; }
    code = target;
    try {
      const v = await api("GET", null, `?code=${code}&pid=${encodeURIComponent(pid)}`);
      if (v.you >= 0) return enter(v);                     // already in: resume
      if (name && v.status === "lobby") return enter(await act("join"));
      code = null; section("entry"); entryErr(name ? "That room has already started." : "");
    } catch (e) { code = null; store.del("jb-room"); section("entry"); entryErr(q ? "Couldn't find room " + q + "." : ""); }
  })();
})();
