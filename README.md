# Jibarish

"Incohearent"-style word game: words spelled the way they sound ("Eye Scream" = ice cream). Easy cards are worth 10 points, medium 30 and hard 60, and a card loses 1 point every second (so it runs out after 10, 30 or 60 seconds).

Static site (plain HTML/CSS/JS, no build step) plus Cloudflare Pages Functions. Look: neo-brutalist (yellow, thick black outlines, hard shadows, Space Grotesk), all in `styles.css`.

| Page | What it is |
| --- | --- |
| `/` | Menu |
| `/daily/` | 3 cards a day, same for everyone (picked by UTC date), score out of 100, your percentile and a run history |
| `/room/` | 2 to 10 players (the host picks the room size). You sit in a circle: each card, one player reads the gibberish out loud and the next player in the circle types the word. 3 cards per player (everyone types one easy, one medium, one hard). The host picks **Play together** (one team score out of 100 per player) or **V.S.** (each player scores for the words they type, out of 100). With 3+ players, V.S. opens a team builder: drag names between up to 5 teams (pink, green, red, yellow, white), each with 2 to 8 players; a team scores the average of its players. Teams play on their own as pairs (or bigger circles): team 1 does its easy cards, then team 2 does theirs, then medium, then hard; the other teams listen in. Needs 4+ players, otherwise V.S. is everyone alone. While the host builds teams the others see "The host is cookin', wash your hands". When you are waiting for your turn the screen says "You're next" or "You're on in N", or choose "Everyone plays alone". The ending is a build-up of all scores with the winner revealed. |

## Difficulty
Every game ramps up, with no level to pick.
- **Daily:** 3 cards: easy, then medium, then hard.
- **With a friend:** 6 cards: 1-2 easy, 3-4 medium, 5-6 hard. Players alternate, so each one reads a card of every level.

Points per card: easy 10, medium 30, hard 60 (`CARD_MAX` in `data.js`), losing 1 per second, so a card ends when its points hit 0. The daily server checks each card against this.

- **Easy:** syllable by syllable ("Hell Ick Op Ter" = helicopter)
- **Medium:** wrong breaks. The word breaks fall in the wrong places, like "Eye Scream" ("Wok Am Ohl Ee" = guacamole). Say it fast and the word comes back.
- **Hard:** scrambled. The sounds are jumbled into a different order for every word (no rule like "reverse it" to learn), so "Lee Poh Un Nuh" has to be rearranged into "Nuh Poh Lee Un" = napoleon. In a room the reader reads it out as written and the guesser unjumbles it in their head. Hard words always have at least 4 chunks.

Every answer is one short thing (a food, object, place, person or animal) of one or two words.

Add words in `data.js` under `LEVELS` as `[answer, gibberish]` (`"a|b"` accepts two spellings). **Medium words must be respelled, not just re-spaced.** "Mong Goose" for mongoose is the answer with a space moved, which is far too easy. Run `node scripts/check-words.js` after adding words: it fails any Medium card that has the same letters as the answer, changes fewer than 3 letters (30%), or copies 5+ letters in a row from it. (To try candidates first: `node scripts/check-words.js --medium candidates.json`.) For Hard, write the chunks already jumbled (at least 4 chunks, never just reversed or rotated). The daily uses one word per level per day. Each level has well over 100 words (118 easy, 129 medium, 112 hard), so the daily takes months to repeat.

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

## Only on The Daily Station
Jibarish is a Daily Station original, played at `https://thedailystation.com/jibarish/`. The Station passes requests through with an `x-daily-station: 1` header, and `functions/_middleware.js` sends everyone else who opens this site's own address to the Station. The game's files use root paths (`/styles.css`, `/api/...`) that the Station's pass-through rewrites to `/jibarish/...`, so keep new links in that form.

## Caching note
The Station serves CSS and JS with a 4-hour cache, so browsers can keep an old `game.js` or `styles.css` after a deploy and break against the new HTML. Whenever you change `styles.css`, `data.js` or a `game.js`, bump the `?v=` number on those tags in `index.html`, `daily/index.html` and `room/index.html`.

## Name filter
`namefilter.js` blocks swear words and sneaky spellings of them in names ("a s s", "b-itch", "f.u.c.k", "$h!t", "fuuuck", look-alike letters) on the leaderboard and in friend rooms. The browser checks it when you press Save or Create/Join, and the server checks it again, so it can't be bypassed. Names saved before the filter existed show as "Player". To add or remove words, edit `STRONG` / `WEAK` at the top of the file and run `node scripts/check-names.js`, which tests both blocked and innocent names ("Cassie", "Hancock", "Dickens").
