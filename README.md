# Jibarish

"Incohearent"-style word game: words spelled the way they sound ("Eye Scream" = ice cream). Each card starts at 100 points and loses 1 point per second.

Static site (plain HTML/CSS/JS, no build step) plus Cloudflare Pages Functions.

| Page | What it is |
| --- | --- |
| `/` | Menu |
| `/daily/` | 3 cards a day, same for everyone (picked by UTC date), score out of 300, global leaderboard |
| `/room/` | Two players. Make a room, share the 4-letter code or invite link. 6 cards, alternating: one reads the gibberish out loud, the other types the word. Team score out of 600 |

## Difficulty levels
Pick one before you play, in both modes (in a room the host picks).
- **Easy**: everyday words, clean syllables ("Eye Scream" = ice cream)
- **Medium**: tricky words and two-word phrases ("Eyes Skate Ing" = ice skating)
- **Hard**: long phrases, idioms and places ("Pump Kin Spy Sluh Tay" = pumpkin spice latte)

In the daily, each level is its own puzzle each day with its own leaderboard (the level is stored in the `day` column, e.g. `hard:2026-12-19`, so no schema change was needed).

Add words in `data.js` under `LEVELS` as `[answer, gibberish]` (`"a|b"` accepts two spellings). The daily draws 3 words per level per day, so a level with N words lasts about N/3 days before repeating.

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
