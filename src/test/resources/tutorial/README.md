# The tutorial campaign

**The Sunken Keep**, a campaign kept here to make the help's pictures (`frontend/public/help/`, shown by
USAGE.md). The pictures are taken from the app itself, so when the app changes they can be taken again, and the
campaign can be improved in the app. What is still to do is in [todo.md](todo.md).

- `campaign/`: the campaign as **Download campaign** makes it, unzipped. `campaign.json` holds its maps, tokens,
  walls, floors, rules and so on; `images/` holds its pictures. Kept unzipped so a change to it is a diff you can
  read.
- `generate.sh`: starts the app with the campaign and runs `generate.mjs`.
- `generate.mjs`: what the generator does: the help's pictures, and serving the campaign to change it.

Both commands need Docker (the server is the tests', on a fresh Postgres of its own) and the frontend's packages
(`npm ci` in `frontend/`). They use ports 18299 (server) and 4499 (frontend). Building the server recompiles the
project, which restarts a development server running from it (DevTools).

## Taking the pictures

```sh
src/test/resources/tutorial/generate.sh                 # all of them
src/test/resources/tutorial/generate.sh pictures invite # only those named
```

The generator plays a Game Master (Gwen) and a player (Alice) in two browsers:
- **Gwen:** makes a game of her own (the **Game Master tools** and **Getting started** pictures), then imports the
  tutorial campaign.
- **Alice:** joins with its invitation code (**Join a game**).
- **Gwen:** shows the form for a new PC with Alice under **Controlled by**, gives Lina to Alice, and opens
  **People**.
- **Alice:** selects Lina and rolls a d20.

Pictures are taken at twice the screen's size (the help shows them at half) and saved as JPEG; the same steps give
the same picture, so `git diff` shows which ones changed. When something goes wrong, what each page showed is in
`target/tutorial/failed-*.png`.

## Changing the campaign

```sh
src/test/resources/tutorial/generate.sh serve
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
