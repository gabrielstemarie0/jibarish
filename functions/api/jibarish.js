// Jibarish leaderboard. Needs a Cloudflare D1 database bound as DB (schema: schema.sql).
// GET  /api/jibarish?level=easy&pid=...       today's totals, top 10 and (if pid has played) your rank
// POST /api/jibarish {day,pid,name,rounds}   submit a score; rounds = [{pts,ms}] x3 (first one per player per day wins)
// POST /api/jibarish {day,pid,name,rename:true} change your leaderboard name
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const utcDay = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16);
const ROUNDS = 3, LEVELS = ["easy", "medium", "hard"];
// Each level has its own leaderboard. The level is folded into the "day" column ("hard:2026-12-19"), so no schema change is needed.
const levelOf = (l) => (LEVELS.includes(l) ? l : "easy");

async function summary(db, day, pid) {
  const total = (await db.prepare("SELECT COUNT(*) AS c FROM jibarish_scores WHERE day = ?").bind(day).first()).c;
  const { results } = await db.prepare("SELECT name, pts, ms, pid FROM jibarish_scores WHERE day = ? ORDER BY pts DESC, ms ASC, created ASC LIMIT 10").bind(day).all();
  const out = { day, total, top: results.map((r) => ({ name: r.name, pts: r.pts, ms: r.ms, you: r.pid === pid })), me: null };
  if (pid) {
    const mine = await db.prepare("SELECT name, pts, ms FROM jibarish_scores WHERE day = ? AND pid = ?").bind(day, pid).first();
    if (mine) {
      const ahead = (await db.prepare("SELECT COUNT(*) AS c FROM jibarish_scores WHERE day = ? AND (pts > ? OR (pts = ? AND ms < ?))").bind(day, mine.pts, mine.pts, mine.ms).first()).c;
      const lower = (await db.prepare("SELECT COUNT(*) AS c FROM jibarish_scores WHERE day = ? AND pts < ?").bind(day, mine.pts).first()).c;
      out.me = { name: mine.name, pts: mine.pts, ms: mine.ms, rank: ahead + 1, beaten: Math.round((lower / total) * 100) };
    }
  }
  return out;
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "leaderboard not configured" }, 503);
  const url = new URL(request.url);
  const pidOk = (p) => typeof p === "string" && /^[0-9a-zA-Z-]{8,64}$/.test(p);

  if (request.method === "GET") {
    const pid = url.searchParams.get("pid");
    return json(await summary(env.DB, levelOf(url.searchParams.get("level")) + ":" + utcDay(), pidOk(pid) ? pid : null));
  }
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  let b; try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const day = b.day, name = cleanName(b.name) || "Player", key = levelOf(b.level) + ":" + day;
  if (!pidOk(b.pid)) return json({ error: "bad pid" }, 400);
  if (day !== utcDay() && day !== utcDay(-1)) return json({ error: "that day is closed" }, 400);

  if (b.rename) {
    await env.DB.prepare("UPDATE jibarish_scores SET name = ? WHERE day = ? AND pid = ?").bind(name, key, b.pid).run();
  } else {
    const r = b.rounds;
    if (!Array.isArray(r) || r.length !== ROUNDS) return json({ error: "bad rounds" }, 400);
    let pts = 0, ms = 0;
    for (const x of r) {
      if (!x || !Number.isInteger(x.pts) || !Number.isInteger(x.ms) || x.pts < 0 || x.pts > 100 || x.ms < 0 || x.ms > 36e5) return json({ error: "bad rounds" }, 400);
      if (x.pts > 0 && x.ms < 400) return json({ error: "bad time" }, 400); // nobody reads, types and submits that fast
      if (x.pts > Math.max(0, 100 - Math.floor(x.ms / 1000))) return json({ error: "bad points" }, 400); // points must match the clock
      pts += x.pts; ms += x.ms;
    }
    await env.DB.prepare("INSERT OR IGNORE INTO jibarish_scores (day, pid, name, pts, ms, created) VALUES (?, ?, ?, ?, ?, ?)").bind(key, b.pid, name, pts, ms, Date.now()).run();
  }
  return json(await summary(env.DB, key, b.pid));
}
