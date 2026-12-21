# TODO

## Next
* put the player-view token center of visible screen
* tutorial
  * Hide features: Dice, Objects, Clocks, Draw, Walls, Floors, Sheet, Tables
  * same as map with checkbox in title
* Draw text, arrows
* image library
  * multi-select and assign token
  * select icon size: small, medium (current)
  * list view
  * double click to open separate dialog/window: full size image with scrolling if needed
  * advanced token find: & | ()
  * regexp search


## Bugs

## Interesting features to think about

* separate icon for shields, ranged weapons (and maybe thrown)
* Language/system specific abbreviations: D20 → T20, HP → KP, AP → ABS

* Messaging
    * to all
    * GM private messaging to selected players, for example, "you are controlled act to help the enemy in non-obvious
      ways"

* Admin page only for GM
    * Add labels to images: token, map, object
        * filter by label
    * export/import image library
        * by label

* Export/import PC/NPCs
    * selected PCs (select multiple with command click)
    * selected NPCs

* More ways to sign in (Google, Discord and Telegram are done)
    * email/username and password, stored hashed (needs email for verification and password reset)
    * passkeys (Face ID, Touch ID, security keys)
    * email magic link or code
    * other OpenID Connect providers (Microsoft, Apple, GitHub, a self-hosted Keycloak/Authentik)

___

## Done

* Snap to grid drawing
* Add objects to maps, eg: tables, pillars, bookcases, etc. (see images below)

* Admin page only for GM
    * Download campaign
    * List all Campaign images, name them, and allow GM to edit names and delete images.
    * Add labels to images: token, map, object
    * upload images to image library
    * export/import image library

* 2026-10-31 Rotate PC/NPC tokens
* 2026-11-01 Clicking the crossed out eye in the PC list enables vision with default range (no need to go into edit
  mode).
* 2026-11-01 Default PC vision range per map (default 6), set in the Rules Fog of war section.
* 2026-11-01 Settings moved to their own page with tabs: "Keyboard shortcuts" and "Draw".
* 2026-11-01 Settings tabs "Map" (background and grid palettes, GM only) and "Tokens" (token and object palettes).
* 2026-11-01 Token and object descriptions: Markdown, visible to players, shown when selected and on hover in the lists
  (with "Controlled by" for PCs/NPCs), edited behind a pencil button by the GM and the token's owner.
* 2026-11-01 Players see the revealed objects in an Objects list.
* 2026-11-01 The GM moves map tabs by dragging them, or with Alt+Left/Right; the order is shared with the players.
* 2026-11-01 Shift with the wall eraser (or the held end-line key) erases only the stretch of a wall between crossings,
  highlighted before the click; doors and windows are left alone.
* 2026-11-03 Circle wall tool: click the center, then the edge; the ring is built from ordinary wall segments, sent in
  one message. Toolbar tool rows wrap at four buttons per line.
* 2026-11-03 The drawing eraser highlights what it would erase, like the wall eraser; both erasers show their reach as
  a ring at the pointer instead of a cursor.
