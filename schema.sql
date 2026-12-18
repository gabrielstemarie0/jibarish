-- Run once against the D1 database bound as DB (the same one Equationle uses is fine):
--   wrangler d1 execute <db-name> --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS jibarish_scores (
  day TEXT NOT NULL,      -- UTC date, YYYY-MM-DD
  pid TEXT NOT NULL,      -- random per-browser id, one score per day
  name TEXT NOT NULL,
  pts INTEGER NOT NULL,   -- total points, 0-300
  ms INTEGER NOT NULL,    -- total time spent, tie-breaker (lower is better)
  created INTEGER NOT NULL,
  PRIMARY KEY (day, pid)
);
CREATE INDEX IF NOT EXISTS jibarish_scores_day_pts ON jibarish_scores (day, pts DESC, ms);

-- Multiplayer rooms (functions/api/room.js). Each room is one JSON blob, updated with an optimistic version check.
CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,   -- 4-letter room code
  state TEXT NOT NULL,     -- JSON
  version INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
