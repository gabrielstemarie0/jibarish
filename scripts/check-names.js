// Run: node scripts/check-names.js  (exits 1 if the name filter is wrong)
import { isBadName } from "../namefilter.js";
const blocked = ["ass", "Ass", "a s s", "A  S  S", "a.s.s", "a-s-s", "a$$", "@ss", "assss", "4ss", "b-itch", "bitch", "b i t c h", "bi tch", "b1tch", "b!tch", "bitchhh", "biiiitch",
  "xXbitchXx", "f.u.c.k", "fuck", "fuuuck", "f u c k", "fu ck", "fvck", "sh1t", "$h!t", "s h i t", "sh*t", "f**k", "b*tch", "a**hole", "ѕhit", "ｆｕｃｋ", "FUCK_YOU", "big a s s boy", "Mr. Shit", "fuk", "cunt", "c u n t", "n1gga", "wtf", "stfu", "d i c k", "Dick", "tits", "p u s s y", "whore", "sl_ut", "motherfucker", "shіt"];
const allowed = ["Gabe", "Player1234", "Cassie", "Cassandra", "Hancock", "Dickens", "Class", "Glass", "Bass", "Assistant", "Passed", "This Hit", "Is Hit", "Hello", "Scunthorpe", "Shiitake", "Peacock", "Cocktail", "Analyst", "Mississippi", "Spicy", "Raccoon", "Titan", "Pass Ed", "As", "Ace", "Sam A", "Mr T", "Mia", "Sixteen Chars Lo", "Bitcoin", "Assad", "Hitchcock", "Penelope", "Bob", "Grass Hopper", "Hell Os Hit", "Dave 5", "J. R. R.", "Kit Tens", "Ana Lyst", "Pat", "Ed", "Ashley", "Shelby", "Cumberland", "Sussex"];
let bad = 0;
for (const n of blocked) if (!isBadName(n)) { bad++; console.log("  ✗ should be blocked:", JSON.stringify(n)); }
for (const n of allowed) if (isBadName(n)) { bad++; console.log("  ✗ should be allowed:", JSON.stringify(n)); }
console.log(`${blocked.length} blocked cases, ${allowed.length} allowed cases:`, bad ? `${bad} wrong` : "all correct");
process.exit(bad ? 1 : 0);
