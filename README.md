# Jibarish

Daily "Incohearent"-style word game. Three cards a day, each a word spelled as gibberish ("Eye Scream" = ice cream).
Read it out loud, type the word. Each card is worth 100 points and loses 1 point per second, so the max is 300.

Static site (plain HTML/CSS/JS, no build step) plus one Cloudflare Pages Function for the leaderboard.

- **Daily cards** are picked from `data.js` by UTC date, so no backend is needed to play. Add more `[answer, gibberish]` pairs any time (`"a|b"` accepts two spellings).
- **Leaderboard** (`functions/api/jibarish.js`) needs a Cloudflare D1 database bound to the Pages project as `DB`:
  create it, run `schema.sql` against it, then add the binding under Settings > Functions > D1 bindings.
  Without it the game still works, just with no leaderboard.

## Cloudflare Pages settings
- Framework preset: None
- Build command: (leave empty)
- Build output directory: `/`
