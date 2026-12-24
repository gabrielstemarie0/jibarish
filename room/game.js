(() => {
  const $ = (id) => document.getElementById(id);
  const API = "/api/room";
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  // Players sit in a circle. Turn t: player t % n reads, the next player types. n cards per level: easy first, then medium, then hard.
  const LV = ["easy", "medium", "hard"], levelAt = (turn, n) => LV[Math.floor(turn / n)];
  const wordOf = (i, turn, n) => { const lv = levelAt(turn, n), [a, gib] = LEVELS[lv][i], accept = a.split("|"); return { answer: accept[0], accept, gib }; };
  const COLORS = ["#ff5ea8", "#6dff6d", "#ff3b30", "#ffe14d", "#ffffff"], TEAM_NAMES = ["Pink", "Green", "Red", "Yellow", "White"]; // the five Jibarish colours

  // same browser id + name as the daily game
  let pid = store.get("jb-pid");
  if (!pid) { pid = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now().toString(16); store.set("jb-pid", pid); }
  let nf = null; import("../namefilter.js").then((m) => { nf = m; }).catch(() => {}); // same name check the server uses
  let name = store.get("jb-name") || "";
  $("name").value = name;

  let view = null, code = null, offset = 0, poll = null, ticker = null, busy = false, key = "", building = false, teamOf = [], teamCount = 2, picked = null;

  async function api(method, body, query = "") {
    const res = await fetch(API + query, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    let data = {}; try { data = await res.json(); } catch {}
    if (!res.ok) { const e = new Error(data.error || "something went wrong (" + res.status + ")"); e.status = res.status; throw e; }
    return data;
  }
  const act = (action, extra = {}) => api("POST", { action, code, pid, name, ...extra });
  const section = (id) => { for (const s of ["entry", "lobby", "cooking", "teams", "game", "end"]) $(s).hidden = s !== id; $("goback").hidden = id !== "lobby"; if (id !== "lobby") $("mode").hidden = true; if (id !== "end") $("again-pop").hidden = true; };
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
  // Create a room: first pick how many seats (2 to 10)
  $("create").addEventListener("click", () => { if (!myName()) return; entryErr(""); $("size-pop").hidden = false; });
  $("size-cancel").addEventListener("click", () => { $("size-pop").hidden = true; });
  $("size-pop").addEventListener("click", async (e) => {
    if (e.target === e.currentTarget) { $("size-pop").hidden = true; return; }
    const b = e.target.closest(".n"); if (!b) return;
    $("size-pop").hidden = true;
    try { await enter(await api("POST", { action: "create", pid, name, size: +b.dataset.n, ns: LV.map((l) => LEVELS[l].length) })); } catch (e2) { entryErr(e2.message); }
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
  const startGame = async (extra) => {
    try { building = false; apply(await act("start", extra)); } catch (e) { $("lobby-msg").textContent = e.message; $("teams-err").textContent = e.message; }
  };
  $("m-together").addEventListener("click", () => { $("mode").hidden = true; startGame({ mode: "together" }); });
  $("m-vs").addEventListener("click", () => {
    $("mode").hidden = true;
    if (view.players.length >= 4) { building = true; teamCount = 2; teamOf = view.players.map((_, i) => i % 2); picked = null; $("teams-err").textContent = ""; act("building", { on: true }).catch(() => {}); paint(); }  // 4+ players can make teams of 2+
    else startGame({ mode: "vs" });                           // 2-3 players can't make two teams of 2, so everyone plays alone
  });
  $("teams-solo").addEventListener("click", () => startGame({ mode: "vs" }));
  $("teams-back").addEventListener("click", () => { building = false; act("building", { on: false }).catch(() => {}); paint(); });
  $("teams-go").addEventListener("click", () => {
    for (let t = 0; t < teamCount; t++) {
      const c = teamOf.filter((x) => x === t).length;
      if (c < 2 || c > 8) { $("teams-err").textContent = `The ${TEAM_NAMES[t]} team has ${c} player${c === 1 ? "" : "s"}. Every team needs 2 to 8 players.`; return; }
    }
    startGame({ mode: "vs", teams: teamOf.slice(0, view.players.length) });
  });

  // ----- team builder: drag a name onto a team (or tap a name, then tap a team) -----
  function renderTeams() {
    const host = $("team-cols"); host.textContent = "";
    for (let t = 0; t < teamCount; t++) {
      const col = document.createElement("div"), h = document.createElement("h3"), list = document.createElement("div");
      col.className = "tcol"; col.dataset.t = t; list.className = "tl";
      h.style.background = COLORS[t]; h.innerHTML = `<span>${TEAM_NAMES[t]} team</span>`;
      const members = view.players.map((p, i) => [p, i]).filter(([, i]) => teamOf[i] === t);
      h.append(Object.assign(document.createElement("span"), { textContent: members.length }));
      for (const [p, i] of members) {
        const c = document.createElement("div"); c.className = "chip" + (picked === i ? " sel" : ""); c.dataset.i = i; c.textContent = p.name + (i === view.you ? " (you)" : ""); list.append(c);
      }
      col.append(h, list); host.append(col);
    }
    if (teamCount < 5) { const add = document.createElement("div"); add.className = "tcol add"; add.dataset.add = "1"; add.textContent = "+"; add.setAttribute("role", "button"); add.setAttribute("aria-label", "Add a team"); host.append(add); }
  }
  const moveTo = (i, t) => {
    if (teamOf[i] !== t && teamOf.filter((x) => x === t).length >= 8) { $("teams-err").textContent = "A team can have at most 8 players."; picked = null; renderTeams(); return; }
    $("teams-err").textContent = ""; teamOf[i] = t; picked = null; renderTeams();
  };
  let drag = null;
  const colAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest(".tcol:not(.add)"); };
  $("team-cols").addEventListener("pointerdown", (e) => {
    const chip = e.target.closest(".chip"); if (!chip) return;
    drag = { i: +chip.dataset.i, x: e.clientX, y: e.clientY, moved: false, ghost: null };
    chip.setPointerCapture(e.pointerId);
  });
  $("team-cols").addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    if (!drag.moved) { drag.moved = true; drag.ghost = Object.assign(document.createElement("div"), { className: "chip ghost-drag", textContent: view.players[drag.i].name }); document.body.append(drag.ghost); }
    drag.ghost.style.left = e.clientX - 75 + "px"; drag.ghost.style.top = e.clientY - 20 + "px";
    document.querySelectorAll(".tcol.over").forEach((c) => c.classList.remove("over"));
    const col = colAt(e.clientX, e.clientY); if (col) col.classList.add("over");
  });
  const endDrag = (e, cancel) => {
    if (!drag) return;
    const d = drag; drag = null; if (d.ghost) d.ghost.remove();
    document.querySelectorAll(".tcol.over").forEach((c) => c.classList.remove("over"));
    if (cancel) return;
    if (d.moved) { const col = colAt(e.clientX, e.clientY); if (col) moveTo(d.i, +col.dataset.t); }
    else { picked = picked === d.i ? null : d.i; renderTeams(); }
  };
  $("team-cols").addEventListener("pointerup", (e) => endDrag(e, false));
  $("team-cols").addEventListener("pointercancel", (e) => endDrag(e, true));
  $("team-cols").addEventListener("click", (e) => {
    if (e.target.closest(".chip")) return;
    const add = e.target.closest(".tcol.add"); if (add) {
      const most = Math.min(5, Math.floor(view.players.length / 2));   // every team needs at least 2 players
      if (teamCount >= most) { $("teams-err").textContent = `You can't add another team: every team needs at least 2 players, so ${view.players.length} players can make at most ${most} teams.`; return; }
      $("teams-err").textContent = ""; teamCount++; renderTeams(); return;
    }
    const col = e.target.closest(".tcol"); if (col && picked !== null) moveTo(picked, +col.dataset.t);
  });

  // ----- keeping in sync -----
  async function refresh() {
    try { apply(await api("GET", null, `?code=${code}&pid=${encodeURIComponent(pid)}`)); }
    catch (e) { if (e.status === 404) leave("That room has expired."); }
  }
  function leave(msg) {
    clearInterval(poll); clearInterval(ticker); store.del("jb-room"); history.replaceState(null, "", location.pathname);
    view = null; code = null; section("entry"); entryErr(msg);
  }

  // ----- "While you wait": true/false trivia in the lobby; it closes on its own when the game starts -----
  const TRIVIA = [["An octopus has three hearts.", 1], ["Lightning never strikes the same place twice.", 0], ["Honey never really goes bad.", 1], ["Bananas grow on trees.", 0], ["The Great Wall of China is visible from the Moon with the naked eye.", 0], ["A day on Venus is longer than a year on Venus.", 1], ["Goldfish only have a three-second memory.", 0], ["Sharks are older than trees.", 1], ["Humans use only 10% of their brains.", 0], ["A group of crows is called a murder.", 1], ["The Sahara is the largest desert on Earth.", 0], ["Mount Everest is the tallest mountain measured from sea level.", 1], ["Bats are blind.", 0], ["Wombat poop is cube-shaped.", 1], ["The tongue has separate zones for each taste.", 0], ["Venus is the hottest planet in our solar system.", 1], ["Dogs sweat mainly through their tongues.", 0], ["Sound travels faster in water than in air.", 1], ["A tomato is botanically a fruit.", 1], ["Napoleon was unusually short for his time.", 0], ["There are more stars in the universe than grains of sand on Earth, by most estimates.", 1], ["Cows have four stomachs.", 0], ["Peanuts are actually legumes, not nuts.", 1], ["The Eiffel Tower grows taller in summer heat.", 1], ["Spiders are insects.", 0], ["Hot water can freeze faster than cold water under some conditions.", 1], ["Toilet paper was invented in the 20th century.", 0], ["A shrimp's heart is in its head.", 1], ["Australia is wider than the Moon.", 1], ["Sloths can hold their breath longer than dolphins.", 1], ["Fortune cookies were invented in China.", 0], ["Penguins live at the North Pole.", 0], ["An adult human has more bones than a newborn baby.", 0], ["Cleopatra lived closer in time to the Moon landing than to the building of the Great Pyramid.", 1], ["Chameleons change color mainly to blend in.", 0], ["Rabbits can vomit.", 0], ["Jupiter is the largest planet in our solar system.", 1],  ["The heart is on the left side in all humans.", 0], ["Butterflies taste with their feet.", 1]];
  let triQ = [], triDone = false;
  const triShow = () => {
    if (!triQ.length) triQ = TRIVIA.map((_, i) => i).sort(() => Math.random() - 0.5);
    const t = TRIVIA[triQ.pop()]; triDone = false; $("tr-q").textContent = t[0]; $("tr-q").dataset.a = t[1];
    $("tr-res").textContent = ""; $("tr-next").hidden = true; for (const b of ["tr-t", "tr-f"]) $(b).disabled = false;
  };
  const triAnswer = (yes) => {
    if (triDone) return; triDone = true;
    $("tr-res").textContent = (yes === ($("tr-q").dataset.a === "1")) ? "Right!" : "Nope, it's " + ($("tr-q").dataset.a === "1" ? "true." : "false.");
    $("tr-t").disabled = $("tr-f").disabled = true; $("tr-next").hidden = false;
  };
  $("wait-btn").addEventListener("click", () => { triShow(); $("trivia").hidden = false; });
  $("tr-x").addEventListener("click", () => { $("trivia").hidden = true; });
  $("tr-t").addEventListener("click", () => triAnswer(true));
  $("tr-f").addEventListener("click", () => triAnswer(false));
  $("tr-next").addEventListener("click", triShow);
  function apply(v) {
    if (v.status === "ended") { store.del("jb-room"); location.href = "../"; return; }   // the host ended the game: everyone goes home
    if (v.you < 0) { leave("You're not in that room."); return; }
    offset = v.now - Date.now();
    const before = view ? view.results.length : v.results.length;
    if (view && view.status === "done" && v.status === "playing") resetEnd(); // a rematch started
    if (v.status !== "lobby") { building = false; $("trivia").hidden = true; }
    view = v;
    if (v.results.length > before && !v.results[v.results.length - 1].skipped) {   // the screen flashes green when a card is solved
      document.body.classList.add("win"); setTimeout(() => document.body.classList.remove("win"), 900);
    }
    paint();
  }

  // ----- drawing -----
  const READY = ["for the money", "for the show", "to get ready and...", "to GO!!!"];
  const PER_PLAYER = CARD_MAX.easy + CARD_MAX.medium + CARD_MAX.hard;   // 100: what one player can earn typing one card of each level
  // V.S. standings: one entry per player, or per team when the host made teams. The typist keeps the points; a team scores the average of its players.
  function standings(v) {
    const per = v.players.map(() => 0);
    v.results.forEach((r, i) => { per[v.seq[i][1]] += r.pts; });
    if (!v.teamed) return v.players.map((p, i) => ({ name: p.name, label: p.name + (i === v.you ? " (you)" : ""), sub: "", score: per[i], max: PER_PLAYER, color: COLORS[i % 5], mine: i === v.you }));
    return [...new Set(v.players.map((p) => p.team))].sort().map((t) => {
      const idx = v.players.map((p, i) => i).filter((i) => v.players[i].team === t);
      return { name: TEAM_NAMES[t] + " team", label: TEAM_NAMES[t] + " team", sub: idx.map((i) => v.players[i].name).join(", "), score: Math.round(idx.reduce((s, i) => s + per[i], 0) / idx.length), max: PER_PLAYER, color: COLORS[t], mine: idx.includes(v.you) };
    });
  }
  function paint() {
    const v = view; if (!v) return;
    if (v.status === "lobby") return paintLobby(v);
    if (v.status === "done") return paintEnd(v);
    paintGame(v);
  }
  function paintLobby(v) {
    if (v.building && v.you !== 0) { section("cooking"); return; }   // the host is on the team page
    if (building && v.you === 0) {                           // the host is dragging players into teams
      section("teams");
      while (teamOf.length < v.players.length) { const c = Array.from({ length: teamCount }, (_, t) => teamOf.filter((x) => x === t).length); teamOf.push(c.indexOf(Math.min(...c))); renderTeams(); }
      if (!$("team-cols").children.length) renderTeams();
      return;
    }
    section("lobby");
    $("room-code").textContent = v.code;
    const ul = $("players"); ul.textContent = "";
    v.players.forEach((p, i) => { const li = document.createElement("li"); li.textContent = p.name + (i === v.you ? " (you)" : "") + (i === 0 ? " · host" : ""); ul.append(li); });
    for (let i = v.players.length; i < v.size; i++) { const li = document.createElement("li"); li.className = "wait"; li.textContent = "Waiting for a player…"; ul.append(li); }
    $("seats").textContent = `${v.players.length} of ${v.size} players`;
    const host = v.you === 0, full = v.players.length >= v.size;
    $("start").hidden = !(host && v.players.length >= 2);
    $("lobby-msg").textContent = v.players.length < 2 ? "Send them the code or the invite link."
      : host ? (full ? "Everyone's here. Ready when you are." : "You can start now or wait for more players.") : "Waiting for the host to start…";
  }
  function resultLine(r, i, n) {
    const w = wordOf(r.card, i, n);
    return r.skipped ? `It was “${w.answer}”` : `✓ ${w.answer}  +${r.pts}`;
  }
  // how many cards until this player reads or types again (0 = it's their card now)
  function waitText(v) {
    const me = v.you;
    if (v.giver === me || v.typist === me) return "";
    for (let t = v.turn + 1; t < v.turns; t++) if (v.seq[t].includes(me)) return t - v.turn === 1 ? "You're next" : `You're on in ${t - v.turn}`;
    return "You're done. Enjoy the show.";
  }
  function pausedCap(v) {   // a pause symbol drawn in the game's black, with the reason for the pause beside it
    $("cap").innerHTML = '<span class="pbars" aria-hidden="true"><i></i><i></i></span>';
    $("cap").append(v.ending ? "The host is deciding whether to end the game…" : "Paused by the host");
  }
  let hintedTurn = -1;
  function paintGame(v) {
    section("game");
    const n = v.players.length, me = v.you, giving = v.giver === me, typing = v.typist === me;
    const giver = v.players[v.giver].name, typist = v.players[v.typist].name, team = v.teamed ? v.players[me].team : null;
    $("modeline").textContent = v.mode !== "vs" ? "Together: one team score"
      : v.teamed ? `V.S.: you're on the ${TEAM_NAMES[team]} team` : n === 2 ? "V.S.: you score for the words you type" : "V.S.: everyone plays for themselves";
    $("modeline").style.cssText = team === null ? "" : `border-left:14px solid ${COLORS[team]};box-shadow:inset 0 0 0 3px #000;padding:4px 10px;background:#fff`;
    const now = v.paused ? v.pausedAt : Date.now() + offset, lvl = levelAt(v.turn, n);   // a paused game shows the moment it stopped
    $("pause").hidden = $("endgame").hidden = me !== 0; $("end-pop").hidden = !(me === 0 && v.ending);
    $("pause").disabled = !!v.ending; $("pause").textContent = v.paused ? "Unpause game" : "Pause game";
    const dots = $("dots");
    if (dots.children.length !== v.turns) { dots.textContent = ""; for (let i = 0; i < v.turns; i++) dots.append(document.createElement("i")); }
    [...dots.children].forEach((d, k) => { d.className = k < v.turn ? "done" : k === v.turn ? "now" : ""; });
    $("round").textContent = `Card ${v.turn + 1} of ${v.turns}`;
    $("tag").textContent = lvl; $("tag").className = "tag " + lvl;

    if (now < v.startsAt) {                                   // short countdown between cards
      if (v.turn === 0) {                                     // before the game: 1 for the money, 2 for the show...
        const c = Math.min(4, Math.max(1, Math.floor((now - (v.startsAt - 4000)) / 1000) + 1));
        $("pts").textContent = c; $("cap").textContent = READY[c - 1];
      } else { $("pts").textContent = Math.max(1, Math.ceil((v.startsAt - now) / 1000)); $("cap").textContent = ""; }
      $("pts").className = "pts count";
      $("role").textContent = giving ? `Next: you read the card to ${typist}` : typing ? `Next: ${giver} reads, you type` : `Next: ${giver} reads to ${typist}`;
      if (v.turn > 0) $("cap").textContent = waitText(v);
      if (v.paused) pausedCap(v);
      $("gib").textContent = ""; $("answer-form").hidden = true;
      $("reveal").textContent = v.results.length ? resultLine(v.results[v.results.length - 1], v.results.length - 1, n) : "";
      key = "";
      return;
    }
    if (v.paused) pausedCap(v); else $("cap").textContent = "";
    const p = pointsFor(now - v.startsAt, CARD_MAX[lvl]), hard = lvl === "hard";
    $("pts").textContent = p; $("pts").className = "pts" + (p <= CARD_MAX[lvl] * 0.2 ? " low" : "");
    $("reveal").textContent = "";
    if (giving) {
      $("role").textContent = hard ? `Read it out loud exactly as written to ${typist}. It's scrambled, so they have to unjumble it!` : `Read this out loud to ${typist}. Don't spell it!`;
      $("gib").textContent = wordOf(v.card, v.turn, n).gib; $("answer-form").hidden = true;
    } else if (typing) {
      $("role").textContent = hard ? `${giver} is reading you a card. Heads up: it's scrambled, so rearrange the sounds in your head.` : `${giver} is reading you a card. Type the word.`;
      $("gib").textContent = "🎧"; $("answer-form").hidden = false;
      if (key !== v.turn + "-on") { const inp = $("answer"); inp.value = ""; inp.disabled = false; inp.focus(); }
      $("answer").disabled = !!v.paused;
      if (hard && p <= HINT_AT && p > 0 && hintedTurn !== v.turn) {   // last 15 s of a hard card: the first half of the answer appears in the bar
        hintedTurn = v.turn; const inp = $("answer"), h = hintOf(wordOf(v.card, v.turn, n).answer);
        if (!norm(inp.value).startsWith(norm(h))) inp.value = h;
        if (!v.paused) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    } else {                                                  // someone else's card: listen in
      $("role").textContent = `${giver} is reading to ${typist}. Hang tight!`; if (v.paused) pausedCap(v); else $("cap").textContent = waitText(v);
      $("gib").textContent = "👂"; $("answer-form").hidden = true;
    }
    key = v.turn + "-on";
  }
  let endDrawn = false;
  function paintEnd(v) {
    section("end");
    if (endDrawn) return; endDrawn = true;
    const n = v.players.length, total = v.results.reduce((s, r) => s + r.pts, 0), vs = v.mode === "vs";
    $("total").textContent = total; $("team-max").textContent = "/" + PER_PLAYER * n;
    $("team").hidden = vs; $("vs").hidden = !vs; $("vs-verdict").hidden = !vs;
    const ol = $("cards"); ol.textContent = "";
    v.results.forEach((r, i) => {
      const w = wordOf(r.card, i, n), li = document.createElement("li"), d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"), pt = document.createElement("div");
      d.className = "w"; pt.className = "p";
      b.textContent = w.answer; s.textContent = `${levelAt(i, n)} · ${v.players[v.seq[i][0]].name} read “${w.gib}” · ${v.players[v.seq[i][1]].name} typed it` + (r.skipped ? " · time ran out" : ` · ${(r.ms / 1000).toFixed(1)}s`);
      pt.textContent = r.pts; d.append(b, s); li.append(d, pt); ol.append(li);
    });
    const st = vs ? standings(v) : null;
    if (vs) playVs(v, st);
    $("share").onclick = async () => {
      const mark = (r, i) => (r.skipped ? "⬛" : r.pts >= 0.8 * CARD_MAX[levelAt(i, n)] ? "🟩" : r.pts >= 0.5 * CARD_MAX[levelAt(i, n)] ? "🟨" : "🟧");
      const head = vs ? "Jibarish V.S.: " + [...st].sort((x, y) => y.score - x.score).map((e) => `${e.name} ${e.score}`).join(" · ") : `Jibarish with ${n === 2 ? "a friend" : n + " players"}: ${total}/${PER_PLAYER * n}`;
      const t = `${head}\n${v.results.map(mark).join("")}\n${location.origin}/room/`;
      try { await navigator.clipboard.writeText(t); $("share").textContent = "Copied"; } catch { prompt("Copy your result:", t); }
      setTimeout(() => { $("share").textContent = "Share"; }, 1600);
    };
  }
  // V.S. ending, for any number of players or teams: every score builds up together, the lower ones stop first,
  // the leader keeps climbing alone with the tension rising, then the winner is revealed.
  function playVs(v, st) {
    const board = $("vs"), N = st.length, rows = N > 5, maxAll = Math.max(...st.map((e) => e.max));
    board.className = "vs" + (rows ? " rows" : ""); board.textContent = "";
    st.forEach((e, i) => {
      if (N === 2 && i === 1) board.append(Object.assign(document.createElement("div"), { className: "vs-mid", textContent: "V.S." }));
      const side = document.createElement("div"), nm = document.createElement("b"), bar = document.createElement("div"), fill = document.createElement("i"), sc = document.createElement("b");
      side.className = "vs-side"; side.id = "vs-s" + i; nm.className = "vs-n"; nm.textContent = e.label;
      if (e.sub) { const sm = document.createElement("small"); sm.textContent = e.sub; nm.append(sm); }
      bar.className = "vs-bar"; fill.style.background = e.color; bar.append(fill); sc.className = "vs-score"; sc.textContent = "0";
      side.append(nm, bar, sc); board.append(side); e.fill = fill; e.sc = sc; e.side = side;
    });
    const set = (e, val) => { e.sc.textContent = Math.round(val); const pct = Math.min(100, (val / maxAll) * 100) + "%"; if (rows) e.fill.style.width = pct; else e.fill.style.height = pct; };
    const top = Math.max(...st.map((e) => e.score)), winners = st.filter((e) => e.score === top), tie = winners.length > 1;
    const done = () => {
      st.forEach((e) => set(e, e.score));
      board.classList.remove("tense"); board.classList.add("over");
      st.forEach((e) => e.side.classList.add(e.score === top ? "won" : "lost"));
      const names = winners.map((e) => e.name);
      $("vs-verdict").textContent = tie ? (N === 2 || names.length === N ? "It's a tie!" : `${names.join(" and ")} tie!`)
        : winners[0].mine ? (v.teamed ? "Your team wins!" : "You win!") : winners[0].name + " wins!";
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) confetti(board);
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    $("vs-verdict").textContent = "";
    const dur = st.map((e) => 2200 + 60 * ((e.score / maxAll) * 100)), end = Math.max(...dur), t0 = performance.now();
    const ease = (k) => 1 - Math.pow(1 - k, 4); // crawls toward the end, that is the suspense
    const step = (now) => {
      const t = now - t0;
      st.forEach((e, i) => {
        set(e, e.score * ease(Math.min(1, t / dur[i])));
        if (t >= dur[i] && !e.stopped) { e.stopped = true; e.side.classList.add("stopped"); if (e.score < top) board.classList.add("tense"); }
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
    $("vs").className = "vs"; $("vs").textContent = ""; $("vs-verdict").textContent = "";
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
  $("pause").addEventListener("click", async () => {
    const v = view; if (!v || busy || v.you !== 0 || v.status !== "playing") return;
    busy = true;
    try { apply(await act("pause", { on: !v.paused })); } catch {}
    busy = false;
  });
  const endStep = async (step) => {
    const v = view; if (!v || busy || v.you !== 0) return;
    busy = true;
    try { apply(await act("end", { step })); } catch {}
    busy = false;
  };
  $("endgame").addEventListener("click", () => endStep("ask"));
  $("end-no").addEventListener("click", () => endStep("no"));
  $("end-yes").addEventListener("click", () => endStep("yes"));
  $("answer-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = view, inp = $("answer"), g = norm(inp.value);
    if (!v || busy || !g || v.paused || v.status !== "playing" || v.typist !== v.you) return;
    if (wordOf(v.card, v.turn, v.players.length).accept.some((a) => norm(a) === g)) {
      busy = true; inp.disabled = true;
      try { apply(await act("solve", { turn: v.turn })); } catch (e2) { $("reveal").textContent = e2.message; inp.disabled = false; }
      busy = false;
    } else { inp.classList.remove("wrong"); void inp.offsetWidth; inp.classList.add("wrong"); inp.select(); }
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
