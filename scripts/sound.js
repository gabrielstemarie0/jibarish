// Rough "how does it sound" helpers shared by the word checker. Not real phonetics: it keeps the consonant skeleton of a spelling
// (vowels, w, y and h dropped, ph=f, ck=k, soft c=s, th/sh/ch single sounds, doubles collapsed), because a respelling that keeps the
// same consonants in the same order is still "essentially the word" when read out loud.
const clean = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
function skeleton(s) {
  let w = clean(s);
  w = w.replace(/^(kn|wr|gn|ps|pn)/, (m) => m[1]).replace(/mb$/, "m")
    .replace(/ph/g, "f").replace(/ck/g, "k").replace(/qu/g, "kw").replace(/q/g, "k").replace(/x/g, "ks").replace(/tch/g, "C").replace(/dge?/g, "j")
    .replace(/th/g, "T").replace(/sh/g, "S").replace(/ch/g, "C").replace(/wh/g, "w").replace(/gh/g, "")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/z/g, "s");
  w = w.replace(/[aeiouwyh]/g, "").replace(/(.)\1+/g, "$1");
  return w;
}
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// 0 = reads out loud exactly like the answer, 1 = nothing in common
const spokenDiff = (answer, gib) => { const a = skeleton(answer), b = skeleton(gib); return a.length + b.length === 0 ? 0 : lev(a, b) / Math.max(a.length, b.length); };
// does a run of two or more chunks, in the order they sit on the card, already spell out a piece of the answer? (3+ consonants in a row)
function leaks(answer, gib) {
  const a = skeleton(answer), ch = gib.split(/\s+/);
  for (let i = 0; i < ch.length - 1; i++) for (let j = i + 2; j <= Math.min(ch.length, i + 3); j++) { const k = skeleton(ch.slice(i, j).join("")); if (k.length >= 3 && a.includes(k)) return ch.slice(i, j).join(" "); }
  return null;
}
// same consonants, ignoring order: 0 = identical bag of sounds (a pure shuffle of the answer), 1 = nothing in common
function bagDiff(answer, gib) {
  // the gibberish is measured chunk by chunk, so the result never depends on the printed order (letters meeting across a chunk edge can't merge)
  const count = (k) => [...k].reduce((m, c) => ((m[c] = (m[c] || 0) + 1), m), {}), A = count(skeleton(answer)), B = count(gib.trim().split(/\s+/).map(skeleton).join(""));
  let diff = 0, total = 0;
  for (const c of new Set([...Object.keys(A), ...Object.keys(B)])) { diff += Math.abs((A[c] || 0) - (B[c] || 0)); total += (A[c] || 0) + (B[c] || 0); }
  return total ? diff / total : 0;
}
// "Made-up" sounds: consonant sounds printed on the card that the answer does not have, and how many consonant sounds the card has over the answer.
// A decodable medium card swaps at most one sound and never pads the word out ("Ass Thanks" for athens adds a k and an s: unguessable).
function addedSounds(answer, gib) {
  const count = (k) => [...k].reduce((m, c) => ((m[c] = (m[c] || 0) + 1), m), {}), A = count(skeleton(answer)), chunks = gib.trim().split(/\s+/).map(skeleton), B = count(chunks.join(""));
  let extra = 0; for (const c in B) extra += Math.max(0, B[c] - (A[c] || 0));
  return { extra, longer: chunks.join("").length - skeleton(answer).length };
}
// Which chunk is which part of the answer? Try every ordering of the chunks and keep the ones whose sounds line up best with the answer
// (consonants first, then letters, with a little slack because vowel-only chunks like "Uh" or "Ee" can sit almost anywhere).
// forbiddenPairs returns the set of "i>j" strings: chunk j can follow chunk i directly in the answer, so printing them side by side in that order is too easy.
function forbiddenPairs(answer, chunks) {
  // vowel-only chunks ("Uh", "Ee") carry no consonant sound and can sit anywhere, so only the chunks with consonants are put in order
  const A = skeleton(answer), L = clean(answer), perms = [], perm = [], idx = chunks.map((_, i) => i).filter((i) => skeleton(chunks[i]) !== ""), k = idx.length, used = new Array(chunks.length).fill(false);
  let minSkel = Infinity;
  (function rec() {
    if (perm.length === k) {
      const txt = perm.map((i) => chunks[i]).join(""), sk = lev(skeleton(txt), A);
      if (sk > minSkel) return;
      if (sk < minSkel) { minSkel = sk; perms.length = 0; }
      perms.push({ p: perm.slice(), letters: lev(clean(txt), L) });
      return;
    }
    for (const i of idx) if (!used[i]) { used[i] = true; perm.push(i); rec(); perm.pop(); used[i] = false; }
  })();
  const minLetters = Math.min(...perms.map((x) => x.letters)), out = new Set();
  for (const { p, letters } of perms) if (letters <= minLetters + 1) for (let i = 0; i < k - 1; i++) out.add(p[i] + ">" + p[i + 1]);
  return out;
}
// two chunks that are in the answer right after one another (ignoring vowel-only chunks between them) AND printed in that order, with only vowel-only chunks
// (or nothing) between them: "Plane Bury Ee" for cran-ber-ry
function successions(answer, gib) {
  const chunks = gib.trim().split(/\s+/), bad = forbiddenPairs(answer, chunks), out = [], has = chunks.map((c) => skeleton(c) !== "");
  for (let i = 0; i < chunks.length; i++) {
    if (!has[i]) continue;
    let j = i + 1; while (j < chunks.length && !has[j]) j++;
    if (j < chunks.length && bad.has(i + ">" + j)) out.push(chunks.slice(i, j + 1).join(" "));
  }
  return out;
}
module.exports = { skeleton, spokenDiff, bagDiff, leaks, lev, forbiddenPairs, successions, addedSounds };
