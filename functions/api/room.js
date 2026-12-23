// Jibarish multiplayer rooms. Needs the same D1 database bound as DB (schema: schema.sql, table "rooms").
// 2 to 10 players per room, sitting in a circle. Each card, one player reads the gibberish out loud and the player after them
// (their "next" in the circle) types the word. There are 3 x players cards: everyone types one easy, one medium and one hard card.
// In team V.S. each team keeps to its own circle (a pair reads to each other) and the teams take turns: team 1's easy cards, then team 2's, then medium, then hard.
// Points are the same as the daily game (easy 10, medium 30, hard 60, 1 point lost per second), measured on the server clock.
// Mode "together": both players share one team score. Mode "vs": the player who typed the word keeps the points.
// GET  /api/room?code=ABCD&pid=...                  current room state (polled about once a second)
// POST /api/room {action:"create",pid,name,ns,size} ns = number of words in each level of data.js: [easy, medium, hard]; size = 2..10 seats
// Difficulty ramps up: the first round of cards is easy, the second medium, the third hard.
//                {action:"join",code,pid,name}
//                {action:"start",code,pid,mode,teams} host only, needs 2+ players. mode = "together" or "vs". teams (vs with 3+ players, optional):
//                                                   one team number 0-4 per player, in join order, every team 2-8 players; leave it out and everyone plays alone
//                {action:"pause",code,pid,on}       host only: pause (on true) or resume the game; the clock stops while paused
//                {action:"end",code,pid,step}       host only: step "ask" (are you sure? the game pauses), "no" (carry on), "yes" (status becomes "ended" for everyone)
//                {action:"building",code,pid,on}    host only: tell the others the team page is open (on) or closed
//                {action:"rematch",code,pid,mode}   any player, once the game is done: new cards, same players (and same teams)
//                {action:"solve",code,pid,turn}     the guesser got it
import { isBadName, NAME_ERROR } from "../../namefilter.js";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const LEVELS = ["easy", "medium", "hard"], MAXSEATS = 10, GAP = 3500, START_GAP = 4000, MAXES = [10, 30, 60], ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const pidOk = (p) => typeof p === "string" && /^[0-9a-zA-Z-]{8,64}$/.test(p);
const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16) || "Player";
const codeOk = (c) => typeof c === "string" && /^[A-Z]{4}$/.test(c);
const nsOk = (ns) => Array.isArray(ns) && ns.length === 3 && ns.every((n) => Number.isInteger(n) && n >= MAXSEATS && n <= 5000);
// teams: a number 0-4 per player; at least two teams, each with 2 to 8 players
const teamsOk = (t, n) => {
  if (!Array.isArray(t) || t.length !== n || !t.every((x) => Number.isInteger(x) && x >= 0 && x <= 4)) return false;
  const sizes = Object.values(t.reduce((c, x) => ({ ...c, [x]: (c[x] || 0) + 1 }), {}));
  return sizes.length >= 2 && sizes.every((k) => k >= 2 && k <= 8);
};
const turnsOf = (s) => s.turns || 6;
const err = (error, status = 400) => ({ err: { error, status } });