* 2026-11-03 Turns per map ("Track turns" in the map's Rules, off by default): a turn counter at the top of the token
  list, with up/down arrows and a New turn button for the GM that clears who has acted. The GM marks any PC/NPC as
  acted, a player those they control, with the check button in the list or the A key; acted tokens are dimmed with a
  green tick on the board and in the list, for everybody.
* 2026-11-03 Clear my drawings (strokes now remember who drew them); the clear buttons are icons at the end of the
  Draw tool row.
* 2026-11-03 PC/NPC states per map ("Track states" in the map's Rules, off by default). The campaign's states (Stunned,
  Prone, Blind, Paralyzed, Dead by default) are edited by the GM in the new Settings tab "Campaign": name,
  icon from a built-in set, and whether it can last turns. Shift+click a PC/NPC (GM any, a player those they control)
  opens a ring menu: click toggles a state until cleared; resting half a second on a state with turns (on a map that
  tracks turns) offers 1-10 turns, counted down by New turn. States show as badges on the token and as icons in the
  token list, for everybody.
* 2026-11-03  "Turns left for the GM only" per map (under Track states, on by default): the players see which states
  a PC/NPC is in but not how many turns they have left (the server leaves it out). Hovering a token on the board, or
  its state icons in the PC/NPC list, shows a popup listing its states.
* 2026-11-03 Hit points per campaign (Settings, Campaign tab; "Track hit points", off by default): a "Total HP"
  checkbox, a "Hit locations" checkbox (unused locations are kept for later), the die hit locations are rolled with
  (D[N], d20 by default) and the hit locations, each with its roll
  range, RuneQuest style (Right leg 1-3, Left leg 4-6, Abdomen 7-9, Chest 10-12, Right arm 13-16, Left arm 17-19,
  Head 20 by default). Removing every location leaves only Total HP, D&D style. Overlapping rolls and rolls off the die
  are refused; rolls that hit no location are pointed out. Rows of the hit locations and PC/NPC states lists are moved
  by dragging their handle,
  or with Alt+Up/Down. (Settings only: PCs/NPCs get their own HP later.)
* 2026-11-03 The New PC/NPC form has a Description field (Markdown), also for players adding their own PC.
* 2026-11-03 PC/NPC character sheets. The campaign's stats (Strength STR, Agility AGI, Constitution CON, Size SIZ,
  Intelligence INT, Power POW, Charisma CHA by default) are edited in Settings, Campaign tab, "Stats"; removing a stat
  that sheets have asks first, saying how many. Selecting a PC/NPC shows its "Sheet" (the GM every one, a player only
  their own PCs): stats, free-form skills, and current / max HP in total and per hit location the campaign uses.
  Current HP (-999 to max) is changed there by the GM, and by a player for their own PC. Download and Upload move
  the sheet as a YAML file (type, name, stats by abbreviation, skills, max HP); an upload with an unknown stat or
  hit location is refused, keeps the current HP up to the new max, and ignores the file's name and type. The new
  Import button in the PC/NPC list adds PCs/NPCs from a sheet file ("Orc [1-3]" gives each NPC the file's stats and
  its own HP). Hovering a token (board or list) shows its wounds after its states: the hit locations (or Total HP)
  that took damage and those at 0 HP; the GM also sees the numbers. Stats and sheets are in the campaign archive.
* 2026-11-04 Sheet uploads and imports leave out what cannot be used (unknown stats and hit locations, missing or
  invalid values, unknown entries, a bad type) and say what was left out; only a file that is not a sheet is refused.
  "Edit sheet" in a PC/NPC's edit section opens its stats, skills and max HP for editing in the Sheet section.
  Current HP is saved 10 s after the last change (or when another token is selected).
* 2026-11-04 Several campaigns in one browser: every join or create adds a login (the browser keeps up to 20), and
  each tab stays in its own campaign (also after a reload). A new tab shows "Continue" on the start page with the
  browser's games, besides joining or creating another. Leave logs out only the tab's campaign; a Google host sign-in
  is kept, so a host can create several campaigns.
* 2026-11-04 New default PC/NPC state "Disarmed" (a struck-through sword, with turns), before Dead; existing campaigns
  get it at the end of their list unless they already have one by that name.
* 2026-11-04 Default hit locations (d20) are now Right arm 13-15, Left arm 16-18, Head 19-20 (legs, abdomen and chest
  unchanged); existing campaigns keep their own.
* 2026-11-04 The tools panel (left) and the side panel (right) can be resized by dragging their inner edge (or with
  the arrow keys on it); a double click restores the default width. The widths are remembered across page loads.
* 2026-11-04 States have "May act" (a column next to Turns in Settings): on a map with turns and states, a PC/NPC in a
  state without it is marked as having acted, when put in it and at every New turn while in it (the mark can still be
  taken off by hand; taken out of the state, it keeps the mark until the next turn). Off by default for Stunned,
  Paralyzed and Dead, also in existing campaigns (by icon).
* 2026-11-04 Players see the states (and wounds) of NPCs and other players' PCs when hovering them on the board, as
  in the token list; pressing such a token still pans the board.
* 2026-11-04 New default PC/NPC state "Off balance" (a figure tipping over on one foot, with turns, may act), before
  Dead; existing campaigns get it at the end of their list unless they already have one by that name.
* 2026-11-04 Campaign settings file: Download/Upload in the Campaign tab writes and reads the stats (abbreviation:
  name), PC/NPC states and hit points as YAML. Uploading asks first, then replaces all three; what the file leaves out
  is emptied (no stats, no states, hit points off), unusable entries are left out and listed, and stats are matched by
  abbreviation and states and hit locations by name, so sheets keep their values and HP and tokens their states.
* 2026-11-04 Hit location figure: in the hit point settings the GM places the hit locations as boxes on an 8 by 10
  grid to form a body (drag to move, the corner to resize, arrow keys / Shift+arrow keys, Delete takes one off;
  "Humanoid" lays out the default seven). Ctrl+click (Cmd+click) a PC/NPC on the board (GM any, a player their own)
  opens the figure: each location (and Total HP, below with any unplaced locations) shows current/max and a box per
  max HP (up to 20) to cross off as damage or click back to heal, plus a field for typed damage (3) or healing (+3);
  saved at once, shaded when hurt, down (0 or less) and maimed (-max). New setting "Damage to a location also comes
  off Total HP". Boxes and the setting are in the campaign settings file and campaign archives.
* 2026-11-09 Heal: a green heart button on the Total HP line of the Sheet (in the AP column) sets Total HP and
  every hit location back to max, saved at once (beside the HP column header when the campaign has no Total HP).
* 2026-11-18 Access control (see AccessControl.md): anyone signs in with Google and waits for an admin's approval;
  superadmins in RRPG_SUPERADMINS (the GMs of the old RRPG_GM_ALLOWLIST); a Users page to approve, block and make
  admins; campaign owners, GMs and players, with GMs entering as players; blocking takes effect at once. Only the
  owner (or an admin) deletes a campaign, and only the owner (or a superadmin) switches to it and downloads it;
  admins use the Game sessions page without being in a campaign.
* 2026-11-18 Sign in with Discord and Telegram, besides Google: one user can have several ways to sign in, linked by an
  email a provider verified (Google, Discord) or by signing in another way while signed in (Telegram gives no email).
  Superadmins are whoever has a verified email in RRPG_SUPERADMINS, whichever way they sign in. The home page offers
  the configured ways and lets someone signed in add another; the Users page shows how each user signs in.
* 2026-11-18 Logo: a face-on d20 in the site's blues with a gold map pin on its top face (logo.svg), beside the name on
  the home page, as the favicon and on the Telegram return page; logo-512.png is the Telegram bot's and the Discord
  application's picture.
* 2026-11-18 Display names: every user has one, unique ignoring case and trimmed, given from their sign-in and changed
  by them on the home page or by admins and superadmins on the Users page; their name in every campaign follows.
  Signed-in users are not asked for a name when creating or joining a campaign. Names that look like an admin's (also
  disguised with accents, lookalike digits or spacing) are only for admins and superadmins, users and guests alike.
