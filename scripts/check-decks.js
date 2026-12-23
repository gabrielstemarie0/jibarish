// Checks the "no repeats" systems. Run: node scripts/check-decks.js
// Daily: over several full cycles, no level repeats a word until all its words have been used, and a new cycle never opens with the last word.
// Rooms: dealing many games from one room never repeats a word until a level's deck runs out, and a game never holds the same word twice.
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
eval(fs.readFileSync(path.join(root, "data.js"), "utf8") + ";globalThis.LEVELS=LEVELS");
const slice = (file, from, to) => { const s = fs.readFileSync(path.join(root, file), "utf8"), a = s.indexOf(from), b = s.indexOf(to, a); if (a < 0 || b < 0) throw new Error("markers moved in " + file); return s.slice(a, b); };
let bad = 0; const fail = (m) => { bad++; console.log("✗ " + m); };

// ----- daily -----
const hash = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function rngFor(seed) { let a = hash(seed); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ORDER = ["easy", "medium", "hard"];
const daily = new Function("LEVELS", "rngFor", "ORDER", slice("daily/game.js", "const EPOCH", "// ----- scoring") + "; return pickCards;")(LEVELS, rngFor, ORDER);
const day0 = Date.UTC(2026, 0, 1);
for (const lv of ORDER) {
  const n = LEVELS[lv].length, seen = [];
  for (let d = 0; d < n * 3; d++) seen.push(daily(new Date(day0 + d * 864e5).toISOString().slice(0, 10))[ORDER.indexOf(lv)].answer);
  for (let c = 0; c < 3; c++) { const cyc = seen.slice(c * n, (c + 1) * n); if (new Set(cyc).size !== n) fail(`daily ${lv}: a word repeated inside cycle ${c + 1}`); }
  for (let c = 1; c < 3; c++) if (seen[c * n] === seen[c * n - 1]) fail(`daily ${lv}: cycle ${c + 1} opens with the word that ended the last one`);
  console.log(`daily ${lv}: ${n} words, 3 cycles checked`);
}

// ----- rooms -----
const room = new Function("crypto", slice("functions/api/room.js", "function shuffled", "function begin") + "; return pickCards;")(globalThis.crypto);
const ns = ORDER.map((lv) => LEVELS[lv].length);
for (const players of [2, 5, 10]) {
  const s = { ns }, dealt = ns.map(() => []);
  const games = Math.ceil((Math.max(...ns) * 2.5) / players);
  for (let g = 0; g < games; g++) {
    const cards = room(s, players);
    if (cards.length !== 3 * players) fail(`room ${players}p: wrong card count`);
    for (let lv = 0; lv < 3; lv++) {
      const part = cards.slice(lv * players, (lv + 1) * players);
      if (new Set(part).size !== players) fail(`room ${players}p: a game repeats a word in ${ORDER[lv]}`);
      dealt[lv].push(...part);
    }
  }
  for (let lv = 0; lv < 3; lv++) { const first = dealt[lv].slice(0, ns[lv]); if (new Set(first).size !== first.length) fail(`room ${players}p ${ORDER[lv]}: repeat before the deck ran out`); }
  console.log(`room ${players} players: ${games} games dealt, no repeats before a deck ran out`);
}
console.log(bad ? `\n${bad} problem(s)` : "\nAll good");
process.exit(bad ? 1 : 0);
