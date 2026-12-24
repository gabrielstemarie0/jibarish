// Word-list checker. Run: node scripts/check-words.js
// Exits 1 if any word breaks the rules for its level, so a "too easy" card can't slip in.
//
// The three levels get more gibberish each round, measured on how the card SOUNDS read out loud (scripts/sound.js):
// EASY   = syllable by syllable, a giveaway when said aloud.
// MEDIUM = wrong breaks AND wrong sounds. Moving the spaces ("Mong Goose" for mongoose) sounds exactly like the word, so it fails:
//          the consonants have to change too, so that read aloud it is not essentially the answer.
// HARD   = scrambled chunks that are also respelled. Two chunks in a row must not already spell a piece of the answer, and
//          it is not just the answer's own sounds shuffled.
const fs = require("fs");
const path = require("path");
eval(fs.readFileSync(path.join(__dirname, "..", "data.js"), "utf8") + ";globalThis.LEVELS_=LEVELS");
let LEVELS = globalThis.LEVELS_;
// Optional: check a file of candidate medium words, e.g.  node scripts/check-words.js --medium candidates.json
// (candidates.json is a list of [answer, gibberish] pairs.)
const mi = process.argv.indexOf("--medium");
if (mi > -1) LEVELS = { medium: JSON.parse(fs.readFileSync(process.argv[mi + 1], "utf8")) };
const li = process.argv.indexOf("--level");   // node scripts/check-words.js --level hard candidates.json
if (li > -1) LEVELS = { [process.argv[li + 1]]: JSON.parse(fs.readFileSync(process.argv[li + 2], "utf8")) };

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
const { spokenDiff, bagDiff, leaks, successions, addedSounds } = require("./sound.js");
const SOUND = {
  easyMax: 0.5,     // easy: read aloud it stays close to the word
  mediumMin: 0.2,   // medium: at least this share of the consonant sounds differ from the answer when read aloud...
  mediumMax: 0.4,   // ...but no more than this, or it stops sounding like the answer at all (a 4-sound word may change 1 sound, a 6-sound word 2)
  hardMinOrder: 0.5, // hard: in the order printed, at least this share of the sounds are out of place
  hardMinBag: 0.1,   // hard: ...and even unscrambled it is respelled, not just the answer's own sounds...
  hardMaxBag: 0.4,   // ...but only lightly (a sound or two off): the scrambling is what makes it hard, not a different word
  hardMinChunks: 4,
};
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
      const sd = Math.max(...ans.map((x, i) => spokenDiff(answer.split("|")[i], gib)));
      const ad = addedSounds(answer.split("|")[0], gib); if (ad.extra > 1 || ad.longer > 0) fail(`adds made-up sounds (${ad.extra} sounds the word doesn't have, ${ad.longer > 0 ? ad.longer + " more than the word" : "not longer"}): swap at most ONE sound, never pad the word out`);
      if (sd < SOUND.mediumMin) fail(`reads out loud almost exactly like the answer (sound difference ${sd.toFixed(2)}, needs ${SOUND.mediumMin}+). Change the consonants, not only the breaks`);
      else if (sd > SOUND.mediumMax) fail(`too far from the answer's sounds (${sd.toFixed(2)}, max ${SOUND.mediumMax})`);
    }
    if (level === "easy") {
      const sd = spokenDiff(answer.split("|")[0], gib);
      if (sd > SOUND.easyMax) fail(`easy card sounds too different from the answer (${sd.toFixed(2)}, max ${SOUND.easyMax})`);
    }
    if (level === "hard") {
      const a0 = answer.split("|")[0], ch = gib.trim().split(/\s+/);
      if (ch.length < SOUND.hardMinChunks) fail(`needs at least ${SOUND.hardMinChunks} chunks`);
      if (spokenDiff(a0, gib) < SOUND.hardMinOrder) fail(`chunks are still nearly in the right order (${spokenDiff(a0, gib).toFixed(2)}, needs ${SOUND.hardMinOrder}+)`);
      if (bagDiff(a0, gib) < SOUND.hardMinBag) fail(`only scrambled, not respelled (${bagDiff(a0, gib).toFixed(2)}, needs ${SOUND.hardMinBag}+)`);
      else if (bagDiff(a0, gib) > SOUND.hardMaxBag) fail(`respelled too far from the answer's sounds (${bagDiff(a0, gib).toFixed(2)}, max ${SOUND.hardMaxBag})`);
      const lk = leaks(a0, gib); if (lk) fail(`"${lk}" in a row already spells out part of the answer`);
      const su = successions(a0, gib); if (su.length) fail(`"${su[0]}" are printed in the same order as in the answer, mix them up`);
    }
  }
}
for (const [level, list] of Object.entries(LEVELS)) console.log(`${level}: ${list.length} words`);
console.log(problems ? `\n${problems} problem(s) found` : "\nAll good");
process.exit(problems ? 1 : 0);
