# Tutorial campaign: to do

The **tutorial campaign** lives here. It is used to make the help's pictures (`frontend/public/help/`, shown by
USAGE.md), so they can be taken again from the same data whenever the app changes, and the campaign can be improved in
the app itself: import it, change it on the board, download it again, and check it in here.

We work through this list slowly. Tick items off (`- [x]`) as they are done.

## Set-up

- [x] **Keep the campaign unzipped:** `campaign.json` and `images/` here, in the format of a campaign download
  (`ArchiveService`), so a change to it is a readable diff. The generator zips it for **Import as new campaign**.
- [x] **A generator** that starts a throwaway server and imports the campaign. It drives the app as a GM and players
  with Playwright and writes the pictures to `frontend/public/help/` (`generate.sh`, `generate.mjs`).
- [x] **A way to improve the campaign:** `generate.sh serve` (the download is tidied: what stayed keeps its ids and the
  campaign its dates, so the diff shows only what changed; `generate.mjs - tidy <folder>` does the same for a
  campaign edited by hand),
  - start the throwaway server with it imported;
  - change it in the app;
  - **Download campaign**;
  - unzip the download over this folder.
- [x] **A README** here on how to run the generator and how to improve the campaign.
- [x] **Regenerate the six Start here pictures** from the campaign instead of a scene built on the fly:
  `join-a-game`, `player-board`, `gm-tools`, `getting-started`, `invite`, `pc-controlled-by`.

What the Start here pictures taught us (2026-12-04):
- **Picture format:** take them with `deviceScaleFactor: 2`, as JPEG at quality 85, cropped to the element
  (`locator.screenshot`) or a clip around it. The help shows them at half size (`srcset="… 2x"`, no `src`).
- **Servers:**
  - Use the one-off Testcontainers server and `ng serve` on free ports (18199/4399). Check them with `lsof` first:
    other sessions use 18099/4299.
  - Hosting needs no sign-in on the one-off server (stage needs one), so a guest can create a game there.
- **Placing things:**
  - A new PC goes to the map's top-left corner (its origin), and nothing can be drawn above or left of it.
  - Build rooms right of and below it, then drag the PC in.
  - **Fit view** shows the whole map.
- **Typing:** blur fields before the picture (no focus ring), and move the mouse away (no hover cards).
- **Dice:** in a script, roll with the **Roll** button. `getByLabel('Dice')` is ambiguous.
- **Tabs and timing:**
  - A tab stays in the game it is in, so a second campaign is opened in a new tab.
  - Selecting a PC closes the new-PC form.
  - Server updates arrive a moment later: take pictures of forms before selecting anything.
- **Rejoin links:** they need the name too (`?key=…&name=…`), or **Join game** stays disabled.

To look into (an app bug?): the GM selected a PC, changed its **Controlled by**, pressed **Done**, then quickly
pressed **+ PC**. The new-PC form opened and closed again by itself (`side-panel.ts`: selecting a token closes the
form, and the PC seems to be selected again a moment later). Whether a person can hit this by hand is not known yet.

## What the campaign needs

**From the user:**
- [ ] **A map.** Ideally a Dungeondraft **dd2vtt**, for its walls, doors, a secret door and a window. Without one,
  build a room in the app with floors and walls.
- [x] **Token portraits:** the framed ones from `characters/` (restored from 42e1d013 where they were empty).
  - PCs: Lina (Alice plays her in the pictures), Terzin and Belinda, in the room's lower half.
  - Revealed NPCs: Jomiel, Kenatuk and Schaggaran, facing them in the upper half.
  - Anarin is a hidden NPC, in a corner.
  - Still unused: Jöns, Lan and the unframed Nina, Tanil, Whenoorah.

**Made in the app:**
- [ ] **Players:** 2–3, each PC given to one.
- [ ] **NPCs:** one of them hidden from the players.
- [ ] **States:** 2–3 with icons (e.g. Poisoned, Prone), set on the Campaign page.
- [ ] **Hit points:** **Total HP** on, and one NPC wounded.
- [ ] **Objects** from the **object generator**: a **house with a roof** (for "over the tokens"), a **tree** with a
  crown, a **table**, and a **darkness** object.
- [ ] **A second, dark map:** a PC carrying light, and walls casting shadows.
- [ ] **Placement areas** for PCs, NPCs and objects.
- [ ] **2–3 maps,** one of them hidden from the players.
- [ ] **People with roles** for the People box: the owner (gold crown), another GM (crown), an admin (shield) and a
  guest (dashed person). The admin needs a real sign-in, so stage or dev sign-in.

## The pictures

