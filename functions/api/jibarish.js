// Jibarish leaderboard. Needs a Cloudflare D1 database bound as DB (schema: schema.sql).
// GET  /api/jibarish?pid=...                 your result and score graph (only once pid has finished today's daily)
// POST /api/jibarish {day,pid,name,rounds}   submit a score; rounds = [{pts,ms}] x3 (first one per player per day wins)
// POST /api/jibarish {day,pid,name,rename:true} change your leaderboard name
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const utcDay = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16);
import { isBadName, NAME_ERROR } from "../../namefilter.js";
const ROUNDS = 3;
// Result graph: 10 buckets of 10 points across 0-100. Keep in sync with BUCKETS in daily/game.js.
const BUCKETS = 10, MAXPTS = 100, WIDTH = MAXPTS / BUCKETS;
const MAXES = [10, 30, 60]; // easy, medium, hard: the three daily cards in order. Points fall evenly to 0 over 100 s.
const HIST_SQL = Array.from({ length: BUCKETS }, (_, i) => `COALESCE(SUM(pts >= ${i * WIDTH}${i + 1 < BUCKETS ? ` AND pts < ${(i + 1) * WIDTH}` : ""}), 0) AS b${i}`).join(", ");
// 30 simulated players per day (same for everyone). They are the base of the percentile, so
// "you beat X%" means something from the first real player on. Same idea as Equationle's bots.
// Each bot plays the three cards the way real players do, within what is humanly possible (nobody
// answers in under a second): Easy 2-9 of 10, Medium 8-28 of 30, Hard 0-53 of 60 (0 is a skip).
// So a bot totals 10 to 90. The shape of the crowd changes every day: each day picks its own skew per card.
const SIM = 30, RANGE = { easy: [2, 9], medium: [8, 28], hard: [0, 53] };
function simScores(day) {
  let a = 2166136261; for (const ch of "jibarish-sim-" + day) { a ^= ch.charCodeAt(0); a = Math.imul(a, 16777619); } a >>>= 0;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const skew = { easy: 0.4 + 1.8 * r(), medium: 0.4 + 1.8 * r(), hard: 0.4 + 1.8 * r() }; // <1 leans high, >1 leans low
  const skip = 0.25 * r();                                                                   // share of bots that skip the hard card
  const pick = (lv) => { const [lo, hi] = RANGE[lv]; return lo + Math.round((hi - lo) * r() ** skew[lv]); };
  return Array.from({ length: SIM }, () => pick("easy") + pick("medium") + (r() < skip ? 0 : pick("hard")));
}

// "You beat X%" is measured against the simulated players plus every real player who submitted BEFORE you.
// Players who finish after you don't change your number, so it stays the same when you come back to it.
async function summary(db, day, pid) {
  const mine = pid ? await db.prepare("SELECT name, pts, ms, created, rowid AS rid FROM jibarish_scores WHERE day = ? AND pid = ? AND pts <= 100").bind(day, pid).first() : null;
  if (!mine) return { day, me: null }; // the graph and the percentage are only for players who have finished today's daily
  const sim = simScores(day);
  // the group you are compared with: the simulated players + the real players who submitted before you (rowid breaks a same-millisecond tie)
  const before = (cond = "1 = 1") => db.prepare(`SELECT COUNT(*) AS c FROM jibarish_scores WHERE day = ? AND pts <= 100 AND (created < ? OR (created = ? AND rowid < ?)) AND ${cond}`);
  const bind = (q, ...x) => q.bind(day, mine.created, mine.created, mine.rid, ...x);
  const h = await db.prepare(`SELECT ${HIST_SQL} FROM jibarish_scores WHERE day = ? AND pts <= 100 AND (created < ? OR (created = ? AND rowid < ?))`).bind(day, mine.created, mine.created, mine.rid).first();
  const hist = Array.from({ length: BUCKETS }, (_, i) => h["b" + i]);
  for (const v of sim) hist[Math.min(BUCKETS - 1, Math.floor(v / WIDTH))]++;
  const earlier = (await bind(before()).first()).c;
  const lower = (await bind(before("pts < ?"), mine.pts).first()).c;
  const same = (await bind(before("pts = ?"), mine.pts).first()).c;
  // beaten = share of that group with a lower score; a tie counts half; always between 5% and 98%
  const below = lower + sim.filter((v) => v < mine.pts).length + 0.5 * (same + sim.filter((v) => v === mine.pts).length);
  const shownName = isBadName(mine.name) ? "Player" : mine.name; // hide any name saved before the filter existed
  return { day, hist, max: MAXPTS, me: { name: shownName, pts: mine.pts, ms: mine.ms, beaten: Math.max(5, Math.min(98, Math.round((below / (earlier + SIM)) * 100))) } };
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "leaderboard not configured" }, 503);
  const url = new URL(request.url);
  const pidOk = (p) => typeof p === "string" && /^[0-9a-zA-Z-]{8,64}$/.test(p);

  if (request.method === "GET") {
    const pid = url.searchParams.get("pid");
    return json(await summary(env.DB, utcDay(), pidOk(pid) ? pid : null));
  }
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  let b; try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const day = b.day;
  let name = cleanName(b.name) || "Player";
  if (!pidOk(b.pid)) return json({ error: "bad pid" }, 400);
  if (day !== utcDay() && day !== utcDay(-1)) return json({ error: "that day is closed" }, 400);

  if (b.rename) {
    if (isBadName(name)) return json({ error: NAME_ERROR }, 400);
    await env.DB.prepare("UPDATE jibarish_scores SET name = ? WHERE day = ? AND pid = ?").bind(name, day, b.pid).run();
  } else {
    if (isBadName(name)) name = "Player"; // a score is never lost over a bad name, it just goes in as "Player"
    const r = b.rounds;
    if (!Array.isArray(r) || r.length !== ROUNDS) return json({ error: "bad rounds" }, 400);
    let pts = 0, ms = 0;
    for (const [i, x] of r.entries()) {
      const mx = MAXES[i];
      if (!x || !Number.isInteger(x.pts) || !Number.isInteger(x.ms) || x.pts < 0 || x.pts > mx || x.ms < 0 || x.ms > 36e5) return json({ error: "bad rounds" }, 400);
      if (x.pts > 0 && x.ms < 400) return json({ error: "bad time" }, 400); // nobody reads, types and submits that fast
      if (x.pts > Math.max(0, mx - Math.floor((x.ms * mx) / 1e5))) return json({ error: "bad points" }, 400); // points must match the clock
      pts += x.pts; ms += x.ms;
    }
    await env.DB.prepare("DELETE FROM jibarish_scores WHERE day = ? AND pid = ? AND pts > 100").bind(day, b.pid).run(); // drop this player's score from the old 300-point scale
    await env.DB.prepare("INSERT OR IGNORE INTO jibarish_scores (day, pid, name, pts, ms, created) VALUES (?, ?, ?, ?, ?, ?)").bind(day, b.pid, name, pts, ms, Date.now()).run();
  }
  return json(await summary(env.DB, day, b.pid));
}
