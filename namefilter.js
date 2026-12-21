// Name filter for the leaderboard and friend rooms. Shared by the browser (import("../namefilter.js"))
// and the Pages Functions, so a name is checked the same way in both places.
//
// It catches swear words written with spaces, punctuation, symbols, numbers, doubled letters
// or look-alike characters: "a s s", "b-itch", "f.u.c.k", "$h!t", "a$$", "fuuuck", "ѕhit".
//
// To add or remove words, edit STRONG / WEAK below and run: node scripts/check-names.js
//   STRONG: blocked anywhere inside a name ("xxbitchxx"). Only for words that almost never sit inside innocent words.
//   WEAK:   blocked only when the whole word (or a spaced-out run of letters) is exactly that word, so
//           "Cassie", "Hancock", "Dickens" and "Class" are fine while "ass", "a s s" and "assss" are not.

const STRONG = [
  "fuck", "fuk", "fuq", "fck", "phuck", "shit", "shyt", "bitch", "btch", "biatch", "bastard", "cunt", "whore", "slut",
  "nigger", "nigga", "niggah", "faggot", "fagot", "retard", "dickhead", "asshole", "arsehole", "cocksucker", "pussy",
  "wanker", "twat", "bollocks", "jizz", "tranny", "douchebag",
];
const WEAK = [
  "ass", "arse", "azz", "cock", "dick", "tits", "cum", "piss", "prick", "douche", "fag", "dyke", "kike", "spic", "chink",
  "coon", "wtf", "stfu", "gtfo", "kys", "sht", "shite", "fuc", "fk", "bch", "ahole", "fvck",
];
// innocent words that contain a STRONG word
const ALLOW = ["scunthorpe", "shiitake", "niggardly", "niggard", "retardant", "slutsky"];

const LOOKALIKE = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ѕ": "s", "ј": "j", "ԁ": "d", "ɡ": "g",
  "ο": "o", "α": "a", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ρ": "p", "τ": "t", "υ": "u", "χ": "x" };
const LEET = { "@": "a", "4": "a", "3": "e", "€": "e", "1": "i", "!": "i", "|": "i", "0": "o", "$": "s", "5": "s", "7": "t", "+": "t", "8": "b" };

// each letter may be repeated: "fuuuck", "shiiit". A single "s" is not enough for "ass", so "as" stays allowed.
const rep = (w) => [...w].map((c) => c + "+").join("");
const strongRe = new RegExp(STRONG.map(rep).join("|"), "g");
const weakRe = new RegExp("^(?:" + WEAK.concat("ass").map(rep).join("|") + ")$");

function tokens(input) {
  let s = String(input ?? "").normalize("NFKC").replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  s = [...s].map((c) => LOOKALIKE[c] || LEET[c] || c).join("");
  let t = s.split(/[^a-z]+/).filter(Boolean);
  return t.map((x) => ALLOW.reduce((acc, a) => acc.split(a).join("~"), x)); // "~" breaks up an allowed word so it can't match
}

export function isBadName(input) {
  const t = tokens(input);
  const bounds = (a, b) => { const out = [0]; let n = 0; for (let k = a; k <= b; k++) { n += t[k].length; out.push(n); } return out; };
  for (let i = 0; i < t.length; i++) {
    for (let j = i; j < Math.min(t.length, i + 8); j++) {
      const win = t.slice(i, j + 1);
      if (j > i && !win.some((x) => x.length <= 2)) continue; // joining whole words ("this hit") would be a false alarm; only join fragments
      const joined = win.join("");
      if (weakRe.test(joined)) return true;
      const b = bounds(i, j);
      strongRe.lastIndex = 0;
      for (let m; (m = strongRe.exec(joined)); ) {
        // inside one token it can sit anywhere; across tokens it must start and end on a token edge ("Is Hit" is fine, "S H I T" is not)
        if (j === i || (b.includes(m.index) && b.includes(m.index + m[0].length))) return true;
        if (m[0].length === 0) strongRe.lastIndex++;
      }
    }
  }
  return false;
}
export const NAME_ERROR = "That name isn't allowed. Please pick another.";
