# The tutorial campaign

**The Sunken Keep**, a campaign kept here to make the help's pictures (`frontend/public/help/`, shown by
USAGE.md). The pictures are taken from the app itself, so when the app changes they can be taken again, and the
campaign can be improved in the app. What is still to do is in [todo.md](todo.md).

- `maps/`: **Guide maps**, a second campaign in the same form: a map for each step-by-step guide on what the board
  does whatever the game system (the first: **Dyson hatching**, for `guides/dyson-hatching.md`). Its own campaign so
  the Start here pictures show no tabs of its maps; its rules are never shown. A new guide of that kind adds its map
  here and its pictures to `generate.mjs`.
- `practice/`: **Practice game**, a third campaign in the same form, for the other guides' pictures and the small ones
  beside the help's text: the **Crypt** (walls, a door, PCs and hidden goblins), the **Inn** (objects), the **Village**
  (a generated background and a cottage with a roof), the **Cellar** (a dark map, hidden from the players) and
  **River crossing** (the sample background, with sample tokens: the first game guide's, taken in a practice game of its
  own).
- `travel/`: **Travel maps**, a fourth campaign in the same form: a land with a road, a river and five sites, one of them
  hidden, and a map for that one. Its pictures are in the guide and the help on travel maps.
- `campaign/`: the campaign as **Download campaign** makes it, unzipped. `campaign.json` holds its maps, tokens,
  walls, floors, rules and so on; `images/` holds its pictures. Kept unzipped so a change to it is a diff you can
  read.
- `generate.sh`: starts the app with the campaign and runs `generate.mjs`.
- `generate.mjs`: what the generator does: the help's pictures, and serving the campaign to change it.
- `practice.mjs`: the scenes of the practice game's pictures, one after the other, run by `generate.mjs`; `travel.mjs`: the
  travel maps'.

Both commands need Docker (the server is the tests', on a fresh Postgres of its own) and the frontend's packages
(`npm ci` in `frontend/`). They use ports 18299 (server) and 4499 (frontend). Building the server recompiles the
project, which restarts a development server running from it (DevTools).

## Taking the pictures

```sh
src/test/resources/tutorial/generate.sh                 # all of them
src/test/resources/tutorial/generate.sh pictures invite # only those named
src/test/resources/tutorial/generate.sh people          # the People box, which all of them leaves out
```

The script's exit status says whether every picture was taken. It also notes the pictures' sizes in
`frontend/src/app/pages/help-picture-sizes.json`, by which the help leaves room for each before it is loaded; after
adding or removing one by hand, run `node frontend/scripts/help-picture-sizes.mjs`.

`people` has a server of its own, with the development sign-in (`DevSignInConfiguration`): the box tells the owner,
another Game Master, an admin and a guest apart only where people sign in, and the other pictures' people are guests.

The generator plays a Game Master (Gwen) and a player (Alice) in two browsers. First the practice game, scene by scene
(`practice.mjs`), then the others:
- **Gwen:** makes a game of her own (the **Game Master tools** and **Getting started** pictures), then imports the
  tutorial campaign.
- **Alice:** joins with its invitation code (**Join a game**).
- **Gwen:** shows the form for a new PC with Alice under **Controlled by**, gives Lina to Alice, and opens
  **People**.
- **Alice:** selects Lina and rolls a d20.
- **Gwen:** imports Guide maps and opens **Dyson hatching** (its board fitted to the rooms, so **Fit view** frames
  them): the rooms without the hatching or the fog, then with them, her screen with the wall tools and the option,
  and her board. **Alice** joins it and gets Aron: her board before and after Gwen reveals and opens the secret door.

Pictures are taken at twice the screen's size (the help shows them at half) and saved as JPEG; the same steps give the
same picture, so `git diff` shows which ones changed. Those with rolled dice (`dice`, `sheet-roll`, `random-table`,
`player-board`) differ every time, as the server rolls: put them back when nothing else changed. When something goes
wrong, what each page showed is in `target/tutorial/failed-*.png`.

## Changing the campaign

```sh
src/test/resources/tutorial/generate.sh serve          # The Sunken Keep
src/test/resources/tutorial/generate.sh serve maps     # Guide maps
src/test/resources/tutorial/generate.sh serve practice # Practice game
```

It puts the campaign on the server and prints the GM's link (and the players' invite link). Open it, change the
campaign on the board, then press Enter in the terminal: the campaign is downloaded and saved over `campaign/`
(Ctrl-C instead leaves it as it was). Check the result with `git diff`, and take the pictures again.

A download gives everything new ids and dates; the save puts back the old ones for what stayed (pictures by their
bytes, maps by their place, PCs/NPCs by type and name, other parts by what they are), so the diff shows only what
changed. To edit `campaign.json` by hand instead, edit a copy and save it with
`(cd frontend && node ../src/test/resources/tutorial/generate.mjs - tidy <copy>)`.

A download keeps nobody's PCs: the players are not part of it. The generator gives Lina to Alice after she joins.
Without `campaign/`, `serve` starts the campaign anew, empty.