Each picture sits beside the sentence that describes how something looks: small, floating right on a wide window.
Until a picture exists, a small "Picture to come" box stands in its place. The ones taken (2026-12-22) come from the
**Practice game** (`practice/`), each scene taken once for its guide and for the help.
- [x] **Small mocks:** `![what it shows](help/<name>.jpg "mock small")` is a small "Picture to come" box, and
  `"small"` a small real picture, both floating to the right of the paragraph or list item they start (full width
  below 640px). Headings clear them, so a picture stays in its section.
- [x] **Placing them:** all 19 are in USAGE.md, each on its own line at the start of the paragraph or bullet it
  illustrates. When a picture is taken, drop `mock` from its title and keep `small`.

| Done | Picture (`help/<name>.jpg`) | Help section | What is on the board |
|------|----------------------------|--------------|----------------------|
| [x] | `turn-rings`: gold ring on whose turn it is, a fainter one on the next | Fights | A fight started with 3 tokens in order, their rows in **Turns** |
| [x] | `your-turn`: the **Your turn** banner with **End turn** | Fights | A player's view during their PC's turn |
| [ ] | `state-badges`: states as purple badges along the rim, the blood drop first | The PC/NPC panel | An NPC with 2 states and wounded (Total HP) |
| [x] | `state-ring`: the campaign's states in a ring around a token, with turn numbers | The PC/NPC panel | The ring opened on a token during a fight |
| [ ] | `npc-filter`: the NPC filter's eye and crossed-out eye, and the slashed eye on a blind PC | The PC/NPC panel | One NPC shown and one hidden, fog on, a PC with vision off |
| [x] | `people-roles`: gold crown (owner), crown (GM), shield (admin), dashed person (guest), connection dots | Owner, GMs and players | Four people with those roles |
| [ ] | `doors`: a closed door filled, an open one outlined, a secret door dashed purple, a window | Fog of war | The map's doors, GM view |
| [ ] | `fog-explored`: what is seen, what was explored, what is not | Fog of war | Fog on, a PC that has walked part of the map |
| [x] | `dark-map`: the lit area round a PC on a dark map | Light and darkness | The dark map, a PC carrying light |
| [x] | `roof-fade`: a house's roof fading over a PC inside | The Objects panel | The house object, a PC inside |
| [ ] | `darkness-object`: the floor darkened where the PCs look into darkness | The Objects panel | A darkness object, fog on |
| [ ] | `selected-outline`: selected objects outlined, a selected wall glowing | The Objects panel, Fog of war | 2 objects selected, a wall selected |
| [ ] | `ping`: the ping's ring, and its marker at the window's edge when off-screen | Pinging a spot | A ping in the middle of the board |
| [x] | `preview-pc`: the amber Preview PC in the player view | Player view | Player view, fog on |
| [ ] | `hand-drawn-pencil` and `hand-drawn-pen`: pencil and pen, with Dyson hatching | Hand-drawn picture of the map | The map with walls and floors |
| [ ] | `placement-areas`: the PCs, NPCs and Objects areas | Maps | The three areas drawn |
| [ ] | `token-names`: names in full, faded behind others, larger when zoomed out | Controls | 4 tokens close together |
| [x] | `map-tabs`: a shown map's tab and a hidden one's crossed-out eye | Maps | 2–3 maps, one hidden |

## The step-by-step guides

The guides (`guides/*.md`, shown at `#/guide`; the list, their order and the guide each needs are in
`frontend/src/app/pages/guides/guide-list.ts`) take one topic a page. The first two reuse the help's Start here
pictures, and the others use pictures of the **Practice game** (`practice/`) and **Guide maps** (`maps/`), all in
`frontend/public/help/`.
- [x] **Start a game and invite your players**, and **Tokens and a background** (the help's pictures).
- [x] **Dyson hatching** (2026-12-09), from its own map in **Guide maps** (`maps/`): five pictures in
  `frontend/public/help/dyson-*.jpg`. Guides on what the board does whatever the game system add their maps there.
- [x] **Draw on the map**.
- [x] **All the others** (2026-12-22), in groups on the overview, with their order settled by a UX review.
- [ ] Pictures for the guides that have none yet, where one would help.

## Later

- [ ] **Practice games:** this campaign saved at each guide's step, and a button on the guide that imports it as
  the reader's own (`POST /api/admin/sessions/import` already lets anyone who may host import a campaign, which
  becomes theirs), so a guide starts from a ready board.
- [ ] **Short clips** for steps that move (drawing walls, dragging tokens): Playwright can record video.
- [ ] **A picker of the bundled systems' rules files** (`systems/*/campaign settings.yaml`), so the Characters guide
  can say "start from D&D": today a GM needs the YAML file on their own computer.
- [ ] **A lighter read:** see where the text itself can get shorter, with the pictures carrying what words described.
  Only if the user wants it: so far the reference is kept as it is.