* 2026-11-18 People list icons: the top bar's crown for each GM (gold for the campaign's owner, instead of the text
  "Owner"), a shield for admins and superadmins, and a dashed person for guests who joined without signing in; a
  person can have several, e.g. GM and admin.
* 2026-11-18 Development sign-in: the dev-sign-in profile (`./mvnw spring-boot:test-run
  -Dspring-boot.run.profiles=dev-sign-in`) turns sign-in on and offers made-up users to sign in as: Sigrid
  (superadmin), Ada (admin), Ulla (approved user) and Pelle (waiting for approval), or a guest; linked from the home
  page in development builds. It lives in the test sources only, so it never reaches the production jar.
* 2026-11-18 Object generator page (`/objects`, open to anyone, nothing stored on the server): trees (leafy, pine,
  palm, dead, bush; seasons), pools (water, murky, lava, acid, blood, ice; shore, stones, lily pads, reeds,
  bubbles), tables (rectangular or round, wood, cloth, things on top) and effects (darkness, fog, smoke, poison gas,
  fire), drawn with Perlin noise and outlines after Domination2. A set downloads as a `.objects.zip` (objects.json
  and PNGs), which the Objects panel imports onto a map, hidden, with the pictures in the image library.
* 2026-11-28 Initiative, phase 1 (see Initiative.md): a campaign option on the Campaign page (off by default) with
  presets for D&D 5e and 2024, Pathfinder 2e, Drakar och Demoner 1987–94, RuneQuest strike ranks, Call of Cthulhu /
  BRP, Mythras and WFRP 4e, and in the bundled systems' settings files: a formula rolled against the sheet (stats,
  attributes and derived values that are numbers; dice written `d20`, `1T10` in any expression now), one without a
  sheet, once or every round, highest or lowest first, up to three tie-breakers and a last tie (as placed, PCs or
  NPCs first, roll again), alike NPCs sharing a value, players rolling (or typing) their own, NPC values for the GM
  only, surprise and a round that starts by itself. A fight per map (Start fight in the PC/NPC panel): gathering,
  rounds counted by the map's turns (states count down at New round), Next / End turn / N, Previous / Shift+N,
  Hold / H and act now or after the turn, groups, free entries, joining part way, dragging the order, passing over
  those that may not act; rings on the board around whose turn it is and who is next, "Your turn" and "You're next"
  for the players. The server filters what players get (no hidden NPCs or entries, no NPC values when they are the
  GM's) and keeps the fight with the map and in campaign archives.
* 2026-11-28 Initiative, phase 2 (see Initiative.md): values drawn from cards, 1 to 10 or 54 with two Jokers
  (rank, then suit), shuffled every round, after a round with a Joker or when the deck runs out; the server deals
  (the players draw their own when the rules say so), every card in the Dice log by name, cards drawn keeping the
  best (Lightning Fast, Level Headed), the GM choosing an entry's card (who held it gets the entry's), a deck that
  is out refusing to deal; turns per round from the sheet, each turn an entry with its own value or card (Ferocity,
  Speed); waiting (swapping values with one still to act, who then has the turn) and keeping a card for the next
  round (Veteran); presets for Dragonbane, the Year Zero Engine and Savage Worlds.
* 2026-11-28 Initiative, phase 3 (see Initiative.md): durations on turns. Each campaign state says when its turns
  count down (Counts down on the Campaign page, `counts down:` in the settings file): at the new round, or in a
  fight at the start or the end of its PC/NPC's turn; in the ring menu, during another's turn, "On X's turns" counts
  them at that entry's turns ("until the end of the caster's next turn"). Each counts once a round, whatever holds,
  waits and values rolled again do; a turn that never came or never ended counts at New round. States that run out
  are told ("Stunned is over: Orc 2"), to players who see the PC/NPC when the turns are not the GM's. The fight keeps
  a log in memory (Log in the tracker), and Previous puts back what a turn changed, also into the round before.
* 2026-11-28 Walls: a Rectangle room tool (drag corner to corner: four wall segments), Shift with Circle wall makes
  an ellipse (the center, then a corner of its box), and a door, secret door or window placed along a plain wall takes
  its place: the server erases the stretch under it and keeps the rest, and Ctrl+Z takes the door away and puts the
  wall back whole.
