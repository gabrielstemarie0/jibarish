// Word-list checker. Run: node scripts/check-words.js
// Exits 1 if any word breaks the rules for its level, so a "too easy" card can't slip in.
//
// MEDIUM = wrong breaks. The gibberish must NOT be the answer with the spaces moved
// ("Mong Goose" for mongoose). It has to be respelled so that the letters change, the
// word breaks fall in the wrong places, and the answer can't be read straight off the card.
const fs = require("fs");
const path = require("path");
eval(fs.readFileSync(path.join(__dirname, "..", "data.js"), "utf8") + ";globalThis.LEVELS_=LEVELS");
let LEVELS = globalThis.LEVELS_;
// Optional: check a file of candidate medium words, e.g.  node scripts/check-words.js --medium candidates.json
// (candidates.json is a list of [answer, gibberish] pairs.)
const mi = process.argv.indexOf("--medium");
if (mi > -1) LEVELS = { medium: JSON.parse(fs.readFileSync(process.argv[mi + 1], "utf8")) };

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function longestCommon(a, b) { // longest shared run of letters
  let best = 0; const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}

// Medium thresholds (tune here, applies to every medium word).
const MEDIUM = {
  minEdits: 3,        // letters that must change vs. the answer (ignoring spaces)
  minEditRatio: 0.3,  // ...and at least this fraction of the longer string
  maxRun: 4,          // longest run of letters copied straight from the answer
  minChunks: 2,
};

let problems = 0;
const seen = new Map();
for (const [level, list] of Object.entries(LEVELS)) {
  for (const [answer, gib] of list) {
    const ans = answer.split("|").map(norm), g = norm(gib);
    const where = `${level}: "${answer}" -> "${gib}"`;
    const fail = (why) => { problems++; console.log(`  ✗ ${where}\n      ${why}`); };
    if (answer.split("|")[0].trim().split(/\s+/).length > 2) fail("answer is longer than 2 words");
    if (seen.has(answer)) fail(`duplicate answer (also in ${seen.get(answer)})`); else seen.set(answer, level);
    if (level === "medium") {
      const edits = Math.min(...ans.map((x) => lev(x, g)));
      const ratio = edits / Math.max(g.length, ans[0].length);
      const run = Math.max(...ans.map((x) => longestCommon(x, g)));
      if (edits === 0) fail("same letters as the answer, only the spaces moved (too easy)");
      else {
        if (edits < MEDIUM.minEdits || ratio < MEDIUM.minEditRatio)
          fail(`too close to the answer (${edits} letter changes, ${Math.round(ratio * 100)}%). Needs ${MEDIUM.minEdits}+ and ${MEDIUM.minEditRatio * 100}%+`);
        if (run > MEDIUM.maxRun) fail(`copies ${run} letters in a row from the answer (max ${MEDIUM.maxRun}), so it's readable at a glance`);
      }
      if (gib.trim().split(/\s+/).length < MEDIUM.minChunks) fail("needs at least 2 chunks");
    }
  }
}
for (const [level, list] of Object.entries(LEVELS)) console.log(`${level}: ${list.length} words`);
console.log(problems ? `\n${problems} problem(s) found` : "\nAll good");
process.exit(problems ? 1 : 0);
