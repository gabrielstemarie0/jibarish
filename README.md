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

- **Easy:** syllable by syllable ("Hell Ick Op Ter" = helicopter). Read aloud it is almost the word.
- **Medium:** one sound swapped, or a decoy word. 20-40% of the consonant sounds differ from the answer when read aloud, the card has at least 3 letter changes, copies at most 4 letters in a row, and has 2+ chunks. **It never pads the word out:** at most ONE consonant sound that the answer doesn't have, and never more consonant sounds than the answer ("Ass Thanks" for athens added a K and an S and was unguessable).
- **Hard:** at least 4 chunks, mixed up for every word, each chunk still a recognisable piece of the word (a sound or two off at most). No two chunks are printed next to each other in the order they have in the answer ("Plane Bury Ee" for cran-ber-ry is too easy), and no two chunks in a row already spell part of the answer. The scrambling is what makes it hard.

How it is measured: `scripts/sound.js` keeps the consonant skeleton of a spelling (vowels, w, y, h dropped, ph=f, soft c=s, doubles collapsed). `spokenDiff` is the share of consonant sounds that differ in the printed order, `bagDiff` the share that differ ignoring order, `leaks` finds two or three chunks in a row that already spell the answer, `successions` finds chunks printed in the same order they have in the answer (it works out each chunk's place by trying every ordering). The limits live at the top of `scripts/check-words.js` (`SOUND`).

## No repeats
- **Daily:** each level has a fixed shuffled order of all its words, one word per day, so a word is never used again until every word of that level has been used. Then a new shuffle starts (and never opens with the word that ended the last one). Adding or removing words reshuffles from then on.
- **Friends rooms:** every room keeps its own shuffled deck per level, dealt a few words per game and across rematches. When a deck runs out it is reshuffled (the cards still in that game are never repeated).
- `node scripts/check-decks.js` tests both.

Every answer is one short thing (a food, object, place, person or animal) of one or two words.

Add words in `data.js` under `LEVELS` as `[answer, gibberish]` (`"a|b"` accepts two spellings). Run `node scripts/check-words.js` after adding words: it checks every level against the sound rules above and fails duplicates and answers longer than 2 words. To try candidates first: `node scripts/check-words.js --level medium candidates.json` (a list of `[answer, gibberish]` pairs). Answers must be unique across all three levels.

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