function advance(s, now, result) {
  s.results.push(result); s.turn++;
  if (s.turn >= turnsOf(s)) s.status = "done"; else s.startsAt = now + GAP;
}
const limitOf = (s) => MAXES[Math.floor(s.turn / s.players.length)] * 1000; // a card has as many seconds as it has points
function tick(s, now) { // a card nobody solves before its points run out scores 0 and moves on
  if (s.status === "playing" && !s.paused && now >= s.startsAt + limitOf(s)) advance(s, now, { card: s.cards[s.turn], pts: 0, ms: limitOf(s), skipped: true });
}
function view(s, pid, now) {
  const you = s.players.findIndex((p) => p.pid === pid);
  const n = s.players.length;
  const out = { code: s.code, status: s.status, mode: s.mode || "together", size: s.size || 2, building: !!s.building, paused: !!s.paused, pausedAt: s.pausedAt, ending: !!s.ending, teamed: !!s.teams, now, you,
    players: s.players.map((p, i) => ({ name: isBadName(p.name) ? "Player" : p.name, ...(s.teams ? { team: s.teams[i] } : {}) })), turns: turnsOf(s), turn: s.turn, results: s.results };
  if (s.status === "playing") {
    out.startsAt = s.startsAt; out.seq = s.seq; [out.giver, out.typist] = s.seq[s.turn];
    if (you === out.giver || you === out.typist) out.card = s.cards[s.turn]; // trust-based: the typist's browser checks the answer against data.js
  }
  if (s.status === "done") out.seq = s.seq;
  return out;
}
// Words come off a shuffled deck per level that lives as long as the room: nothing repeats (also across rematches) until every word of a level
// has been dealt, then that level is reshuffled. A card is an index into the level's list in data.js.
function shuffled(n, skip) {
  const o = [], buf = new Uint32Array(1);
  for (let i = 0; i < n; i++) if (!skip.has(i)) o.push(i);
  for (let i = o.length - 1; i > 0; i--) { crypto.getRandomValues(buf); const j = buf[0] % (i + 1); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}
function pickCards(s, players) { // players words from each level, in turn order
  if (!s.deck) s.deck = s.ns.map((n) => shuffled(n, new Set()));
  return s.ns.flatMap((n, lv) => {
    const take = s.deck[lv].splice(0, players);
    if (take.length < players) { s.deck[lv] = shuffled(n, new Set(take)); take.push(...s.deck[lv].splice(0, players - take.length)); }   // deck ran out: reshuffle without repeating inside this game
    return take;
  });
}
function begin(s, now, mode, teams) { // (re)start the game with the players in the room
  const n = s.players.length;
  s.mode = mode === "vs" ? "vs" : "together";
  if (s.mode === "vs" && n > 2 && teamsOk(teams, n)) s.prefTeams = teams;   // remembered for rematches
  s.teams = s.mode === "vs" && n > 2 ? s.prefTeams || null : null;
  // turn order: [reader, typist] per card. Each level, every player types once. With teams, one team goes through its pairs, then the next team does.
  const groups = s.teams ? [...new Set(s.teams)].sort().map((x) => s.teams.flatMap((y, i) => (y === x ? [i] : []))) : [s.players.map((_, i) => i)];
  s.seq = [0, 1, 2].flatMap(() => groups.flatMap((m) => m.map((p, j) => [p, m[(j + 1) % m.length]])));
  s.paused = false; s.pausedAt = 0; s.building = false; s.cards = pickCards(s, n); s.turns = 3 * n; s.results = []; s.turn = 0; s.status = "playing"; s.startsAt = now + START_GAP;
}
// read-modify-write with an optimistic version check, so two players acting at once can't clobber each other
async function mutate(db, code, fn) {
  for (let i = 0; i < 5; i++) {
    const row = await db.prepare("SELECT state, version FROM rooms WHERE code = ?").bind(code).first();
    if (!row) return err("no such room", 404);
    const s = JSON.parse(row.state), before = JSON.stringify(s), now = Date.now();
    tick(s, now);
    const e = fn(s, now);
    if (e) return e;
    if (JSON.stringify(s) === before) return { state: s, now };
    const r = await db.prepare("UPDATE rooms SET state = ?, version = version + 1, updated = ? WHERE code = ? AND version = ?").bind(JSON.stringify(s), now, code, row.version).run();
    if (r.meta.changes) return { state: s, now };
  }
  return err("busy, try again", 409);
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "multiplayer not configured" }, 503);
  const db = env.DB, url = new URL(request.url);

  if (request.method === "GET") {
    const code = (url.searchParams.get("code") || "").toUpperCase(), pid = url.searchParams.get("pid");
    if (!codeOk(code)) return json({ error: "bad code" }, 400);
    const r = await mutate(db, code, () => null);
    return r.err ? json({ error: r.err.error }, r.err.status) : json(view(r.state, pidOk(pid) ? pid : null, r.now));
  }
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  let b; try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  if (!pidOk(b.pid)) return json({ error: "bad pid" }, 400);
  const pid = b.pid, name = cleanName(b.name);
  if ((b.action === "create" || b.action === "join") && isBadName(name)) return json({ error: NAME_ERROR }, 400);

  if (b.action === "create") {
    const ns = b.ns, size = b.size === undefined ? 2 : b.size;
    if (!nsOk(ns)) return json({ error: "bad word counts" }, 400);
    if (!Number.isInteger(size) || size < 2 || size > MAXSEATS) return json({ error: "bad room size" }, 400);
    await db.prepare("DELETE FROM rooms WHERE updated < ?").bind(Date.now() - 6 * 36e5).run();
    for (let i = 0; i < 8; i++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => ALPHA[x % ALPHA.length]).join("");
      const s = { code, status: "lobby", players: [{ pid, name }], size, ns, cards: [], turn: 0, startsAt: 0, results: [] };
      try { await db.prepare("INSERT INTO rooms (code, state, version, updated) VALUES (?, ?, 0, ?)").bind(code, JSON.stringify(s), Date.now()).run(); }
      catch { continue; } // code already taken, try another
      return json(view(s, pid, Date.now()));
    }
    return json({ error: "could not make a room, try again" }, 503);
  }

  const code = String(b.code || "").toUpperCase();
  if (!codeOk(code)) return json({ error: "bad code" }, 400);
  const r = await mutate(db, code, (s, now) => {
    const me = s.players.findIndex((p) => p.pid === pid);
    switch (b.action) {
      case "join":
        if (me >= 0) { s.players[me].name = name; return null; }       // rejoining after a refresh
        if (s.status !== "lobby" || s.players.length >= (s.size || 2)) return err("that room is full", 409);
        s.players.push({ pid, name }); return null;
      case "start":
        if (me !== 0) return err("only the host can start", 403);
        if (s.players.length < 2) return err("waiting for a friend", 409);
        if (b.mode === "vs" && b.teams !== undefined && !teamsOk(b.teams, s.players.length)) return err("every team needs 2 to 8 players");
        if (s.status === "lobby") begin(s, now, b.mode, b.teams);
        return null;
      case "building":                                          // the host is on the team page: everyone else sees "the host is cookin'"
        if (me !== 0) return err("only the host can do that", 403);
        if (s.status === "lobby") s.building = !!b.on;
        return null;
      case "pause":                                              // host only: freeze the clock, or carry on where it stopped
        if (me !== 0) return err("only the host can pause", 403);
        if (s.status !== "playing" || s.ending || !!b.on === !!s.paused) return null;
        if (b.on) { s.paused = true; s.pausedAt = now; }
        else { s.startsAt += now - s.pausedAt; s.paused = false; s.pausedAt = 0; }   // the paused time doesn't count against the card
        return null;
      case "end":                                                // host only: "ask" opens the are-you-sure box (the game pauses), "no" carries on, "yes" ends it for everyone
        if (me !== 0) return err("only the host can end the game", 403);
        if (s.status !== "playing") return null;
        if (b.step === "yes") { s.status = "ended"; s.ending = false; s.paused = false; return null; }
        if (b.step === "ask" && !s.ending) { s.ending = true; if (!s.paused) { s.paused = true; s.pausedAt = now; s.endPaused = true; } }
        else if (b.step === "no" && s.ending) {
          s.ending = false;
          if (s.endPaused) { s.startsAt += now - s.pausedAt; s.paused = false; s.pausedAt = 0; s.endPaused = false; }   // it was only paused for the question
        }
        return null;
      case "rematch":
        if (me < 0) return err("not in this room", 403);
        if (s.status !== "done") return null;                 // the other player already started it
        if (!nsOk(s.ns)) return err("this room can't rematch, make a new one");
        begin(s, now, b.mode);
        return null;
      case "solve": {
        if (me < 0) return err("not in this room", 403);
        if (s.status !== "playing" || b.turn !== s.turn) return null;   // stale click: the turn already moved on
        if (s.paused) return err("The game is paused.", 409);
        if (now < s.startsAt) return null;
        const n = s.players.length;
        if (me !== s.seq[s.turn][1]) return err("only the player typing can answer", 403);
        const ms = now - s.startsAt, mx = MAXES[Math.floor(s.turn / n)];
        advance(s, now, { card: s.cards[s.turn], pts: Math.max(0, mx - Math.floor(ms / 1000)), ms, skipped: false });
        return null;
      }
      default: return err("unknown action");
    }
  });
  return r.err ? json({ error: r.err.error }, r.err.status) : json(view(r.state, pid, r.now));
}
