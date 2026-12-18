# Jibarish

"Incohearent"-style word game: words spelled the way they sound ("Eye Scream" = ice cream). Each card starts at 100 points and loses 1 point per second.

Static site (plain HTML/CSS/JS, no build step) plus Cloudflare Pages Functions.

| Page | What it is |
| --- | --- |
| `/` | Menu |
| `/daily/` | 3 cards a day, same for everyone (picked by UTC date), score out of 300, global leaderboard |
| `/room/` | Two players. Make a room, share the 4-letter code or invite link. 6 cards, alternating: one reads the gibberish out loud, the other types the word. Team score out of 600 |

Add words in `data.js` as `[answer, gibberish]` (`"a|b"` accepts two spellings). Both modes use the same list.

## Setup (Cloudflare Pages)
- Framework preset: None, build command: empty, build output directory: `/`
- (Already created for this project: D1 database `jibarish`, id `51970011-bc75-4008-84e9-0da2b28f7154`, with the schema applied.)
- Daily leaderboard and multiplayer both need one D1 database bound to the project as `DB`:
  create it, run `schema.sql` against it (`wrangler d1 execute <db-name> --remote --file=schema.sql`),
  then add the binding under Settings > Functions > D1 bindings.
- Without it the daily game still plays (no leaderboard) but multiplayer rooms can't be created.

## How multiplayer works
`functions/api/room.js` keeps each room as one JSON row in D1; browsers poll it about once a second.
The server clock decides the points, so both players always see the same score.
The guesser's browser checks the typed word against `data.js` (friendly, trust-based: fine for two friends, not for ranked play).
