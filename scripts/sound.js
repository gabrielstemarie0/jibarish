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
  const count = (k) => [...k].reduce((m, c) => ((m[c] = (m[c] || 0) + 1), m), {}), A = count(skeleton(answer)), B = count(skeleton(gib));
  let diff = 0, total = 0;
  for (const c of new Set([...Object.keys(A), ...Object.keys(B)])) { diff += Math.abs((A[c] || 0) - (B[c] || 0)); total += (A[c] || 0) + (B[c] || 0); }
  return total ? diff / total : 0;
}
module.exports = { skeleton, spokenDiff, bagDiff, leaks, lev };
