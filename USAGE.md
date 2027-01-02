# RemoteRPG help

A shared tabletop for playing paper RPGs online: the Game Master (GM) runs the game on the board, and the players
join from their own browsers with a link, wherever they are.

- The GM puts up maps, draws on them and moves the PCs and NPCs. A campaign can have several maps, and the GM shows
  them to the players one at a time.
- Players move their own PCs. The GM can let them move all PCs, add their own and draw, or pause their moves; the
  top bar shows everybody [what players may do](#what-players-may-do).
- Everything happens live: what one person does, everybody sees at once.

Running a server of your own is described in the README of the source code.

## Start here

New here? Pick your path. Each step links to the part of the reference below that has the details.

### I'm a player

1. Open the invite link your Game Master sent you, or type the **invitation code** under **Join a game** on the front
   page.
2. Type your name and press **Join game**. ([Playing](#playing))

   ![The front page's Join a game card, with an invitation code and a player's name typed in, and the Join game button](help/join-a-game.jpg)

3. Find your PC in **PCs/NPCs** on the right and drag it on the map to move it. No PC yet? Your Game Master gives you
   one. ([The PC/NPC panel](#the-pcnpc-panel), [Controls](#controls))
4. Roll dice in **Dice**, at the bottom of the right panel: type `d20` and press **Roll**, or click a die.
   ([Rolling dice](#rolling-dice))

   ![A player's board: their PC selected on the map, its row in PCs/NPCs, and a roll in the Dice section](help/player-board.jpg)

5. To come back later, press **Enter** under **Your campaigns** on the front page. ([Rejoining](#rejoining))

### I'm a Game Master

1. **Create a game.** On the front page, press **Create your first campaign** (later on: open **Game Master tools**),
   type a campaign name and press **Create campaign as Game Master**. Does it say **Sign in or create an account**
   instead? Then do that first. ([Playing](#playing))

   ![Run your own game open on the front page, with a campaign name typed under Create a new campaign](help/gm-tools.jpg)

2. **Put a map on the board.** Under **Background** in the **Map** section (the card's **Open the Map section** takes
   you there), **Upload...** takes a picture, or a DD2VTT or RemoteRPG map file to get its walls and doors too;
   **Library...** opens the [image library](#image-library), whose **Samples** has a map to start with, and
   **Generate...** the [background generator](#background-generator). ([Maps](#maps))

   ![The Getting started card in the corner of an empty board: put a map on the board, add the PCs, add the NPCs, then Try it on my own and Ready for players](help/getting-started.jpg "slim")

3. **Add the PCs.** Press **+ PC** in **PCs/NPCs**, one for each player; you can make them before anyone has joined.
   ([The PC/NPC panel](#the-pcnpc-panel))

4. **Add the NPCs.** If the game starts with any, press **+ NPC** in **PCs/NPCs** for the monsters and other
   characters the players meet. New NPCs are hidden from the players (dimmed for you): click the crossed-out eye on
   the NPC's row to show it, and again to hide it. ([The PC/NPC panel](#the-pcnpc-panel))

5. **Invite the players.** Press **People** in the top bar (or the card's **Open People**), then **Copy invite
   link**, and send it to them: they join with just a name. ([Playing](#playing),
   [Owner, GMs and players](#owner-gms-and-players))

   ![The People box opened from the top bar, with the invite link, Copy invite link and the invitation code](help/invite.jpg "slim")

6. **Give each PC to its player.** Select a PC and pick its player under **Controlled by**, so they can move it; the
   notice when a player joins offers this too. ([The PC/NPC panel](#the-pcnpc-panel))

   ![The form for a new PC in the PCs/NPCs panel, with a player picked under Controlled by](help/pc-controlled-by.jpg "slim")

7. **Play.** Move the NPCs, show the players new maps and lift the fog as they explore, and roll in **Dice**.
   ([Maps](#maps), [Fog of war](#fog-of-war), [Rolling dice](#rolling-dice))

The **Getting started** card walks you through steps 2 to 6, ticking each as it is done. Want to look around before
anyone joins? Unfold **Try it on my own** on the card: walls and fog of war, notes and handouts, and the board as your
players will see it, none of it needing players. **Ready for players** shows the steps for inviting them, and they show
by themselves once someone joins. A step your game does without (no map, no NPCs, a player who plays no PC) has
**Skip**. The card opens each time you open your campaign as its GM until every step is done or skipped; its X closes it
until the next time, and **Got it, don't show this again** puts it away for good in this browser. A new campaign starts
with few tools on the board (Draw only, until you choose your own): turn on the rest as you need them with the **+**
below the icons on either side ([Tools on the board](#tools-on-the-board-gm)). To learn the rest one topic at a time,
with pictures, follow the [step-by-step guides](#/guide).

## Playing

1. The GM opens the site and presses **Create your first campaign** under **Run your own game**, or, once they have
   a campaign, **Open tools** under **Game Master tools** (the front page remembers it open), enters a campaign name
   under **Create a new campaign** and clicks **Create campaign as Game Master**. Where the server asks GMs to sign in
   (as public servers do), the button says **Sign in or create an account**: the first sign-in creates the account,
   which an admin then approves, and the GM plays under their display name. Otherwise they also type the name they play
   under. Renaming the campaign later, its picture,
   its files and the admins' tools are under [Campaign settings](#campaign-settings-gm).
2. The GM sends the **invite link** (**People** in the top bar, then **Copy invite link**) or the 8-character
   **invitation code** shown there to the players.
3. Players open the link, or enter the code under **Join a game** at the top of the front page, type a name
   (signed-in players join under their display name, which they can change in the menu with their name at the top
   right of the front page), and press **Join game**. The page the link opens names the campaign they are invited
   to, or says the link no longer works when the GM has made a new code since.
   Afterwards the campaign is under **Your campaigns** on the front page, with its picture and its Game Master:
   **Enter** goes back in, in any tab (each tab can be in a different campaign). A signed-in user finds there the
   campaigns they are in on any device too.
4. The GM uploads a map (right panel > Map, per map), then adds tokens (right panel > Tokens). A PC token is
   given to a player with "Controlled by"; the GM can change that later by selecting the token. A player controls
   the character, so giving one of its tokens to a player (or to nobody) gives them its copies on the other maps too.
   When a player joins the campaign for the first time while the GM is on the board, a notice at the top of the
   board says so (the GM only; nothing for someone coming back). Its **Give a PC** list gives them one of the shown
   map's PCs that nobody controls yet, or **New PC for** them opens the add form with them picked under Controlled
   by; either, or its close button (X), puts the notice away.
5. The three small pictures after **People** in the top bar say [what players may do](#what-players-may-do): which PCs
   they move, whether they add PCs and whether they draw. The GM clicks them to change it. With **Players can add PCs**
   on, players get the add form in the PCs/NPCs panel; their tokens are PC tokens that are automatically assigned to
   them (at most 10 per player), and they may delete their own PCs.

Each time the GM opens the campaign, a **Getting started** card in the top right corner of the board (clear of the new
PCs, which start in the top left corner) shows the steps to a game, each saying where it is done with a button that
opens that place: put a map on the board (**Open the Map section** opens that section with **Background** unfolded), add
the PCs (**+ PC**), and add the NPCs if the game starts with any (**+ NPC**, saying that new NPCs are hidden from the
players until their crossed-out eye is clicked). Below them, **Try it on my own** folds out three things to try before
anyone joins, none needing players: walls and fog of war (**Turn on Walls** or **Open Walls**, and **Open the Map
section** at its **Fog of war** switch; ticked once the map shown has a wall, door or window and fog of war on, and
saying which of the two is still to do), notes and handouts (**Turn on** or **Open** for **Notes** and **Handouts**;
ticked once the campaign has a note or a handout), and the board as the players see it (**Open Player view**, with the
amber Preview PC; ticked once you have opened the player view of this campaign in this browser, in any way). Its title
says how many of the three are done; it stays folded until you unfold it, and the browser remembers which way you left
it. A tool turned on from the card is turned on for this campaign only, not for your new campaigns, with a notice that
says so. **Ready for players** then shows the last two steps in its place: invite the players (**Open People** opens and
closes the top bar's People box, the **People** button marked meanwhile; **Not yet** brings the button back while nobody
has joined) and give each PC to its player (**Open PCs/NPCs**; the step names the players still without a PC). Both show
by themselves once a player has joined, however they were invited. **Skip**, on the map and NPC steps and, while players
are waiting for a PC, on the last step (for those players only: one who joins later brings it back), marks a step this
game does without: a gray dash instead of its number, and its text says it ticks itself once done, with **Undo skip**; a
skipped step that is done later gets its tick, and goes back to skipped if it is undone. A step gets a tick once it is
done (the map has something on it, the campaign has PCs, the campaign has NPCs, players have joined, every player who
has joined controls a PC), and then keeps only its title: click a done or skipped step's title (marked with an arrow) to
show its text and button again, and again to fold them away; a step that is no longer done shows its text by itself.
Once every step is done or skipped (Try it on my own does not count), the card says **All set** and no longer opens by
itself in this campaign. What the card remembers (skips, Ready for players, the fold, the player view tried) is kept per
campaign in this browser. Drag the card by its title bar to move it, over the side panels too (it goes back to its
corner when it opens the Map section); its **X** closes it until the board is opened again, and **Got it, don't show
this again** puts it away for good in this browser. It is not shown in the player view.

The left and right panels each show one section at a time, picked with the icons along the edge of the window: on the
left Play, Draw, Walls (GM), Floors (GM), Notes, Handouts, Clocks and Sheet, on the right Map (GM), PCs/NPCs, Objects
and Dice. Play, Map, PCs/NPCs and Dice are always there; the others are the campaign's
[tools on the board](#tools-on-the-board-gm), there while the GM has them on.
Who is in the game is behind **People** in the top bar: the button says how many are connected (2/3: two of three),
with a gold hand while hands are up, and opens a box with everybody in the game, each with a dot for their connection
(green while connected, also with the board in a tab behind others, gray once gone), a moon by those who said they are away and each raised hand with its place
in line, and for the GM the invite link and invitation code above them (and, once the campaign has a Discord channel,
**Announce on Discord** with **Set up** beside it: see [Discord](#discord-gm)). Escape or a click elsewhere closes it.
Beside People, a player's hand and everybody's safety card: see [Safety tools](#safety-tools).
Click an icon to show its section, and the shown section's icon again to hide the panel. The panels lie over the edges
of the board, so the map stays where it is as they open, close or are resized: what they cover is still there, a pan
away. **Fit view**, a double-click on a row of a list (which centers the board on it), the view the players follow and
what is added in the middle of the view all count with the part of the board the open panels leave in sight. Drag a
panel's inner edge to make it wider or narrower (or focus it and press the arrows; a double-click goes back to the
start); each panel keeps its width whichever section it shows, Sheet too, and the widths are remembered in your
browser.
In Draw and Walls, a line under the tool buttons says how to use the tool you picked (hover a button for more); Draw's
**Clear** buttons remove **Mine** (your drawings), **Players'** or **All** (GM) drawings of the shown map, and Notes
has **Add note**. On every other page, **Board** at the top right takes you back to the board (or **Home** to the home
page, on a page opened outside a campaign, such as the object generator from the home page).
Drag an icon up or down to put the sections in the order you like, or focus it and press Alt+Up/Down. The order and the
section shown are remembered in your browser. On the left, **Play** is at the top until you move it, and on a travel map
**Travel** has its place. On a narrow screen (a tablet held upright, a phone) only one of the two
panels is open at a time (a phone starts with both
closed), the top bar's buttons show only their icons, and turning the device fits the board to the screen again. When others roll dice while the Dice section is hidden, its icon counts
the new rolls until you show it.

Dice is pinned at first, to keep the rolls in view all the time: it stays at the bottom of the right panel, under
whichever section you pick (alone, it fills the panel), and its icon stays lit. It is only as tall as its rolls need,
up to about a third of the panel, so before the first roll the section above gets nearly all the room. Each new roll
lights up in the log and its total lands like a thrown die (no motion if your system asks for less), so you see it
was rolled even when it came up as the one before. While a form is open above it (a new
PC, NPC or object, or the editor of one) it folds to the dice field and buttons, so the form has the room; the log and
the options come back when the form closes. A long form keeps its **Add to board** and **Cancel** buttons in sight at
the bottom of the panel, with a shadow over the fields while there is more of the form below them. Clicking the Dice
icon then hides the section shown above it, leaving Dice alone in the panel, and puts the cursor in the dice field.
The pin icon by its heading (filled while pinned) makes Dice a section like the others, and pins it again from its
section. The pin is remembered in your browser.

**Play** on the left is pinned the same way, at the top: its tools (Move, for the GM on a map with walls also **Move, walls stop**, the ruler, Fit view and **Update FoW**), the
[area templates](#area-templates) and **Move distances** stay in view above
whichever left section you pick (a PC's sheet, say, which selecting a PC brings up below it), and clicking its icon
hides that section again, leaving Play alone; the pin icon by its
heading makes it a section like the others. On a narrow screen opening one panel
puts the other away, pinned sections too, until you click one of its icons (or the window gets wide again). Move's
tooltip says how to zoom, pan and undo.

**Help** in the top bar opens this guide in a tab of its own, so the game stays open in its tab; the board's other links
to the help and the step-by-step guides open in that same help tab, rather than a new one each time. **Board** at the
top right of the help tab closes it, and the browser shows the game again (should the browser keep the tab open, it says
the game is in the tab you came from). Opened from the home page, the help leads back **Home** instead. Below about 1100
pixels of width the GM's **Tables** and **Campaign** and everybody's **Help** show only their icons (hover one for its
name).
Your name at the right end of the top bar opens a menu with what is seldom needed during play: **All campaigns** (admins),
**Settings**, **About** (who made RemoteRPG and what it is made with, in a dialog over the board), **Feedback** (see [Feedback](#feedback), in the help tab) and, apart from them,
**Back to home**, which only takes you off the board: the campaign stays under **Your campaigns**. A guest also has
**Forget me on this computer...** there (see [Rejoining](#rejoining)). The menu also works from the keyboard: Down opens it, the arrow keys move, Escape closes it. While the
board is connected nothing says so; when the connection is lost, **Reconnecting...** shows in the top bar until it
is back.

The server saves the game about every half minute. When it has not been able to for two minutes, the game masters see
**Not saved since 18:42** with a warning sign in the top bar, left of **Player view**, and at the top of the Campaign
page (only the sign below about 1100 pixels of width); the players see nothing. Keep playing: the server keeps trying,
the warning goes by itself, and a notice says **The game is saved again.** Click the warning to read what it means. If
the server stops before that, what has happened since then may be lost. Meanwhile nobody new can join, and what is saved
at once (making or changing a map, uploads, what the players may do, the Campaign page) is refused, with a message that
says so; showing or hiding a map and pausing the players still work; what you typed on the Campaign page is kept there,
to be saved later. Stay in the campaign: you may not get back in until saving works again.

When a new version of RemoteRPG is out, **Reload for new version** shows in the top bar (where Reconnecting... was)
and at the top of the other pages, and a notice says so once, after what you are typing. Reloading keeps the game:
hit points typed and not yet saved are saved first, though open windows close; with changes not saved on the page
(a sheet being edited, say) it asks you to save or revert them first. Opening another page brings the new version
with it, and a page other than the board does so by itself when you come back to its tab (the Token maker and the
Picture tool not while they have pictures you added); the board only when its tab has been away for an hour, so a game under way is never reloaded
under you.

What was just done is told in a **notice** at the top of the page, on every page: green with a check when it worked, red
with a cross when it failed or was refused, amber with a warning sign when it went only partly as asked, and plain with
an "i" for other news. A notice goes by itself after five seconds; an error or a warning after eight, and one with a
button (**Undo**, **Show**) after ten. None goes while the pointer or the keyboard focus is on one, and errors, warnings
and notices with a button can be closed at once with their X. At most three show at a time, the newest at the bottom,
and the same notice again only starts its time over. On the board they come between the panels, below the row at the
top of the board, which keeps what must be dealt with until it is: that the board could not be loaded or that you are
no longer in the campaign (until **Dismiss**), and for the GM that Discord posts stopped and who just joined, and whose
turn it is.

A right-click does what RemoteRPG gives it (the board's menus, the states ring, a roll from a sheet) or nothing: the
browser's own menu opens only in text fields, on links and on text you selected first, for pasting, opening a link in
a new tab or copying. **Shift+right-click** opens it anywhere.

### The PC/NPC panel

![The PC/NPC list: the NPC filter's eye (shown NPCs) and crossed-out eye (hidden ones), and a PC with the slashed eye of inactive vision](help/npc-filter.jpg "mock small")
The right-hand **PC/NPC** panel lists every token on the shown map that you can see, PCs first and then NPCs, each
sorted by name. Resting the pointer on a row (or tabbing to it) shows a card beside the list with the token's name, who
controls it ("Controlled by" the player, or the GM for NPCs and PCs given to nobody), how high it is when off the
ground (**40 ft above the ground (8 squares)**), its description, formatted, and
its weapons, states, wounds and the [resources everyone sees](#resources-and-rests), and the GM sees a slashed eye on
PCs
whose vision is inactive (only with fog of war on). Click a row to select the token (the view stays where it is; on the map, the selected token is
drawn over the others and their names) and see its formatted description below the list; double-click it to also center the map on the token. From the keyboard,
**C** (shortcut, changeable on the **Keyboard shortcuts** tab of the settings page) centers the map on the selected
PC/NPC or object, also one selected on the map; the row's tooltip says so. With more than 10
tokens a search field appears. Selecting a PC/NPC, on the map or elsewhere, scrolls the list to show its row, unless
its group (PCs or NPCs) is folded or the search or the GM's filter of NPCs hides it. That filter is the checkbox after the **NPCs** heading: press it to list only the
NPCs shown to the players (an eye before it), again to list only those hidden from them (a crossed-out eye), and once
more to list them all. While it leaves NPCs out, the heading says so: **NPCs (3 of 12)**. The filter, and a stat,
skill or resource shown in the rows, stay as they were while another section or page is shown, until the page is
reloaded. A player with
no PC on the shown map is told there that the GM gives them one (or that they can add their own with **+ PC**, when
the GM lets players add tokens).

The buttons at the end of a row, the pencil and the trash can only while you point at it (or reach it with Tab; on a
touch screen, while it is selected):

- **Eye (GM, NPCs only):** reveal the NPC to the players, or hide it again. New NPCs start hidden: players see
  neither the token on the board nor its row in their list, and the GM sees it dimmed. With fog of war on, a revealed
  NPC still only shows for the players while it is in their PCs' field of vision. The GM can also right-click the NPC
  on the map (without dragging, which pans), which selects it, for **Show to players** or **Hide from players**, or
  **Save to campaign** (see [Campaign creatures](#campaign-creatures-gm)).
- **Pencil:** open the token's editor below the list (and select the token). The GM gets it on every token, a player
  on the PCs they control. The pencil on the top right of the selected token's card, or a double-click on its name
  there, opens it too. Every change is saved as you make it; press **Done** (where the card's pencil was), press
  Escape, press the pencil again or select something else to close the editor.
- **Trash:** delete the token at once (**Ctrl+Delete**, or Cmd+Delete on a Mac, deletes the selected one); the **Undo** notice, or Ctrl+Z, brings it back, with its sheet. The GM can delete any token; a player can delete the PCs they
  control while **Players can add PCs** is on and their moves are not paused.

Below the list, the panel shows the selected token's name and formatted description, its editor once a pencil is
pressed, and the add-token form while one of the buttons below opens it. For a PC/NPC whose sheet you may see (the GM
every one, a player their own PCs), **Sheet** opens its sheet in the **Sheet** section on the left, the one place sheets
are shown: stats, skills, hit points, gear and weapons, laid out as the campaign's [panel layout](#sheet-layout-gm)
says. What needs no form is changed right there: current HP and Heal, the − and + of stats, experience, gear and
weapons on and off, weapons' durability, [resources](#resources-and-rests); **Download** and **Upload** take the sheet as a file. A downloaded file also
holds the token's size and color, which a PC/NPC made from it with **+ From file** takes; uploading a file onto a
PC/NPC changes only its sheet. For an NPC the GM also gets **Save to campaign**, which keeps it among the
[campaign's creatures](#campaign-creatures-gm) to add again. A click on a stat's
name, a skill's name or a weapon that is on rolls it in the Dice log (see [Rolling from a sheet](#rolling-from-a-sheet)). The section's heading
is the PC/NPC's name, with two buttons: the window button opens the **full sheet** in a window of its own over the
board, as the campaign's full layout lays it out; drag it by its title, resize it by its corner, and open several to
compare characters. Editing a character always happens in the full sheet: the pencil in the heading, or a
double-click (or F2) on the name, opens the window with **Edit sheet**, a form kept until **Save** (or dropped with **Cancel**). In the window the
name and the pencil are in its title bar. The form follows the full sheet's layout: its sections sit in the same rows
and boxes, and a stat or HP row placed on its own is edited there. It grows to what it holds (a fixed height is left
out), shows empty sections to be filled in, grays a derived value placed on its own (it is worked out, not typed), and
edits every skill under **Skills**: a skill group placed elsewhere says so, as a skill's group follows its name. When the panel has a layout of its own, a line at its foot names what it
leaves to the full sheet (_Gear/Effects, Weapons: in the full sheet_), and opens it.
That section follows the selection, and selecting such a PC/NPC while the left panel shows **Play** brings the sheet up
by itself when selecting is set to show the selected thing's section (the default, on the **Misc** tab of the
settings page).

When the campaign tracks hit points, **Ctrl+click** (Cmd+click on a Mac) a PC/NPC on the map whose sheet you may see
to open its hit points: the figure of its hit locations, as the GM laid it out, with Total HP beside it. It opens
beside the token; drag its title bar to move it out of the way. Each box per
max HP crosses off a point of damage; the field below takes damage (3) or healing (+3) for the chosen part. When the GM
placed **Roll** in the table's figure (in the table's dialog on the **Campaign** page, under **Hit points**), the
figure has a roll button showing the table's die: a D4, D6, D8, D10, D12 or D20 is drawn as its shape with its number
of sides on it, any other die as its name. Clicking it rolls the die, shows the roll below it (the button lights up as
a new roll does in the Dice log, and so does the location it hits), chooses that location and puts the cursor in the field for its damage. The roll goes to the **Dice** log, for everybody to see (the
GM's roll for an NPC, or on a map hidden from the players, only to the GM), unless the GM unticks **Roll hit locations in the Dice log** on the **Campaign**
page: then it is rolled in the figure only, for whoever clicked.

A hit location table may be rolled on in several ways, say **Melee** and **Ranged**: the same locations and hit points,
but each way with its own die, and a roll may hit another location. The GM adds one with **Add roll** in the table's
dialog: it starts as a copy of the roll picked, called Ranged, to rename and change; pick a roll above the locations to
set its die and the rolls of it that hit each location (both fields empty: that roll never hits the location), or
remove it with its trash can. With several, the figure has them to pick from above it, opening on the one last picked
in that browser; the rolls shown and the roll button's die are those of the one picked, and the Dice log names it
("Hit location of Vasana (Ranged)"). A sheet shows the same choice above its first hit location when it is wide
enough, and otherwise the rolls of the first, with those of every roll when resting the pointer on them.

A campaign has up to 12 hit location tables (**Campaign** page, **Hit points**, under **Hit Location Tables**); a PC or
NPC uses the first unless its sheet names another. Beside the campaign's own, **From table projects** lists the hit
location tables of the campaign's [table projects](#random-tables-gm), each with its dice, its number of locations,
its project and `in campaign` (or `in campaign, differs`) when the campaign has a table of its name. Open one to see its
figure, with **Edit in Tables**; **Copy to campaign** puts a copy after the campaign's tables, which **Save** keeps. The
copy is the campaign's own: later changes in Tables leave it as it is. When the campaign has a table of that name, a
dialog offers **Replace** (its locations of the same number and the same name keep the HP PCs and NPCs have there; it
names each location whose HP would go, and how many have HP there, and then **Copy as…** comes first), **Copy as…**
another name, or **Cancel**; Replace is in the draft too, so **Revert** undoes it. A creature whose form names a table
the campaign lacks brings it from the table projects when it is saved or added (see
[Campaign creatures](#campaign-creatures-gm)); a table that arrives so while you edit the hit points joins your
unsaved changes rather than discarding them. Renaming a table asks first, and names the campaign creatures whose forms
name it by the old name.

![The campaign's states in a ring around a token, with turn numbers outside it](help/state-ring.jpg "small")
On a map with **Track states** on (Map › **Turns and states**), **Shift+click** a PC/NPC you may mark (the GM any, a player their own) to open
the ring of the campaign's states around it: a click sets a state until cleared, or clears it. Resting on a state that
can last turns, on a map that counts turns, shows turn numbers outside the ring, which set it for that many turns (a
digit key does the same). The campaign's states are listed on the **Campaign** page (GM), each with its icon, whether
it can last turns (**Turns**), whether a PC/NPC in it may act, and when its turns count down (**Counts down**): **At
each new round**, the default, or in a fight **At the start of its turn** or **At the end of its turn**, at its
PC/NPC's own turn (elsewhere, and for PCs/NPCs not in the fight, they count down at the new turn or round). In a
fight, during the turn of somebody else, a toggle under the ring, **On Orc 1's turns**, has the turns set count
down at that one's turns rather than the PC/NPC's own, for "until the end of the caster's next turn"; the PC/NPC's
card then says so after the turns left ("1 turn left on Orc 1's turns"). The campaign settings file writes it as
`counts down: turn start` or `turn end`.

![A token with two states as purple badges along its rim, the red blood drop of a wound before them](help/state-badges.jpg "mock small")
The states a PC/NPC is in show as purple badges along the left of its rim, in the campaign's order of states (as on
the **Campaign** page), with the turns left in yellow. While the campaign tracks hit points with Total HP, a PC/NPC
that has lost some gets a red badge before them, on every map: a blood drop, fuller the more it has lost (an empty drop
under a fifth of its Total HP, half full up to three fifths, mostly full beyond, and full at 0 or below). Past four
badges the last one counts the rest. Resting the pointer on a badge says what it means (the state and its turns left,
or how hurt Total HP is); elsewhere on the PC/NPC, its whole card.

- **+ PC / + NPC:** the buttons below the list clear the selection and open the add form with that type, with the
  cursor in the name. The button stays pressed while its form is open and stays open after adding, for the next one;
  press it again or **Cancel** to close the form. Selecting a token also closes it. Players who may add PC tokens get **+ PC** only.
- **Add a token (GM):** pick the type (PC or NPC), a name, its **Size (squares)** right below it, the controlling
  player (for PCs), a color and an optional picture, then **Add to board** (or press Enter in the name). To start from a sheet file
  instead (its type, name, stats, skills and hit points, and the size and color it gives), use **+ From file** beside
  **+ PC** and **+ NPC**; a file's picture comes only with a ZIP archive under Campaign › Creatures, so the form names it
  under **Left out**. For an NPC the GM's name field also offers the [campaign's creatures](#campaign-creatures-gm). New PCs go on a free square of the map's
  **PCs** placement area and new NPCs on one of its **NPCs** area (see **Placement areas** under [Maps](#maps)), never on top of a
  token already there; a full area goes on in the rows next to it. A big token takes as many free squares as it covers:
  the areas a map starts with are two squares high, so a 3 or 4 reaches into the rows beside them. On a map with fog of
  war new PCs arrive beside the party instead, once there is one (see **Where new PCs arrive** under
  [Fog of war](#fog-of-war)). When that is out of view, a notice says where they
  went, with **Show** to go there; adding more while it shows counts them in the same notice. Players, when allowed, only get a name, size and color; their token is a PC
  assigned to them. New tokens start with the first color of the **Token palette**, and the color picker offers
  its five colors; change them on the **Tokens** tab of the settings page (the GM also finds the
  **Object palette** for objects there). Token, object, drawing and wall colors, and their palettes, can be
  see-through: their color picker has an **Opacity** slider, and its hex field also takes `#rrggbbaa`. A wall at 0%
  opacity is not drawn at all but still blocks the view, for walls the map's picture already shows. The grid and the
  map background are always solid. Every color in the app, the object generator's too, is chosen with the same picker: a swatch
  showing the color (nothing written over it), which opens the palette's colors, a color area, a hue slider and a hex
  field.
- **Add several NPCs at once (GM):** set **Count** under the name (1 to 50) to add that many, numbered on from the NPCs
  of that name on the map: three Orcs on a map with Orc 4 are Orc 5, Orc 6 and Orc 7. A lone NPC keeps its name as
  typed, and the next one added becomes Orc 2. A name that ends in a number is the first's, and the others are
  numbered on after it: three Goblin 3 are Goblin 3, Goblin 4 and Goblin 5. Or put a range like `[1-12]` in an NPC's name, for example `Orc [2-5]`,
  to add one token per number: Orc 2, Orc 3, Orc 4 and Orc 5 (a range sets how many, so **Count** is grayed out). They
  are spread out so they do not land on top of each other. Ascending ranges up to 50 wide only; anything else is
  treated as a plain name. To exclude the numbers from the name add a `!` before the range, for example `Orc[!1-3]`,
  to add all the NPCs with the name `Orc`.
- **Copy PCs/NPCs from other maps (GM):** press **+ From map** (after **+ NPC**; grayed out when other maps have
  nothing to copy; press it again to close). The **Copy from other maps** box takes the place of the token details or
  the add form: tick tokens under the map they live on, or a whole map at once, and press **Copy to this map**; with more
  than ten, a field finds them by name. Those that are only in a party of a [travel map](#several-parties) are offered
  last. A token already on this map is not offered again (a copy stays the same character as its original, even when either is renamed, and has its owner:
  giving one to a player gives them all). Copies keep the look, size, owner, picture and description of the original;
  copied NPCs start hidden from the players.
  Copied PCs go to the PCs placement area, or beside the party, as new ones do, and copied NPCs to the NPCs area.
- **Edit a PC/NPC (GM):** press its pencil to change its **Name**, **Description**, **Color**, **Image** (or
  **Remove image**), **Size** and how far it is **Above the ground**, the controlling player and, on maps with fog of
  war, vision (PCs).
- **Edit your own PC (player):** press the pencil on a PC you control to change its **Name**, **Description**,
  **Color**, **Image**, **Size** and how far it is **Above the ground**. The owner and vision stay with the GM.
- **Size:** **Size (squares)**, in the add form and the editor, makes a PC/NPC **½**, **1** (the default), **2**, **3**
  or **4** squares across; resting the pointer on one says how wide it is, such as **2 × 2 squares · 3 m across**. A
  new size keeps the token's top left corner where it was, so it grows to the right and down, and going back to the
  old size puts it back where it stood. On **Grid** placement a token of 2 or 4 lands on a grid corner and one of ½,
  1 or 3 in the middle of a square, so it always covers whole squares; while you drag a big one, the squares it will
  cover are shaded under the landing ring. A ½ token is drawn small but still takes its square. Its badges keep their
  size along its rim. A big NPC shows for the players once part of it is in view, and a big PC sees from its edge
  (see [Fog of war](#fog-of-war)); the ruler counts from its nearest square (see
  [Measuring distances](#measuring-distances)).
- **Above the ground (elevation, flying):** a PC/NPC can fly, stand on a roof or levitate, and below the ground burrow,
  sit in a pit or swim under water, as far as its map lets it: **a new map keeps everybody on the ground** until the GM
  gives it room with **Highest above the ground** and **Deepest below the ground** under **Scale** in the Map panel
  (see [Maps](#maps)). On a lake or sea map the ground is the water's surface. **Above the ground (squares)**, in the
  editor after **Size**, says how high a PC/NPC is (below 0 under the ground); beside it is how far that is on the
  map, such as **· 9 m**. The GM always has the field and may type any height, beyond the map's limits too (a pit on a
  map that keeps everybody on the ground); players have it only on maps with room, and get no further than the limits.
  With a PC/NPC selected, **Page Up** and **Page Down** raise and lower it a square within the map's limits, with
  **Shift** 5 squares (**Fn+↑** and **Fn+↓** on a Mac keyboard without those keys; changeable on the **Keyboard
  shortcuts** tab of the settings page). Held, a key goes on, but stops at the ground once (press it again to go on),
  and a step of 5 that would cross the ground lands on it. From beyond the limits, where the GM put it, the keys and
  the players only bring it back toward them. On a map that keeps everybody on the ground, the first press that can do
  nothing says so, once; the GM's notice has **Show**, which opens the Map panel. The button beside the field, **Back
  to the ground**, puts it back on it. The GM can raise and lower any PC/NPC,
  a player those they may move. Off the ground, a line under its name says how high it is, **↑ 40 ft** in sky
  blue, or **↓ 3 m** in earth brown below the ground, and its name wins when names run into each other; its card says
  **40 ft above the ground (8 squares)**. The higher PCs and NPCs are drawn over the lower (the selected one still
  over all), and a press on one you may not move reaches one of yours under it, so a harpy flying over your PC does
  not keep you from it. A PC/NPC is as tall as it is wide: the ruler (see
  [Measuring distances](#measuring-distances)), the Line of fire and the areas (see [Area templates](#area-templates))
  count how high it is. A drag keeps its height, and the distance a drag shows is counted on the ground; vision and
  fog of war are as on the ground. **Ctrl+Z** puts it back as high as it was (keys pressed one after another are one
  step). A copy on another map, a PC/NPC made from a sheet file and one from the campaign's creatures start on the
  ground.
- **Descriptions** are written in Markdown (`**bold**`, `*italic*`, `- lists`, `[links](https://...)`) and are
  shown to everybody who can see the token. Pictures from other websites are not shown (they would tell that site
  who is looking), nor are pictures written into the text itself (`data:`). An address needs its `https://` to
  become a link, and HTML is shown as the text it is. A very long or deeply nested text is shown as it is written.
  Descriptions written before they became public (when they were the GM's private notes) are now visible to the
  players too, so check them.

### Sheet layout (GM)

A campaign can design its own sheets, as in a simple UI designer, and it has two layouts: the
**full sheet**, in the sheet window, where sheets are also edited, and the **panel**, the Sheet section on the left of
the board, with what is needed in play. Until the panel has a layout of its own it shows the full sheet's, wrapped to
its width; once it has, it shows only what it places, and what it leaves out stays in the full sheet. On the
**Campaign** page, open **Sheet layout** and **Sheet designer**.

At the top of the page, beside its title, is the bar for both layouts at once: **Undo** and **Redo** (the curved
arrows), **Import / Export**, and **Revert** and **Save**. **Save** keeps both layouts for everybody, and **Revert**
takes both back to what is saved, as one step that Undo takes back (in both tabs at once, from either).
**Import / Export** holds what is seldom needed:

- **Start from a template**: ready layouts, **Classic** (the sections one below the other), **Two columns**,
  **Compact panel** (stats, hit points and weapons, for the panel only), and one for each game system the server comes
  with (Drakar & Demoner, Dungeons & Dragons 5E, RuneQuest; the files are `systems/<system>/sheet layout.yaml`, written
  for the system's `campaign settings.yaml`).
- **Copy the layouts of** (when the GM, signed in, is a GM of other campaigns with layouts of their own) takes theirs.
- **Download layout** saves both layouts as a file, and **Upload layout** takes them from such a file, or from a whole
  game system file (only its layouts).

Each takes the layouts into the designer as one step, which Undo takes back in both tabs at once, and nothing is
saved until **Save**; what this campaign does not have (a skill group, a stat, a value or a hit location) is left out
and named. A file that is refused says why in a notice (it is no layout or game system file, it is from a newer
version of RemoteRPG, or it has no sheet layout).

Above the work area, the tabs **Full sheet** and **Panel** choose which layout is designed (each at the width it has
on the board; a dot after a tab's name marks changes not saved); the Panel tab shows the full sheet's layout until
something is changed there. Beside the tabs, **Preview with** chooses whose sheet is drawn (a made-up character, or a
PC or NPC; it changes nothing), and **Preview** (the eye) draws the sheet as it is shown in play: without the
designer's marks, and without the empty boxes and the sections with nothing to show. Nothing can be changed until it
is pressed again, but Undo, Redo and Save still work. Beside the tabs, **Default layout** (Full sheet) puts the
sections one below the other, and **Follow the full sheet** (Panel) drops the panel's own layout; Undo takes either
back.

The page has three columns. The left and right ones can be made wider or narrower by dragging their inner edge
(a double-click goes back to the usual width), and put away for more room for the sheet with the button at their top
right (the button on the slim bar left behind brings them back). Components and Outline each fold to their heading
with a click on it, to give the other the room. This browser remembers how they were left, and what was folded.

- **Components** (left): a search box, then the components in groups that fold, each with its icon and how many it
  holds: the sheet's **Sections** (Attributes, Description, Stats, Skills, Hit points, Gear/Effects, Weapons), the
  **Skill groups**, each of the **Stats**, **Derived values**, **Hit points** rows and **Attributes** on its own,
  **Text** (**Heading**, **Label**, **Note**), **Presets** (**Two columns**, **Three columns**, **Wide and narrow**
  (2 + 1), **Narrow and wide** (1 + 2), **Framed box**, **Stats beside weapons**, **Hit points beside gear**), and
  **Layout** (**Row box**, **Column box**, **Spacer** and **Divider**). The search keeps the components whose name
  or hint (a stat's full name, say) has the words, in any case. Drag one onto the sheet, or click it (or press Enter)
  to put it after the chosen component (into it when that is a box). A part already on the sheet is ticked (✓), its
  name in gray; clicking it chooses it there; a preset with such a part moves it into the preset. Below them, the
  **Outline** lists every component as a tree, each with its icon, also boxes hidden behind what is in them, a box by
  its name (or title) and kind, e.g. _Top [Row Box]_; a line runs down from a box past what is in it. The up and down
  arrows go through it, and a row dragged onto another moves its component just above or below that one in its box,
  or into a box (the middle of its row). The arrow before a box's row (or a double-click on it, or the left and right
  arrows) folds and unfolds it; a folded box shows how many components it holds, and choosing one of them on the
  sheet unfolds it.
- **The work area** (middle) draws the real sheet of the character chosen under **Preview with**, with a value in
  every stat and skill for the made-up one, as wide as where the tab's layout is used: the **Panel** tab as wide as
  the Sheet section on the board, the **Full sheet** tab as wide as the sheet window opens (960 pixels). The full
  sheet's right edge is the window's: drag it (or focus it and press the left and right arrows) to see the sheet as a
  wider or narrower window shows it, up to the room there is; a double-click (or Home) goes back to 960. Drag a
  component onto another's left or right edge to put it beside it, onto its top or bottom edge to put it above or
  below it, or into the middle of a box to put it in that box; a bar or a tint shows where it goes. Click a component
  to choose it (Shift- or Ctrl-click to choose several). The chosen one has a handle on its right edge and one at the
  bottom: drag them for a fixed width or height, double-click them to go back to filling the room, or to the content's
  height.
- **Properties** (right): while something is chosen, its icon and name (or how many are chosen) and what can be done
  with it: **Group in box**, **Ungroup**, **Duplicate** and **Delete**, each grayed out, its tooltip saying why, when
  it does not apply. Then the chosen component's settings in groups that fold (the ⓘ beside a setting says more):
  - **Layout**: the **Width**: **Fill** (as wide as its place, the usual), **As its content**, or **Fixed** pixels; in
    a row, the share of the row a filling part has, e.g. _2 of the row's 3 shares (67%)_. The **Height**: **As its
    content**, **Fill the row** (as tall as the tallest in its row), or **Fixed** pixels, with a scrollbar inside when
    there is more.
  - **Arrangement**, for a box: whether its **Components** go in a column or in a row, the **Gap** between them, how
    they **Align** across it, and whether a row **wraps** when there is no room.
  - **Appearance**: a box's **Title** and **Frame** (none, a line, or filled). A part's **Columns** for its items
    (stats, skills, gear), **Leave the title out**, and the order of the stats (drag them by their grips, or Alt+arrow
    keys). An attribute's or derived value's **Display name** (what the sheet calls it instead of its own name;
    formulas and `{name}` still use that one) and where its **Value** is: **Right** (at the right edge, the usual),
    **Left** (right after the name) or **Below** (the name above it, centered). In **Edit sheet**, an attribute
    placed on its own fills its place, its field as wide as the name leaves room for, and with **Below** the name
    stands above a field as wide as the place. The **Look** of the stats, or of a stat on its own: **Boxes** (each
    in a box, the usual), **Rows** (its name and value on a line, as the skills) or **Compact** (abbreviation and
    value inline, as many on a line as fit, for a narrow panel). Of the **Hit points**, or an HP row on its own:
    **Table** (the usual, with the AP and hit roll columns), **Bars** (a bar each, as full as the current HP is of
    the max), **Compact** (the HP inline, without AP or rolls) or **Boxes** (each in a box, its name above its HP). Of
    the **Attributes**: **Side by side** (the usual), **List** (one a line, the value at the right) or **Boxes** (each
    in a box, its name above its value). Of the **Gear/Effects**: **List** (the usual, with what each does),
    **Names** (what each does shows on hover) or **Chips** (side by side, a click turns one on or off; no columns).
    The current HP can be typed in and gear turned on and off in every look. How the stats, a stat, the skills, a skill group or
    the weapons show **Changed values**, a value lowered or raised for a while or by gear: **12 (−4)**, **~~16~~ 12**
    or **16 ▼ 12**, each part its own way, so the full sheet and the panel can differ; until one is chosen, the
    campaign's way (16 ▼ 12, unless its game system file says `stat modifier style`). A text's **Style** and its
    words.
  - **Advanced** (folded at first): in a row, the **Weight**, which shares out the row's room among the parts that
    fill it (2 is as wide as two of 1 and the gap between them, so a row of 2 + 1 lines up with a row of 1 + 1 + 1
    below it), and **Wraps below**, how narrow a part gets before the row puts it on the next line (220 pixels unless
    set), which keeps the narrow Sheet section working. In a row that does not wrap there is no such point: its parts
    share its width however narrow it is (six ability boxes on one line), and **Wraps below** is grayed out. A box's
    **Name**, only for the outline, to tell the boxes apart.

Several components in the same box are put in a box of their own with **Group in box** (Ctrl+G), which goes the
same way, so nothing moves; then give that box its properties. The keys: **Undo** (Ctrl+Z), **Redo** (Ctrl+Shift+Z
or Ctrl+Y), **Group in box**, **Ungroup** (Ctrl+Shift+G), **Duplicate** (Ctrl+D, texts, spacers, dividers and boxes
of them), **Copy** (Ctrl+C), **Cut** (Ctrl+X) and **Paste** (Ctrl+V), **Delete** (Delete), Alt+arrow keys to move the
chosen component in its box (and out of it at either end), Escape to choose nothing (Cmd for Ctrl on a Mac). A paste
goes where a click on a component would put it, after the chosen component (into it when that is a box, beside it
when it is the box copied), and what is copied can be pasted in the other tab too; as a part of the sheet is placed
once, a part the layout has already moves into the copy, which is said above the sheet. While text is marked on the
page, Ctrl+C copies the text. Leaving the page with changes not saved asks first.

How the sheets show it:

- A row puts its components side by side and wraps them when they do not fit, so the narrow Sheet section shows them
  one below the other and the sheet window side by side.
- A stat, derived value, hit point row or attribute placed on its own is no longer shown in its section, and neither
  are the skills of a skill group placed on its own; a section left with nothing is not shown. Heal stays with Hit
  points.
- Whatever the layout leaves out is shown below it, in the usual order, so nothing is ever hidden: a section deleted
  in the designer goes back to the end of the sheet, a part of the sheet added later shows up at the end, and a part
  whose stat, value or hit location the campaign no longer has is left out. A renamed skill group, and a stat whose
  abbreviation is changed, keep their places; a renamed derived value goes back into its section.
- The derived values of a section stay at its end; those of the skills are in **Skills**, or in the last skill
  group placed when Skills has no skills of its own.

The layout is part of the game system file (**Download System** / **Upload System** on the **Campaign** page) and of
the campaign archive. In the file it is the `sheet layout`, the sheet's components one below the other:

```yaml
sheet layout:
  - row:
      - stats: { columns: 2, weight: 2, order: [CON, STR] }
      - Combat: { width: 240px }
    name: Top
    title: Body
    frame: line
  - heading: Arms
  - weapons: { height: 200px }
  - divider
  - row: [stat:STR, "value:Damage bonus", hp:Head, spacer]
```

A part is a section's name (`attributes`, `description`, `stats`, `skills`, `hit points`, `gear`, `weapons`), a skill group's name
(`skills:` and the name for a group called like a section), or one stat, derived value, hit point row
or attribute (`stat:STR`, `value:Damage bonus`, `hp:total`, `hp:Head`, `attribute:ras`), with its options when it has any: `columns`, the stats'
`order` (abbreviations; those not in it come after them), `hide title: true`, and an attribute's or derived value's
`label` (its display name) and `value align` (`left` or `below`; the right is usual), a `look`: the stats' (or a
stat's) `rows` or `compact` (boxes are usual), the hit points' (or an HP row's) `bars`, `compact` or `boxes` (a table
is usual), the attributes' `list` or `boxes` (side by side is usual) and the gear's `names` or `chips` (a list is
usual), and how the stats, a stat, the skills, a skill group or the weapons show their
`changed values` (`delta`, `struck` or `chevron`; without it, the campaign's way). Any component can have `width`
(`content` or pixels such as `240px`), `weight`, `min width` and `height` (`fill` or pixels). A box is its `row:` or
`column:` list with its `name`, `title`, `frame` (`line`, `filled`), `gap` (`none`, `small`, `large`), `align` (`center`,
`end`, `stretch`) and `wrap: false`; a text is its `heading:`, `label:` or `note:`. The panel's own layout is the
`sheet panel layout`, written the same way. Uploading a game system file without a `sheet layout` goes back to the
usual one, and without a `sheet panel layout` the panel shows the full sheet's.

Rules files start with `version: 1`: a file from a newer version of RemoteRPG is refused rather than read wrongly.

### Attributes (GM)

A campaign can give every PC/NPC sheet attributes besides its stats, such as a race, the sword hand or how well it sees.
On the **Campaign** page, open **Attributes** under **Character** (it has its own Save), **Add attribute** and give it a **key**, what
formulas read it as (a letter, then letters, digits and `_`, and not a stat's abbreviation), a **label** for the sheet,
whether it is **Text** or a **Number**, and its **allowed values**, one per line; without them a sheet takes any short
text (up to 40 characters) or any number. A campaign has at most 30. In the game system file (text unless it says
`type: number`):

```yaml
attributes:
  ras:
    label: Ras
    choices: [Alv, Anka, Dvärg, Halvlängdsman, Människa]
  svärdshand:
    choices: [höger, vänster, dubbelhänt, ambidextriös]
  syn:
    type: number
```

A sheet's value is set in **Edit sheet** (a list of the allowed values, or a text field) and shown in the **Attributes**
section of the sheet, or where the [sheet layout](#sheet-layout-gm) places it on its own (`attribute:ras`). Sheet files
have them under `attributes:`:

```yaml
attributes:
  svärdshand: höger
  syn: +2
```

A number is kept and shown as it is written (`+2`, `-1.5`). A key the campaign does not have, a value that is not one of
those allowed, or not a number where one is wanted, is left out (and comes back when the campaign allows it again).
Allowed values match ignoring case, numbers by value (`2` is `+2`), and are kept as the campaign writes them. Formulas
read a sheet's value by the key, text as text (`$ras`) and a number as a number (`$INT + $syn`), or with a fallback for
sheets without one: `$ras ?? ''`, `$INT + ($syn ?? 0)` (see below). Attributes go with the game system file and the
campaign archive. Attributes were called sheet fields before: files with `fields:`, `fields` and `field:ras` are still
read.

### Derived values (GM)

A campaign can give every PC/NPC sheet values worked out from its stats, such as a damage bonus. On the **Campaign**
page, open **Derived values** under **Character** (it has its own Save; leaving the page with a section unsaved asks first), **Add derived value** and give it a name, the sheet section it
is shown at the end of (stats, skills, hit points, gear, weapons, or **None**) and a formula. The formula reads the stats by
abbreviation (case-sensitive), with `+ - * /`, `floor`, `min`, `max`, … and `cond ? a : b` to choose:

```yaml
derived values:
  Skadebonus:
    section: weapons
    formula: "$STY + $STO <= 16 ? '-T4' : $STY + $STO <= 25 ? '' : $STY + $STO <= 30 ? '+T4' : '+T6'"
```

A formula can also roll a table, as forms do: the tables of the campaign's [table projects](#table-projects-gm) are
available as `$[table params]`, e.g. with a range table `skadebonus` that looks up `value`. When two projects have a
table with the same name, the one of the project highest up is used, so a project of house rules above the system's
tables replaces just the tables it has:

```yaml
formula: "text($[skadebonus value=$STY+$STO])"
```

`$[table.attribute]` gives an attribute of the roll instead, and a result that is a number counts as one
(`$[bonus] + 1`), so `+1` would show as `1`. Inside `text(...)` the results stay as they are written: skadebonus keeps
its sign, and `text($[a] + $[b])` joins two results rather than adding them. A formula reads the [attributes](#attributes-gm) too, by key: `$ras == 'Alv'`. A sheet
without a value for an attribute has no such variable, so give a fallback with `??`: `$ras ?? 'Människa'` is the race, or
Människa when the sheet has none. Drakar & Demoner's movement passes the race on to its table this way:
`$[förflyttning value=$SMI+$FYS+$STO, ras=$ras ?? '']`.

The stats count as the sheet shows them now: with a temporary change (− and + by a stat) and the gear that is on, so
lowering STY lowers the bonus at once. A formula cannot roll dice, and neither can the tables it rolls (a range table,
or a table of one row, rolls none), so a sheet shows the same value every time. A sheet without a stat the formula
reads shows `–`; rest the pointer on it to see why. Derived values go with the campaign settings file and the
campaign archive; the links to the table projects do not (link them again after importing an archive). Changing a table of one
of the projects sends the sheets, and the weapons their tokens show, again with the new values. A change that works
out many sheets at once (such as that, or changing the stats) has 2 seconds for all their tables together; the values
past that show `–` ("Not worked out: the campaign's sheets took too long together"), and those sheets' tokens keep the
weapons they showed until the sheet changes again. The same goes for tables that are too large to roll on
([Table projects](#table-projects-gm)): "Not worked out: the tables of the campaign's projects are 23.4 MB together and
can be at most 20 MB. The GM can remove a project".

A derived value whose section is **None** (`section: none`) is shown in no section. It is still worked out: text can use
it by `{name}` (see below), and a sheet layout that places it on its own shows it. It is left off the sheet, not kept
secret from the players.

### Resources and rests

Resources are what characters spend in play and get back: magic points, spell slots, hit dice, arrows, luck, or a
token the GM hands out such as Bennies or Inspiration. The GM sets them up on the **Campaign** page under
**Character** › **Resources** (its own Save): a name and a maximum, which is **A number**, **A formula** (read like a
[derived value](#derived-values-gm), e.g. `$POW`, `$level ?? 1`), **Each character's own** (typed on each sheet; a
character without one does not have it, as a wizard has spell slots and a fighter none) or **No maximum**. The
folded options under each say who has it (PCs and NPCs, or **PCs only**), the rest it **comes back on**, whether it
**counts up** (death saves, fatigue: a rest empties it rather than fills it), and **Everyone sees it**. A new resource
starts full on every sheet. Under the resources, **Rests** names the campaign's rests, one **Rest** to start with, e.g.
**Short rest** and **Long rest**, or **New session** for Bennies; each rest also brings back what the rests above it
do, and one with **Also heals fully** heals every hit point too. Resources go by name: renaming one keeps what each
sheet has.

On a sheet, the **Resources** section comes after the hit points: pips when the maximum is 10 or less, else how much
of it, as `7/20`, with − and + and a field to type a number (`7`) or a change (`-2`, `+3`) in, then Enter. A click on a
pip fills up to it; on the last filled one, it takes it back. A change is saved at once, with an **Undo** notice for 10
seconds (several changes in a row share one, which goes back to where they began). The GM and the players who
control the PC change it, the GM's + also past the maximum (shown in the warning color, as when a formula's maximum
went down: what the character has stays as it was). The sheet designer places the section, or one resource on its
own, as **Rows**, **Bars** or **Compact**; a panel layout that places none still shows them below what it places, as
they are spent in play. **Edit sheet** has how much of each, and the maximum where it is each character's own. Sheet
files, creatures and campaign archives carry them (`resources: { Mana: 7, Spell slots: { max: 4, current: 2 } }`).

In the PC/NPC list, **Show a stat, skill or resource** shows a resource found as `3/5` with − and + in each row the
viewer may change. A resource **everyone sees** is under each PC's name for everybody, and in its card: its player and
the GM have − and +, the others see how much. A change to it goes in the Dice log for all to see
(_Vasana · Bennies 2 → 3_, by who made it; quick changes in a row join on one line), which its **Undo** strikes
through; a player is told in a notice when someone else changes their PC's.

**Rest** (GM, in the turn bar above the PC/NPC list, while no fight is going on) gives the PCs on the shown map a rest:
one rest is a button named as the campaign names it, more a menu that says whom it is for and what each brings back.
It fills (or empties) what comes back on it, the Dice log says so (_Long rest: Brom, Vasana_; on a map hidden from the
players, _Long rest: Alice's PC_), its players get a notice, and **Undo** takes it back for 30 minutes (until the server
restarts). The button shows only while a rest
brings something back, or moves the [in-game time](#in-game-time) on. The bundled Dungeons & Dragons 5E file has Inspiration, Hit Dice, death saves and spell slots
with a short and a long rest that heals; RuneQuest has magic points as many as POW.

### Table projects (GM)

**Table projects** on the Campaign page links random-table projects to the campaign, your own or public ones, up to
10: **Add table project**, choose one, drag the projects (or Alt+Up/Down on the handle) to order them, and **Save**.
Linking a project lets every GM of the campaign use it, whoever owns it and whether or not it is public:
[derived values](#derived-values-gm) roll its tables, and its NPC forms (forms whose first line is `type: NPC`) are
offered under [Campaign › Creatures](#campaign-creatures-gm) and in **+ NPC**, rolled anew for each NPC. When two projects
have a table of the same name that a derived value rolls, the section warns that only the one highest up is rolled.
Removing a project whose tables creatures roll warns too (`Orch and 2 other creatures roll tables of Drakar &
Demoner`), before **Save**. A linked project that its owner deletes stays in the list until it is removed, and its
forms are no longer offered. The
links go with neither the campaign settings file nor the campaign archive: link the projects again after importing one.

The projects' tables can be at most 20 MB together (forms do not count, and short rows count for more than their text,
usually up to four times, as they take more of the server's memory), unless the server's admins have set another
limit; a project that would take them past it is not linked. If linked projects grow past it later, they stay linked and
everything else can still be changed and saved, but their tables are not rolled on until you remove a project or its
tables shrink, and the section says so: the derived values that roll a table show `–`, damage that needs one of them is
refused, and neither creatures whose forms roll a table nor what a journey meets can be rolled. Tokens keep the weapons they show meanwhile. A sheet
that is open when the server's admins raise the limit may show `–` until it is opened again.

Text on a sheet can use a derived value with `{name}`: a weapon's damage, the name of a skill, weapon or piece of
gear, or the description. The sheet shows that character's value in its place, worked out each time it is shown, so
`damage: "1T8+2{skadebonus}"` shows as `1T8+2+T4` and follows changes to STY and STO. An empty value shows nothing.
The text itself keeps `{skadebonus}`: editing, downloading and matching a weapon to its skill use it as written. A
name that is not a derived value, or one that could not be worked out, shows as written. Tables and forms leave
`{name}` alone, so a table can give it to the sheets it makes, as the bundled melee and thrown weapons do. Put such a
value in double quotes when it is inside `{ … }` or starts with `{`, as YAML reads braces there itself. Tokens show
their weapons' damage with the values filled in; a token's description shows `{name}` as written.

### Initiative (GM)

A campaign can decide who acts when in a fight by initiative. On the **Campaign** page, open **Initiative** (it has
its own Save) and tick **Use initiative**; it is off until then, and maps go on counting plain turns. **Preset** fills
in every setting as a game has it: D&D 5e and 2024, Pathfinder 2e, Drakar och Demoner 1987–94, RuneQuest (strike
ranks), Call of Cthulhu / BRP, Mythras and WFRP 4e, and with cards Dragonbane (Drakar och Demoner 2023), the Year
Zero Engine and Savage Worlds; each setting can then be changed, and the preset shows **Custom** once one is. A note
under the preset says what it reads, such as DEX, or what to write for the game's abilities. The bundled systems'
settings files come with their game's initiative.

- **Values**: **Rolled by the formula**, **Typed** by the GM and the players, or **Drawn from a deck of cards**. The
  server draws the cards, so nobody picks their own, and each draw shows in the Dice log.
- **Deck** (cards): **1 to 10** (Dragonbane and the Year Zero Engine, lowest first), or **52 cards and two Jokers**
  (Savage Worlds, highest first): by rank, the ace highest, then by suit, spades, hearts, diamonds, clubs; a Joker
  beats them all. A deck deals each card once, so ten cards deal ten at most: group NPCs to share a card.
- **Shuffled** (cards): when the cards dealt go back into the deck: **Every round**, **After a round with a Joker**
  (Savage Worlds) or **Only when the deck runs out** (the Year Zero Engine, which deals once a fight). A deck that runs
  out takes back the cards no one holds.
- **Cards drawn** (cards): how many cards a PC/NPC draws, of which it keeps the best, as a formula reading its sheet:
  `1`, or for Dragonbane's Lightning Fast or Savage Worlds' Level Headed one reading what the sheets have, such as
  `$level_headed + 1`. At most 5.
- **Formula**: the value of a PC/NPC with a sheet. It is written as a derived value is, reading the stats by
  abbreviation (`$DEX`), the attributes by key and the derived values that are numbers by name (spaces written as
  `_`: `$Dex_mod`), and it may roll dice: `d20`, `1T10`, `2d6`, `d(20)`, `2d20kl1` or `ndl(1, 2, 20)` (the lowest
  of two d20, for disadvantage), and the other dice of [the Dice section](#rolling-dice), such as `d6!`. The Dice log
  shows each die, the dropped ones struck out. A value that is not whole is rounded down. For example `d20 + floor(($DEX - 10) / 2)` or
  `1T10 + $SMI`.
- **Without a sheet**: the value of a PC/NPC without a sheet, or whose sheet lacks what the formula reads (the GM is
  told why). It can read nothing of a sheet but with a fallback (`$DEX ?? 0`). Empty, such a value is typed.
- **Decided**: **Once per fight**, or **Every round** (Drakar och Demoner, RuneQuest).
- **Order**: **Highest first**, or **Lowest first** (strike ranks).
- **Ties**: up to three formulas worked out with the value, such as `$DEX`; between equal values the higher result
  goes first, also when the lowest value goes first. **Still tied** says who goes first after them: **As placed**
  (the GM drags them), **PCs first**, **NPCs first** or **Roll again**. A free entry, such as lair actions, loses a
  tie.
- **Alike NPCs**: **One per name** lets NPCs called the same but for their number (Orc 1 to Orc 5) start a fight
  sharing one value and their turn; **One each** gives every NPC its own.
- **Turns per round**: how many turns a PC/NPC has a round, as a formula reading its sheet, each turn with a value
  (or card) of its own: `1`, or for Dragonbane's Ferocity or the Year Zero Engine's Speed one such as `$ferocity`.
  At most 10.
- **Surprised**: **Nothing**, **No turn in the first round**, or **Another formula in the first round**, given
  under **When surprised** (D&D 2024: `ndl(1, 2, 20) + floor(($DEX - 10) / 2)`).
- **Players roll their own PCs** (with cards **Players draw for their own PCs**): each player rolls, or types what
  their own dice showed, for the PCs they control, or draws their cards; when not, the server rolls or deals every PC
  too. The server always rolls or deals the NPCs.
- **NPC values for the GM only**: the players see the NPCs' places in the order, not their values, and the NPCs'
  rolls are hidden in the Dice log.
- **The next round starts by itself**: after the last turn of a round; when not, the GM presses **New round**.
- **Wait**: on its turn a PC/NPC may swap its value (or card) with one still to act after it, which then has the
  turn (Dragonbane, the Year Zero Engine).
- **A PC/NPC may keep its card for the next round** (cards dealt every round): ticked during a round, it keeps its
  card rather than drawing a new one (Dragonbane's Veteran).

Saving checks the formulas against the campaign's stats, attributes and derived values, and says what is wrong
(`The formula: there is no stat, attribute or derived value DEX`). Initiative goes with the campaign settings file,
under `initiative:`, with each setting in words:

```yaml
initiative:
  formula: 1T10 + $SMI
  without sheet: 1T10
  when: every round
  order: highest first
  last tie: roll again
  npcs alike: one per name
```

What the file leaves out gets its default (`d20`, once per fight, highest first, as placed, one turn a round);
`initiative: true` is the defaults, and a file without `initiative` turns it off. Drawn values have `value: cards`,
`deck: 1-10` or `deck: 54 cards`, `shuffle: every round`, `after a joker` or `when out`, `cards drawn` and
`keep card: true`; `turns` and `swap: true` go with any values. The campaign archive keeps it too. Turning initiative off
leaves the fights under way to go on by the defaults.

### Fights

In a campaign that uses [initiative](#initiative-gm), the GM's PC/NPC panel has **Start fight** (in the turn bar,
or on its own while the map does not count turns). It lists every PC and NPC on the map: every PC ticked, and the
NPCs the players can see; hidden NPCs are listed unticked and can be ticked, and stay hidden from the players in the
fight too. With **One per name**, NPCs called the same but for their number share a value and a turn
(**Separate** gives each its own). When the rules give surprise an effect, each can be ticked **Surprised**.
**+ Free entry** adds a place of no PC/NPC, such as **Lair actions**, a trap or reinforcements, with a value (or
none, to type later) and, ticked **Hidden**, kept from the players. **Start fight** turns on the map's turns at
round 1 and clears who has acted.

The fight then heads the PC/NPC list in place of the turn bar:

- **Gathering the values.** The server rolls the NPCs at once, with their rolls in the Dice log (hidden when the
  NPCs' values are the GM's, and always for NPCs the players do not see), and the PCs whose players do not roll
  their own. A player rolls for their PC with the dice button on its row, or clicks its value and types what their
  own dice showed. The GM sees **Waiting for:** whom, and has **Roll the rest** and **Start round**, which starts
  before every value is in: those without one go last. A PC/NPC whose sheet the formula cannot be worked out for is
  rolled by the formula without a sheet, or waits for a typed value; a red **!** on its row tells the GM why. Once
  the last value is in, the round starts.
- ![A fight's turn order: a gold ring on the PC whose turn it is, on its row and on the board, and a fainter one on the next](help/turn-rings.jpg "small")
  ![A player's board on their PC's turn: Your turn at the top, with End turn](help/your-turn.jpg "small")
  **Whose turn it is** is ringed in gold, on its row and around its token on the board, for everybody; the next
  one's ring is fainter. A player is told **Your turn**, with **End turn**, at the top of the board (the browser
  tab's title says so too while another tab is shown), and **You're next** before that. **Next** (GM), **End turn**
  or the **N** key ends the turn: the PC/NPC is marked as having acted, and the turn passes to the next one still
  to act. Those whose PCs/NPCs are all in a state that keeps them from acting, or surprised in the first round when
  the rules skip their turn, are passed over, crossed out. A group's turn is one: its PCs/NPCs act in any order,
  ticked as they like. The player of its PCs rolls for all of the group and ends its turn, also when an NPC they do
  not see is in it; its value and place are those of the first of the group the players see. **Previous** (GM, or
  Shift+N) goes back one turn, also into the round before, and puts back what that turn changed: whose turn it was,
  the round, the states it counted down or ran out and the values dealt or rolled for a new round. A PC/NPC whose
  states or acted mark were changed since keeps them; when the fight itself was changed since (a row dragged, say),
  or the server has restarted, Previous only goes back within the round. It goes back fifty turns at most, fewer in a
  very large fight.
- **The end of a round.** After the last turn the round is over, and **New round** (GM; by itself when the rules
  say so) starts the next one: the round counts on, the states that last turns count down and nobody has acted.
  Values decided every round are gathered again; else the order is as it was.
- **Holding.** On its turn a PC/NPC can **Hold** (or the **H** key): it waits under the order, and its player (or
  the GM) has it act **Now**, interrupting the turn under way (which carries on after it), or **After this turn**.
  When the values are decided once per fight, it keeps that place in later rounds. A held turn not taken by the end
  of the round is gone.
- **The GM changes the order**: drag a row to another place, or use **Up** and **Down** in its menu (the arrow at
  the end of its row); its value stays, and so does whose turn it is. Click a value to type another; the row moves
  to its place (a value taken away sends it last). The menu also has **Act now**, for one that is not having its
  turn, **Group with next** (the PCs/NPCs of the row below join it, with its value, or the
  value of the one the players see when they do not see the first), **Split** for a group (its last
  PC/NPC gets a place of its own, with the same value) and **Take out**.
- **+ Add to fight** (GM) adds PCs/NPCs not in it yet, or free entries, as at the start. One whose place has passed
  this round acts from the next, or when the GM lets it act now.
- **Players** see the order of what they know: the PCs, the NPCs in their sight and the free entries that are not
  hidden (while another has its turn, the tracker says **The GM's turn**), and the NPCs' values only when the GM shows
  them (a **?** otherwise). An NPC takes its place in their order as it comes into sight.
- **Cards.** When the values are drawn from a deck, the server deals the NPCs' cards at once, and every card drawn
  is in the Dice log by its name (**7**, **K♠**, **Joker**). The players draw their own with the button on their
  PC's row when the rules say so; nobody types or picks their own. A card is worth its place in the order: of the ten
  cards its number, of the 54 its rank and then suit, a Joker above them all. The GM sees how many cards the deck has
  left, has **Deal the rest**, and chooses an entry's card with **Card…** in its menu (an ambusher's 1, say): who held
  that card gets the entry's in exchange. A deck that runs out takes back the cards dealt and put aside; when every
  card is held, the deal is refused, and NPCs must share cards in groups (a deck of ten deals ten). Typing a value
  over a card puts the card back in the deck.
- **Waiting.** When the rules let a PC/NPC wait, whose turn it is has **Wait**: it swaps its value, or card, with one
  still to act after it that has not waited this round (pick which), and that one has the turn at once. The other
  cannot refuse. A player waits only on their own turn; the GM on any.
- **Keeping a card.** When the rules let a PC/NPC keep its card and the cards are dealt every round, its player (or
  the GM) ticks **Keep** on its row during the round: at the next round it keeps that card rather than drawing. The
  tick is for one round.
- **States in a fight.** A state set for a number of turns counts down once a round: one that counts at each new
  round does so at New round, and one that counts at the start or the end of its PC/NPC's turn does so as that turn
  starts or ends (see the states on the Campaign page). So "stunned until the start of its next turn" ends as that
  turn starts and lets it act, and "until the end of its next turn" passes it over first. A turn that never came, or
  never ended (held to the end of the round, or never reached), counts at New round; so do the states of PCs/NPCs not
  in the fight. One set to count on another's turns does so at theirs. When states run out, a notice says so, one
  per state (**Stunned is over: Orc 2, Orc 3**), to the players too when they see the PC/NPC and the
  turns left are not the GM's.
- **The log.** **Log** at the foot of the fight shows what happened in it: rounds, whose turn it was, who held,
  waited, joined or left, and the states that ran out, each with its round. Players get what they may know of: of
  what happens while the map is hidden from them, nothing, nor its initiative rolls. It starts with each fight and is
  kept: once the fight is over, it is in [Past sessions](#past-sessions) with the rolls made in it, for a year.
  A campaign keeps up to 10,000 lines at once, and 2,000 more for each day that passes, at most half of them of what
  the players do; what comes on top of that is shown on the board but not kept.
- **More than one turn a round.** A PC/NPC whose sheet gives it more turns a round has a row for each, numbered
  (**Troll (turn 1)**, **Troll (turn 2)**), with a value or card of its own; it is marked as having acted once all
  of them are done. The turns are counted again whenever its values are gathered. Taking out its first row takes
  out all of them, a lone extra row goes alone, and only its first row is grouped or split.
- A PC/NPC deleted leaves the fight, and when it was its turn the turn passes on; it does not come back with Undo.
- The ✕ at the top ends the fight (it asks first). The map keeps its turns, and New turn counts them again.

While a fight is going on, the map's New turn and turning its turns off wait until it is ended. Ctrl+Z does not undo
what is done in a fight; drag a row back, or press Previous. A running fight is kept in the campaign archive, but not
in map files.

### Tests (GM)

How a click on a sheet's skill or stat is rolled and judged (see [Rolling from a sheet](#rolling-from-a-sheet)) is the
campaign's, set on the **Campaign** page under **Tests** (it has its own Save). **Preset** fills in every setting as a
game has it: d100 under the value (the defaults), RuneQuest / BRP, Call of Cthulhu 7e, Drakar och Demoner Expert
1985, Drakar och Demoner 1987–94, Dragonbane and D&D 5e; each setting can then be changed, and the preset shows **Custom** once one is. A note under the
preset says what the game leaves to be rolled by hand, such as advantage. The bundled systems' settings files come
with their game's tests.

- **Skill roll** and **Stat roll**: what is rolled, written as an [initiative formula](#initiative-gm) is: it may roll
  dice and read the sheet, and reads the value of the skill or stat rolled as `$value`. For example `d100`, `1T20`
  or, for D&D, `d20 + $value` (a skill typed as its whole bonus) and `d20 + floor(($value - 10) / 2)` (an ability's
  modifier). Every formula may also read `$mod`, the modifier chosen for the roll (0 unless one is; see
  [Rolling from a sheet](#rolling-from-a-sheet)): put it where the game adds it, such as `d20 + $value + $mod` or
  `$value + $mod`. Without `$mod` in any formula, no modifier is offered.
- **against**: what the roll is compared with, such as `$value` or `$value * 5`, or RuneQuest's
  `clamp($value + $mod, 5, 95)`, for which 01–05 always succeeds and 96–00 always fails. Empty, there is nothing to succeed
  at: the roll says its total, and only the levels judge it (D&D, where the GM knows the DC).
- **Succeeds**: **At most the target** (roll under) or **At least the target** (meet or beat).
- **Levels**: up to 10 results beyond success and failure, such as RuneQuest's Critical, Special and Fumble. Each has
  a name, a condition and what it does to the roll: **Succeeds**, **Fails**, or **Only marks it** (D&D's Natural 20,
  which says nothing of the DC). The first level whose condition holds is the result. A condition reads what the
  formulas read and also `$roll` (what the roll came to), `$dice` (its dice alone, without what the formula added)
  and `$target`: `$roll <= max(1, round($target / 20))` or `$dice == 20`. Several levels may have the same name
  (Drakar och Demoner's Perfekt in each band of skill), and a level that succeeds or fails needs no name: it decides
  the roll without naming it (a 1 always succeeds).
  - **Confirm** gives a level a second roll: the level's **roll** and **target** (which also read `$roll`, `$dice` and
    `$target`), judged as the test is, and whether the level holds **when it succeeds** (a critical confirmed) or
    **when it fails** (a fumble confirmed). Unconfirmed, the next levels are tried. The log shows the confirmation
    roll after the test's.
- **Difficulties**: up to 10 ways to roll a test harder or easier, offered by the ring a right-click opens (see
  [Rolling from a sheet](#rolling-from-a-sheet)); the first is the default, used by a plain click. Each has a name
  and a **target** that replaces the test's (`$value * 2 + $mod`, or `$target` for the usual one: RuneQuest's Hard is
  `clamp(ceil($target / 2), 5, 95)`; D&D's DC 15 is `15`); empty, the target stays. **Roll first** gives it a roll
  that must succeed before the test is rolled at all, as Drakar och Demoner's Kritisk asks for a 1 first: failed, so
  is the test.

The server checks the formulas against the campaign's stats, attributes and derived values when they are saved, and
says what it cannot read. The campaign's settings file (see [Campaign settings](#campaign-settings-gm)) has the tests
under `tests:`, left out while they are the defaults:

```yaml
tests:
  skill roll: 1T20
  skill target: $value + $mod
  stat roll: 1T20
  stat target: $value + $mod
  compare: at most
  difficulties:
    - { name: Normal }
    - { name: Svår, target: floor($value / 2) + $mod }
    - { name: Kritisk, first: { roll: 1T20, target: "1" } }
  levels:
    - {
        name: Perfekt,
        when: $roll == 1,
        success: true,
        confirm: { roll: 1T20, target: $value },
      }
    - {
        name: Fummel,
        when: $roll == 20,
        success: false,
        confirm: { roll: 1T20, target: $value, confirmed by: failure },
      }
    - { when: $roll == 1, success: true }
```

A condition with a comma, such as one with `max(1, ...)`, goes in quotes on such a line. Files from before the levels
were a list name them as keys (`Perfekt: { when: $roll == 1 }`), which still reads.

### Gear and weapons (GM)

The **Campaign** page keeps a library of gear (armor, items, effects) and weapons to put on sheets. Besides **Add gear**
and **Add weapon**, **Upload gear** and **Upload weapons** read files: YAML files listing pieces by name (as
`systems/Drakar & Demoner/gear/närstridsvapen.yaml`), sheet or campaign settings files, and ZIP archives of them, several
at once. A piece with a name the library already has replaces it, so uploading an edited file again updates the library;
the rest are added. Stats and hit locations the campaign does not have are left out, and the notice says what was. A
file may be 250,000 characters long, a ZIP archive may hold 2000 YAML files, and all archives together 20 MB of YAML
once unpacked; one that holds more is not read. At most 2000 pieces are read at a time. A name in a
file has at most 100 characters; what has a longer one is left out.
Nothing is kept until **Save**. The search box above the lists shows only the pieces whose name, damage or skill has
the text in it.

The lists are sorted by name and show a line per piece: its name and what it does (a weapon's damage, durability,
skill and type). Click a line to open the piece and edit it; one is open at a time, and a list longer than half the screen
scrolls. Tick the boxes of the pieces to delete several at once with **Delete**; **Select all** ticks all those the
search shows. **Download library** saves the gear and weapons as one file (as `gear:` and `weapons:`, a line
per piece) to edit in a text editor; uploading it again with **Upload gear** updates the pieces by name. An open
piece's first line is its name, with a button to download just that piece as a file (named after it) to upload to
another library or sheet. **Add stat modifier** and **Add skill modifier** make it raise (`+5`) or lower (`-5`) a stat
or skill while it is on.

A weapon has a **Type**: melee, thrown or ranged (or none). In a file it is `type`, e.g.
`Kastspjut: { damage: "1T6+1{skadebonus}", skill: Kastspjut, type: thrown }`; the bundled Drakar & Demoner weapons
have theirs (närstridsvapen melee, kastvapen thrown, avståndsvapen ranged), in the gear files and in the weapon tables'
`gear` both. Weapons uploaded before weapons had types have none: upload the files again to give them theirs (copies
already on sheets keep none until their type is set in **Edit sheet**). On a sheet, and in the popup of a PC's or NPC's
token, each weapon's type shows as an icon before its name: a sword for melee, a spear for thrown, a bow for ranged (the
popup shows a weapon without a type with the sword).

On a sheet, **Edit sheet** (the pencil on the sheet) has a search box under Gear/Effects and Weapons to add a copy from the library: type part of
a name, damage or skill and click a match, or pick it with the arrow keys and Enter. **Upload gear** and **Upload
weapons** there take YAML files and ZIP archives too; a name the sheet already has gets a number. The sheet's gear and
weapons are listed the same way as the library's: a line each (with a weapon's durability left, e.g. `3/12`, and "off"
for a piece that is off) that opens when clicked, and boxes to remove several at once. A piece downloaded from a sheet
is written as in the library, without whether it is on or how much durability is left.

### Campaign creatures (GM)

A campaign keeps the NPCs it adds again and again as its creatures: the orcs are written once. Each creature is a
name, a look (size, color, picture), a description and a form: the NPC's sheet as text, in the same form syntax as
the [table projects](#table-projects-gm) use. A number in a form is the same for every NPC, `${3T6}` rolls dice for
each one, `${fys=3T6}` also keeps the roll as `$fys` for the lines below it (`total: ${ceil(($fys+$sto)/2)}`), and
`$[table]` rolls one of the tables of the campaign's table projects. So a form without dice adds the same NPC each
time, and one with dice adds NPCs that differ. Only the GM sees the creatures; they go with the campaign file, not
with the Game System file. A campaign keeps up to 200 creatures, each form up to 20,000 characters.

**Saving one:** right-click an NPC on the map and choose **Save to campaign**, or press **Save to campaign** beside
**Download** on its sheet (the form's values when **Edit sheet** is open). It is saved under its name without its
number (Orc 3 is saved as Orc), as a form without dice, at full health: max HP, weapons at full durability, gear on or
off as it was; states, wounds and skill experience stay with the token (the NPCs added from it start without any).
When the campaign has a creature of that name, a dialog asks whether to **Replace** it, **Save as…** another name, or
**Cancel**; when that creature rolls its values, the dialog warns that replacing it makes every later one the same,
and **Save as…** is the default. A creature's name can't end in a number, as the NPCs made from it are numbered after
it, and two creatures can't have the same name in any case. A notice says where it went.

**Adding one:** in the **+ NPC** form, typing in **Name** lists what holds the text, found as on the Tables page (by
name or a label of its form first, then by the form's text, with the line found instead of the creature's line, such
as `Label: Svartfolk`; `label:` is no search here, as Name is the tokens' name too), and the book at the end of
the field lists it all: **This campaign**, the campaign's creatures (those used lately first), then **Table
projects**, the NPC forms of the campaign's table projects. A creature shows its picture, a die when it rolls its
values, and a line such as `2×2 · HP 9–14 · 1–2 weapons`, the ranges of 20 sample rolls. Pick one with a click, or with
the arrow keys and Enter; Enter with none marked adds the name as typed. Typing a creature's whole name picks it too,
also with a range (`Orc [2-5]`). A picked creature fills in the size, color, picture and description and shows as a
chip under the name (its picture, its name and ×). Its name fills **Name**, unless its form rolls the name: then
**Name** stays empty, showing a rolled name, and each NPC gets the one it rolls. Typing a name after picking names the
NPCs and keeps the creature; typing another creature's whole name picks that one instead; × goes back to plain NPCs
(the look stays to change or keep). **Add to board** rolls the creature once for every NPC (**Count**, or the range in
the name) and adds them, each with its own sheet; the creature stays picked, so pressing it again adds more, numbered
on, and a line under the button says what was added (`Added Orch 4–6 · HP 9–14`). What a form has that the campaign
doesn't (a stat, a hit location, an attribute) is named under **Left out** and not added. A creature whose form can't
be rolled is dimmed and marked **Problem**; picking it says why, with **Edit on Campaign page**, and adds nothing until
it is fixed.

A table project's form shows the name it gives its NPCs; after it, the form's name only when another form gives the
same name (`orch`), the project only when the campaign links more than one, and `in campaign as Orch` when a
creature was copied from it. Hovering it shows the form's name and project. Picking one empties **Name**: left empty,
each NPC is named as the form names it, or type a name for them all. Picking it also rolls a sample, which shows what
is wrong with the form, if anything (with **Edit in Tables**, which opens the form on the Tables page, to fix it), and
takes the size and color the form gives.
Only the list picks a form, never typing its name. The bundled Drakar & Demoner forms roll the creatures of
Monsterbok II and the animals of Monster bok I (**orch** rolls an Orch, **varg** a Varg).

**Campaign › Creatures** has two lists, and one search box for both, which finds as + NPC does (a creature found by
its form shows the line found after its name), and with `label:` as on the Tables page, completed the same way. A
creature added from a table project's form, copied or rolled, keeps the form's labels in its form's text. **Campaign
creatures** lists the campaign's
creatures by name, each with its picture, its die when it rolls, its line, and **Doesn't fit** when its form has something the
campaign doesn't (or **Problem** when it can't be rolled; the reason shows on hover). Click a creature (the arrow
before it points down while it is open) to open it, and again to close it:
change its name, size, picture, color and description (left empty, each NPC has the description its form rolls), and
its form, as text with numbered lines beside a sample of what it makes. **Roll a sample**, then **Roll again**, or
Ctrl+Enter (Cmd+Enter on a Mac) in the text, rolls it once on the campaign's table projects; a problem names its line
(`Line 4: No table namn in the campaign's table projects`). Tabs pasted into the text become spaces, as forms indent
with spaces. **Edit sheet** shows the form on the campaign's full sheet instead: each cell takes a number, the same
for every NPC, or dice such as `3T6` or `2T6+3`, rolled for each; cells whose value is a formula or comes from a table
are grayed (change those in the text), what the form rolls into the gear is listed under it, and **Done** writes the
changes into the text, keeping its comments and order. **Download creature** saves it as a sheet file with its look,
or with its picture as a ZIP archive of both. A creature copied from a table project says so (`Copied from orch
· Drakar & Demoner`). **New creature** opens **Edit sheet** at once, with the campaign's stats and hit points to fill
in. Tick creatures to **Delete** several; **Select all** ticks all those the search shows. **Upload creatures** reads
sheet files (a PC's file makes a creature too) and ZIP archives of them with their pictures beside them; a creature
with a name the campaign has gets the file's form and look (a file without a size makes it 1 square, one without a
color or picture keeps the creature's). A file of before that names a table project's form (`form: "orch
normal.yaml"`) gets a copy of that form, found by name in the campaign's table projects. **Download creatures** saves
every creature as such a ZIP archive, to upload again here or in another campaign. In a Drakar & Demoner campaign
**Add Drakar & Demoner creatures** adds the monsters that come with RemoteRPG (those the campaign does not have yet).
A sheet file may be 250,000 characters long, a ZIP archive may hold 2000 sheet files and pictures, and all archives
together 20 MB of YAML and 510 MB of pictures once unpacked; one that holds more is not read. A name in a file has at
most 100 characters; what has a longer one is left out.
Nothing is kept until **Save**; Save sends only what changed, so a creature saved from the board meanwhile stays.

**From table projects** lists the NPC forms of the campaign's table projects (or says how to get some). **Copy to
campaign**, on each form's row, makes a creature of it without opening the form: a copy of its text, its name and look
taken out into the creature's own fields, which changes to the project later leave as it is. The copy opens under
**Campaign creatures**, with the cursor in its name, to change it there. A form that names a hit location table the
campaign lacks (`table: Kentaurer` under `hp:`) brings it along from the first table project that has one of that name:
the notice says so (_Save keeps it, with the hit location table Kentaurer (from Drakar & Demoner)_), and Save adds the
table with the creature. A table the campaign has already is used as it is, whatever it holds; at 12 tables the
creature uses the first table, and the notice says why. When the campaign has a creature of that
name, a dialog offers to **Replace** that creature's form (keeping its name and picture), **Copy as…** another name, or
**Cancel**. Open a form to see a sample of it on the campaign's sheet, and **Roll again**; **Add this one to
campaign** keeps the sample, as a creature with its values, the same each time. **Edit in Tables** opens the form
itself on the Tables page, where a change reaches every campaign that links the project. A creature that should
always be the same is a form without dice: write it under **Campaign creatures**.

A sheet file gives the look of new tokens and creatures made from it after its name, all optional:

```yaml
type: NPC
name: Orc
size: 2 # squares across: 0.5, 1 (when left out), 2, 3 or 4
color: "#556b2f" # #rrggbb or #rrggbbaa
picture: Orc.png # a picture beside the file in a ZIP archive
```

### The Objects panel

The right-hand **Objects** panel lists the objects on the shown map, the one drawn on top first. The GM sees all of
them, dimmed when hidden from the players; players see the objects revealed to them (with fog of war on, only those
in view). Resting the pointer on a row pops up the object's formatted description. Click a row to select the object
and see its name and formatted description below the list; double-click it, or press **C** once it is selected, to also
center the map on it. With more
than ten objects, a **Filter objects** field above the list shows only those whose name contains what you type.
Selecting an object on the map scrolls the list to show its row (of several selected, the one picked last), unless
the filter hides it.

![Two objects selected, outlined on the map](help/selected-outline.jpg "mock small")
The GM can select several objects, in the list or on the map; both show the same selection, outlined on the map.
In the list, Ctrl+click (Cmd+click on a Mac) adds or takes away one, and Shift+click selects the range from the last
one clicked (among the rows shown). On the map, with the Move tool, Ctrl/Cmd+click on an object adds or takes away one
(a locked one too), **Shift+drag** from the empty map draws a box that selects the objects it touches, and
**Ctrl/Cmd+drag** draws one that adds them to those already selected (Shift held still, without dragging, still pings
and pulls). A click on one object selects just it; a click on the empty map, or Escape, lets go of them all, while a
Ctrl/Cmd+click there keeps them.

With several selected:

- Dragging one of them on the map moves them all, each keeping its place around it; locked ones stay where they are.
  One Ctrl+Z puts them all back.
- The eye, padlock and trash buttons of a selected row reveal, hide, lock or delete all of them, as does the **L** key
  for locking, and **Ctrl+Delete** (Cmd+Delete on a Mac) for deleting.
- Right-clicking one of them, in the list or on the map, opens the menu for all of them: **Bring 3 to front** and
  **Send 3 to back** move them together, keeping their own order; **Duplicate 3** copies each one and selects the
  copies, ready to be dragged away together; **Show 3 to players** or **Hide 3 from players**, and **Lock 3 in place** or
  **Unlock 3**, go by the one right-clicked.
  Right-clicking an object outside the selection selects just it first.
- **Ctrl+C** (Cmd+C on a Mac), with the move tool in hand, copies the selected objects, and **Ctrl+V** pastes copies of
  them with their middle at the pointer (in the middle of the view when the pointer is off the board), arranged as the
  originals and moved by whole squares, on this map or another of the campaign. The copies are made as **Duplicate**
  makes them (hidden from the players, unlocked, on top, with walls of their own), are then the objects selected, and
  Ctrl+Z takes them all away again.

The buttons on a row, the pencil and the trash can only while you point at it (or reach it with Tab; on a touch
screen, while it is selected):

- **Grip (GM):** drag a row by its grip up or down (or focus the grip and press Alt+Up/Down) to draw the object above
  or below others. The GM can also right-click a row, or the object on the map (without dragging, which pans), for
  **Bring to front** and **Send to back**, which move its row to the top or the bottom of the list, **Duplicate**,
  which puts a copy of it (everything but its place: one square right of and below it, on top) on the map, hidden from
  the players and unlocked like any new object, **Show to players** or **Hide from players** (see the eye below), and
  **Lock in place** or **Unlock** (see the padlock below). The copy shows the same picture; nothing is uploaded again.
- **Eye (GM):** reveal the object to the players, or hide it again (with several selected: all of them, as the one
  clicked). New objects start hidden.
- **Padlock (GM):** lock the object in place, or unlock it (with several selected: all of them, as the one clicked),
  so that nobody, the GM included, moves or turns it on the map by accident: for walls of a house, a floor, heavy
  furniture. A closed, bright padlock is locked; a gray one with its shackle swung open is not. The L key does the same for the selected object, and so does its right-click menu. Dragging a locked
  object pans the map instead, a click still selects it, and the GM sees a small padlock on its corner while it is
  hovered or selected. Its editor still changes everything, size and rotation too. Unlocked, it can be moved again by
  whoever could before: the GM, and the players if **Players can move and turn it** is on. Ctrl+Z does not move back
  an object locked since it was moved.
- **Pencil (GM):** open the object's editor below the list: **Name**, **Description** (Markdown, shown to the players
  once the object is revealed), image or color, a picture **Over the tokens** (see below), shape and size, rotation,
  **Opacity** (10 to 100%, how see-through
  it is drawn, image included, for things like smoke, water or glass), and whether players can move it, whether it is
  **Locked in place**, whether players see it, and whether it blocks the field of vision or is **Darkness**. The pencil on the selected object's card, or a double-click
  on its name, opens it too. Changes are saved as you make them; press **Done** on the top of the card, Escape, the
  pencil again or select something else to close it. A number outside what a field allows becomes the nearest one it does (5% opacity becomes 10%), and a
  cleared field keeps its value; this goes for the vision fields of tokens and maps too.
- **Trash (GM):** delete the object (or all those selected) at once, as **Ctrl+Delete** (Cmd+Delete on a Mac) deletes all those selected; the **Undo** notice, or Ctrl+Z, brings them back.

Below the list the GM also finds:

- **+ Object:** clears the selection and opens the add form (a name, a picture or a color, the shape, the size and a
  description). The button stays pressed while its form is open; press
  it again to close the form. Selecting an object also closes it.
  New objects go side by side in the map's **Objects** placement area, not on top of the objects there.
- **Add several Objects at once:** put a range like `[1-12]` in an object name, for example `Chair [2-5]`, to add
  one object per number: Chair 2, Chair 3, Chair 4 and Chair 5. Ascending ranges up to 50 wide only; anything else is
  treated as a plain name. To exclude the numbers from the name add a `!` before the range, for example `Chair[!1-3]`,
  to add all the objects with just the name `Chair`.
- **Import objects (zip):** puts the objects of a zip from the [object generator](#object-generator) on the shown
  map, laid out in rows from the top left corner of the **Objects** placement area, hidden from the players like any
  new object. Their pictures
  go into the campaign's image library, under **Objects/** and the zip's name (`Forest.objects.zip` →
  `Objects/Forest`), to reuse for other objects. **Make objects** opens the object generator, whose **Add to Map** puts a set on the map
  without the zip; its **Board** button returns to the board.

![A house's roof fading over the PC inside it](help/roof-fade.jpg "small")
**Over the tokens:** an object can have a second picture drawn over the tokens, such as a tree's crown or a house's
roof. It turns see-through (to 35% of its opacity) while the center of a token is under it, so the token shows, and
covers the object again when the token leaves; it follows the token as it is dragged. For each viewer it fades over
the tokens they see: a player's roof fades over their own PC and over the NPCs they can see, the GM's also over the
NPCs inside that the players cannot see. With fog of war it is darkened like the ground around it. It only draws:
clicks go through to the tokens beneath it, or to the object itself where there are none. An object can have both
pictures (the inside of a house beneath the tokens, its roof over them; a tree's trunk beneath them, its crown over
them), or only the one over the tokens (a bush).
The picture over the tokens does not block vision; the walls of a house do.

**Walls of an object:** a house from the [object generator](#object-generator), seen from inside, brings its walls,
door and windows as map walls, which belong to it: moving, turning or resizing the house moves them along (once it is
dropped), duplicating it gives the copy walls of its own, and deleting it deletes them (Undo puts them back with it).
They are ordinary walls otherwise: the GM opens and closes the door and windows, and can erase any of them; what is
left of a wall erased in part still belongs to the house. Hiding the house does not hide its walls.

![A darkness object: the floor darkened where the PCs look into it](help/darkness-object.jpg "mock small")
**Darkness** (with fog of war) turns an object into an area the PCs can barely see in, such as a darkness spell. A
line of sight reaches only **Vision inside** squares (0 to 30) into it, whether the PC stands inside it or looks in
from outside. At 0 a PC outside sees nothing in it and a PC inside sees nothing at all. A PC near the edge of the
darkness still sees out on that side, and a PC can see through a strip of darkness narrower than the limit. Unlike a
blocking object, seeing its edge does not reveal what is inside. Players see the darkness itself, once revealed, as
soon as they have looked at its edge. Darkness starts at 60% opacity (unless the object was already faded), so the
players see the floor darkened where their PCs see into it; the fog covers the rest. The GM sees it at most 40% opaque
and can move, turn and resize it like any other object; with automatic recalculation the fog follows right after.

**Gives light** makes an object shine on a [dark map](#light-and-darkness): how far it **reaches** in squares, its
**brightness** and **color**, whether it is **stopped by walls**, and whether it is **lit**. The light is in the middle of the
object and follows it when it is moved, by a player too. A hidden object shines all the same (its place is
[not told](#light-and-darkness) until the players know the ground there). The light bulb on its row
in the list lights it or puts it out. An object without a picture whose color is wholly see-through (the opacity in the
color picker at 0) shows nothing but its light; the GM sees a small lamp in the light's color, pale when it is out.

### Stairs

Stairs take a PC or NPC from one place on a map to another, such as between the floors of a tower drawn side by side
on one map. Two objects on the map with the same **tag** (up to four characters, `A` or `a` alike) lead to each other.

**Taking them:** drag your PC onto the stairs and let go, or click it where it stands on them. **Go up** or **Go down**
shows beside it, both on a middle floor; press it, and the PC arrives on the other stairs, or on the nearest free spot
beside them, with your view centered there. Nobody takes stairs by just walking over them, and the buttons go away as
soon as you do something else on the board. They are also on the PC's card in **PCs/NPCs**. **Undo** (or Ctrl+Z) takes
it back, unless the PC has moved since or the GM has closed the stairs. While you drag your PC, the stairs you know of
that lead somewhere light up, with an arrow up or down; with the Move tool, resting the pointer on them says which way
they go. With fog of war the PC sees what is around it where it arrives, and nothing of the way between. The GM takes
any PC or NPC up and down the same way, and a player whose PC the GM takes gets their view centered on it.

**Making them (GM):** press **+ Stairs** in the **Objects** section, click the foot of the stairs, then the top. The two
get the next free letter as their tag (type another in **Tag** first if you like), up from the foot and down from the
top. A click on an object makes that object the stairs; a click on the bare map, for stairs drawn in the map's picture,
puts a see-through object there that only you see a mark for. That one starts hidden, and players cannot use hidden
stairs: **Show both** in the notice reveals them. The tool stays in hand for the next stairs, all tags showing on the
map meanwhile, amber where one has no match; Escape lets go of the foot you clicked, then of the tool.

An object's editor has its **Up tag** and **Down tag** under **Stairs**, with where each leads and **Show** to go there.
Give a middle floor's stairs both: up to the next floor with one tag, down with another. Only two stairs on a map can
share a tag. Stairs from the [object generator](#object-generator) with a tag written on them have it already. A copy
made on the same map comes without its tags; stairs pasted or added to another map keep them, unless two there have the
tag already, which a notice tells you.

Where walls stop the players' tokens, stairs count as being where they are walked: on the flight of an L-turn, or of
stairs with walls of their own, when they got their tag in the object generator, else at their middle. So give an L-turn
with walls its tag in the generator rather than on the map (a copy of it loses the tag, and that spot with it). A wall
of the room, a window or a closed door over that spot shuts the stairs, and so does a secret door the players have not
found: none of the players' tokens gets to them or arrives there until you open it. Its line has to go through the very
spot; one drawn a little beside it does not shut them. The stairs' own walls do not.

Players never move stairs, whatever else you let them do with the object, and where walls stop their tokens they cannot
take stairs from the other side of a wall, nor go back by them past one put up since. They are never told the tags,
where stairs lead, or that a match is missing (a tag the generator wrote on the stairs is part of the picture and the
name, though): that you see alone, as a grayed button beside your PC or NPC. When a player takes the stairs you get a
notice, with **Show** to look there, **Update FoW** where the fog waits for you, or **Show them** when the stairs back
are hidden.

### Floors (GM)

A floor is a closed shape filled with a texture: the planks of a room, a patch of grass, a lake. It lies on the map's
picture, under the grid and everything else, and never blocks the view. Open **Floors** in the left menu (or shortcut `O`; either takes up
the floor tool you used last, also after a reload),
pick a texture and a tool:

- **Rectangular floor:** click one corner, then the opposite one (Escape cancels after the first).
- **Floor:** click its corners. It closes by itself as soon as its outline meets itself, at a corner or anywhere along a
  line; lines drawn before that point go. A double-click, Enter or the end-line key (Space by default) closes it back to
  where it began, Backspace takes back a corner, and Escape drops it.
- **Fill a room:** click in a room closed by walls, doors and windows (open or not), and the floor takes its shape. Small gaps,
  up to a tenth of a square, do not matter. Walls that end in the room and pillars that stand free in it are passed over: the
  floor runs under them. Where the walls alone close no room, as on some imported maps, objects that block the view count too.
- **Edit floors:** click a floor, then drag its corners, the middle of a side for a new corner, or inside it to move the whole
  floor. Delete takes away the corner pressed last. The sides of a floor may not cross.

Corners snap to half squares as walls do: hold Alt to place freely, Alt and Shift for free lines at 45°, Ctrl (Cmd on a Mac) to
snap to the end of a wall or a corner of another floor.

The **textures** that come with the app are those of generated backgrounds. **Upload** takes a picture of your own, best one
that repeats without a seam, and **Library** one from the image library. To delete one of those you added, hold the
erase key (Space by default, the same as for your own dice buttons) and click it; one that a floor on any map still has
is kept, and the panel says how many floors to change or delete first. Floors you deleted with that texture can then
no longer be put back with Ctrl+Z (the rest of what you deleted with them still can). A texture repeats at its own size, whatever the
shape; below the textures are the settings of the next floor, or of the one selected: how many squares the texture covers before it
**repeats**, how far it is **turned** and **shifted**, a **soft edge** (how many squares in from its edge the floor fades, for a
lawn or a shore) and its **opacity**. Floors beside each other with the same texture and settings continue each other.

Last comes the list of the map's floors, the top one first: click one to edit it, double-click it (or press F2) to rename it, drag
its grip (or Alt+Up/Down) to move it up or down, and the trashcan, or **Ctrl+Delete** (**Cmd+Delete** on a Mac) while it is
selected, deletes it. **Undo** takes back laying, changing and deleting floors. A floor can be clicked on the board only with Edit
floors in hand, so floors are never in the way of what stands on them. A map has at most 500 floors, of at most 200 corners each.

With fog of war on, players get a floor once their PCs have explored some of it, and then all of its shape (the fog covers what they
have not seen).

### Controls:

![Tokens close together: names in full, a faded one behind them, and larger names when zoomed out](help/token-names.jpg "mock small")

| Action                                  | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move a token                            | Drag it (Move tool). Players can drag the tokens they control. A token follows the pointer while dragged and lands where it is let go. **Token placement** in the **Grid** group under **Map** sets where everybody's tokens land on that map, each map its own: **Free** (anywhere, the default), **Half** (half grid: the middle, a corner or an edge of a square) or **Grid** (the middle of a square). A map that had none of its own before each map had one keeps the campaign's. While tokens snap (Half or Grid), the one dragging sees a ring where the token will land, and it lands on the ring when let go (the others see it move, then land); everybody sees a grid after the Move icon in the top bar while Move is in hand. In Free, hold Alt while dragging (before or after you press) to land a token on half squares, like walls and grid lines, the ring showing where; while tokens snap, Alt changes nothing for them. With Alt, objects snap as they are dragged, with their edges on grid lines or halfway between them (when turned by whole quarter turns; a round object snaps its center to half squares, like a token), and turn in whole 15° steps. The turn keys (Q and E by default) also turn to the next whole 15°, so 12° becomes 15°, then 30°. A short Alt+click without moving pings. Escape while dragging puts the token back where it started. |
| Walls stop players' tokens              | On a map with **Walls stop players' tokens** (in **Grid** under **Map**; new maps have it), a player's token dragged across a wall, closed door, secret door or window stops before it: it stays on the last spot before the wall while a dashed line follows the pointer, a red cross marks the wall and "Stops here" says where it lands. Walls the player has not found stop it too, and the notice "Stopped at a wall on the way." says so; open doors let it through, and the GM's own drags pass unless they take Move, walls stop (below). It covers drags only: where the GM lets players add tokens, a token a player adds lands where it is put, past walls too. A token standing in an open doorway (with **Half** placement) when the GM closes the door may step back out the way it came, never through the door. |
| Going round walls                       | Where walls stop players' tokens and **Players' tokens go round walls** is on (under it in **Grid**; on by default), a token dragged past a wall goes round it by the shortest way through the walls the player knows of, counted as the campaign counts diagonals: the line bends round the wall, and the token lands where you let go. Drag at a closed door and it stops there instead, so you can open it. When no way round is known it goes as near as it can get, with "Stops here". A wall the player has not found on the way still stops the token, with the notice. Space makes the way so far a waypoint, bends and all, and Backspace takes it back whole; the bends have no dot or length of their own. |
| Move, walls stop (GM)                   | On a map with walls you have two Moves in **Play**, alike but for walls. **Move**, the arrow, drags PCs and NPCs through walls. **Move, walls stop**, the arrow with a wall, has walls stop them, whatever the map says for the players: they go round walls, and stop at closed doors, with "Stops here". The one you press is for you alone and remembered in your browser, and Move's key takes the one used last. Hold **Shift** while dragging for the other one. A PC you drag moves as its player's drag would: round the walls the players have seen, and stopped by any they have not, such as a hidden secret door. An NPC goes round all of them. Undo and redo always pass. |
| Waypoints while dragging a token        | While dragging, the end-line key (Space by default) sets a **waypoint** where the token would land: the drag goes on from there as a new leg, each waypoint gets a dot with its leg's length, and the plate above the token gives the whole way with the leg under way under it (alternate diagonals go on counting from one leg to the next). Backspace takes the last waypoint back, Escape cancels the drag waypoints and all, and the token goes straight to where you let go. Where walls stop players' tokens, each leg stops at walls as a straight drag does, so waypoints take a token round the end of a wall. Others see a player's way while they drag; the GM's stays the GM's own. |
| Go up or down stairs                    | Let go of a PC or NPC on them (or click it there), then press **Go up** or **Go down** beside it. See [Stairs](#stairs).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Measure a distance                      | Take the **Ruler** (shortcut `T`) and drag; or hold `T` and drag with any tool. See [Measuring distances](#measuring-distances).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Show the area of a spell                | Take **Circle**, **Cone**, **Square** or **Line area** under the tools in the Play section and drag. See [Area templates](#area-templates).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Undo                                    | **Ctrl+Z** (**Cmd+Z** on a Mac) undoes what you did last on the shown map, then what you did before that (up to 30 steps): a move or turn of a token or object goes back, a PC or NPC raised or lowered is as high as it was, a drawing, wall or floor you made is erased, a floor you changed is as it was, PCs, NPCs, objects and notes you added are taken away (a notice says so and offers **Redo**, then **Undo** again; one in a fight, or moved by someone else since, stays, and you are told why), and what you deleted (a PC or NPC with its sheet, objects, a floor, a note, a sweep of the eraser over drawings, parts of them or walls, cleared drawings) comes back as it was. After deleting something, a notice offers **Undo** for ten seconds (the newest deletion only); once it is undone, by the notice or Ctrl+Z, the notice says so ("Undone: Goblin deleted") and offers **Redo**, and so on back and forth. Handouts and clocks are undone and redone from their notice alone. The server keeps what was deleted for 30 minutes (until it restarts); only the one who deleted it can put it back. Deleting a map cannot be undone, nor can adding things from a table project's page away from the board. **Ctrl+Shift+Z** or **Ctrl+Y** (**Cmd+Shift+Z**, **Cmd+Y**) redoes what you undid last, step by step; doing something new on that map lets go of what could be redone. |
| Pan the board                           | Drag the background, or hold the right/middle mouse button anywhere; on a touch screen, drag with one finger or two.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Zoom                                    | Mouse wheel / trackpad scroll; on a touch screen, pinch with two fingers (moving them together also pans).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Read a token's name                     | Shown under it, on more lines when long, and larger when zoomed far out. Where names would run into each other, the selected token's and the one under the pointer show first, then the PCs', then the NPCs' in the order they were added; a name that would run into one shown lies faded behind it while less than half of it is covered, and is left out when more is. How strongly faded names show (30% at first; 0% leaves them out too) is set with **Partly covered PC/NPC names** on the **Tokens** tab of the settings page, for each browser. Hover a token, or select it, to see its name in full.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Draw                                    | GM, and players when the rule **Players can draw** is on: open **Draw** in the left menu (or shortcut `D`; either takes up the drawing tool you used last, also after a reload), select **Draw**, pick color and width, drag on the board. Or select **Line** (next to Draw) and click to drop straight, connected segments, or **Grid line** to have them snap to half squares like walls. Alt flips the snapping (Line snaps, Grid line places freely), and Shift keeps an unsnapped segment horizontal, vertical or at 45°; Escape or the end-line key (Space by default) finishes. **Select lines**, the first tool there, selects drawings already made to change them, as **Select walls** does walls: click one (Ctrl/Cmd+click for more, or drag a box), then pick a color or width for them, drag them (by half squares; Alt freely), turn them with the turn keys (Q and E, 15°; Shift a quarter turn), copy and paste them (Ctrl+C, Ctrl+V at the pointer) or remove them (Delete); Ctrl+Z undoes each. Players use it on drawings made by players.                                                                                                                                                                                                                                                               |
| Erase                                   | Select **Erase**, then click or drag over a line, wall or door. To erase only parts of drawings, select **Erase parts** and drag over them: what you touch goes when you let go, across the line's whole width, and the rest stays. **Shift** as you press swaps an eraser for the other one, whole or parts; the top bar shows which one it is. Players (when they may draw) can only erase drawings made by players, not the GM's drawings, walls or doors. While drawing or building, holding the end-line key (Space by default) erases until you let go. GM: with **Erase wall parts** (or Shift with **Erase walls**), click a wall to erase only the stretch between the walls, doors or windows crossing it (red beforehand), or drag over the parts to erase (hold **Alt** to erase whole half squares; what a drag takes is cyan); they go when you let go, and doors and windows are left alone. The colors can be changed under **Eraser colors** on the **Draw** tab of the settings page.                                                                                                                                                                                                                                                                                                                      |
| Clear drawings                          | **Clear player drawings** (GM, and players when they may draw) removes everything the players drew. **Clear all drawings** (GM only) removes every drawing. Both ask for confirmation and are grayed out when there is nothing to clear.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Edit a token                            | Press the pencil on its row in the **Tokens** list, or on the selected token's card (or double-click its name there); the panel edits its name, description, color and picture (the GM also gets owner and vision). Players can edit the PCs they control. Selecting a token only shows its description.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Raise or lower a token (flying)         | With a PC/NPC selected, **Page Up** / **Page Down** raise and lower it a square, **Shift** 5 squares (Fn+↑/↓ on a Mac), as far as the map's limits under **Map › Scale** let it (a new map keeps everybody on the ground); held, a key goes on and stops at the ground once. Or type how far it is **Above the ground** in its editor. See [The PC/NPC panel](#the-pcnpc-panel).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| End the turn (fight)                    | **N**, or **A** on your own turn: ends the turn of the PC/NPC whose turn it is, when it is yours (the GM: any). **Shift+N** (GM) goes back one turn. **H** holds the turn. The keys can be changed on the **Keyboard shortcuts** tab of the settings page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Remove a token                          | Click the trash button on its row in the **Tokens** list, or select it and press **Ctrl+Delete** (**Cmd+Delete** on a Mac); **Undo** brings it back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Delete a note                           | GM: click the trashcan on its row in the **Notes** list, or in its window. It goes at once, unasked, as tokens and objects do; the **Undo** notice, or Ctrl+Z, brings it back with its title, both texts and its place.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Wall / Door / Secret door / Window (GM) | Open **Walls** in the left menu (or shortcut `W`; either takes up the wall tool you used last, also after a reload), pick a tool, a color (see-through with its **Opacity**, down to 0%: not drawn at all, though it blocks the view) and (for walls) a thickness and ends, and click where it starts and where it ends. Ends snap to half squares, and those of straight walls, doors and windows to the end of a wall or door nearby when that is nearer, which a ring shows, so walls off the grid can be joined too (hold Alt to place freely, Ctrl, or Cmd on a Mac, to snap to the end of a wall with any of these tools). **Freehand wall**: drag to draw a wall that bends as you like (see [Fog of war](#fog-of-war)). **Circle wall**: click the center, then a point on the edge; hold **Shift** for an ellipse, whose second point is a corner of the box it fits in. **Rectangle room**: click one corner, then the opposite one, for its four walls (Escape cancels after the first). A door, secret door or window placed along a wall takes its place: the stretch of wall under it goes, and the rest stays on either side; Ctrl+Z takes the door away and puts the wall back whole. The other way round too: a wall, circle wall or room drawn across doors, windows or secret doors already there leaves them open, its walls cut where they run along them, as its preview shows. The five preset colors (black, stone gray, farmhouse ocher, earth brown and iron) can be changed under **Wall palette** on the **Draw** tab of the settings page; the drawing colors are under **Draw palette**.                                                                                           |
| Open/close door or window               | GM: click the door or window with the **Move** tool. **Erase walls** removes doors and windows too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Reveal a secret door                    | GM: click the dashed secret door with the **Move** tool.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Fog of war

![Fog of war: what the PCs see now, the explored part grayed, and the dark rest of the map](help/fog-explored.jpg "mock small")
Fog of war is set per map. Tick the box on the **Fog of war** line of the Map section, right under **Background** (for
the shown map tab), to hide the board from the players:

- **Field of vision** is what the PC tokens see right now. Each PC has a vision radius (the GM changes it by
  selecting the token). A PC without vision gets the map's **Default vision** when the GM activates it; that is 6
  squares unless the GM changes it in the Fog of war box, for example less for a dark dungeon lit by torches. Walls
  and closed doors and windows block the view; open ones do not.
- **Explored** is everything the PCs have ever seen. Explored areas stay on the players' map, dimmed, and so do
  the drawings in them. NPC tokens are only shown while they stand in the field of vision: the middle of a square they
  cover, so a big NPC shows once part of it is in view.
- **Big PCs** see from their edge: a PC bigger than a square sees as far beyond its rim as one of a square does
  beyond its own (half a square further for each square it is wider), and so does its dark sight. A light carried by
  a big PC or NPC shines from its edge too.
- The GM sees everything, with the players' fog drawn as a light shade and hidden NPC tokens dimmed.

Walls, doors, secret doors and windows all block the view (doors and windows only while closed). Each is drawn in the
color the GM picked for it:

- **Wall** (a solid line, thin, medium or thick): players see it as a sharp line once a PC has looked at it, and only the part
  that has been in view (in steps of half a square), so a long wall does not give away how far it runs. A wall that
  only touches the seen area, like the side of a passage behind a closed secret door, stays unknown.
- ![Doors as the GM sees them: a closed door filled, an open one outlined, a secret door dashed purple, and a window](help/doors.jpg "mock small")
  **Door** (a filled rectangle; only outlined when open): players see it once the center of the door has been seen, but
  it blocks their view until the GM opens it by clicking it.
- **Secret door** (dashed for the GM): blocks the view like a wall, and players see it as just that, a plain wall that
  looks like the wall it lies in (the wall in line with it that touches it: its color, thickness and ends), whatever
  the secret door was drawn in, so neither the wall nor the Dyson hatching along it gives it away; a secret door in no
  wall shows in its own color, thickness and ends. Clicking it as GM _reveals_ it: from then on it
  works as an ordinary door (players see it once the center has been seen, and you open and close it by clicking),
  marked with a purple dashed outline. **Ctrl+click** (Cmd+click on a Mac) a found secret door, with Move, to hide it
  again: it closes, and the players see a plain wall there once more until you reveal it anew (if they never saw it
  as a wall, it is gone for them). That works on a building's secret door too, drawn over the building.
- **Window** (a thin rectangle, half as thick as a door, touching the walls on either side): open, it is pale glass with a pane line down the middle and
  the PCs see through it; closed (shutters or curtains), it is filled with slats across and blocks the view. Players see
  it once its center has been seen, like a door, and the GM opens and closes it by clicking it.

**Freehand wall** draws walls that bend, for caves and ruins: press, drag and let go. Nothing of such a wall is on the
grid, and its shaking is smoothed. Only its ends catch on something nearby, which a ring shows: on the end of a wall,
anywhere along a wall, and on the line's own start, which closes it into a cave. Hold Alt to leave an end where you
put it. A cave has to be closed for **Fill a room** to lay a floor in it (**Cave floor** and **Dark cave floor** are
made for it), so while the tool is in hand small rings mark the ends of walls that meet no other wall. Where the line
crosses itself and runs on, the loop it made is taken away; one that is a single ring, with only short ends past the
crossing, is closed there. Escape drops the line you are drawing, and a second finger that pinches keeps it as far as
it got.

What you drew is one wall: it is selected, moved, turned, copied and erased as one, and **Erase wall parts** takes
parts of it. It counts toward the 2,000 walls of a map as the straight lines it is made of, one or two for
every square it runs. The players are shown only the parts of it that their PCs have seen.

A **door**, **secret door** or **window** in such a wall: click on the wall where it starts, and again where it ends.
Both ends catch on the wall, and the stretch it takes the place of is marked before you click; Ctrl+Z takes the door away
and puts the wall back whole. A door from one side of a passage to the other leaves both sides as they are, though they
are the same wall. Until it is found, a secret door looks to the players like the freehand wall it is
in, also when you change that wall's look later, and in a copy of it. One that only joins two walls keeps its own look:
select it too when you change theirs.

**Wall thickness**: under the wall colors in **Walls**, a row of three choices sets how thick new walls (and secret
doors) are drawn: **thin** (5 pixels, for dungeons with solid rock behind the walls), **medium** and **thick**.
Picking one picks the wall tool too, as a color does. A wall is drawn centered on its line, whatever its thickness, and only the line
counts for what the PCs see: a thick wall looks heavier, it does not block more. Medium walls are 18 pixels and thick
ones 30 until the GM sets them under **Medium wall thickness** and **Thick wall thickness** in **Walls and doors** on
the **Campaign** page (6 to 80 pixels each), for the whole campaign; walls already drawn follow. **Door thickness**
there sets how thick doors are drawn. Walls drawn before walls had a
thickness, and walls from map files and dd2vtt imports, are thin, as walls always were. The campaign archive keeps both.

**Select walls**: the first tool in **Walls** selects walls already drawn, to change them: click a wall, door or window
to select it (it glows), Ctrl+click (Cmd+click on a Mac) to add another or take one away, and click beside them all to
let go. Drag a box to select every wall, door and window it touches; Ctrl/Cmd+drag adds them to those selected. Drag one
of the selected walls to move them all: they follow by half squares, as walls are drawn (hold Alt to move them freely),
and are put down where you let go; Ctrl+Z moves them back. The turn keys (Q and E by default) turn the selected walls
15° left or right around their middle, and with Shift a quarter turn; the middle is put on the half-square grid, so
walls drawn on the grid stay on it through quarter turns. Ctrl+Z puts them back exactly where they were. Ctrl+C (Cmd+C
on a Mac) copies the selected walls, and Ctrl+V pastes copies of them with their middle at the pointer (in the middle of
the view when the pointer is off the board), by whole half squares, on this map or another; each copy looks as its
original (doors closed, secret doors hidden), the copies are then the walls selected, and Ctrl+Z takes them away again.
Copy and paste only take walls with the wall select tool in hand.
With walls selected, the thickness, ends and color picked change those walls (and are what the next walls are drawn
with); the choices show what the selected walls share, and none is picked where they differ. Delete (or Backspace, or
Ctrl+Delete) removes them, and Ctrl+Z puts them back, as it undoes a change of their look. Escape lets go of them, and
so does taking another tool.

**Wall ends**: under the thickness, a row of three more choices sets how new walls' (and secret doors') free ends are
drawn: **flat, right at the end** (butt), **round** (a half circle as wide as the wall), or **flat, half the wall's
width past the end** (square, the first time). Picking one picks the wall tool too, and this browser remembers it for next time. Walls alike (color, thickness and ends) that meet end to end
are drawn as one line round their corners, so only a run's free ends get the end chosen, and its corners are round
with round ends and sharp with flat ones; a room's walls all round have no ends at all. Where a wall runs on into a
door or window (the opening is in that wall), its end there is cut flat, whatever its ends: a door sits in that
opening a little apart from the walls, and a window fills it, touching them. A wall meeting a door's end at an angle,
at a corner, keeps its own end, so a square end fills the corner. Like the thickness, it is only the look. Walls drawn before walls had ends of their own, and walls from map files and dd2vtt
imports, have round ends; the campaign archive keeps them.

Walls drawn before wall colors existed keep the old look: red for the GM and brown for players, doors orange (green when
open), hidden secret doors dashed purple.

The drawing tools and the wall tools sit in foldable sections of the left menu. With the rule on, players can draw, but they
cannot build walls or doors, and their drawings are never hidden by the fog.

Players cannot cheat by walking their PCs around: unless **Auto update** (in the Fog of war box) is ticked, moving
a PC reveals nothing. The field of vision and explored areas are only updated when the GM presses
**Update FoW** in the left menu, the last of the Play section's tools. With the option on, they follow the PCs, and changes to walls, doors or vision,
automatically, a moment after each change. Auto recalculation is off by default.

While Auto update is on, **Explore along the way** under it (on until you untick it, each map its own) has a PC explore
what it passes too, not only what it sees from where it is let go: walk it down a corridor past an open door, and the
room behind the door is explored. NPCs passed on the way are not shown, as players see only those in view now. The way
is a straight line from start to end, however the pointer went, so set waypoints (Space) to take a PC round a corner or
through a door; a way that goes round walls by itself counts bend by bend. **A PC dragged through a wall, closed door
or window explores only what it sees from where it lands**, and so does one put back with undo or redo; what has been
explored stays explored. While the GM drags a PC, a thin line shows the way: whole when it will be explored, dashed when
it goes through a wall. A PC the GM drags out of the area where new PCs are put is being placed, not walked: only what
it sees from where it lands is explored. From anywhere else, place PCs before you activate their vision, or a drag over
open ground explores it.

**Reset explored areas...** in the Fog of war box (it asks
first, and cannot be undone) forgets everything the players have explored: with **Auto update** they keep what the
PCs can see right now, without it, they see nothing until the GM presses **Update FoW**. Until the first **Update FoW**, the GM's board shows the whole
map dimmed as unexplored, as the players see none of it. Changing a map's picture starts a new exploration on that map; growing or shrinking the board keeps what has been explored on the squares that remain.

**Where new PCs arrive:** a PC sees nothing until the GM turns its vision on, so adding one reveals nothing. On a map with
fog of war it lands beside the party, whoever adds or copies it: on a free square within 3 squares of a PC that sees,
in what the players see now and with no wall or closed door between them; beside a PC of the same player if there is
one, else where most of the PCs are. The place goes by what the players know, so it may be on an NPC they do not
see (GM: move one of the two). While nobody sees yet, or without such a square, it waits in the **PCs** placement
area in the top left corner. Where the GM has moved or resized that area, new PCs always go there.

**Turning their vision on (GM):** the Fog of war box names the PCs that see nothing and offers **Activate all** (the map's
default vision); the slashed eye on a PC's row does it for one. A PC that sees in the corner explores the corner, for
good, so at the start of a campaign drag the PCs to where they start first: while nobody sees yet, the box says so and
its button reads **Activate here**. Once the party is out on the map, a PC still in the corner is brought beside it
before its vision goes on ("Ari joined the party."); **Undo** puts it back, its vision off. Without a free square in view
beside the party it stays blind in the corner, and a notice says so. To have a PC see from the corner anyway, type its
**Vision** in its editor.

The hiding happens on the server: NPC tokens in the dark, drawings, floors, walls and doors in unexplored areas are never
sent to players, and unfound secret doors only ever reach them as plain walls, so inspecting the browser cannot
reveal them. **One exception:** the map picture itself is
sent in full and only covered by the fog on screen, so a technically skilled player could download it. If that
matters, split the map into parts or only upload what is already known to the party.

Anyone who has the invitation code can join the game. Treat the code like a password and share it only with your group;
**New code** in the **People** box of the top bar makes a new one, after asking, and the old code (and invite links with it) stop
working; players already in the game stay in it.

### Light and darkness

![A dark map: the lit area around a PC carrying light, walls casting shadows](help/dark-map.jpg "small")
Tick **Dark** on the **Light** line of the Map section to make a map dark. With fog of war the PCs then see only what is in
their field of vision _and_ lit, or within their own **Dark sight**; hidden in the dark are NPCs, objects and drawings
too, and walls whose face no light falls on. What they have explored stays explored. Without fog of war, darkness and
light are only drawn.

- **Lights:** objects that [give light](#the-objects-panel), and lights that PCs and NPCs carry. Walls, closed doors and
  windows, and objects that block the view throw shadows; darkness objects swallow light. A lit room is seen from the dark,
  as far as the PC's vision reaches.
- **Lights the players do not see the source of:** with fog of war the players get the light that falls on what they have
  explored. It fades out from where it stands once they know the ground beside it. Until then it is as bright everywhere it
  falls, so only its shape hints at where it comes from. The light an NPC carries shows only where the PCs see right now,
  whether the NPC is revealed or not; put it out to keep a hidden NPC in the dark.
- **Carried lights and dark sight:** on a dark map the PC/NPC editor (the pencil) has **Carries a light**, for the GM and for the player
  controlling the PC, and for PCs **Dark sight (squares)**, for the GM: how far of its vision it sees without light.
  While the GM keeps the [in-game time](#in-game-time), a carried light can burn for a while and go out.
- **Ambient light** is what the map looks like where nothing lights it. When it is at least as bright as **Light to see
  by (%)**, as under the moon, the PCs see half their vision without any lights; in darker places they see only what is
  lit, and by dark sight. The line below says how bright it is. At 0% they always see that far. The GM sees through half of
  the darkness.
- What is seen without light is shown dim. As always, the players see what any of the PCs sees.
- **Picture already lit** is for pictures with light and shadow painted in: none is drawn over them, but light still
  decides what the PCs see.

As with everything else, the fog follows right away with **Auto update**, and otherwise when the GM presses **Update FoW**;
the light itself is always drawn as it is. The GM's player view sees what is lit, but the preview PC carries no light.

### Tools on the board (GM)

Each campaign has its own set of tools on the board: **Draw**, **Walls**, **Floors**, **Notes**, **Handouts**,
**Clocks**, **Sheet** and **Objects**, each a section among the icons, and **Travel maps (beta)**. Play, Map, PCs/NPCs and Dice are always there.
A tool that is off keeps what was made with it (walls still block sight, objects stay on the map): only its section,
and what it adds to the board's panels, is hidden, until a GM turns it on again.

- **On the board**: the **+** at the end of the icons on either side, there while that side has a tool off, lists those
  tools with what each is for. Click one to turn it on for everybody in the campaign. **Also in my new campaigns**,
  ticked to start with (and as you leave it, in your browser), adds a tool you turn on there to the tools your new
  campaigns start with.
- **On the Campaign page**: every tool under **Tools on the board**, ticked while the campaign has it: untick one to
  turn it off. Changes there are for the campaign only; turning a tool off never takes it from your new campaigns.
- **A key for a tool that is off** (D for Draw, say) says so in a notice, with **Turn on**.
- **What needs a tool turns it on**, with a notice that says so: walls and obstacles of an imported map (Walls,
  Objects), a map file of ours with walls, floors, notes or objects, pasted objects, and a Game System file with stats,
  skills, attributes or derived values (Sheet). A campaign made from a campaign file or a dd2vtt map gets every tool its
  content needs. While Sheet is off, the Campaign page says so above the Game System, with **Turn on Sheet**.
- **Sheet** off also hides the PC/NPC panel's **Sheet** button and the rolls from the PCs/NPCs list; **Draw** off takes
  drawing out of [What players may do](#what-players-may-do).

Players see a section once it has something for them, whether the GM has its tool on or not: Notes once a note of the
map shown is revealed, Handouts once one is revealed to them, Clocks once one is shown, Objects while the map has
objects; Draw while they may draw and the campaign has it, and Sheet while the campaign has it.

**The tools a new campaign starts with** are those of the GM who creates it: the first time, Draw only. Choose yours
under **Tools on the board** in the create form on the front page, or on the **New campaigns** tab of the Settings
page, which opens from the home page too (with **All tools** to tick every one). Changing them leaves the campaigns
made already as they are. A signed-in user's are saved with their account, so they follow them to
every device; a guest's are saved in the browser. A guest who signs in to an account that has none of its own brings
the browser's along, once. Each campaign keeps its own set after it is made: changing your own changes no campaign,
and a co-GM ticking **Also in my new campaigns** changes only their own. Campaigns made before tools on the board
have every tool but [Travel maps](#travel-maps), which are being tried out and are in no campaign until a GM turns them on.

### What players may do

The three small pictures after **People** in the top bar show everybody what the players may do in the campaign, on
every map: which PCs they move, whether they add PCs of their own, and whether they draw. One that is off is dimmed
and struck through. Click them for the rules in words; the GM changes them there:

- **Which PCs players move:** **No PCs**, **Own PCs** (to begin with: the PCs they control) or **All PCs** (whoever
  controls them; NPCs stay the GM's).
- **Players can add PCs:** they add PCs of their own in the PCs/NPCs panel, and may delete those.
- **Players can draw:** they draw on the maps, and erase and clear the players' drawings.

**No PCs** pauses the table, for a break or between sessions, when a PC walking off with the fog's **Auto update** on
would reveal the map. Players then change nothing on the maps: they don't move, turn, resize or raise a PC, light or
put out its light, add or remove one, or move an object the GM lets them move. Their sheets still work. Pressing their
PC still selects it, with a crossed-out pointer and a notice why it stays put, and its editor says the size, height
and light wait. The pause stays, after the GM leaves and after a restart, until the GM picks **Own PCs** or
**All PCs**. While it lasts, the moves' picture is yellow; when a fight comes to a PC's turn, the GM is reminded once,
with **Let them move**, and the player whose turn it is reads **Moving is paused by the GM** by **Your turn**.

When the rules change, everybody gets one notice of what changed once the GM has stopped clicking for a moment (such
as "The GM paused the players' moves and turned drawing off"); a rule turned off and on again tells nobody. The GMs'
notice has **Undo**. When every GM on the board is away, the players read that the GM is away for a moment and paused
their moves.

### Owner, GMs and players

![The People box: a gold crown for the owner, a crown for another GM, a shield for an admin, a dashed person for a guest, each with their connection dot](help/people-roles.jpg "small")
On a server where people sign in (Google, Discord or Telegram; [AccessControl.md](AccessControl.md)), the campaign belongs to whoever
created it: its **owner**. In the **People** box of the top bar, icons after each name show who is who: a crown for each GM (gold for the
owner), a shield for an admin of the server, and a dashed person for a guest who joined without signing in. A person
can have several, e.g. a GM who is also an admin. Resting the pointer on an icon, or moving to it with Tab, says what it
means.

A shield after a name marks an admin of this server. A name alone, such as "Admin", proves nothing, and nobody from
the server will ask you in a game for your rejoin link, invitation code or sign-in. The shield comes from the account,
never from the name (names hold no emoji, and the dice log leaves them out of what it shows beside the shield, the
names of PCs and tokens too); it also follows the name of whoever is an admin when a line in the dice log is written,
and when an admin joins a campaign, the GM's notice says so.

- The owner makes a signed-in player a GM (**Make GM**) and back (**Make player**), removes GMs who have gone, and can
  [offer the campaign to another GM](#giving-a-campaign-to-another-gm). A guest who joined without signing in can only
  be a player.
- Every GM removes players who have gone, and adds someone who has signed in on the server by their email: the
  campaign then shows up on their home page.
- A campaign can be without an owner: whoever owned it deleted their account and left it to the group. The game goes on
  as before, and its GMs still send guests their rejoin links, but only an admin of the server can delete or download
  it, or say who is a GM. Its GMs see **No owner now** on their home page: ask an admin to become its owner. When no GM
  is left either, the players' home pages say so.
- On a server where nobody signs in, no campaign has an owner, and every GM can do all of this but offer it.

A changed role takes effect at once: the person's board reconnects in the new role. A GM can also enter the campaign
**as a player** from the home page (**Enter as a player** under **Your campaigns**): then the server gives them only a
player's rights, and **Back to GM** in the top bar returns.

To sign in, press **Sign in** beside **Help** at the top right of the home page and pick Google, Discord or Telegram
(whichever the server offers). Players sign in too, to find their campaigns under **Your campaigns** on every device;
running games of your own waits for an admin's approval. Once signed in, that button shows your name and opens a menu
(arrow keys move in it, Escape closes it): **Settings**, **Change your name...**, **Your calendar address...**,
**Ways to sign in...**, **Sign out** and **Delete account...**; admins also have
[**All campaigns** and **Manage users**](#admin-tools-admin) there. A name has 1-50 characters
and no emoji, and only an admin's may read as admin, moderator, staff and the like.

If an admin sets your own account back to waiting for approval, you still run your campaigns, download them and play.
Until you are approved again you can't delete them, add people by email, make a new invitation code, make somebody a GM
or offer a campaign. The invite link you have still works.

**Ways to sign in...** in that menu shows how you sign in to your account, such as Google and Telegram, and when you
added each. **Add** another the server offers, and you can still get in if you lose one. **Remove...** one you no longer
use: every device signed in with it is signed out right away and its boards close, but your account, campaigns and
characters stay. At least one always stays. The one you are signed in with, and those older than it, can be removed just
after signing in with them once more (**Sign in again to remove...**, then within 10 minutes). To swap your first one for
another, add the new one now and remove the old one a week later: the list shows the date. The wait keeps somebody at a
browser you left signed in from locking you out. Sign in later with one you removed, and you get a new, empty account. If
you can no longer sign in with an old one, or can't wait, ask an admin of the server to remove it. Your calendar address works as before; get a new one there if somebody else may have seen it. If you lost
the only one, sign in another way, which makes a new account, and ask an admin to approve it and
to make it the owner of your campaigns.

When a way to sign in is added to your account or removed from it, you are told on Telegram and by email, at the accounts
you had before (by email only if the server sends any, and not at an address your provider has not verified). The home
page tells of one added in the last month too, until you press **It was me** there. Was it not you? Sign in with one you
had before and remove the new one, right away.

An account can have at most five ways to sign in, and at most five are added in a day, those removed since counted.
With five, remove one before you add another; to swap your first one for another then, remove one of the others first.
Signing in with a new Google or Discord account that has the email of an account with five does not work either: sign
in with one you have used before, or ask an admin to remove one.

**A user's ways to sign in (admins):** on the **Users** page, **Change...** beside **Signs in with** shows a user's ways
to sign in, and removes one they ask you to, such as one they can no longer use. The last one always stays, and you
can't put one back for them: they add it themselves.

**Settings from the home page:** **Settings** in that menu, or beside **Help** when you are not signed in, opens your own
preferences before you are in any game, back to the home page. There it shows every tab to whoever may run games
of their own, opening on **New campaigns** (the [tools on the board](#tools-on-the-board-gm) your new campaigns start
with), and the players' tabs to everyone else; nothing of a campaign shows there, whatever game the tab was in last.

**Which version runs:** once an admin has approved your account, the menu with your name at the top right of the home
page ends with the server's version, e.g. _Version 2026-12-15 · c570d8df_: the day it was built (UTC) and the commit it
was built from; pointing at it gives the time too. The [feedback page](#feedback) fills it in when you report a problem. It is no secret: the app's
files and its source are public, so anyone can work out roughly which version a server runs, and what keeps a server
safe is keeping it up to date. Whoever runs the server finds it in the server's log, at startup.

**Deleting your account:** **Delete account...** in the menu with your name at the top right of the home page,
under **Sign out**, first says what goes with it:
the campaigns you own that nobody else is in, your place in the other campaigns (your characters stay, with their GMs),
and your random table projects. If others are in a campaign you own, it asks what should happen to it, and to every other
such campaign of yours:

- **Leave them to the group:** they play on, with everything in the campaign, your maps, pictures and texts too. It has
  no owner until an admin of the server gives it to somebody. Without another GM nobody can run it until then, and its
  planned sessions are called off.
- **Delete them for everybody:** the campaigns and all that is in them are gone, for good.

To choose who takes over, [offer the campaign to another GM](#giving-a-campaign-to-another-gm) first, and wait for their
yes. Type your display name to confirm. Every browser signed in to the account is signed out. Signing in
again later makes a new account, which waits for an admin's approval. Admins delete a user's account the same way on
the **Users** page. Where **Delete** is gray there, the row says why: only a superadmin deletes an admin's account, and
you delete your own on the home page. Nobody can delete a superadmin's, not even the superadmin, whose **Delete
account...** is gray too. Whoever runs the server first takes their email out of the superadmins in its configuration
and restarts it; then the account can be deleted like any other.

**Notices on the home page (admins):** under **Notices on the home page** on the **Users** page, an admin puts up
notices that everybody sees at the top of the home page, such as an evening the server will be down or new terms of
use. At most three are up at once, the most severe first. Each has a level, which gives it its color and icon:

- **Critical** (red): people cannot play, or must act now.
- **Warning** (amber): something is limited or planned, such as a restart.
- **Info** (gray, with a blue icon): news.

**Critical** and **Warning** also show at the top of every board, for the GM and the players, until each closes them
with **×**. The browser remembers what was closed, and shows it again only if its text changes or its level is raised.
Pages that are already open show a new, changed or removed notice within a minute or so.

The text is at most 500 characters and may have `**bold**`, `*italic*`, lists (`- one`) and links
(`[terms](https://...)`), which open in a new tab. After a link that leads away from this server, the site it goes to is
shown in parentheses: "terms (example.com)". On the board such a link opens once that site is seen, if need be after
**More**. A preview shows how it will look. Give a date and a time under **Take down by itself** and the notice goes
then, or press **Take down**, which **Undo** takes back. Each notice says when it was put up, so an old one is easy to
spot.

**Telegram messages to you (admins):** on a server with a Telegram bot, an admin who has Telegram among their ways to
sign in gets a message there when somebody new waits for approval, and when RemoteRPG can't use its database or can't
save a game: one when that begins and one when all works again (and another between them if it gets worse, or comes back
for long). Under **Telegram messages to you** on the **Users** page each admin turns the messages about the database off
or on for themselves, and **Send a test message** shows whether messages arrive. None comes if the whole server is down.

### Giving a campaign to another GM

A campaign becomes somebody else's only when they say yes. The owner presses **Offer campaign...** by a GM who has
signed in, in the **People** box. Nothing changes until that GM answers, and **Take back** in the same place withdraws
the offer. It waits for one GM at a time.

The GM it is offered to finds it in two places, for as long as it waits: in the campaign's row on their home page, and
under their own name in the **People** box, whose button in the top bar then has a gold crown. Nobody else is told.
**Accept...** first says what an owner takes on, and **No thanks** leaves everything as it was. Somebody whose account
waits for an admin's approval can accept once it is approved.

After a yes the campaign is theirs: they can delete it, download it, and make and remove GMs. The one who gave it away
stays a GM, and can't take it back. The offer ends by itself when the GM leaves, is removed or is made a player, and
when the campaign is deleted or an admin gives it to somebody.

### Planning sessions

The next session shows on the campaign's row of the home page, and at the top of the **People** box on the board, for
everybody in the game. It is in your own time zone, on a 24-hour clock ("Today, 19:00", "Fri 20 Dec, 19:00"), with the
game's clock beside it when yours shows another time ("Fri 20 Dec, 18:00 your time (19:00 Stockholm)"), and says "On now,
until 22:00" while it is on. With it come the GM's note, who can't make it, the sessions planned after it, a moved
session's old day ("· moved from Thu 19 Dec") and a canceled session, until its time has passed.

**Players:** **Can't make it** tells the GMs (they see it at once), and the game's Discord channel if it has one.
**I can after all** takes it back.

**GMs:** **Plan next session** opens the plan dialog, on the home page too, without entering the campaign. It suggests the
last session's weekday and time a week later (or the gap between the last two). Choose the date, the start, the length
and a note for the players, and press **Save**.

- **The game's clock:** the times are in the clock the dialog names ("Times in Stockholm time"). That is the clock of
  the session planned last, or your browser's for the first one. **Change** picks another; when it is not yours, the
  dialog also gives the time in your clock.
- **Changing a session:** **Change** beside a session opens it again, to move it, change its length or its note, or
  **Cancel this session...** (it asks first).
- **Discord:** with a channel, **Post in Discord** (or **Post the change in Discord**) posts it there. It is ticked for a
  new session, a new time and a canceling, but not for a new note or length alone. Without a channel, the notice after
  saving has **Copy for chat**, which copies the session as one line for your group chat.
- **Short notice:** when the session, before or after a change, starts within a day, the dialog warns that players'
  Google calendars can take hours to catch up: post it, or tell them.

Any GM of the game can plan, at most 20 sessions ahead and up to two years ahead.

#### In your calendar

**Add to calendar**, under the next session, subscribes your calendar to your own calendar address, which keeps it up
to date: new sessions come in, moved ones move, and canceled ones stay, as "Canceled: …", until their time. Signed in,
it has all your campaigns, those you run too; as a guest, or on a device where you are in the game without signing in, it
has the one campaign.

- **Add to Google Calendar** opens Google Calendar, which asks to add it.
- **Add to Apple Calendar or Outlook** opens your calendar app, which asks to subscribe.
- **Copy calendar address...** shows the address, for any other calendar that subscribes to one (iCalendar).
- **Download just this session (.ics)** is one event, which won't follow changes. When the session's time changes, its
  line says **Moved since you downloaded it**, with a link to download the new time.

Once a calendar has fetched your address, the line says **In your calendar ✓** instead. Hover over it to see when it
last checked, or click it for the address. Calendars fetch it by themselves: Google every few hours, sometimes only once
a day, and nobody can make it look sooner. So when a session moves shortly before it starts, the line says that your
Google Calendar may still show the old time. In Apple Calendar, set the calendar's **Auto-refresh** to every hour.

The address is personal. It shows your games' names, times and the GMs' notes (no players' names), and anyone with it
can read them, so don't post it: the other players get their own. **Make a new address...**, in the address dialog,
stops the old one at once in every calendar using it; add the new one afterwards. You can make five addresses a day,
the first one included. Signed in, you also find it under **Your calendar address...** in the menu with your name at
the top right of the home page.

### Player view (GM)

**Player view** in the top bar (shortcut `P`, changeable on the **Keyboard shortcuts** tab of the settings page) shows
the GM the board exactly as the players get it from the server: only the revealed maps, the fog fully dark, NPCs only
where the PCs can see them, walls as far as they have been explored and unfound secret doors as plain walls. The map you
are on stays shown: if it is hidden from the players, as it would look to them, which the strip says. A colored strip
and border remind you that you are in it; **Back to GM view** in the top bar (or the shortcut again) returns. The
**Getting started** card is hidden meanwhile.

In the player view the GM tools are gone (walls, notes, Update FoW, Map, hidden map tabs) and you get the players'
controls: you can move every PC token and draw, even while the players' moves are paused; the top bar still shows
[what players may do](#what-players-may-do) as it is. What you draw there counts as a player drawing, so it is never hidden
by the fog and **Clear player drawings** removes it. The view is remembered in the browser tab until you switch back.
**Handouts** lists those revealed to all players, as they read them.

![The amber Preview PC in the player view, and what the players would see from where it stands](help/preview-pc.jpg "small")
The player view also gives you a **Preview PC**, an amber PC only you see, on a free square of the map's PCs
placement area when that is in view, else on the free square nearest the middle of your view. It sees as far as the map's **Default vision**: drag it, and the board shows what the players would
see if a PC stood there, on top of what they already see and have explored (the NPCs, objects and walls it brings into
view included). Nothing of it is saved or sent to the players: their fog and what they have explored stay as they
were. Each map shown starts it again in the same way, and it goes when you go back to the GM view.

Dice rolled in the player view are seen only by game masters, marked **Player view** in the dice log, so you can try
the players' dice without the players seeing the rolls.

### Hand-drawn picture of the map (GM)

![A hand-drawn picture of a map in pencil, with Dyson hatching outside the walls](help/hand-drawn-pencil.jpg "mock small")
![The same map drawn with the pen, in ink](help/hand-drawn-pen.jpg "mock small")
Press `I` (changeable on the **Keyboard shortcuts** tab of the settings page) for a picture of the part of the map in
sight between the panels. A dialog first asks what to draw: **Drawn with** **Pencil** or **Pen** (described below),
**Grid only inside the rooms** (the hand-drawn grid kept to the floors, none outside them, and none at all on a map
without floors) and **Dyson hatching outside the walls** (described below). **Draw** draws the picture; this browser remembers the choices for the next one. The picture shows the map as you see
it: the map's picture, floors, objects, drawings, walls, PCs/NPCs, notes, fog and
light. What is only there to work the board is left out: selections, previews, handles, the tools' marks, pings and the
mouse pointer. When the grid is on, it is drawn by hand in pencil instead, in the grid's color and opacity: each grid
line in a few long strokes of three to eight squares, as a hand draws a grid, each slightly bowed with its ends a touch
off (as Rough.js draws) and starting a little back over the one before, so the lines run on through the crossings. The
pencil marks are fine, lighter for a short way where a stroke lands and lifts, catch on the paper's grain, and now and
then skip a little where the hand moves fast. The walls are drawn in pencil too, in their colors and as thick as on the board,
over the grid, with a firm, steady hand: pressed hard right to their ends, never fading or skipping. Walls alike (color,
thickness and ends) are joined end to end in one stroke round their corners, its free ends flat, round or square as
the walls' **Wall ends** are on the board but cut flat where they run on into a door or window (the pencil's corners
are round, whatever the ends), a hidden secret door
as pencil dashes as thick as the wall it hides in and ending like it, a door as a
rectangle in its opening, a little apart from the walls as on the board, hatched when closed and outlined when open (a revealed secret door outlined in purple, with a purple
diamond), and a window as a thin rectangle touching the walls, with its pane line or slats; the grid is rubbed out inside doors and
windows, as the board's filled doors hide it. With the hatching chosen, where the map has floors, the rock outside the
thin walls is hatched, as on
Dyson Logos's dungeon maps: a band about half a square wide along the outside of the walls, its outer edge ragged,
filled with small clusters of short parallel pencil strokes, each cluster at its own angle, in the wall's color (or
the map's **Hatching color**, see **Dyson hatching** under [Maps](#maps)). The
floors tell the rooms from the rock: a thin wall is hatched on the side that has no floor, and only where its other
side has one, so a thin wall between two rooms, or one with no floor on either side, is not hatched, and nor are medium
and thick walls (walls with a room on either side). Drawn with the **Pen** instead, the grid, the walls and the hatching
are the same lines in ink: dark wherever the pen goes, however lightly, never catching on the grain or skipping, each
line keeping its width but for a small blob of ink where the pen lands and lifts at a round end, its edge wandering a
little where the ink bleeds into the paper. The same view gives the same picture. Pan and zoom first to frame it; switch to the player view first for a picture as
the players see the map.

The picture opens in a window over the board, which you can drag by its title. **Options** asks again what to draw and
draws the view anew, to compare. The board's own Dyson hatching (see **Dyson hatching** under [Maps](#maps)) is left
out of the picture, which draws its own when it is chosen. **Download** saves it as a PNG file named after the map, and **Copy** puts it on the
clipboard (in browsers that allow it). Pressing `I` again asks and replaces the picture; the window's close button
closes it. Nothing is saved on the server.

### Handouts

A handout is a picture and/or text the GM gives the players: a letter, a scrap of a map, an NPC's portrait. It belongs
to the campaign, not to a map, and is in **Handouts** in the left panel, after Notes.

**The GM** presses **+ Handout** below the list, and the handout's window opens. It has:

- **Title (players see it)**: the players see it as the heading, so name it as they should know it. Left empty, it is
  called what the field hints at, as **Handout 2**; so it is with notes and sites.
- **Picture**: upload one, or pick one of the campaign's handout pictures or one from the image library. The players
  never see the picture's file name.
- **Text for players** (Markdown, with a preview below) and **Only for you (GM)**, which the players never get.
- **Revealed to players**, and whom it is for: **All players (also those who join later)**, or untick it and tick the
  players it is for.

Drag the window's bottom right corner to make it larger or smaller: the texts and the picture use the room. So do the
windows of notes and sites, and the players' own. Closed and opened again, a window has its usual size.

What you type is saved when you leave the field or close the window, or after ten seconds without typing; the same
goes for notes and the sites of travel maps. What you type while the connection is down is not saved by itself: the
window says so, and once the board is back you press **Save**, having seen who sees the thing by then, or **Discard**.
Keep the page open until then.

An open window follows what another GM changes in a text you have not typed in yourself.

The same goes for a text that was on its way as the connection dropped. If it did not arrive, its window says so, or a
notice with **Open** when the window is closed, and the thing has an amber **!** in its list until you save or discard
the text. If somebody else changed the same text meanwhile, **See the saved text** shows what saving would replace.
A text the server refused, being too long say, is yours to change and save, or to discard, in the same way.

Once a handout is revealed the players see your changes as they are saved. In the list, the eye reveals a handout or
hides it again, quietly: it is in (or gone from) the players' Handouts, marked new, but nothing pops up. **Open for
players** (in the window, or the megaphone on the row when you point at it) opens it on their screens now, revealing
it first if it is hidden; a notice tells you how many of its players were here to see it. Hiding a handout keeps whom
it is for. The trash can deletes it at once; the **Undo** notice brings it back (Ctrl+Z, which undoes what was done on
the map shown, does not).

**Players** find in **Handouts** what was revealed to them, the newest first. One they have not opened since it was
revealed or opened for them is bold with a dot, and the Handouts icon counts those (changes to a handout do not make it
new again; what was read is kept in your browser). Click a handout to read it again. One the GM opens for you pops up in
the middle of the board, sized to its picture; it waits until you let go of what you are dragging, never takes the
keyboard from you, and, already open, flashes and comes to the front. Click the picture to see it whole; a click or Esc
closes it. A player who is not on the board when a handout is opened gets no window, only the mark in Handouts.
With a [Discord](#discord-gm) channel connected, opening a handout for all the players also posts its title in the
channel.

Handouts go into the campaign archive with their pictures. One for chosen players comes back from an archive hidden, as
those players are not in the new campaign.

#### Recaps

A recap tells what happened in a session, for the players who missed it or forgot. **Write a recap…** on a session in
[Past sessions](#past-sessions) makes a handout called **Recap of Sun 20 Dec**, after the day the players had the
session (only **Recap** when they saw nothing of it), hidden from the players, and opens its window: write the text
(and add a picture if you like), then reveal it as any handout. Recaps are listed first in Handouts under **Recaps**,
the latest session first: the latest three, and the rest after **All recaps**.

With a [Discord](#discord-gm) channel connected, the recap's window has **Post in Discord when revealed**, ticked when
the campaign posts handouts: the first time the recap is shown to all the players, its title and text are posted in
the channel (a long text is cut, with a link to read the rest in the game). The players' home page links to the
latest recap they may read, beside the game's planned sessions, until the session after it is over.

### Clocks

A clock is a circle cut into segments that you fill one at a time: a danger coming closer (**Danger**, red: _Guards
alerted_, _The ritual completes_) or a goal getting nearer (**Progress**, blue: _Win the duke's trust_). When the last
segment is filled, it happens. Clocks belong to the campaign, not to a map, and are in **Clocks** in the left panel,
after Handouts.

**The GM** presses **+ Clock**: give it a name, 4, 6 or 8 segments (or **Other**, from 2 to 12), Danger or Progress,
and whether to **Show to players** (a new clock remembers what you chose last, in this browser). In the list:

- **Click a segment** of the pie to fill up to it; a click on the last filled one empties it. **−** and **+** take or
  add one. Each change is told in a notice with **Undo** (several quick changes are taken back together).
- **The eye** shows the clock to the players or hides it again.
- **The pin** puts the clock on the board: at the bottom left of the map, for everybody who sees it, at most five
  (then **+N more**). A hidden clock on the board is yours alone, marked with a crossed-out eye.
- Pointing at a row: **Empty it**, the pencil (rename, segments, kind, and **Players can fill it**), and the trash can,
  which deletes the clock at once; the **Undo** notice brings it back.

**Players** see the clocks shown to them, in the list (Clocks is in their left panel once there is one) and on the
board if pinned. They fill only those the GM lets them (**Players can fill it**), the same way as the GM.

On the board, pointing at a clock gives − and + to whoever may fill it, and a click opens it in Clocks. Filling a shown
clock goes in the Dice log for all to see (_Guards alerted 3/6 → 4/6_), a hidden one's nowhere. When a clock is
full, everyone who sees it gets a notice (**Clock full: Guards alerted**) and the clock pulses once on the board.

Clocks go into the campaign archive.

### In-game time

The GM can keep the day and hour in the game: tick **Keep in-game time** on the **Campaign** page under **Game
System** › **Time**, say on which day and at what time it starts (Day 1 at 08:00 unless you say otherwise) and press
**Save**. The time then shows in the top bar after the safety card, as _Day 3 · 14:20_, with a sun by day and a moon
from 18:00 to 06:00.

**The GM** moves it with a click on it: **+10 minutes**, **+1 hour**, **Next morning (06:00)**, **+1 day**, a while
typed in the field (`2h 30m`, `45m`, `1d`, or a number of minutes; `-15m` moves it back) or **Set day and time…**. Each
move goes in the Dice log (_Time: Day 1 · 22:00 → Day 2 · 06:00_) and is told in a notice with **Undo**; quick moves
in a row share one notice, and Undo takes them all back. The time also moves by itself:

- each **round** of a fight, as it begins (10 seconds a round unless the campaign says otherwise);
- **New turn** outside a fight, when the campaign gives a turn a length (**A turn outside fights takes**);
- a **journey** on a [travel map](#travel-maps), when the party is there or halted;
- a **rest**, when the campaign gives it a length: the [Rest button](#resources-and-rests) then shows even for a rest
  that brings nothing back, and its notice and Dice log line say what time it is after it.

Rounds, turns and journeys on a map hidden from the players wait while the players see the time: the clock stands still, for the
GM too, and catches up when the map is shown (the lights that should have gone out meanwhile go out then). Unticking
**Keep in-game time** drops what waits: the time stands still while it is not kept, and what had not passed never does.

**Players** see the time and get a notice when it jumps an hour or more (_8 hours pass. It is now Day 4 · 06:00._).
Untick **Players see the time** to keep it to the GMs; the GM's time then shows a slashed eye.

**Lights that burn out:** while the time is kept, the GM can give a light a PC or NPC carries a length in its editor
(**Burns for**: **Forever**, **1 hour**, **6 hours** or **Other…**, such as `90m`). It burns down only while lit, and
goes out by itself when its time is over: the GM is told of every light that went out, each player of their own PCs',
with **Light a new one**. The card of a PC/NPC on a [dark map](#light-and-darkness) says what its light has left
(_Light: 40 min left_, _Light: burnt out_, with **Light a new one** for the GM and whoever may move it), so does the tip
when pointing at it, and an amber flame on its rim marks the last ten minutes. Putting a light out keeps what it has
left; lighting it again goes on from there. Undo on a move of the time lights again what it put out.

How long a round, a turn and each rest take is part of the [game system's file](#game-system-and-campaign-files)
(`time: { round: 6 seconds, rests: { Long rest: 8 hours } }`); whether the time is kept, and what it is now, belong to
the campaign and go into its archive. The bundled files have rounds of 6 seconds with a short rest of an hour and a long
rest of 8 hours (Dungeons & Dragons 5E), rounds of 12 seconds (RuneQuest), and rounds of 10 seconds, turns of a quarter
of an hour, **Kort vila** (15 minutes) and **Lång vila** (6 hours, heals) for Drakar & Demoner.

### Safety tools

Online, nobody sees a face fall or a hand go up. Three things in the top bar help the table look after each other.

- **The safety card** (the card with an X, for everybody): pick **Skip this** (move past what's happening), **Pause**
  (a short break) or **Rewind** (take back what just happened). Everyone sees the card at once, first in the row at
  the top of the board, and nobody is shown who played it, the GMs neither; the game keeps no record of it. Nothing
  shows on your own screen before it shows on everyone's, and playing the same card again within half a minute does
  nothing. The GM's card says what to do, and stays until a GM presses **Got it**: also on the Campaign, Tables and
  Settings pages (with **Board** to go back) and in the player view, and while the GM's tab is in the background its
  title starts with "Safety card". The players then see "The GM got it." for a moment; their card goes by itself
  after two minutes, or with its **×**. With no GM on the board the menu says so, and the card still goes: a GM who
  comes back within the hour sees it. Point the card out in the first session, so everybody knows it is there and
  that using it needs no reason. A GM turns it off for the campaign under **At the table** on the Campaign page
  (**Safety card for everybody**, on to begin with).
- **Raise hand** (the hand, for players): your hand goes up, last in line. The People button shows a gold hand, its
  tooltip says whose hands are up in order ("Hands up: Gwen, then Ari"), and the People box shows each hand with its
  place in line. The GM gets a notice for the first hand only. Click your hand in the People box to lower it; the GM
  lowers anybody's, or all of them with **Lower all hands**. A hand goes down by itself when its player leaves or
  loses the connection.
- **Away for a moment** (in the menu with your name, or **Away** on your own row in the People box): a moon shows by
  your name in the People box and on your PCs' rows in a fight's turn order, so nobody waits for you. It ends when you
  roll, move a PC or NPC, or end a turn, or with **I'm back** (**Back** in the People box). While you are away,
  [Discord turn posts](#discord-gm) count you as away from the board.
- **Away, and pause the players** (GM, in the same menu): says you are away and picks **No PCs** under
  [What players may do](#what-players-may-do), so nobody walks off meanwhile. The pause does not end with the moon: when you
  are back, the menu has **I'm back, let the players move** and **I'm back**, which leaves them paused. Come back in
  another way, by a roll say, and a notice reminds you, with **Let them move**. Any GM can end the pause.

### Pinging a spot

![A ping's ring on the board, and its marker at the edge of the window when it is out of sight](help/ping.jpg "mock small")
To show the others what you are talking about, **press and hold** on the map for half a second without moving (touch
works too), or **Alt+click**, with the Move tool. Only a short Alt+click pings: moving makes it a drag, and held for
half a second or more, then let go, it does nothing. Everybody on that map sees rings pulse at that spot for a few
seconds, in your color (the GM is always gold) and with your name. When the spot is outside someone's view, an arrow at
the edge of their window points to it. Anyone may ping, a few times a second at most. With **Reduce motion** turned on
in your system's settings, a ping is a still ring instead of a pulsing one.

To stop pressing and holding from pinging, turn off **Ping on long click** on the **Misc** tab of the settings page (on
by default; kept in your browser). Alt+click still pings; on a touch screen there is then no way to ping.

The GM can also **Shift+hold** or **Shift+Alt+click** to ping and pull: everybody else's view jumps to the spot (on that
map, if they may see it). The GM's own view stays put. A player's Shift ping is an ordinary ping.

A ping on another map makes that map's tab blink in the pinger's color for a few seconds. Players never get pings
from maps that are hidden from them.

### Measuring distances

The **Ruler**, after **Move** in the Play section of the left menu (shortcut `T`), measures how far it is from one spot
to another: drag from the one to the other. A line in your color follows the pointer, and a plate at its end says how
far, **35 ft** with **7 squares** beside it (only the squares when the campaign gives no unit). The ends go to the
middle of a square, a token under the pointer counting from the square it stands in, so a measure is whole squares; a
token between squares (on **Half** grid) counts from the one of them nearest the other end. A token of more than a
square counts from the one of its squares nearest the other end (between two such, from the nearest two: side by side
is one square). Before you press, a dot shows where the measure would start, or a ring round a token of more than a
square. Hold **Alt** to measure freely. On a [hex map](#hex-maps) it counts steps from hex to hex. There are no waypoints: a measure is a straight
line.

**Up and down.** A measure to or from a PC or NPC [above or below the ground](#the-pcnpc-panel) counts its height too: the
difference counts as a third direction, by the campaign's diagonal rule, so with **1,1,1 ...** a harpy 4 squares up
and 4 squares away is 4 squares, and with **exact** about 5.7. A PC or NPC is as tall as it is wide, and one of more
than a square counts from its level nearest the other end, as it does from its nearest square. An end on an empty
square is on the ground. The plate says the difference under the length, **20 ft higher** or **10 ft lower**. With
**1,2,1 ...** the height is counted after the steps on the ground, as one more diagonal count (that rule has none for
three directions).

- **With any tool.** Hold `T` and drag to measure without putting down the tool in hand: let go of `T` and you have it
  back, with the measure still showing. A short press of `T` takes up the ruler and keeps it.
- **How long it stays.** A measure stays when you let go, until you press on the map again, press **Escape**, take
  another tool, or about ten seconds have gone.
- **Who sees it.** A player's measures are seen by everybody on that map, with the player's name on the plate. The
  GM's are the GM's own: a slashed eye on the plate says the players do not see it. Press the eye on a finished measure
  to show it to them. Nobody gets measures from a map hidden from them.
- **A dragged PC or NPC** shows how far it went: a dot in the square it started in (the outline of one of more than a
  square), a thin line to it, and the distance above it, counted from that square to the one it lands in, as the ruler
  counts, so the two always agree (a bigger token: as far as each of its squares went). It
  is off at first: **Move distances**, under the tools in the Play section (also on the **Tokens** tab of the settings
  page), is **Off**, **Mine** (only your own drags) or **All** (every drag you see). It is your own choice, kept in
  this browser, and changes nothing for the others: hiding them does not hide your drags' distances from anyone. The
  GM's **Player view** shows them as the GM chose. An NPC coming out of the fog shows only the part of its move the
  players could see.

Measures are not undone with Ctrl+Z, and are left out of the hand-drawn picture and the map files. How long a square
is, and how diagonal steps count, the GM sets for the campaign under [Distances](#distances-gm), and for a map of
another scale under **Scale** in the Map panel (see [Maps](#maps)). The vision and light fields show their length beside
the squares, such as **Vision (squares) · 9 m**.

### Area templates

The second row of the Play section places a template: first the **Line of fire**, for a shot, then an area a spell or a
dragon's breath covers: **Circle**, **Cone**, **Square** and **Line area (lightning bolt)**. Take one and drag, as with
the ruler (on a [hex map](#hex-maps) they catch hexes, and there is no Square):

- **Line of fire**: a thin line from the shooter to the target, to see whether a missile can reach a PC or NPC and who
  is in the way. Pressed on a PC or NPC, it starts at the token's middle; let go of on another, it ends at that one's
  middle, its **target**, marked with corner ticks in your color. Elsewhere its ends go to the middle of a square, or
  with **Alt** where you press and let go. It is as long as the ruler measures between the two. Every PC and NPC whose
  disc it touches on the way is **in the way**, with a dashed white ring, on every map whatever its Token placement;
  those standing where it starts or ends (a rider on a mount, a swarm round its target) are not. An **×** marks each
  wall, closed door or closed window it crosses that you know of, so players only see the walls of places they have
  explored. Objects (pillars, barrels) do not count. Its plate says **Line of fire · 45 ft** with **9 squares**, then
  **Goblin · 1 PC · 1 NPC in the way · crosses a wall**, or **No PCs or NPCs in the way**; the GM's says which of them
  the players do not see, **(1 hidden)**. It takes your one template, so placing it takes away your circle or cone.
  It counts heights too: its length is the ruler's to a target higher or lower, with **20 ft higher** first on the
  plate, and it runs from the middle of the shooter's height to the middle of its target's (the ground at an empty
  square), so a PC or NPC is in the way only where the line passes it at its height: an arrow at a harpy flies over
  the fighter in between.
- **Circle**: from its center, on a corner of the grid, out to its radius. Pressed on a PC or NPC, it is a circle round
  the token's middle that reaches its size beyond the token's edge, and leaves the token's squares out: "everyone
  within 10 ft of the dragon".
- **Cone**: a slice of a circle (a circle sector), from its point, on a corner of the grid or the middle of a square's
  side, toward where it reaches. Pressed on a PC or NPC, it starts on the token's edge exactly the way you drag, half
  the token across from its middle (half a square out from a token of one square, one square from one of 2×2), however
  tokens snap on the map.
- **Square**: from one corner to the opposite one.
- **Line area**: a square wide, from where it starts to where it reaches; from a PC or NPC as a cone does.

An area's size is whole squares, as far as the pointer is, so the shape reaches it; with **Alternate** diagonals it is
counted as the ruler counts (1, 2, 1...). Hold **Alt** for any size, starting anywhere. **Shift** keeps a cone or line
area to the eight directions. Before you press, a dot shows where the template would start, or a ring round the PC or
NPC it would start from.

An area is drawn as its real shape, outlined in your color over the fog. What is inside depends on the map's **Token
placement** (**Map** › **Grid**):

- **Grid**: the squares inside are tinted under the tokens, and a PC or NPC is inside when any of its squares is. A
  square is inside when at least half of it is inside the shape, as in D&D 5e, so a circle is round; with **Alternate**
  a square is inside when the ruler counts it within the size, as in Pathfinder, so a circle is an octagon (from a PC
  or NPC counted from its squares). A cone also
  takes the squares its middle runs through, so it never misses the squares at its point. A line area along a grid line
  covers half of the row on either side, so it takes both; from the middle of a square's side it takes just that row.
- **Free** or **Half**: the shape itself is tinted, and a PC or NPC is inside when the shape overlaps its disc.

An area reaches as far up and down as across, from the level it starts at: that of the PC or NPC pressed on, else the
ground. A cone, line area or square catches a PC or NPC above or below it up to its size away; a circle is a ball, so
above or below its center it reaches as far across as the ruler allows there (with **1,1,1 ...** as wide all the way
up, with **exact** narrower). Only its shape on the ground is drawn; the rings mark whom it catches.

The plate says what it is and how big, **Cone · 15 ft** with **3 squares** (a line area's **Line area · 30 ft**), and
whom it catches: **2 PCs · 1 NPC**, or **Nobody inside**, counted again as tokens move. A PC or NPC inside gets a dashed white ring. Everybody counts only the
PCs and NPCs they can see, so an NPC hidden from the players is neither marked nor counted on their screens. The PC or
NPC a template starts from never counts. The plate is in front of the board: a press on it does nothing there, and no
dot shows over it; its eye and **×** are buttons.

- **How long it stays.** Everybody has one template, apart from their measure. It stays until you place another, press
  the **×** on its plate, press **Escape** with a shape in hand, show another map or leave. In a fight, every template
  goes when the turn passes.
- **Who sees it.** A player's templates are seen by everybody on that map, with the player's name on the plate. The
  GM's are the GM's own until the eye on its plate is pressed, as for measures; **Player view** does not show them to
  the players. The GM has the **×** on everybody's templates, to take away one a player left behind. Somebody who comes
  in later gets the templates there within a few seconds.

Templates are not undone with Ctrl+Z, not stored, and left out of the hand-drawn picture and the map files. How wide a
cone is, the GM sets under [Distances](#distances-gm).

### Distances (GM)

The **Distances** section of the **Campaign** page says how long a square of the board is in the game: **1 square =
1.5 m** by default. The unit is free text, with **ft**, **m**, **yd**, **mi** and **km** offered; left empty, the
ruler counts squares only. **Diagonals** says how a diagonal step counts: **1,1,1 ...** (each counts one square, the
default, as most grid games count: D&D 5e, Dragonbane), **1,2,1 ...** (every other diagonal step counts two, as D&D 3.5
and Pathfinder) or **exact** (as far as it really is, about 1.4 squares a step). **Cones** says how wide a cone
[area template](#area-templates) is at its tip: **15°**, **30°**, **45°**, **53°** (as wide as it is long, the
default: D&D 5e), **60°** or **90°** (a quarter of a circle: D&D 3.5, Pathfinder); with **1,2,1 ...** diagonals and
53° cones, a hint says that those games use 90°. On [hex maps](#hex-maps) there are no diagonal steps, so
Diagonals counts only heights there, and 60° cones fit hexes best.
**Save** saves them for everybody. A map of another scale, a land or a ship's deck, can have its own square under **Scale** in the Map panel.

Vision and light stay stored in squares, so changing the distances changes how far nobody sees. The bundled systems
come with their game's: Drakar & Demoner 1.5 m, D&D 5E 5 ft (each diagonal 1), RuneQuest 1 m (true distance). In the
settings file:

```yaml
distances:
  square: 5 ft
  diagonals: alternate # each counts 1, alternate or true distance
  cones: 90 # 15, 30, 45, 53 (the default), 60 or 90
```

### Rolling dice

The **Dice** section of the right-hand panel rolls dice for everybody to see. Type dice in the field and press
**Roll** (or Enter), or click one of the buttons from **d4** to **d100** to roll a single die. The field keeps what you
typed, so you can roll it again. The GM can press **+** next to **Roll** to keep what is typed as a button of its own
below the others (up to 20, remembered in your browser; dice with emoji, which cannot be rolled, are not kept). Hold
the **End line or wall / hold to erase** key (Space unless you changed it in the settings) and click such a button to
remove it.

Dice are written like `2d6+1`, `d20` or `3T6-2` (`T` is the Swedish way of writing `d`), with `+` and `-` between
dice and numbers; at most 100 dice at once, of 1 to 1000 sides. Dice without a sign between them are separate rolls,
each with its own total: `d20 d20 d6+1` rolls a d20, another d20 and a d6+1, while `d20+d6` adds them up. What comes
after the dice says what is done with them, and the log shows it die by die:

- **Keep or drop**: `4d6kh3` keeps the highest 3 (`4d6k3` too), `2d20kl1` the lowest one, `4d6dl1` drops the lowest
  and `4d6dh1` the highest. `2d20kh1` and `2d20kl1` are Dragonbane's boon and bane, or D&D's advantage and
  disadvantage. The dice dropped are struck out in the log.
- **Exploding**: `d6!` rolls again when the die shows its highest, and adds the new die, as often as that happens
  (at most 100 extra dice). `d10^` explodes one less: a 10 counts as 9 and another d10 is rolled. A die that
  exploded has a `!` after it in the log, as it counts: `3d6^` can show `[5!, 5!, 4, 5, 1]`.
- **Counting successes**: `5d6cs>=6` counts the dice that show 6 or more, and its total is how many did, as in the
  Year Zero games; `cs>`, `cs<`, `cs<=` and `cs=` count the others. The successes stand out in the log. They go
  together with the rest: `6d10!cs>=8` explodes the tens and counts the eights or more.

A **test** compares a sum with another, with `<`, `<=`, `>`, `>=`, `==` or `!=`: `d20+5 >= 15` or `d100 <= 45`.
The log shows **Success** or **Failure** and both sides; a test is a roll of its own, not added to other dice.

The field also takes a **formula**, written as the expressions of the random tables are (see
[the table format](#the-table-format)): `(1d6+1)*2`, `floor(d20 / 3)`, `max(d6, d8) - 1`, `d20 >= 10 && d6 > 2`
or `d20 > 10 ? 'hit' : 'miss'`. The log shows the dice it rolled and its value, which may be text. A formula cannot
read variables or roll tables here.

A word followed by dice starts a named part of the roll, so a damage such as `1T6+1 sb: +T4` shows the skadebonus
dice on their own (`sb:`, with its colon added when it has none). A name of several words, or one that might be
read as dice or a formula, goes in quotes, and shows as written: `"Three d6:" 3d6` or `'Attack' d20+5`.

The dice are rolled on the server, and the log lists every roll with who rolled it, what they rolled, each die that came
up and the total, newest at the bottom. More than 10 dice of a kind rolled together show as their sum (`40d6: 143`);
click it to see each die. Dice that are dropped, explode or are counted as successes are always shown. The same roll
made again within 5 seconds goes under the same heading, with its own total. Tick **Hidden from players** (GM) or **Only
to the GM** (players) to roll secretly: then only the GM and the one who rolled see it, marked with a slashed eye. The
GM can also tick **Roll for all PCs**: the dice are then rolled once for each PC on the shown map, and the log lists the
results one PC per line, sorted by name; all PCs together roll at most 2,000 dice and numbers at once. When the map is
hidden from the players, the log, which they read too, calls a PC they see on no other map by its player, such as
"Alice's PC".

You can make ten rolls as fast as you like, and then about four a second; after a few seconds without rolling you have
all ten again. Every kind of roll counts, and **Roll for all PCs** counts as one. To roll several dice in one go, type
`3d20` for their sum, or `d20 d20 d20` for three separate results.

Each roll shows when it was made, as **19:02**; point at the time for the seconds, and the day when it was not today.
The log shows the campaign's last 200 rolls, also after the server restarts, and after four hours without a roll a
line with the day and time (**Today, 19:02** or **Sun 20 Dec, 19:02**) parts one session from the next. Older rolls
are in [Past sessions](#past-sessions), which a link at the top of a full log opens. Rolls in the
[player view](#player-view-gm), seen only by game masters, are not kept.

#### Rolling from a sheet

A click on a sheet rolls what it shows, in the Sheet section and the sheet window alike: a **stat's name** rolls a
test of the stat, a **skill's name** a test of the skill, a **weapon's name** an attack with its skill, and what a
weapon **does** (its damage, `1D8+1` or `1T6+1 sb: +T4`) rolls the damage. Only a weapon that is on rolls, and the
sheet designer's preview rolls nothing. The GM may roll from every sheet, a player from those of the PCs they control.
The PC/NPC list rolls too: with a stat or skill shown in front of the rows (**Show a stat, skill or resource**, under
the turn bar), a click on a PC's or NPC's value rolls it from that one's sheet, as a click on its name on the sheet does.
The server reads the value from the sheet as it shows it now, with the stat's temporary change and the gear that is
on, and rolls the campaign's [tests](#tests-gm): with the defaults d100 under a skill, or under five times a stat. The
log names the PC/NPC rather than the one who clicked, says what was rolled (**Dodge 40**, **Sword damage**), and
shows the dice, what they were compared with and **Success** or **Failure**, with the level reached first, such as
**Special, Success** or **Fumble, Failure**. A PC the players see on no map is called by its player there ("Alice's PC"),
as in a roll for all PCs, a rest and a change of its resources. A roll from an NPC's sheet is hidden from the players; the GM can show it
to them later with the slashed eye on the roll in the log (**Show to players**).

When the campaign's tests have [difficulties](#tests-gm) or read a modifier, a **right-click** on a stat, skill,
weapon or shown value (or **Shift+click**, or the menu key) opens a ring of them around the pointer, as the states
ring opens around a token: a click on a difficulty rolls the test that way. Resting on one shows the modifiers −5 to
+5 outside the ring, and a click on one rolls with it too. The arrow keys go round the ring, Enter rolls and Escape
closes it. The log names what was not the default: **Lyssna 13, Svår, −2**. Without difficulties or a modifier,
there is nothing to choose: a right-click (or Shift+click) rolls the test as a click does.

The GM can also roll the random tables (see [Random tables](#random-tables-gm)) without leaving the board: open
**Random tables** at the bottom of the Dice section, pick one of your tables or forms (grouped by project) and press
**Roll**. A table that reads variables has a **Variables** field, as on the Tables page, with a hint of which (see
[the table format](#the-table-format)). The result shows below it as text, with the attributes collected along the
way, the newest first (the last five); only the GM sees it. A form that makes a PC, NPC or object, or a table whose rows
have such forms filled in (see [the table format](#the-table-format)), has the buttons **New on Map...** and **Add to
Map** with its result, as on the Tables page. The table picked is remembered in your browser.

### Past sessions

The book beside the pin on the **Dice** heading (**Past sessions**) opens the campaign's earlier sessions, the latest
first, with their rolls, fights and recaps. Rolls and fights are kept for a year; [recaps](#recaps) as long as the
campaign. Each session is a row: **Sun 20 Dec, 19:02–22:40 · 84 rolls · 2 fights**, with a mark when it has a recap.
A [planned session](#planning-sessions) is one from two hours before it starts to two hours after it ends, listed
with its note even when nothing was rolled (**Sun 20 Dec, 19:00 · no rolls**); the rest is split where four hours
went by without a roll or fight.

Click a session to see its log in time order: the rolls, and each fight with its rounds and the rolls made in it,
headed **Fight on Crypt level 1 · rounds 1–4** (the map is named only when the players can see it now; otherwise
**Fight · rounds 1–4**). Everybody sees what they saw at the table: a player not the GM's hidden rolls, nor what only
the GM knew of a fight: for them it starts and ends with what they saw of it. The GM sees all of it, the hidden rolls in
gray.

- **Copy** puts the session's log on the clipboard as text (Markdown), to paste in Discord or your notes, and
  **Download (.md)** saves it as a file named after the campaign and the day. Both hold what the players saw, and are
  dated by it: with nothing in them, by the planned start, or by no day at all. The GM can tick **Include hidden
  rolls** to have theirs too.
- **Write a recap…** (GM) makes a recap of the session, see [Recaps](#recaps); with one written, **Read the recap**
  opens it.
- The trash can (GM) deletes the session's log, its rolls and fights, at once (a recap stays); the notice's **Undo**
  brings it back for a while. A fight still going on is not deleted. The rolls go from everybody's Dice log too.

## Campaign settings (GM)

The **Campaign** page (**Campaign** in the top bar) has what is set up for the whole campaign: its name and picture, its
Discord channel, its [tools on the board](#tools-on-the-board-gm), how thick walls and doors are drawn (**Walls and
doors**, while the campaign has Walls), how large [token pictures](#token-pictures) are made, the safety card, its files, its **Game System** (under **Character** the attributes, derived values, skills and stats,
then distances, gear, hit points, initiative, the sheet layout, PC/NPC states and tests: what the Game System file
carries), and its creatures and table projects. Each user's own preferences are on the Settings page.

### Token pictures

A picture uploaded for a PC, an NPC, a creature or the party on a travel map is made smaller in your browser before it
is sent, so that the board loads quickly for everybody. **Size of new token pictures** sets how small: **128 × 128**,
**256 × 256** (the default) or **512 × 512** pixels, which suits large creatures. A picture that is not square keeps its
proportions, and its shorter side gets the size. The file becomes a WebP, or a JPEG or PNG where the browser cannot write
WebP.

A notice says how much smaller it got, such as "Picture made smaller: 1.4 MB to 18 KB.", and **Use the original** in it
puts the picture on as it was, unless its file is larger than 2 MB. Pictures that are small already are sent as they are,
and so are animated ones. So are pictures from the image library or a ZIP of token images, and those from the
[Token maker](#token-maker), which have a size of their own. Pictures already in the campaign stay as they are.

### Large pictures

A large picture uploaded for anything else is written as a smaller file in your browser before it is sent: one over 1 MB
for an object, a floor, a handout or the campaign's picture, and one over 5 MB for a map or to paint a travel map over.
It keeps its size in pixels, so what you line up with it fits as before. The file becomes a JPEG, or a WebP when parts
of the picture are see-through. Safari cannot write a WebP, and sends such a picture as it is.

A notice says how much smaller the file got, and **Use the original** in it puts the picture there as it was. For a map
that works until you move or scale the picture or change the board's size. Like any new picture of a map, the original
starts the players' explored fog anew. A picture that would hardly get smaller is sent as it is, and so are animated
ones, those from the image library and those in a ZIP or map file.

### Choosing how a picture is uploaded

To crop a picture or choose its size yourself at each upload, turn on **Show the picture tool when I upload a picture**
on the **Misc** tab of the settings page (off by default; kept in your browser). A dialog then opens when you have
chosen a file with **Upload...**:

- **Crop** it as in the [Picture tool](#picture-tool), in any proportions or as a square. For a token a faint circle
  shows what the board will show of it.
- **Size:** for a token 128, 256 or 512 pixels along its shorter side, starting at the campaign's size; for anything else
  a percentage of the crop. For a map the dialog says how many squares wide it gets. The size of the file is shown below.
- **More** holds the format and the quality.
- **Use this** uploads the result. If you change nothing, that is the same file as without the dialog. **Use the
  original** uploads the file as you chose it (a token's only up to 2 MB), and **Cancel** uploads nothing.
- Untick **Show this at every upload** to turn the setting off from there.

It does not open for a ZIP or map file, a picture from the library, or one that moves. Nor does it for **Make smaller** on
the [Pictures page](#the-campaigns-pictures), which never crops: to crop a picture the campaign has, use the
[Picture tool](#picture-tool) and add the result as a new picture.
Should the dialog not load, nothing is uploaded, and a notice says so: reload the page, or turn the setting off.

### Name

The GM can rename the campaign later: double-click its name at the top of the board, change it under
the **Campaign** page (**Campaign** in the top bar), or choose **Rename campaign...** in the **...** beside **Enter**
under **Your campaigns** on the front page. Everybody in the campaign sees the new name at once.

### Deleting a campaign

The **...** beside **Enter** under **Your campaigns** on the front page has **Download campaign**, which saves everything in
the campaign as one file, and **Delete campaign...**. Only the campaign's owner has them: another GM of
it asks the owner, whom the row names, or an admin when it has [no owner](#owner-gms-and-players). On a server where
nobody signs in, every GM has them.

Deleting moves the campaign to the trash for 30 days (the server may be set to another time, which the dialog says). The dialog says first who else is in it, who of them is on the board
now and which session is off. From then on nobody in it can open it, its invitation code and its links don't work, and
nobody is reminded of its sessions; whoever is on its board is told that it has been deleted. To let the group play on
without you, [offer the campaign to another GM](#giving-a-campaign-to-another-gm) instead.

**Undo** in the notice brings it back, and so does **Restore** under **Trash**, folded below your campaigns while anything is
in it: everything in the campaign is as it was, for everybody, with the same invitation code, links and planned sessions.
**Delete for good...** there doesn't wait for that: it takes everything in the campaign from everybody in it (maps, PCs and
NPCs with their sheets, pictures, notes, handouts, logs and planned sessions) and can't be undone. It has **Download
campaign first**, and with anybody else in the campaign, type **delete** to confirm. A campaign that an admin of the server
deleted is marked so, and only an admin restores it.

### Archiving a campaign

**Archive campaign** in the same **...** menu, which everybody has, moves a campaign you don't play now out of the way on your own
front page: to **Archived**, folded below the others. Nobody else sees a difference, and you are still in it: you can enter
it from there, and the line says when an archived campaign has a session planned. **Move back to your campaigns** in its menu
takes it back.

### Leaving a campaign

**Leave campaign...** in the **...** menu takes you out of a campaign for good. Your characters stay in it, with the Game Masters,
who are told if they are on the board. To come back you need a new invitation, and a GM gives you your characters again;
if you only want it off your list, archive it instead. The owner can't leave: first another GM accepts the
campaign ([Giving a campaign to another GM](#giving-a-campaign-to-another-gm)), or the owner deletes it. When a campaign without an owner
loses its last GM, its planned sessions are called off, and an admin can make one of the players its owner. On a server where nobody signs in,
the only GM can't leave. When many who had only just
joined have left a campaign within the hour, somebody who has only just joined too is asked to try again later; a member
of longer always leaves.

### Game System and campaign files

The campaign's files are under **Files** on that page: **Download System** / **Upload System** (under **Game System**)
for everything under **Game System** below them: the PC/NPC states, hit points, stats, derived values, resources and
rests, initiative, tests, distances, the lengths of time (a round, a turn, each rest), skills, gear and sheet layout (to reuse in another campaign; uploading replaces them, and what the
file leaves out is emptied, but for the hit location tables PCs, NPCs or campaign creatures use, which are kept after
the file's tables, while there is room for them; the question and the notice name them), and **Download campaign** for everything in it,
pictures too (a backup, or to move it to another server; for the campaign's owner when it has one).
**Import as new campaign** makes a new campaign from such a file, with you as its game master, and offers to open it;
the campaign you are in stays as it is. Why a file was refused (a game system file is not a campaign file) is told
in a notice; a campaign imported is told below the button, with its invitation code and **Open it now**, until its X
puts it away. **Download System** opens a Save dialog to pick the folder and the file's name
(in Chrome and Edge; other browsers download it as they do any file).

### Picture

The campaign's **Picture**, also on the Campaign page, is shown with it under **Your campaigns** on the front page of
everybody in it: **Use the picture of a map** picks one of its maps' pictures, and **Or another picture** uploads
one, or takes one of the campaign's or the image library's; the trash can takes it away. Players see it even when
it is the picture of a map they have not been shown. Without one, the campaign shows a die.

### The campaign's pictures

Every picture the campaign has uploaded stays with it until it is deleted, also when nothing shows it any more. The
**Pictures** row under **Files** on the Campaign page says how many there are, how many are unused and how much room
they take, and **Manage pictures** opens them on a page of their own (also from the **Pictures** column of
**All campaigns**, for admins). **Campaign** at the top leads back.

The page has a tab for each kind (**Backgrounds**, **Tokens**, **Objects**, **Floors**, **Handouts**), each with how
many it has; it opens on the kind shown last. The pictures are shown as cards in their folders (click a folder to open
it), each with its size in pixels and its file size. A picture nothing of the campaign shows (no map, token, object,
floor, handout or campaign creature, nor the campaign's picture) is marked **Unused**. Textures that come with the app are never unused.
**Search names and folders** finds the pictures with every word you type in their name or folder, and **Sort** orders
them by **Name**, **Newest** or **Largest**.

Click a picture to see it larger beside the cards, with its folder, kind, size in pixels, file type and size, and the
day it was added; a picture whose file other pictures show too says how many (the campaign keeps each file once). Under
**Where it is used** it lists, map by map, what shows it: the map's background, its tokens, objects, floors and the
objects' pictures over the tokens, then the handouts, the campaign's creatures and the campaign's picture.
A map the players have not been shown is marked (hidden). Change the name in the box and press Enter (Escape puts it
back). **Delete picture** is there only when nothing shows it; otherwise the pane says what does, to change or delete
first.

**Unused only** shows only the unused pictures of the tab; the tabs then count those. **Delete N unused...** deletes
the unused pictures shown, after showing them and how much room it frees. Search first to delete fewer. Deleted
pictures do not come back (**Download campaign** keeps a copy of everything); a picture something started to show in
the meantime is kept, and the page says so.

**Make smaller**, beside a picture that is larger than it would be uploaded today, gives it a smaller file, which takes
its place everywhere, also on boards that are open: a picture only tokens show gets the size the campaign has for them,
any other keeps its size in pixels, so that a map still lies as it did and a handout can still be read. The original
stays as an unused picture, its name ending with "(original)", until you delete it, and **Undo** in the message puts it
back. **Make N smaller...** does the same for all the large pictures shown that are in use, one after the other;
**Stop** ends it after the one under way. Room is freed once the originals are deleted. Pictures that move stay as they
are.

**Add pictures** (the campaign's GM) adds pictures from your computer, several at once, as the kind the tab shows. Large
ones are [made smaller](#large-pictures) as at any upload, without the picture tool asking; a picture the campaign has
already, under the same name, is not added again. They go in one after the other: **Stop**, or leaving the page, ends it after the one
under way, and those added stay. A message says how many were added, and which files were not. Until something shows
them they are marked **Unused**, so **Delete N unused...** would take them too. To add a whole ZIP file, use **Import
token images (zip)**, for tokens only.

**Merge duplicates** joins the pictures that are the same picture more than once (the same file, name and kind, such as
a token uploaded twice before files were kept once) into the oldest of them, and whatever showed the others shows it;
it is there only when there are some, with how many would go. On the **Tokens** tab, **Import token images (zip)** adds
every picture of a ZIP file (up to 100 MB), the folders in the file becoming picture folders, and says how many were
already there; **Token maker** opens the [page that makes tokens](#token-maker) of your own pictures. A picture may be up
to 16384 pixels wide and high, a GIF or an animated one up to 4096, wherever it is added. Only the picture
itself is kept: what its file says besides, such as when and where a photo was taken or the text a program wrote in it,
is left out of a PNG, JPEG or WebP, and a phone's photo (JPEG) loses its extra brightness (HDR) and any film with it.
Its color profile is kept, which may name the screen or program it was made for. A damaged picture that was added before
the game did so, and whose size it cannot read, is as it was added.

### Discord (GM)

Connect your group's Discord channel, and the game posts there: that the session is starting, the sessions you plan,
reminders before them, handouts, and whose turn it is when that player is away. The **Discord** section is on the Campaign page, above Files; its heading says whether
a channel is connected, also while it is folded. (It is not there when the server has Discord turned off.) Once a
channel is connected, **Set up** beside **Announce on Discord** in the board's People box opens the page at it.

To connect a channel you need its _webhook_, a link that lets the game post in it:

1. In Discord, open the channel's settings (the gear by its name), then **Integrations › Webhooks › New Webhook**. No
   Integrations there? Ask whoever runs the Discord server to make one and send you its link privately.
2. Name it after your campaign if you like, and press **Copy Webhook URL**.
3. Paste it in the section and press **Connect**.

The game asks Discord about the link before it keeps it, and says why when Discord does not know it (it was deleted,
or cut short when copying). To post in a thread of the channel, add `?thread_id=` and the thread's id to the link.
Anyone with the link can post in the channel,
so the game keeps it on the server: players never see it, the section never shows it again, and it is not in campaign
files (a campaign imported from one has no channel).

Once connected, the section says which webhook the game posts as, and when it last posted or why its last try failed.
**Send test message** posts one saying what will be posted, **Change link** takes another link in place of this one,
and **Disconnect** posts nothing more and forgets the link. When Discord answers that the webhook was deleted, the game
stops posting: the section says so in red and shows the steps again, the People box says so in place of **Announce on
Discord**, and the GM gets a warning in the row at the top of the board until they dismiss it. **Connect a new
webhook**, in both, opens the section. Make a new webhook in Discord and connect it to post again. When Discord does not answer, or asks to wait, the game tries again for a
while (a few seconds for a test or an announcement, minutes for the rest) before it gives up on that message.

What is posted:

- **The session's start**: **Announce on Discord** in the board's People box posts that the campaign is starting, with
  a link to the game, and mentions the players who are not on the board yet. Afterwards the button says **Posted in
  Discord** for a few minutes, so nobody posts it twice.
- **Handouts** (tick to post): when you **Open for players** a handout for all the players, its title is posted with a
  link to the game. Its picture and text stay in the game, and a handout for chosen players is not posted. A
  [recap](#recaps) is posted with its text instead, the first time it is shown to all the players, when its own
  **Post in Discord when revealed** is ticked (as it is to begin with when this is).
- **Turns** (tick to post): in a fight, when it has been a PC's turn for 10 seconds and its player is away from the
  board (their tab in the background, gone, or they said they are away), the turn is posted with the round, mentioning the player. Only while a
  session is on (some player is on the board), once for each turn of a round, and never for NPCs or on a hidden map.
- **Planned sessions**: a session you plan, move or cancel, when you save it with **Post in Discord** ticked
  ([Planning sessions](#planning-sessions)). Its time is in Discord's own format, so each reader sees it in their own
  clock. A player saying they can't make a session, or can after all, is always posted.
- **Reminders** (choose under **Before a planned session**): the day before a session, at the hour it starts (the
  default), two hours before it, both, or none. A reminder names the campaign, links to the game and mentions nobody.
  It never comes after the session has started, and none comes right after the session was planned or moved, which
  the players were just told of.

A player who signs in with Discord is _mentioned_ (Discord pings them); the others' names are written instead. The
section lists who is which. Rolls are not posted.

### Admin tools (admin)

Admins find **All campaigns** and **Manage users** in the menu with their name at the top right of the home page; both
pages have a button to the server's **Limits**. The **All campaigns** page lists every
campaign on the server, to rename, download, delete (it asks as for [a campaign of your own](#deleting-a-campaign)) or
give to another owner, and imports campaign files. Its **Trash** lists every deleted campaign, to restore or delete for
good; one that an admin deleted, its owner sees in their own trash but can't restore.

Campaigns without an owner come first, with the day their owner left, and the link in that menu says how many there
are, as in _All campaigns (2 without an owner)_. An owner who deletes their account can leave them to the group; admins
who signed in with Telegram get a message then. **Download** shows you what is in one, **Give to...** makes somebody its
owner (yourself too: you come first in the list, marked _You_), and **Delete...** deletes it.

**Change...** beside a campaign's owner lists the approved users, those in the campaign first; type a part of a name or an
email to find one. The dialog says what the change does before you make it: the new owner becomes a Game Master of the
campaign (somebody not in it joins it as one), and the owner until then stays as a Game Master. To take it back, give the
campaign to the earlier owner again.

A campaign's **Pictures** column there tells how many pictures it has, and leads to its Pictures page (see
[The campaign's pictures](#the-campaigns-pictures)), back to **All campaigns**. A campaign keeps a file once, however
often it is uploaded: the same file uploaded again under its name is the picture it has, and under another name (or as
another kind) it is another picture showing the same file. Deleting a picture deletes its file with the last picture
that shows it.

## Maps

A campaign has one or more maps, shown as **tabs** along the top of the board:

- ![Map tabs along the top of the board: a shown map, and a hidden one with its crossed-out eye](help/map-tabs.jpg "small")
  Click a tab to look at that map. Tokens, drawings, walls, doors and fog belong to one map; [what players may
  do](#what-players-may-do) (which PCs they move, adding PCs, drawing) applies to the whole campaign, while each map
  has its own **Fog of war**, **Light** and **Turns and states**, in the Map section. The browser
  remembers the map you look at in each campaign, so coming back to the board (from the tables, the object
  generator or settings, after a reload, or in another tab) shows the same map again.
- **+** adds a map (it opens straight away). Double-click a tab (or press F2 on it) to rename it; its trashcan deletes
  it and everything on it. A long map name is cut short on its tab: hover the tab to read it whole.
  A campaign always keeps at least one map and has at most 20.
- Drag a tab onto another one to move it there (GM only), or press **Alt+←/→** on the focused tab. The players see
  the new order right away.
- The eye on each tab, after its name (GM only), **shows or hides the map for the players**: open while they see it,
  crossed out in yellow while it is hidden, as hidden things are marked elsewhere. A new map starts hidden, except the
  first map of a campaign. Players only see the tabs of revealed maps; a hidden map is never sent to them, so its
  tokens and walls cannot be found by inspecting the browser. Hiding the map a player is looking at switches them to
  another revealed map. If no map is revealed, players see an empty board with a hint.
- Each map's token positions, fog and exploration are kept when you switch between maps or hide them.
- **The Map section** (GM only) holds the shown map's settings in this order: **Background**, **Fog of war**, **Light**,
  **Grid**, **Size**, **Scale**, **Dyson hatching**, **Turns and states**, **Placement areas** and **Map file**. Each
  folds under one line that says how it stands, such as **Size** 44 × 18 squares: click the line or its arrow to open or
  fold it, and the browser remembers it so. Until then **Background** is open, **Fog of war** and **Light** are open
  while they are on, and the rest is folded. Their boxes are on the line itself, **On** for fog of war and **Dark** for
  light, to switch them during play without opening them; the PCs who see nothing under the fog are named under the
  line, folded or not.
- **Background:** the **Background** group under **Map** (GM only) starts with the map's picture as it is now: a small
  copy of it with its name, or **No picture** (the board then shows its color). Under it are the ways to get one,
  each making the picture the map's in place of the one before: **Upload...** takes a file from your computer (or
  a map file: see below),
  **Library...** opens the [image library](#image-library), **Generate...** the
  [background generator](#background-generator), and **Search this campaign** finds the pictures the campaign
  already has. A new picture starts at its natural size at the top-left corner, and the board takes its size.
- **A map file with Upload...:** **Upload...** under **Background** also takes a DD2VTT (Universal VTT) file or a
  RemoteRPG map (`.rrpgmap.zip`). Either becomes a new map, as with **+** beside the map tabs (a DD2VTT file asks
  first what to take from it); while the map shown has nothing on it (no picture, walls, drawings, objects, floors,
  notes, PCs or NPCs), the new map takes its place and the empty one is removed. A map with anything on it is kept.
- **Undo of a picture:** a new picture, and the trashcan after the picture's name (which asks first; the board keeps
  its size), each give a notice with **Undo**, as Ctrl+Z (Cmd+Z on a Mac) does: it puts back the picture before, lined
  up as it was, and the board's size and corner, with what the PCs had explored on it (a new picture starts the fog
  over); what they see is worked out from where they stand now. Once the fog started over since (**Reset
  exploration**, an imported dd2vtt map, another picture or another board size), it starts over again instead. A
  picture deleted from the campaign meanwhile does not come back; the rest does. As other undos, only for the one who
  did it, for 30 minutes and until the server restarts.
- **Generated background:** **Generate...** in the **Background** group (GM only) opens the
  [background generator](#background-generator) in this tab, for the map shown, to make a picture of the ground
  instead of uploading one; its **Use as the map's background** makes it the map's picture. While the map's picture
  is the one made there, it says **Made with the background generator** with **Edit...**, which opens what it was
  made from (as **Generate...** does too).
- **Board color:** last in the **Background** group (GM only), the color of the board, dark gray by default. It fills
  the board and the surrounding space, so it shows wherever the picture does not cover. It is per map, shown to
  everybody and kept in campaign archives. The five colors offered in its picker are the **Background palette** on the
  **Maps** tab of the settings page.
- **Adding maps:** press **+** after the map tabs (GM only). Choose **Blank map**, **Import RemoteRPG map...** or
  **Import DD2VTT map...**. Each adds a new map, hidden from the players and last among the tabs, opens it, and leaves
  the other maps untouched; show it with the eye on its tab. An imported map is named after its file. One file is
  imported at a time: the import items wait while one uploads.
- **Exporting a map:** the **Map file** group at the bottom of the Map section (GM only).
  **Export map...** asks for a format. **RemoteRPG** (`.rrpgmap.zip`) holds everything on the map and its settings, with the
  pictures it uses: also what is hidden, secret doors and the notes' GM text, so mind whom you give it to. NPC tokens and
  PC tokens are included as you choose, without character sheets and owners; the fog the players have explored and the
  turn never are. A RemoteRPG archive's NPCs are hidden, its tokens become new characters, and states the campaign does
  not have are dropped.
  **Universal VTT** (`.dd2vtt`) is for other virtual tabletops: a picture with the floors and the revealed objects painted into it
  (hidden objects, roofs and drawings as you choose), walls, doors, windows, and objects that block the view as
  obstacles (also hidden ones that show nothing, as those of an imported file), and the lights that are lit. The format has no objects, tokens or notes, no darkness, and no secret doors (one not yet found becomes a wall); it does not
  tell open doors from closed ones, and a window in it can always be looked through. More pixels per square give a sharper, larger file.
- **Importing a map (dd2vtt):** **Import DD2VTT map...** in the **+** menu after the map tabs (GM only) reads a map in the
  Universal VTT format, as Dungeondraft and other map makers export it (`.dd2vtt`, `.df2vtt` or `.uvtt`, up to 100 MB),
  or a zip with one such file in it, as a new map, leaving the other maps unchanged. A file that cannot be used
  leaves no map behind, and the notice says why. The new map gets its picture, scaled to fit the grid, its board size, its walls,
  its doors, its windows (the openings the file says can be seen through, as open windows) and its [lights](#light-and-darkness).
  A dialog asks whether the **obstacles** (pillars, furniture) and **lights** come too, and which **wall color** to use.
  Lines with very many points, such as the walls of caves, are simplified a
  little where the map would get more than 2000 walls. The file has only the outlines of its obstacles, so each becomes a
  hidden, locked object named Obstacle that shows nothing itself (the picture does) and blocks the view: a rectangle or
  a round one as **Blocks vision** does, one of any other shape with walls of its own. Where the map has no room for more
  objects (500), the obstacles left are plain walls.
  Each light becomes a hidden, locked object without a picture, and the map is made **Dark** when the file has lights and
  little other light; **Picture already lit** is as the file says. To take the import back, delete the new map.
- **Grid:** the **Grid** group under **Map**, above **Size**, starts with the grid's shape, **Squares** or **Hexes**,
  and for hexes **Flat top** or **Pointy top**: pick the one your picture has (see [Hex maps](#hex-maps)). Under it
  are **Token placement**, **Walls stop players' tokens**, the **Show grid lines** checkbox, **Grid opacity** and
  **Grid color**. **Walls stop players' tokens** keeps the tokens the players drag from crossing walls, closed doors
  and windows (see Walls stop players' tokens in the table above); new maps have it on, maps made before it off, and the GM's own
  drags pass unless you take **Move, walls stop** in Play. While it is on, **Players' tokens go round walls** under it lets a dragged token find the shortest
  way round the walls the player knows of (see Going round walls in the table above); it is on until you untick it. **Token placement** (Free, Half or Grid) says where everybody's tokens land on this map when let go, as
  under Move a token in the table above; it works whether the grid lines show or not, as a picture with its own grid
  wants snapping too. The rest are grayed out while Show grid lines is unticked. The **Show grid lines** checkbox (GM only) shows or hides the grid's lines over the picture, for the
  GM and the players, per map. It is on by default. Untick it when the picture already has its own grid; tokens still snap to it. **Grid color**
  sets the color of the lines (white by default); pick one that stands out on your picture. The five colors offered
  in its picker are the **Grid palette** on the **Maps** tab of the settings page.
  **Grid opacity** is a slider (5-100%, 50% by default, per map) that makes the lines fainter or stronger. On top of
  that the grid fades out by itself when you zoom out: it is fully shown at about 32 pixels per square and gone below
  about 6, so a zoomed-out board is not covered in lines.
- **Scale:** the **Scale** group under **Map** (GM only) says how long a square of this map is, **1 square = 1 km**, for
  a map of another scale than the campaign's (a land, a ship's deck). The fields show the campaign's square (see
  [Distances](#distances-gm)) until you change one; the change is saved when you press Enter or leave the field.
  **Campaign's** gives the map the campaign's square again. The ruler and dragged PCs and NPCs measure by it, and the
  vision and light fields show their lengths in it. Under it, **Highest above the ground (squares)** and **Deepest
  below the ground (squares)** give the map room for PCs and NPCs to fly and to dive (see
  [Above the ground](#the-pcnpc-panel)), each with its length beside it: both 0 on a new map, which keeps everybody on
  the ground, as a note under them says. Highest counts where a PC/NPC's feet are, so a cave 3 squares high is 2; a
  minus typed in Deepest counts as the depth it means. Players and the keys stay within them; you may type any height
  in a PC/NPC's editor. When you narrow them, the PCs and NPCs that were within the old limits move to the nearest
  height within the new ones (those you put beyond the old ones stay where they are); a notice says which, with
  **Undo**, which puts the limits and their heights back.
- **Dyson hatching:** the **Dyson hatching** group under **Map** (GM only) holds **Hatch outside floored areas
  enclosed by thin walls**: per map, off by default, it hatches the rock along the outside of the thin walls on the board, for the GM and the
  players, as on Dyson Logos's dungeon maps and as the hand-drawn picture's hatching (see
  [Hand-drawn picture of the map](#hand-drawn-picture-of-the-map-gm)): a band about half a square wide, its outer edge
  ragged, filled with clusters of short parallel strokes. **Hatching color** picks the color it is drawn in, on the
  board and in the picture (the five colors offered are the **Wall palette**); until one is picked, each cluster is in
  the color of the wall it lies along, and **Walls' colors** goes back to that. Both are grayed out while the hatching
  is off, and are kept with the map, also in map files and campaign archives. The floors tell the rooms from the rock:
  a thin wall is hatched on its side without floor, where its other side has one. So a map without floors has no
  hatching, nor do medium and thick walls: lay the floors with **Floors** › **Fill a room**. Each viewer's board draws it from
  what they know of the map, so the players' hatching lies along the walls they have explored, on the side where they
  know no floor; it shows over the fog, as walls do, and gives nothing away: a secret door they have not found is a
  plain wall to them, and the room behind it is rock until they find it and look in. It fades out when zoomed far
  out, as the grid does, and is drawn a part at a time on a large map.
- **Fit to the grid:** under the picture in the **Background** group (GM only, once the map has a picture), folded
  under one line that says how many squares wide the picture is and its scale (**Fit to the grid · 30 squares wide ·
  100%**). It opens by itself for a picture uploaded, taken from the library or found in the campaign, which most
  often needs lining up, and while the grid is being lined up; it is folded for each map shown. It holds **Line up the
  grid...**, then the width and the scale, the scale's slider with **Fit the board** under it, and the position,
  below.
- **Image scale:** in **Fit to the grid**, **Width in squares** shows how many squares wide the picture is at the
  current scale; type the number of squares the picture should cover and the scale follows (70 × squares ÷ the
  picture's width in pixels). On a hex map it is **Hexes across**: how many hexes across, counted from middle to
  middle. **Scale (%)** beside it takes the scale in 0.01% steps, with a reset icon after its label for the natural
  size, and the slider under them scales the picture from 10% to 400% of its natural size, so the picture's own
  squares can be lined up with the grid (70 pixels per square at 100%). The picture grows or shrinks from its own top-left corner, everybody sees
  the change live, and the board size, tokens and fog stay as they are (**Fit the board** makes the board
  follow). Uploading a new picture resets the scale to 100%. One whose file is over 5 MB is
  [made smaller](#large-pictures) first, with as many pixels.
- **Image position:** the **X** and **Y** fields under **Offset (px)** in **Fit to the grid** (GM only) move the picture on the board, in
  pixels from the board's original top-left corner (negative values move it up or left; 70 pixels is one square).
  The position does not change when the board grows up or left. The reset icon after the **X** and
  **Y** fields puts it back at the original corner. Together with the scale this lets you put the picture's own squares exactly on the grid.
  Anything of the picture outside the board is cut off at its edge: **Fit the board** moves the board's
  edges around it, or enlarge the board with **Set size** if you need more room.
- **Fit the board:** under the scale's slider in **Fit to the grid** (GM only, once the picture has loaded), above
  it a line that says whether the board shows all of the picture: **The board fits the picture.**, or where it does not
  (**The picture is cut off on the right and bottom.**, **Board color shows past the picture on the left.**) and how
  large the board becomes (on a hex map in hexes across and down). The button makes the board the whole squares just
  around the picture as it is scaled and placed now, so all of it shows: its edges and its corner move, the picture and
  the grid it is lined up with stay where they are. A picture's edge a pixel or two past a square's counts as on it, so
  a lined-up picture gets no strip of board color; one that is not whole squares leaves a part of a square of board
  color at its edge. Growing happens at once; when the board's edge moves in past PCs/NPCs, objects, walls, floors,
  drawings or notes, or past what the PCs explored, a dialog names them first (**2 PCs and 14 walls end up off the
  board; what the PCs explored there is forgotten.**). Nothing placed moves or is deleted, and what was explored on the
  board that is kept stays explored. A picture too large for a board of 200 by 200 squares says how many it needs, and
  the button is grayed out: scale it down first. There is no Undo; **Set size** and **Fit to content...** change the
  board again (Fit to content crops it to the rooms once more). Everybody's view fits the new board.
- **Line up the grid...:** first in **Fit to the grid** (GM only, once the map has a picture) sets the scale and the position for
  you, for a picture with squares or hexes of its own. Click the middle of a square (or hex) of the picture near an
  edge, then the middle of one far away along a straight line of them (a row or a column of squares; for hexes, a line
  through their sides), and say how many apart they are; a guess at the present scale is filled in. The picture is
  scaled around the first click and moved so that click lies on the middle of the nearest square or hex of the map,
  and a notice says the new scale, with **Undo**, which puts the scale and the position back. A second click too near
  the first, or off a straight line, is asked for again. **Cancel**, Escape, another tool or another map stops it. On
  a picture whose squares or hexes are slightly squashed (some scans), line up along the longer side.
- **Board size:** every map has its own board size, 30 x 20 squares to begin with. In the **Size** box under **Map**, the GM enters **Width** and **Height** in squares (up to 200; on a [hex map](#hex-maps) in hexes, one cut off at the edge counting) and presses **Set size**. This works with or
  without a picture, so you can have a large empty grid. **Set size** can only grow the board. The 3 x 3 grid of
  buttons above it (**Keep in place**) picks the part of the board that stays in place: with the center (the default) it grows the same
  on all sides, with the top left the board grows right and down, with the bottom right it grows up and left, and so
  on. Only whole squares are added, so with the center picked and an odd number of new squares, the extra one goes
  right (or down). Growing never moves tokens, walls, doors, floors, drawings, notes or the picture, and walls stay on the grid.
  **Fit to content...** fits the board, by whole squares, to what is placed on it: PCs/NPCs, objects, notes, walls,
  floors and drawings, not the picture. It grows the board on each side where something sticks out past the edge, and
  removes whole rows and columns at the edges that have nothing in them (at least one square is always kept; a board
  with nothing placed on it is left as it is). A dialog first says the size it gives and asks to confirm: the picture
  is cut off at the new edges (it stays, and **Set size** shows more of it again), so a map picture larger than
  its rooms can be cropped to them. Uploading a picture sets the board to the picture's size (you can change it
  afterward); a picture larger than the board is cut off at its edge. Growing or shrinking keeps what the PCs have
  explored on the squares that remain (new squares start unexplored) and reveals nothing new; uploading a picture
  restarts the fog exploration of that map (its **Undo** brings it back, with the board as it was).
- ![A map's three placement areas: for PCs, for NPCs and for objects](help/placement-areas.jpg "mock small")
  **Placement areas (GM):** every map has three areas where new things are put, away from where the game is played (a
  new PC in the middle of the map would see what the players should not): **PCs** in the top left corner (8 by 2
  squares; with fog of war, only until there is a party to [arrive beside](#fog-of-war), unless you change the area), **NPCs** along the bottom left and **Objects** along the bottom right (2 squares high, half the board wide
  each; on a board under 16 squares wide both take the whole width). They follow the board when it grows or shrinks.
  To change them, press **Edit placement areas** in the **Placement areas** box under **Map**: the areas show on the
  board, tinted and labeled. Drag one to move it, or a corner to resize it; they snap to the squares and are saved as
  you go. **Reset** puts an area back where it started. **Done**, Escape, folding **Placement areas** or leaving the Map section hides them
  again. Only the GM ever sees them. Campaign downloads keep each map's areas.

### Hex maps

A map's grid can be hexes instead of squares: pick **Hexes** in the **Grid** group under **Map** (GM only), then
**Flat top** (hexes in columns, a flat side at the top, as on most overland maps; the default) or **Pointy top**
(hexes in rows, a corner at the top): the one your picture has. A hex is as wide across its flat sides as a square,
so every length keeps its meaning. On a hex map, read hexes wherever this help says squares. What differs:

- **Switching the grid:** under **Grid** placement the PCs and NPCs move to the nearest free hex (or square) in the
  same change, big ones onto the points where three hexes meet, never onto one another; a notice says how many moved,
  with **Undo**, which puts the grid and them back. Under **Free** nothing moves. Walls, objects and drawings never
  move. Map files and campaign archives keep the grid.
- **Token placement:** **Free** or **Grid**. Grid puts a token in the middle of a hex, one of 2 or 4 where three hexes
  meet. **Half** is not offered; a map on Half acts as Grid. On Free a line in the panel says how to keep the tokens in
  the hexes, and Alt while dragging lands a token in a hex. Placement areas put new PCs and NPCs in the middles of free
  hexes.
- **Sizes:** a token takes 1 hex (sizes ½ and 1), 3 (size 2), 7 (size 3) or 12 (size 4). In the fog of war a token
  is seen when the middle of any of its hexes is.
- **Measuring:** the Ruler and dragged PCs and NPCs count the steps from hex to hex, from middle to middle
  (**6 m** with **4 hexes**). There are no diagonal steps, so the campaign's **Diagonals** counts only heights there.
  Heights show only their length (**40 ft above the ground**).
- **Area templates:** the hexes caught are marked. A circle catches the hexes the Ruler counts within its radius;
  cones and lines the hexes at least half covered. There is no Square template, and 60° cones fit hexes best
  (**Cones** under [Distances](#distances-gm)). Templates start in the middle or on a corner of a hex (Alt:
  anywhere); a cone or line started in the middle of a hex starts at its edge, leaving that hex out. The Line of fire
  ends in the middles of hexes.
- **Walls, floors and grid lines** snap to the corners of the hexes and the middles of their sides. Selected walls and
  drawings move and paste by whole hexes and turn by 60° with Shift; an object dragged with Alt lands in the middle of
  a hex, on a corner or on a side's middle; the part eraser's Alt takes half a hex side at a time.
- **Size** counts the hexes the board shows, one cut off at the edge counting.
- **The hand-drawn picture** draws a pencil hex grid.
- **dd2vtt:** an import makes a map of squares, as the file's grid is; an export writes the map as squares, as the
  format has no hexes.
- **Lining up a picture:** **Line up the grid...** in the picture's **Fit to the grid** fits the board's hexes to the
  picture's, and **Fit the board** then makes the board just around it; the guide [Use a hex map picture](#/guide/hex-map-picture) walks through it.

### Travel maps

![A travel map: the party's marker, the way to a town and the card with how long it takes](help/travel-gm.jpg)

A travel map is a land of hexes that the whole party travels over as **one marker**, or in
[several parties](#several-parties) when it splits up. The players see the hexes the party
has explored, and of the rest only the rivers and roads along their edges, and the hex the party is in. Travel maps are being tried out (beta), so they are off until a GM turns on
**Travel maps (beta)** under [Tools on the board](#tools-on-the-board-gm). The guide
[Travel across a land](#/guide/travel-maps) walks through the first one. For a battle or a picture with hexes, use an
ordinary map with a [hex grid](#hex-maps) instead.

**Making one (GM):** press **+** after the map tabs and pick **Travel map...**. Give it a name, how many hexes across and
down (5 to 100), which way the hexes lie, and whether it starts as sea or plain. The size and the way the hexes lie
cannot be changed later. With a map you have already, add it under **Paint over a picture**: the hexes are shown over it,
and as many go down as its proportions give. If it has hexes of its own, count them across. A hex by its name on the tab
marks a travel map. It starts hidden from the players, as other maps do, and counts among the campaign's 20.

What belongs to a scene is not there: no objects, walls, floors, drawings, notes, fights or light, and PCs and NPCs are
not on the land but [in its parties](#who-is-in-a-party). Ping, the Ruler, Fit view, Handouts, Clocks, sheets and dice work as elsewhere.

**Travel** and **Paint**, on the left, stand in for **Play**, each with the **Ruler** and **Fit view**, which centers the whole
map in the window. Drag the map with **Travel**, or with the hand in **Paint**, to move it about.

**Painting (GM):** the **Paint** section, on the left. Pick what to paint, and under it how.

- **Land** paints a terrain (Sea, Shallow sea, Archipelago, Lake, Plain, Hills, Mountains, Peaks) and what grows there (from
  Grassland and Farmland to Desert and Ice) together. On water nothing grows but a **Reef**; on the islands of an
  **Archipelago** all of it does. **Leave as is** in either list paints the other alone, such as a forest over hills and plains.
- **Height** is for the hexes that are not as high as their terrain usually is, in meters. It is for show, and does not
  change how long a journey takes. The meters stand in the hexes while you paint it.
- **Rivers** run along the sides of the hexes. **Roads** go **Through the hexes**, from the middle of one to the next, or
  **Along the sides**: on the shore, or along a river, where the hex you begin in decides which bank the road stays on. A
  road that crosses a river does so over a bridge, but one that follows it does not: to change banks, draw a piece
  through the hexes. To join the two kinds, drag a road along the sides from a corner to the middle of a hex, or let go
  of it where a road through the hexes crosses it: a dot shows where it will end. You can begin at either place too.
  Every road makes traveling quicker.
- **Sites**: drag a site to move it, click a hex for a new one, and double-click one to open it. **Escape** calls a drag off.
- **Brush** paints as you press and drag, 1, 7 or 19 hexes at a time. **Fill** paints all the hexes that hang together and
  look the same, and **Pick up** takes what a hex has.
- **Erase** takes away: rivers, roads, or a site you click. Land is again what the map was made of, sea or plain, and a
  height the usual one. Hold the end-line key (Space by default) to erase with any of them, and let go to paint on.
- **A picture to paint over**, such as a scanned map, can be added when you make the map or later, at the bottom of
  **Paint**. The hexes you have not painted show it, and the slider from **Land** to **Picture** lets it through the others.
  **Fit the picture to the hexes** has **Line up the grid...**, for a picture with hexes of its own, its scale and place, and
  the way to replace or remove it. It shows only while you paint or put a site somewhere, and never to the players.
- **Ctrl+Z** takes back a stroke at a time. While you paint, the explored hexes are outlined.

**Sites:** a town, a cave, a temple, a shipwreck or another place, at most one in a hex. In **Travel**, click a hex and press
**+ Site**, or use **Sites** in **Paint** and click the map: in the middle of a hex, or near a corner for a
harbor on the shore or a town at a river's mouth. It goes in the hex you point at, which is outlined, also where a
site in a hex beside it stands at the same corner. **Sites** on the right lists them: a click brings a site into the middle
of the board and shows the way there, and a double-click opens it. **Move** in the site's window puts it somewhere else the same way, and so does dragging it with **Sites** in **Paint**. A road in
the hex reaches the site by itself. The site's window has its name, what
kind of place it is, a text for the players, a text only for the GM, and **Its own map**. The players find a site when its
hex is explored, unless it is **hidden**: then not even its hex tells them of it, until you click its eye in the list. A
site put in a hex that is explored already starts hidden, and one moved there from an unexplored hex is hidden too. A double-click on a hex, or on the site's sign, opens it.

**The party (GM):** click a hex in **Travel** and press **Start here**. Its name and its picture are under the
pen in **Parties**, on the right, and how many hexes around it are explored as it goes (0 to 5, 1 to start with) is under
**Exploring** in the **Map** section. **Place here** moves the party later on without a journey: no time passes, and no encounters are rolled.

**Traveling (GM):** click where the party is going. The quickest way there is drawn, and the card tells how long it takes,
how far it is, and when they arrive if the campaign keeps [in-game time](#in-game-time).

- **On foot** goes over land, quicker by road. **By boat** goes over water, archipelagos too, from one shore to
  another.
- **Travel** sends the party off, hex by hex, and the land around it is explored as it goes. **Halt** stops it in the hex it
  has come to; only the time so far passes. **Until nightfall** goes as far as it can before 18:00.
- When the party is there the time moves, the Dice log says so, and a notice has **Undo**, which takes back the journey, its
  hours and what it explored.
- The party travels only while the players see the map: until then, use **Place here**.
- What the party may meet on the way is under [Encounters while traveling](#encounters-while-traveling-gm).
- **Mark as explored** and **Mark as unexplored**, in **Travel**, show or hide hexes by hand.

**How long it takes** is under **Travel times** in the **Map** section: 2 hours for a plain hex or one by road, 1 hour
by boat and 10 km across a hex to start with, which the Ruler measures with too. Each terrain, and what grows there,
takes a percentage of that: hills take 150%, and a forest on hills 150% of 150%.

**Suggesting a way:** the players click a hex and press **Suggest this way**. Everybody sees the way, in the player's color, until the party
moves or two days have passed.
The GM finds it under **The players suggest**: **Show** brings it up, for the GM to **Travel**. Hexes the players have not
explored count as plain in it, as nobody has told them more.

**To a map and back (GM):** **Take everyone there**, on the card of a site with a map of its own or after an encounter, shows
that map to the players and takes everybody's view to it. Above the button, tick who is added to that map:

- **Add Ari, Bo and Tor to the map** is the party itself, ticked to start with. Whoever is there already is left out.
- **Add Orc patrol (4 of 6), hidden** is a party of NPCs in the same hex. Tick it when they are to be met there.

NPCs arrive hidden from the players, where new NPCs do (see **Placement areas** under [Maps](#maps)). Those at 0 hit
points or below stay behind, when the campaign keeps Total HP. A notice says how many were added, with **Undo**, which takes them
away again; the map stays shown. They all stay in their parties too. An NPC's lit light shines on a dark map though the NPC is
hidden: the tick says so.

**Back to the journey**, in **Play** on that map, takes everybody back to the travel map. Under it, **Add from the
parties...** adds those you did not take along.

**The players** see the explored hexes with their sites, the party, and how long a way takes. The rest is never sent to
their browsers: not what is in an unexplored hex (but for the rivers and roads it shares with an explored one, and whether
the party is in it), not a hidden site, not your own texts, and not the encounters. **Player
view** shows you the map as they see it.

![The same land as the players see it: only the explored hexes are there](help/travel-player.jpg)

**Parties**, on the right, has the party's sheets and its **Rest**: the PCs that players control, on whichever map they
stand, and whoever else you [add to it](#who-is-in-a-party). **Roll for all PCs** rolls for them too. In the Dice log, which everybody reads, a PC that stands only on maps you have
not shown the players is called by its player, such as "Alice's PC". Map files and campaign downloads take the land and its sites along; a map file leaves out what is explored and
where the party is.

### Several parties

The party on a [travel map](#travel-maps) may split up. The first party has every PC that is in no other. **Parties**, on
the right, lists them, and there the GM makes another:

- **+ Party** asks for its name and which PCs are in it. It starts in the hex of the first party. To move a PC later,
  pick another party beside its name; the trash can takes a party off the map, and whoever is in it is in the first again.
- **Click a party** to select it, or press **Select** on the card of its hex. The selected one is ringed on the map: it is
  the one that travels, rests, and goes where you press **Place ... here**. Meeting something, **Take everyone there** and
  **Back to the journey** are about the party on its way too.
- **Time:** the [in-game time](#in-game-time) is that of the party that has come furthest. The others are behind, as the
  list tells you, "2 hours behind", and what they do takes that time first, before the clock moves. **Wait** has a party stay
  where it is until it has caught up.
- **What they explore** is shared: every player sees all the players' parties and what any of them has explored. A player
  suggests ways for the party their own PC is in.

**+ NPC party** is for a caravan, a patrol or an enemy. You put it on the map with **Start ... here** and move it with
**Place ... here**; it keeps no time, explores nothing and meets nothing. The players see it only when you have opened its
eye, and only in a hex they have explored.

Adding, moving, waiting and deleting can all be undone. A map has at most 20 parties.

### Who is in a party

A PC that a player controls is in a party by itself. The GM adds anybody else: a guide, a hired guard, a PC whose player
is away, or the orcs of a patrol. Click the party in **Parties** and press **+ Add**:

- **+ From map** has PCs and NPCs of your other maps come along: tick them, or a whole map at once, and press **Add**. They
  are the same characters, with the same sheets and hit points, and also stay on their maps. Those in another party of
  this map move here.
- **+ PC** and **+ NPC** make new ones, with a picture, a **Count** and a form to roll as on any map, and **+ From file** reads
  a sheet file. They are on no map until you copy them to one with its own **+ From map**.

A party of NPCs takes only NPCs. A party holds at most 50, besides the PCs that players control.

- **Click a name** to open the sheet. The row has the hit points where the campaign keeps them, and a drop for who is hurt.
  The pencil changes the name, picture and the like, and for an NPC the party too.
- **The ×** takes somebody out of the party who is on another map as well, and stays there. Somebody who is on no other map has
  a trash can instead, which deletes them with their sheet. Both can be undone. Deleting a party of NPCs deletes those who
  are only in it.
- **What the players see:** the PCs of the players' parties, and an NPC there once you open its eye. They are never told who is
  in a party of NPCs, nor how many, even when they see its marker.
- **Rest** is for everybody in a players' party, the NPCs too. **Roll for all PCs** is for its PCs.

### Encounters while traveling (GM)

The party may meet something on its way over a [travel map](#travel-maps). Under **Encounters** in the **Map** section,
say where something may be met (**Anywhere**, a terrain, or what grows there), how likely it is in each hex, and which
table to roll on, from the [table projects](#table-projects-gm) linked to the campaign, or none, to make it up yourself.
The whole way is rolled as you press **Travel**, before anybody moves, and only the GM is told what is on it:

- **Stop there** takes the party to that hex and stops. You can then take everybody to a map for it.
- **Ignore it** goes on, as if nothing were there.
- **Cancel** leaves the party where it is.

## Rejoining

Players have no accounts, but each player gets a secret **rejoin key** that proves who they are:

- **Same browser:** the key is remembered in the browser (local storage, per invitation code). Closing the tab or the
  browser does not lose it. Entering the same invitation code again shows "Welcome back", fills in the name and gives the
  player back the same identity, including all their PC tokens. This also works for the Game Master (the button says
  "Rejoin as Game Master" when you enter the code of a game you ran). A guest on a shared computer picks **Forget me on this computer...** (in the menu
  under their name on the board), so that the next person who types the code joins as somebody new. **Back to home**
  forgets nothing.
- **New device, cleared browser data or after Forget me on this computer:** the campaign's owner opens **People** in the top bar and
  clicks **Rejoin link** next to the player and sends it to them privately (a player can make their own the same way).
  Co-GMs don't get the link: it lets whoever opens it in as that player. In a campaign without an owner, any GM
  can make it. Opening the
  link (`.../#/join/CODE?key=...`) and pressing **Join game** restores the player's identity on that device; the key leaves
  the address bar at once. Each link has a new key: the player's earlier links and the key kept by their other
  browsers stop working, though wherever they are playing they stay in the game.
- The key is only shown to the GM, never broadcast to other players, and the server keeps only a hash of it, so even a
  copy of its database cannot be used to come back as anybody. Treat a rejoin link like a password: whoever opens it
  becomes that player. Nobody from the server will ask you for one in a game, whatever their name says: an admin of the
  server has the [shield](#owner-gms-and-players) after their name. A link or key that does not match any player in
  that game simply joins as a new player.

## Random tables (GM)

**Tables** in the top bar (GM only) opens **Random tables**: projects of tables to roll on, apart from any
campaign. The players never see them.

- **Projects** belong to the account you signed in with to host (without a sign-in, as in
  development, every GM shares one local owner). You can have 100, unless the server's admins have set another
  limit; tick **Public** to let every other GM use and download a project, read only. **Public projects** finds other
  GMs' public projects by name, description or GM.
- In a project, the **tables** and then the **forms** are listed on the left, each in alphabetical order as your
  browser's language sorts it (in Swedish, å, ä and ö after z) and with numbers by value (`Room 2` before `Room 10`).
  Each list's heading says how many it has and stays in sight while the list scrolls under it; **New** beside it opens
  a name field there (Enter adds, Escape closes), and the new table or form opens, scrolled into view (as does the one a
  link opens). **Upload** adds table files (`.json` or `.json5`, the format of the magic-item project, or a ZIP of
  them; tables that exist are replaced after asking), and **Download** / **Download all** write them back.
- **Search tables and forms**, above the lists, shows only those holding every word typed, ignoring case and anywhere
  in a word (`alv` finds Blodsalv): first those whose name starts with it, then those whose name or label holds it (a
  form's name is its file name, or the name it gives its NPCs), then those whose text does (a form's own text; a
  table's rows, attributes and sub-tables), each with the line found under its name. The headings say how many were
  found (`Forms · 9 of 57`). Enter opens the first found; Escape, or the × in the field, empties it. When nothing is
  found, **New table "…"** and **New form "…"** offer what was searched for as the name (not while the search asks
  for a label).
- **Labels** say what kind of thing a table or form is, side by side rather than in folders: one can carry several
  (Halvalv is both Människor and Älvfolk), and a label is the same whatever its case. When some carry labels, the
  **Labels** list above the tables shows them with how many carry each. A word in the search finds a label as it finds
  a name, by its beginning too (`människa` finds Människor: the 14 human races and cultures, each with `Label:
Människor` under it, then dvärg and rese, whose text has the word), and the list keeps only the labels it finds
  (it shows 500 at most).
  Click a label to show only what carries it: the search gets `label:Människor` and the label is marked; click it again
  to take it out. `label:` can be typed too (`label:"two words"` for a label with a space); with several, all must be
  carried, and the other words search among what they leave (`label:människa halv` finds Halvalv, Halvlängdsman and
  Halvorch). Typing `lab` offers `label:`, and after it the labels that match, with their counts: Tab takes the first,
  or the one marked with the arrow keys (Enter takes a marked one too); Escape closes the list. The Drakar & Demoner
  forms carry Monsterbok II's groups: Människor 14, Älvfolk 19, Svartfolk 9, Djurfolk 8, Stenfolk 7, Nymfer 4 and
  Humanoider 2; the animals carry Djur 60 and their group in the book (Hovdjur 6, Kattdjur 3, …).
- An open table or form shows its labels above the editor: **×** takes one off, and **+ Label** finds one of the
  project's (with how many carry it) or, with Enter, creates the one typed. It is a change like any other: **Save**
  keeps it, **Revert** drops it. In the file, a YAML form has them after its `name:` (`labels: [Människor, Älvfolk]`),
  another form at the top between two `---` lines, and a table as `"labels"`; written there they count the same.
  Rolling leaves them out of what it makes. A new, empty project offers the sample tables that
  come with RemoteRPG (with no projects yet, the list of projects offers them too, as a project of their own) (those of `systems/Drakar & Demoner/tables/`): press the set to add its tables and forms, as if
  their files were uploaded. Besides an orc band and a crocodile, Drakar & Demoner's set has a form for each of the 56
  creatures of Monsterbok II, from Anka to Älva: an NPC whose abilities are rolled with the book's dice (where the book
  gives only a typical value, dice that average it) and whose hit points follow from FYS and STO. Its `forms/djur`
  folder has the 60 animals of Monster bok I's chapter Djur, from Liten apa to Stor val, made the same way (the book
  gives them only typical values; INT stays the book's step). Each hits on the hit location table of its body, which
  comes along into a campaign: the apes on Humanoid, sharks, whales and seals on Fiskar och valar, the giant squid on
  Bläckfiskar, and the others on the four-legged, winged, snake and spider tables, each location with its share of
  the total and the book's natural armor; their natural attacks add the sheet's damage bonus.
- A `.json` or `.json5` file is always read as a table first. When it is not clearly one (it does not parse but has
  `$[...]` or `${...}` tags, or it parses but has no `entries`), the upload asks whether it is a **Table** or a
  **Form** and says why, before anything is saved. When several files (or a ZIP) are uploaded, **Skip** leaves those
  files out and uploads the rest; with one file, **Cancel** uploads nothing. Files in a ZIP's `forms/` folder are
  always forms.
- A table file that cannot be used as it is (it does not parse, has no entries, or breaks a rule such as a negative
  weight) is still added, as uploaded, and marked in the list. It opens in the **Raw** tab with what to fix (the line
  and column of a mistake); the Raw tab takes JSON5 too. Once saved fixed it is an ordinary table; until then it
  cannot be rolled, and **Download all** writes it as it was uploaded.
- A project can have 1,000 tables, 1,000 forms (hit location tables count too), and 20 MB of them together, unless the
  server's admins have set other limits. An upload that would go past one adds nothing and says why.
- A project whose tables are larger than 20 MB cannot be rolled on, though it can still be changed: "This project's
  tables are 23.4 MB and can be at most 20 MB to be rolled on". Short rows count for more than their text here,
  usually up to four times. It is the same limit as for the tables of all the projects of a campaign.
- A table can have 2,000 rows, counting its sub-tables', unless the server's admins have set another limit. The editor
  shows 200 at a time: **Previous**, **Next** and the list between them go to the others.
- The **editor** shows the table's rows (weight, its share of the table, result) and its sub-tables below. Drag a
  row's handle (or Alt+Up/Down) to move it. **Save** stores the changes; problems the server finds (a negative
  weight, an unclosed `${` or `$[`) are shown above the table, warnings (a `$[name]` no table answers to) do not stop the save.
  Leaving the project or closing the tab with changes not saved, also to the project's name and description, asks
  first.
- **Roll** (right) rolls a table 1-100 times, with optional starting parameters, and shows the results as text,
  each with the attributes collected along the way under it; tick **JSON** to see them as the server sends them
  (remembered in your browser). **Copy** copies them as shown. It rolls the saved tables.
- A **form** in YAML whose first line is `type: PC`, `type: NPC` or `type: Object` makes a PC, an NPC (its text is a
  sheet file) or an object each time it is rolled. **Add to Map** adds all that was made to the map shown on the
  board, in its placement areas or, for PCs, beside the party (see **Placement areas** under [Maps](#maps)), and says what it added; you stay on the
  page. NPCs and objects of the same name are numbered, going on from those of the map: three `Orc` become `Orc 1` to
  `Orc 3`, or `Orc 5` to `Orc 7` when there is an `Orc 4`; a name with a range (`Orc [1-3]`) or with a number of its
  own stays as it is, and so do PCs' names. PCs are controlled by nobody until you give them to a player. When one was
  made, **New on Map...** opens the board with it filled in in the form for a new PC, NPC or object instead, to change
  before it is added. An NPC whose form names a hit location table the campaign lacks brings it along, as on the
  board. An object has
  a `name`, a Markdown `description`, a `width` and `height` in squares (1 unless given), `round: true` for a disc
  `width` squares across, and a `color` in quotes:

```yaml
type: Object
name: $[material] chest
description: Holds ${nd(2,6)} coins
width: 2
height: 1
color: "#8b4513"
```

- **Hit location tables**, the third list, are the bodies campaigns copy to their hit points (see
  [The PC/NPC panel](#the-pcnpc-panel)): the D&D sample set has those of its creatures (Kentaurer, Serpent, Fyrbenta
  kräldjur...). **New** beside the heading starts one on a D20, with Total HP placed; it opens in the middle, to edit
  with its figure (**Design**) or as text (**Text**), and **Save**, **Revert**, **Download** and **Delete** work as for
  forms. Renaming the table renames its file. Its file is YAML whose first line is `type: Hit locations`, then the
  table, as a table's **Download** in a campaign writes it; **Upload** takes it. Campaigns are
  offered the tables of files of up to 20,000 characters. GMs who view a public project see the figure but cannot
  change it.

### The table format

```json
{
  "table": {
    "name": "paths",
    "entries": [
      {
        "weight": 3,
        "result": "turns $[direction] $1m",
        "expressions": ["d(9)*100"],
        "attributes": { "kind": ["path"] }
      },
      { "weight": 1, "result": "ends" }
    ],
    "subTables": [
      {
        "name": "direction",
        "entries": [{ "result": "left" }, { "result": "right" }]
      }
    ]
  }
}
```

- `$[name]` in a result rolls that table, as in forms: a sub-table of the table (or of a table around it) first,
  then a table of the project. Names are letters, digits and `_`. Other brackets are plain text; `$$[` is a
  literal `$[`. Inside an expression it rolls the table too, and a result that is a number is a number, so a
  sub-table can adjust a value: `"${7 + $[rasjustering]}"` (Drakar & Demoner's `förflyttning` adds the race's
  modifier this way, from `$ras`). In a table only the name goes between the brackets; values are given where the
  table is rolled from a form or a formula, e.g. `$[förflyttning value=25, ras='Alv']` (an elf's 10, a dwarf's 7;
  no `ras` or `Människa`: 9).
- `weight` (1 if left out) is the row's chance relative to the other rows.
- `"fallback": true` makes a row of a weight table its fallback (at most one per table): it is not drawn, and comes up
  only when the other rows weigh nothing in the roll, because their weight mods or limits leave none. So it needs no
  weight, weight mods or limits. In the editor it is **Fallback** under **More**, and shows _else_ for its weight.
  Drakar & Demoner's `rasjustering` gives each race's row weight 0 with `"${$ras == 'Alv'}": "=1"`, and a fallback
  row `0` for anyone else. A range table has `*` for the rest instead.
- `expressions` are evaluated and replace `$1`, `$2`, ... in the result and the attributes: numbers, `+ - * /`,
  parentheses, `'text'`, `d(6)`, `d2()` to `d1000000()`, `nd(3, 6)` (3d6), `ndh(3, 4, 6)` and `ndl(2, 4, 6)` (roll 4d6
  and add the highest 3 or the lowest 2), dice written out as in [the Dice section](#rolling-dice) (`3d6`, `4d6kh3`,
  `4d6kl2`, `d6!`, `d10^`, `5d6cs>=6`), `floor`, `ceil`, `round`, `abs`, `min`, `max`, `clamp(value, min, max)`
  (e.g. `clamp(nd(3, 6) - 2, 3, 18)`), and `text(value)`, in which the tables rolled keep their results as written
  (`text($[t])` is `+1` where `$[t]` alone is `1`).
- `${expression}` in the result and the attributes is evaluated where it stands, e.g. `"${nd(2, 6)} gp"` or
  `"${floor($value/10)}d6"`; `$1` inside it is the first expression's value. `$$` is a literal `$`.
- Expressions can choose: `cond ? a : b`, chained for else-if (`$v <= 5 ? '' : $v <= 10 ? 'd4' : 'd6'`), with
  `== != < <= > >=` and `&& || !`. Comparisons give 1 or 0, `==` compares text when a side is text
  (`$ras == 'orch'`), and only the chosen branch is rolled. Example: `"${$STY > 15 ? 'stark' : 'svag'}"`.
- `$name ?? fallback` is the variable, or the fallback when it is not set: `$ras ?? 'Människa'`. It binds to the
  variable before it, and the fallback is one value (a number, text, variable or something in parentheses), so
  `$a ?? $b ?? 0` chains; the fallback is only worked out when it is used. In a form, a variable read with `??` is not
  waited for: one set later in the form gives the fallback where it is read before that.
- `attributes` are collected along all the tables rolled and come with the result.
- `parameters` are set when the row is rolled; `weightMods` change a row's weight while a parameter is set:
  `=N`, `*N`, `*N/M`, `/N`, `+N`, `-N` or `X` (never), applied in that order (`*1/2` halves a weight; `/N`
  never lowers it below 1, nor raises a 0). Example:
  `"weightMods": {"ras:alv": "*10", "ras:orch": "=1"}`. A key `${condition}` applies while the condition, read with
  the roll's variables, is true: `{"${$sty < 13}": "X"}` leaves the row out for the weak. A condition whose
  variable is not set does not apply, as a parameter that is not set.
- A table (or sub-table) can have `parameters` and `attributes` of its own, beside its `name`: the parameters are
  set whenever the table is rolled, before its row is picked (so its own rows' weight mods see them), and the
  attributes come with every result of it. No row is needed just to set them. In the editor they are behind
  **Parameters & attributes** by the table's name.
- A range table (`"type": "range"`, rows with a `range` such as `1-4`, `26-*`, `*-0` or `*` for the rest) picks the
  row whose range holds the variable its `value` names: `value` unless the table names another (`"value": "STO"`,
  the **Value** field in the editor; `"$STO"` is read the same). The rows read it under that name (`$value`, `$STO`);
  nothing else is set for them, so a table that looks up `STO` can use `$value` for something else. A sum is worked
  out where the table is rolled: `$[skadebonus value=$STY+$STO]`. When rolling a range table on its own, give the
  variable under **Variables**, e.g. `value=31`.
- The **Variables** field hints at what the saved table, and the tables it rolls, read: `value=?, ras='?'`, a text in
  quotes. Under it stands what a roll needs and what it can do without (_Needs value. Can use ras._); one it can do
  without may still be needed by a row that comes up. A roll that lacks one says which variable and which table,
  under the field; what is typed is kept for each table while the page is open.
- Variables (`$name`, case-sensitive; a letter of any language, then letters, digits and `_`, e.g. `$styrka_å`) come
  from forms: a table rolled from a form reads the form's variables (`${STO=nd(3,6)}` makes `$STO`), and
  `$[skadebonus value=$STO+$STY]` gives the roll a variable of its own. What a table sets stays in its roll. A tag whose variable is set later in the form waits for it.
- `forms` are the project's forms that are filled in when the row is rolled, each with how many times: a number or an
  expression, in which `$1` is the first expression's value. Each is filled in with rolls of its own, and the PCs, NPCs
  and objects they make can all be added to the map with **Add to Map**, with the table's result (the forms' texts are
  folded under it). So a random encounter: `{"result": "$1 orcs and a leader", "expressions": ["nd(2,6)+2"], "forms":
{"orc.yaml": "$1", "leader.yaml": "1"}}`. Rows of the tables rolled along the way count too; forms filled in this way
  have no further forms filled in, and one roll fills in at most 100. In the editor they are under **More**; renaming
  a form renames it in the rows as well. The sample tables for Drakar & Demoner have such a table, `orchmöte`.
- `limit` caps how often the row comes up in one roll; `limits` share a cap between rows: `{"a": 1}` (or `t:a`)
  within the table, `{"g:a": 1}` across all tables.

## Object generator

The **Object generator** page (linked at the bottom of the front page, and from the Objects panel) makes map objects
at random: trees (also grown with EZ-Tree's controls), stones, ponds, pools, furniture, statues, buildings, stairs, effects, and barrels, chests, firewood and sacks. Anyone can use it, in a campaign or not; it draws in the browser and
stores nothing on the server. Its settings and the set being made are remembered in the browser. Its **About** button
(top right) credits the open-source projects its trees, stones and leather are ported from, EZ-Tree, gl-rock and Material Maker
(its Voronoi noise, after Inigo Quilez's).

- Pick a kind in the tabs and set it up; the preview shows the object over the board's squares, at its size. It zooms
  and moves as the building designer's plan (below) does: the mouse wheel or a pinch zooms it in round
  the pointer, up to six times its size; a drag (with any button, Space held or not, or two fingers) moves it round,
  as far as three sixteenths of it past its edges; **Fit** under it shows it whole again. Another kind of object is
  shown whole. An object with a picture over the tokens (a layered building, a tree or EZ-Tree **Over the tokens**)
  has a sample **PC** beside it, to drag under it (or move with the arrow keys) to see the picture fade over it as on
  the board; a drag that takes the PC moves the PC rather than the preview.
  - **Trees:** a leafy tree, pine, palm, dead tree or bush; summer, spring (in bloom), autumn, winter (snowy) or dark
    forest colors (in autumn each tree has one or two of green, yellow, orange and red, never green alone, each in
    one to four nuances, a clump of leaves each, matte; a pine stays green, a little darker than in summer); size in
    squares across. **Blocks vision** makes it block the PCs' view with fog of war. **Over the
    tokens** (on by default) draws the crown [over the tokens](#the-objects-panel), see-through while one is under
    it, and the trunk beneath them, so a token standing by it is over the trunk (a bush, with no trunk, all over
    them; a dead tree's bare branches over them); off, the whole tree is beneath them.
  - **EZ-Tree:** a tree grown with the controls of [EZ-Tree](https://github.com/dgreenheck/ez-tree), drawn from
    above as at the trees' **Lifelike** level. **Preset** sets every value to one of EZ-Tree's (oak, ash, aspen or pine,
    small, medium or large, or one of three bushes), to change from there. **Colors** as for trees, or **Your own**
    with a color picker for the leaves and the bark; size, **Blocks vision** and **Over the tokens** as for trees. The
    rest are folded away in groups, as in EZ-Tree: **Branches** (deciduous or evergreen, how many levels, a force
    they bend towards and its strength, and the chance a branch is broken off, which EZ-Tree has not), then for each
    level of branches its **Angle**, **Children**, **Gnarliness**, **Length**, **Radius**, **Sections**, **Start**,
    **Taper** and **Twist** (only the levels the tree has), and **Leaves** (oak, ash, aspen or pine-needle shape;
    double or single billboard; angle, count, start, size and size variance; a count of 0 makes a bare tree, drawn
    with thicker limbs). EZ-Tree's settings that only show in 3D are left out: the branches' segments, bark textures,
    alpha test and rounded normals, the trellis, and the scene (wind, grass, camera). A tree that would have more than
    8 000 leaves has fewer, larger ones.
  - **Level of detail** (trees and ponds, so far): the upright slider beside the preview, from **Simple** at the bottom
    (drawn as shapes and inked, a little like a cartoon) through **Detailed** (foliage drawn pixel by pixel, feathery
    palm fronds, branching dead trees, ponds with soft shadows and textures; the top for ponds) to **Lifelike** at the
    top, for trees (the default: each tree grown branch by branch as [EZ-Tree](https://github.com/dgreenheck/ez-tree)
    grows one, and seen from above: an oak, ash or aspen, a pine, a bush, or a dead tree with gray limbs, some broken
    off; the leaves in sprigs lit by the way they face and shaded deep in the crown, the branches showing through the
    gaps; in autumn each big branch's leaves turn a color of their own; a palm is drawn as at Detailed). Objects with
    one level do not show it. The choice is remembered, and each object in the set keeps the level it was made with.
  - **Stones:** boulders shaped as [gl-rock](https://github.com/Erkaman/gl-rock) shapes its rocks (a sphere scraped
    flat at random spots, then distorted by noise) and seen from above, lit from the top left with a soft shadow.
    **Rock type** (granite, rose granite, sandstone, red sandstone, slate, limestone, chalk, marble, basalt, volcanic
    red, obsidian, ice-blue crystal or fieldstone) sets the texture, to change from there;
    **Boulders** lays one to five together, each a little different; size, **Blocks vision** and **Over the tokens**
    (off by default) as for trees. Folded away, as gl-rock's editor has them: **Shape** (noise scale and strength;
    scrape count, minimum distance, strength and radius; scale X, Y and Z, Y being its height, which lengthens its
    shadow) and **Texture** (gl-rock's three palette colors, color strength and cracks strength; a pattern through the rock,
    speckles, layers, veins, pits, patches or facets, or plain without one, with its color, scale and strength; and
    gloss); then **Surface**:
    moss (on the tops and shaded sides, in patches), lichen (pale and orange spots), snow (on the flattest tops first)
    and wet (darker, with a sheen).
  - **Ponds:** water, murky water, lava, acid, blood or ice; width and height; a smooth, natural or ragged shore;
    stones round the edge, of all sizes, now and then a larger one in the water, lily pads and reeds (water), bubbles
    (murky water, lava, acid, blood).
  - **Pools:** made by people: rectangular, round or eight-sided; a rim of large dressed stones (their length differs
    from design to design), of small stones in courses, or of concrete cast in one piece; narrow, medium or wide;
    granite, sandstone, marble, basalt or red brick; clear or murky water, or dry; a fountain (a spout, tiered bowls
    or a statue); coins in the water.
  - **Furniture:** picked by **Kind** (carpets, chairs, tables and beds) and, for chairs and beds, by **Type**, on a line
    of their own; each kind keeps the type picked last. Picking one gives it a size of its own (a carpet three by five
    squares, a chair a little over half a square, a throne about one and a half by two, a bed one by two), to change
    from there. The preview
    shows at least five by five squares, so a chair is seen at its size; zoom in to see it closer.
    **Chairs** (a chair, a stool, a high seat and a throne) are drawn from above: wood with its grain running along
    each part, in oak, walnut, pine, weathered wood, ebony, gilding or stone; cloths drawn as the carpets
    are and cushions as stuffed cloth, folding in towards its seams and the button in its middle (on a gilded chair, a
    gold cord along its seam instead of the button), in the carpets' colors and grain, or (**Upholstery**: Leather) of
    leather, in a **Leather** color of its own (tan, saddle, brown, dark brown, oxblood or black): pebbled (its pebbles
    larger the coarser the **Grain**), mottled, with a soft sheen where it tilts towards the light, and the more worn,
    the more creased, scuffed paler and duller. A chair's **Back** is slats, spindles
    (bent round the sitter by **Back bend**, from straight to a quarter of a circle) or solid; a chair or stool may have
    a **Cushion**; a high seat's or throne's **Seat** has a cushion, a cloth lying over it, or nothing; a high seat or
    throne may have a **Gilded trim**, and is as decorated as the **Decoration** slider says,
    from **Plain** to **Kitschy**: carved in its own wood, on its back and the rear of its sides first, then along its
    arms and on its corners, with a few gems. **Carvings** (once there are any) go from **Nice** (leaves, suns, fish) to
    **Horrible** (skulls, claws, thorns). A seat's gems are all of one kind (rubies, emeralds, sapphires, amethysts or
    topazes), often but not always matching its cushion. Its four corners are balls, blocks, octagons, pyramids or discs,
    or left out, the front ones larger or smaller than the rear ones or the same, as the design comes. **Ornaments** put small dots or squares at the ends and/or the middle of a solid
    back, and on a high seat a rosette in the middle of its back and smaller ones where its arms meet it (the middle
    one never smaller than those at the sides). A throne may stand on one or two **Steps**, and about half the time on
    a platform reaching out to its sides. A wooden chair, stool or high seat may be **Painted** (left to chance, half
    of the neat ones are, falling off to one in ten of the broken; or pick a paint, or none). **Wear** runs from
    **Neat** to **Broken**: wood (or stone, or gilding) ever darker, scuffed and grimy, chipped paint and faded cloth, then missing slats and spindles, a cracked
    seat and stuffing through torn cloth, and at the end the back broken off and lying aside with all on it, an arm
    snapped, a knob fallen, a cushion pushed off, a stool's leg gone. A broken high seat or throne is broken each design its own way: its back
    askew, fallen off behind it or still standing, each arm whole, askew, fallen off beside it or gone but for a
    splintered stub, each knob in place, rolled away or missing, its peg left. A broken chair or bed grows as much as its parts
    need where they lie past it, the same on every side.
    **Beds** (a single and a double bed, a four-poster, a bunk bed, a cot, a straw pallet and a bedroll) are drawn as
    the chairs are: a wooden frame (painted, perhaps) with a headboard and footboard, or a cot's poles and canvas, a
    pallet's heap of straw (many straws lying every way, a few bent, some reaching out past it, each a little
    different in color, the lower straws darker and shaded by those over them), a bedroll's mat of oiled leather rolled at its head, the roll drawn in by two leather straps;
    then a mattress, a sheet, the blanket in a color of the carpets' and with a pattern chosen under **Blanket** (left to
    chance, most four-posters' blankets have one, hardly any other bed's; or pick one), or **No blanket** (a framed
    bed then shows its sheet over the mattress), **Pillows** (none to two, stuffed, their
    sides drawn in between pointed corners and gathered in folds, a linen one with a hem at its open end: side by side
    on a wide bed, one on the other on a narrow one), a
    **Turned-down sheet** over the blanket's top, and a **Fur throw**: an animal's pelt thrown anywhere on the foot half
    of the bed, turned any way, its coat thousands of hairs lying from the neck down the back and out over the flanks,
    curling in locks, shaggy at its edge: its **Fur color** left to chance or chosen (brown, gray, cream, dark or fox
    red, each hair a little lighter or darker), its **Fur size** from **Normal** to **Huge** (2.4 times as long and
    wide, turned as it was thrown whatever its size: on a framed bed what reaches more than a fifteenth of a square past
    the bed's edge folds down over it, out of sight; on a straw pallet or a bedroll it lies round it as it falls. A bed
    with a fur grows its picture to hold it), its **Fur length** from **Short** (sleek) to **Long** (shaggy). A bed's linen
    is smooth, as a tablecloth is (no **Grain** to choose; a pallet's sacking pillow is coarse), and no cloth of a bed
    has a fringe. A four-poster has posts at its corners and may have a **Canopy** frame; a bunk bed shows its top
    bunk, its guard rail and its ladder. **Messiness** runs from **Made** to **Messy**: the blanket crumpled in deep folds
    and pulled aside (never past the picture's edge), from a little past half way a top corner thrown back towards the
    foot (the more the messier; with a turned-down sheet the sheet goes with it, its white underside up), the sheet
    wrinkled, the pillows slacker and askew, in a fairly messy bed with the hollow a head has left, the fur slipping and ruffled. **Wear** runs from **Neat**
    to **Broken**: a darker, scuffed frame and stained bedding (the stains always darker than the cloth, and hidden under whatever
    lies over it), then tears, the fur thinning to bald patches, and at the end the headboard and footboard knocked
    off, a four-poster's canopy down, a bunk's ladder askew.
    **Carpets** are drawn from above as matte cloth whose color varies with its soft folds and weave.
    Rectangular or round (width and length in squares; a round one's width is its size), its outline uneven, more so
    towards **Worn** on the **Edges** slider; **Unevenness** from **Flat** to **Rumpled** (past half way crumpled in
    deep folds, shaded in their hollows, its edge gathered); **Grain** from **Smooth**
    (fine cloth) to **Coarse** (a rough weave); **Pile** from **Flat-woven** to **Fluffy** (thick wool: softer folds,
    a soft fluff for its weave, gentler light, its edge fraying into fibers; a bed's blanket has it too). **Lies** says how it lies: **Flat**; **Corner turned over** (a corner,
    or a round one's edge, folded back over it, its underside a little darker with the pattern showing through, its
    fringe turned over with it, a shadow by the flap's edge); or **Thrown in a heap** (the carpet, half as large again
    as its width and length, folded over itself until it lies within them: layers face up and face down, its border
    running across them, its fringe where its ends lie on top, and a longer shadow). A color (red, wine, rust,
    ocher, gold, olive, green, teal, blue, navy, purple, brown, gray, cream or black), and a pattern that follows the
    carpet's shape: one color, a **border** at the edge (its width wavers a little), a **band** a little inside the
    edge, or both, in a color of their own. A rectangular one may have a **fringe** on its two short ends: many thin
    strands, each bent its own way, crossing one another, in a color of their own; the more worn the carpet, the more
    strands are missing and the more are broken short.
    **Tables** are rectangular or round (a round one's planks run any way; the planks' width differs from design to
    design), with a size of their own; the wood, a cloth (made as the carpets are, without a fringe: the table's shape, a little smaller than its top, its
    color and size coming with the design, always smooth, as worn as the table is messy, with a pattern half the time on a neat table
    and hardly ever on a messy one); plates with food and cutlery on or beside them and mugs;
    lighting: candles (from one to one a square), lanterns (one for every two squares) or a chandelier; and chairs
    round it, outside its width and depth (the object grows to make room): wooden chairs drawn as the **Chairs** are,
    all alike, of the table's wood, their backs slats, spindles or solid as the design rolls, scuffed a
    little the messier the table, whose wood and theirs is darker and grimier the messier it is (hardly up to half way). **Messiness**, an upright slider
    beside the preview, goes freely from **Neat** to **Messy** (half way by default):
    - Neat, everything is in order: a place setting at every chair (a plate at the edge, fork and knife, a full
      mug), the same food on every plate or none, the lights in rows along the middle, the chandelier right over
      it, the chairs all out (at a laid table) or all pushed in (at a bare one), light plates of one color, and
      perhaps rounded corners.
    - The messier, the more is moved, turned or put anywhere: more on the table than was laid, mugs drunk from
      (at any level, most often nearly full or nearly empty, the rim's shadow across the drink showing how low it is),
      each plate served its own way, bowls among the plates (past 0.2), plates darker and of more colors (past 0.4,
      up to five), cloths darker (and none white past 0.3), square corners (from 0.2), benches in place of two or
      three chairs (from half way, at rectangular tables), chairs knocked over (past half way) and even broken
      (from 0.8: the back snapped off and pushed aside, as a chair nearly broken is), and stains on the top or its
      cloth (past 0.4 a small risk, growing to four tables in five at the messiest; from one stain up to six, more the
      messier; wine, grease, ale or soup, always darker than what they are on, under the dishes).

    The kind, type, shape and size (and how a carpet lies) are above a line; every setting below it has a **lock**
    beside it, and
    **Randomize** (beside **New design**) picks every setting below the line at random, but the locked ones (the locks
    are remembered in the browser).

  - **Statues**, seen from above and facing down: figures standing up (a warrior with a sword, spear, mace or axe,
    chosen or at random, and a kite or round shield; a knight resting on a greatsword; a mage with a staff; a priest
    with a book; a king with crown and sceptre; an angel), a bust, a giant face or hooded face lying flat (sometimes
    crowned), beasts (a lion lying down, a gargoyle, a dragon, a coiled serpent), or broken pieces lying about (a
    fallen head or helmet, a hand, a foot, a forearm and rubble); stone, marble, bronze or gold; on a square or round
    plinth, with or without a bronze plaque at the front, or none; size; optionally blocking vision. They are put
    together from drawn parts (bodies, heads, arms, weapons, wings, tails) varied a little by each design. A
    fountain's statue is one of the figures standing up: the one chosen, or (by default) any of them, as the design
    picks.
  - **Buildings:** a cottage, house or hall (by its size) with wooden, stone or timber-framed walls and a roof of
    thatch, wooden shingles, slate, clay tiles, logs (side by side, running down each slope) or logs with grass (a sod
    roof: turf over the logs and a log along each eave holding it; kept, short grass all over; weathered, long grass,
    dry in places, and a small bush or two; old and broken, the grass gone in patches, the logs showing). **Roof
    shape**: hipped (every side sloping, the ends too), gable or saddle (two slopes, the ends upright), shed (one
    slope, down to the back, capped along its upper edge) or pyramid hip (four slopes meeting in a point over the
    middle); houses already in the set keep the gable roof they were made with. 0 to 4 chimneys (at the ends first, then
    on the long walls);
    seen from outside (blocking vision; smoke from the chimneys, snow on the roof), inside without the roof (floor,
    walls with a door and windows, a fire in a hearth under each chimney), or inside with the roof
    [over the tokens](#the-objects-panel): two pictures of the same house, the roof see-through while a token is
    inside, or near it: **Padding** (a square unless changed, 0 to 5) makes the object reach that far past the house on
    every side, its pictures empty there, so the roof opens as a token comes that close. **Shown**, above the picture,
    picks the view; under the picture is what it is for, and, layered, a sample **PC** to drag over the house (or move
    with the arrow keys) to see what happens to it and to the roof. Seen from inside, it brings [its walls](#the-objects-panel) as map walls along the middle of the walls
    drawn: the door closed, the windows open (glass), and gaps where a ruin's walls have fallen (a ruin has no door).
    These map walls are not drawn (0% opacity, as the picture shows them), though they block the view as any wall
    does; the doors and windows are black, to see and open them over the picture. All are thin, their ends flat half
    the wall's width past the end (square).
  - **Design the building** (Buildings) turns the house shown into a design of your own, drawn on a plan of 16 by
    16 squares below the settings. It starts as that house: its rectangle, door and windows, and a hearth under each
    chimney. The mouse wheel or a pinch zooms the plan in round the pointer, up to six times its size, as on the board;
    a drag with the right or middle button, a left drag while Space is held, or two fingers, moves it round, as far
    as three squares past its edges. **Fit** (beside Undo) shows the whole plan again. The picture follows the plan,
    and zooming or moving the picture does the same to the plan. The tools above the plan:
    - **Squares:** drag over squares to add them to the building, any shape (an L, a T, a courtyard); a drag that
      starts on one of its squares takes squares away instead. The outer walls run round the squares by themselves.
    - **Inner wall:** click where a wall starts and at each corner, as on the map (ends snap to half squares, and each
      wall runs straight across or down); Escape, the end-line key or a right click ends it. Inner walls divide the
      building into rooms.
    - **Door**, **Window**, **Secret door**, **Opening** (a gap without a door): click at both ends, along a wall, the
      building's edge or an inner wall. A door or window goes when its wall does (a wall becomes an inner edge when
      squares are added beyond it).
    - **Hearth:** click to put a hearth, a block of stone or brick a square across with a chimney above it. It goes
      on the corner of half squares nearest the click, anywhere inside the building: against a wall, in a room, or
      across an inner wall, with a fireplace on either side (the rooms stay apart). Its fire faces into the room, away
      from the wall it stands against. A door or window against or through a hearth goes.
    - **Floor:** pick a floor below the plan (as the walls, planks, flagstones, carpet or earth), then click a room.
    - **Erase:** click or drag over a hearth, door, window or inner wall; with Shift, only the piece of a wall between
      the walls crossing it.
    - **Undo** and **Redo** (Ctrl+Z and Ctrl+Shift+Z, Cmd on a Mac).

    The walls, roof, view and condition still apply; the size comes from the squares (the caption counts the rooms)
    and the chimneys from the hearths, and **New design** keeps the design and draws its details anew. A drag shows
    in the plan at once and in the picture when it ends. The picture is as large as the plan, beside it where there is
    room, and shows the same part of it at the same zoom. Starting a design shows the building from inside, where the
    rooms show.
    - **Inside** (with or without the roof over the tokens): its walls drawn inside its squares, doors closed, the
      hearths with a fire in each fireplace (cold in a ruin); it brings all its walls as map walls: the doors closed,
      windows open, secret doors hidden from the players, openings and a ruin's fallen stretches open, and walls
      round each hearth.
    - **Its roof** follows any footprint. Hipped, every part slopes down to the nearest outer wall, so a rectangle has
      a ridge and hips, an L or T a valley at each inside corner, a courtyard a roof sloping down into it as well.
      Gable, the end of each wing is upright (a stretch of outer wall with an outside corner at both ends and the
      building at least as deep behind it as it is long: a rectangle's short ends, an L's or a cross's arms), the
      rest as hipped, so the ridges run on to the ends and meet in valleys. Pyramid hip, a rectangle's four slopes
      meet in one point (on other footprints a hipped roof with shorter ridges); shed, one slope down to the top of
      the picture (to the left on a building taller than wide). Designed buildings already in the set keep their
      hipped roof. It is laid in courses of its material, lit from the top left, with a chimney (and smoke) over
      each hearth, snow if asked, and holes showing the inside in a ruin.
    - **From outside**, it brings its outer walls only, closed all round, so it blocks the view just where it stands,
      whatever its shape.

    **Back to a generated house** drops the design.

  - **Condition** (pools, statues and buildings): well kept, weathered (moss, cracks, verdigris on bronze) or old
    and broken (stones missing from a pool's rim or its concrete spalled, and its water low; a statue's head knocked
    off, leaving a stump, or what it holds snapped, or both, the pieces lying about it (a giant face loses its
    chin); moss, verdigris or tarnish in patches; a building's roof fallen in, in holes of different sizes with
    ragged edges and the rafters, purlins and ridge beam showing, some snapped, and its walls broken, with rubble; a
    roof of logs (or logs with grass) instead loses pieces of a few logs, their broken ends splintered, the pieces
    lying on the floor beneath the gaps, beneath the tokens, at random angles, some broken in two, with a clod of turf
    from a sod roof).
  - **Stairs:** a flight of stairs seen from above, marked as SPI's DragonQuest marked them: an arrow along the flight,
    **filled** for one going **down** (into the dark) and **open** for one going **up** (towards the light), so the way
    it goes reads at a glance, without a word on the map. **Shape** (a menu with a picture of each) is **straight**, a
    **quarter turn** (straight steps, then steps fanning round the inner corner, leaving through the side), an
    **L-turn** (the same with its outer corner cut off and a **Second flight** to the side), or a **spiral** round a
    pillar, its steps all the way round but where it is open: **Open from** and **Open to** say where, in degrees
    clockwise from straight up (90 is to the right, 180 down), so 165 to 195 (the usual) leaves a step's room at the
    bottom to enter by and 90 to 180 leaves the bottom right quarter open, three quarters of a turn; both the same, a
    whole turn. All but the straight one **Turn** right or left: a spiral turning right is walked clockwise from where
    its opening ends, one turning left the other way. **Going** is down or up, from where the flight starts (a straight
    one runs from the bottom of the picture to its top: turn the object on the map to run it another way); a spiral may
    go **up and down**: entered at both ends of its steps, an open arrow up from one end and a filled one down from the
    other, the top of the way up beside the bottom of the way down half way round. **Length** (along the flight, with a
    turn up to its far side) and **Width** (across it) are its size in squares, the steps three a square; a spiral has a
    **Diameter** and a **Pillar radius** (none at 0) instead. **Material** is stone, limestone (textured as the Stone
    generator's Limestone, each step a patch of its own), wood, ink (pale steps and black lines, the old map symbol) or
    transparent ink (only the lines and the arrow, the floor showing through), the ink's **Line thickness** from thin up
    to five times as thick and its **Line color** (black, as on a light floor; white or gray shows on a dark one);
    **Walls** brings thin map walls along the sides of the flight (round a spiral, and all the way round its pillar),
    open where it is entered and left, which block the view as a room's walls do, and going up and down one across the
    steps where the way up meets the way down, all in its **Wall color** (black, as the wall tool draws, unless chosen);
    **Shadow at the low end** darkens the steps towards the bottom of the
    flight; a **Tag** (up to four characters, empty for none) is written in a pale box, and joins the flight to the other
    one on the map with the same tag (see [Stairs](#stairs)), where **Tag position** says: at the **top** (the usual, at the end of the flight), in the
    **middle** (on the arrow's shaft) or at the **bottom** (where it starts); the arrows make room for it. Going up and
    down, there is an **Up tag** and a **Down tag**, each with its position along its own arrow. Each tag starts a line
    of the settings, its position beside it. Named "Stairs down", "Stairs up", "Spiral stairs up and down" and so on,
    with the tags ("Spiral stairs up A and down B").
  - **Effects:** darkness (the board's own [darkness](#the-objects-panel), with how far the PCs see into it), fog,
    smoke, poison gas or fire.
  - **Misc:** what lies about in store rooms, cellars and camps, its **Kind** on top: **Barrels**, one to six together,
    standing, on the side, broken or **Mixed** (most standing, some fallen, one broken now and then), of a wood and with
    iron, brass or willow hoops, darker and grimier the more worn; **Chests**, closed, open (the lid standing back) or broken (the lid off, boards split),
    with a flat or domed lid, paint, fittings and a lock, darker and grimier the more worn, an open or broken one empty or with coins and treasure, cloth
    or odds and ends (left to chance, the contents come with the design); **Firewood**, a neat stack in one to three
    rows or a round pile, higher and denser towards its middle, of birch, oak, pine or a mix, split or round; **Sacks**,
    one to twelve, neat to messy: **Stacked** in layers, each sagging over those it lies on, most tied with a cord at
    the neck, folds running out from it and a ruff past it, some sewn shut, some with a stripe woven in or patched;
    **Standing** in rows (the messier, the less so), tied; **Open**, standing with the rim rolled down round the grain
    in them, the same grain in all of a group; or **Mixed**, standing, some of them open.
    **Randomize** and the locks work as for Furniture: what is made, and
    its size, stays.
- **New design** draws the same settings differently; each object comes out different (shapes are made with noise,
  so they look hand-drawn rather than regular). **Add to the set** adds the object shown, and rolls a new design for
  the next.
- The generator has the window's width but the set's: drag the divider between them (or focus it and press the left and
  right arrows) to change the set's, remembered in the browser; a double-click sets it back. Where there is room, the
  object stands beside its settings, and stays in sight while they scroll. In a narrow window the set is below.
- In **The set**, rename an object, click its picture to bring it back to the generator (to make another like it),
  or remove it.
- **Download zip** saves the set as `<File name>.objects.zip`: `objects.json` (each object's name, size, shape,
  color, opacity, whether it blocks vision or is darkness, its pictures beneath and over the tokens, and a house's
  walls, door and windows, with the color, thickness and ends each is drawn with) and the PNG pictures (a house's roof as `<name> overhead.png`). Import it in a
  campaign with **Import objects (zip)** in the [Objects panel](#the-objects-panel).
- **Add to Map** (GM, when the tab is in a campaign) puts the whole set on the map shown on the board without a zip to
  save and import: hidden from the players, in rows where the map's **Objects** placement area has room, the pictures
  in the image library as for an imported zip. The set is kept, to add to another map or download; the **Board**
  button returns to the board.

## Background generator

The **Background generator** page (**Generate...** under **Map** › **Background**, or linked at the bottom of the front
page) makes a picture of the ground for a map instead of uploading one, with roads, rivers, lakes, areas of another
ground and fences, walls and hedges drawn on it. Anyone can use it, in a campaign or not; it draws in the browser (in
several workers at once, where the browser has them), and remembers what was made last in the browser.

- **Ground:** a material (grass, dirt, sand, mud, snow, gravel, rock, cave floor, dark cave floor, flagstones,
  squared flagstones, cobblestones, brick, wooden planks, shallow or deep water, lava or ice), optionally **patches** of a second one (e.g. grass on
  flagstones), how much they cover and how large they are (**Patch size**, a quarter to four times their usual size,
  about four squares across: smaller ones are more, covering as much), and the size in squares (opened from a map, its board's size; at most 80 each
  way). **New design** draws the same settings differently. The picture is one continuous texture with no seams or
  repeats, made at the board's own scale, so it fits the grid as it is.
- **The editor** shows the picture as it will be, with a margin round the map, darkened, where features may run on
  (a lake at the map's edge). It zooms and moves as the generators' boards do: the mouse wheel or a pinch zooms it
  round the pointer; a drag with the right or middle button, a left drag while Space is held, or two fingers moves it
  round (with Select, a left drag where there is no feature too); **1:1** shows it at full size (as on the board at
  100%), **Fit** the whole map again. A coarse look comes at once, then every pixel; while something is dragged, the
  picture follows once it rests. **Undo** and **Redo** (Ctrl+Z, Ctrl+Shift+Z; Cmd on a Mac) take back any change, in
  the editor or in the settings.
- **Drawing features**, with the tools over the editor:
  - **Road**, **River** and **Fence or wall** (a dry stone wall, a wooden fence, a palisade or a hedge, chosen beside
    the tool):
    click along it; a double-click, Enter or a right click ends it.
  - **Lake** and **Area** (of another ground: a field, a clearing, a paved square): click round it and click the first
    point (or double-click, or press Enter) to close it, or drag an oval to start from.
  - Escape stops; fewer points than it needs draw nothing. The tool stays in hand for the next one.
- **Changing them**, with **Select**: click a feature to choose it (inside a lake or area, or on a line); drag its
  points, or the feature itself; double-click its line to add a point there; Delete takes the marked point away (or
  the feature, when no point is marked); the arrow keys move the marked point a tenth of a square (a square with
  Shift). A curve runs **smooth through its points**, or with **Bézier handles** to drag (the curve keeps its shape
  when it gets them; Alt makes a corner of a point); a road, river or boundary of three points or more can go
  **round**.
- **Features** lists them, the topmost first (drawn over those below): choose one, hide it for now, raise or lower
  it, or delete it. The chosen one's settings are under the list: its name, and
  - a **road**: its surface (any material, sampled where it lies, so bends have no seams), width, worn **verge** with
    specks of the surface, and how ragged its edges are. Roads of one material join where they meet; a soft surface
    (dirt, mud, sand, gravel, snow, grass) has two wheel ruts; across water a road is a **ford**, the water shallow over
    it.
  - a **river**: its width, how far in its water is shallow (a stream narrower than that stays shallow), and its
    **bank** (mud unless another, or none, is chosen) and the bank's width. A river running into a lake makes one
    shore with it.
  - a **lake**: its shallows, bank and how ragged its shore is.
  - an **area**: its ground, and a ragged or soft edge of a width.
  - a **boundary**: a dry stone wall, a wooden fence (posts a square apart and a rail), a palisade (logs standing side
    by side, seen as their sawn ends with bark round them) or a hedge, its width, and its
    height, which says how long its shadow is (to the bottom right, the light coming from the top left, as on the
    rest of the map): a wall's, a palisade's, a hedge's and a fence post's from their foot, a fence rail's only that
    far off.
    **Shadows of fences, walls and hedges** (under Features) turns them off for the whole picture.
  - For roads, rivers and boundaries, **Width at point** sets the width at the marked point (eased to its
    neighbors'), so a river can widen; **Same width all along** takes those away again.
- **Use as the map's background** (the GM, opened from a map) generates the picture and makes it that map's picture,
  replacing the current one, and the board takes its size; it is kept among the campaign's backgrounds. The map keeps
  the **design** it was made from, so opening the generator from it again (**Edit...** by the map's picture, or
  **Generate...**) goes on from there;
  where the board's size has changed since, **Match the board** takes it, and where the map has another picture now,
  the page says so. The design goes with the map into campaign archives and map files (its picture with it), and is
  deleted with the map. **Download** saves the picture as a file
  instead (WebP, or JPEG where the browser cannot write WebP). A very big picture may be too large for some browsers
  (an iPad's among them): then make it smaller.

## Token maker

The **Token maker** page (linked at the bottom of the front page, from the image library, from a campaign's Pictures
page, on its **Tokens** tab, and wherever you choose a token's picture) cuts round tokens with a border out of your own
pictures. Anyone can use it, in a campaign or not; it draws in the browser, and nothing reaches the server until you add
tokens somewhere.

- The page starts with an example, a wizard, to try the tools on. The first pictures you add take its place, and that of
  any tokens you made of it.
- **Add pictures**, or drop them anywhere on the page: any kind of picture your browser can show (PNG, JPEG, GIF and
  WebP always), several at once, or ZIP files of them (up to 500 MB unpacked); at most 200 at a time, each at most
  16,384 pixels wide and high, and 100 million in all. Files that are no such pictures are left out, and a line says
  which (the first ten).
- **Placing a token:** the circle stays where it is, and you move the picture behind it. Drag moves it; the mouse wheel
  or a pinch zooms it round the pointer, out until the whole picture is in the circle; a double-click brings that spot
  to the middle. The arrow keys move it a pixel (ten with Shift) and **+** and **−** zoom. The arrow button puts it back
  as it was.
- **Done** (Shift+Enter) keeps the token. To make another from the same picture, move the picture to the next figure
  and press **Done** again. The tokens you have are thin rings on the picture, each with its number.
- **Done, next image** (Enter) keeps the token and goes on to the next picture that has none.
- **Changing one:** click its number on the picture, or the token in the list on the left; **Done** changes it. The
  trash can beside the name removes the token, the one in the list the picture with all its tokens; both have **Undo**.
- **Color behind the picture** fills what is see-through in the picture, and where it does not reach the border, as
  when a small picture is zoomed out. Without it, the color of the token on the board shows there. Every token has its
  own, and the next one starts with the color used last:
  - The **eyedropper** (or **I**, with the keyboard on the picture) takes the color from the picture: the circle shows
    the color under the pointer, a click takes it, and Escape cancels. Meanwhile the picture can be moved and zoomed to
    get at a small spot; the token stays as you placed it. The arrow keys move a crosshair, and Enter takes the color.
  - The colored button beside it opens the color picker, for any other color.
  - On a token you are done with, a new color counts at once, without **Done**.
  - **Use for all** gives every token you are done with the color shown. It is there when some have another, and has
    **Undo**.
- **Names** come from the files: "goblins", or "goblins 1" and "goblins 2" once there are two. Type another in the name
  field; it is the name of the token's file, too.
- **For all tokens** is how they look, all alike, also those already done; the browser remembers it:
  - **Size:** 128, 256 or 512 pixels across. 256 is sharp for most; 512 suits large creatures.
  - **Border:** its width and color; 0 for none. The border is as wide a part of the token in every size, so 7 pixels
    at 256 are 3.5 at 128.
  - **Format** and **Quality:** WebP makes small files, smaller with less quality; PNG larger ones, without loss. Where
    the browser cannot save WebP, the tokens are PNG.
- **Preview** shows the token alone, without the rim the board draws round it, at the board's size and at twice that, and
  how large its file is. The color behind them there is yours to pick, to see the token on the ground of your map:
  black, gray, white, brown and blue are offered, and the five others you used last. The browser remembers them; the
  token itself is not changed.
- **Download** saves the token in the circle; **Download all** those you are done with, as `tokens.zip`. The files say
  that they were created by Token Maker, with the address of this page; a program that shows a picture's details shows
  it.
- **Add to campaign** (GM, when the tab is in a campaign) adds those you are done with to the campaign's token pictures,
  as **Import token images (zip)** does with the zip: find them by name where you pick a token's picture.
  When you opened the page with **Token maker** there, the board stays open in its own tab, and the five newest wait for
  you under **Just added**, below the search field, until the board is loaded again. **Board** closes the tab. A
  player's token gets there by way of a file: **Download** it, then choose **Upload...** by the token's picture.
- **Add to Library...** (admins; without the sign-in gate, any game master) adds them to the
  [image library](#image-library), with the labels you choose for all of them. **Image library** at the top of the page,
  for the same people, opens the library in another tab, the same one each time, so your pictures here stay; a library
  open there shows the tokens you add.

The pictures are not kept: leaving the page with tokens you have not downloaded or added asks first.

## Picture tool

The **Picture tool** page (linked at the bottom of the front page, from the image library, the
[Token maker](#token-maker) and a campaign's Pictures page) crops a picture and makes its file smaller. Anyone can use
it, in a campaign or not. It works in the browser: nothing reaches the server but what a GM adds to their campaign.

- **Add a picture**, or drop one anywhere on the page: any kind your browser can show, up to 200 MB, 16,384 pixels wide
  and high and 100 million in all. One at a time; another takes its place.
- **Crop:** drag the frame to move it, and its corners and sides to resize it. What is dimmed is left out. The arrow
  keys move it a pixel (ten with Shift), and **Left**, **Top**, **Width** and **Height** set it in pixels.
  - **Free** takes any proportions, **Square** keeps it as wide as it is high.
  - **Whole picture** keeps all of it again.
- **Save as** is how large it becomes: type a width or a height, and the other follows, or pick a percentage. It is
  never made larger than the crop. A map with fewer pixels covers fewer squares: set **Width in squares** once it is
  uploaded.
- **Format:** **Automatic** makes a JPEG, or a WebP when parts of the picture are see-through (a PNG where the browser
  cannot save WebP), and says which. Or choose **WebP**, **JPEG** or **PNG** yourself: PNG loses nothing, but makes larger
  files. A JPEG has no see-through parts, so a picture that has them is saved as a WebP or PNG all the same.
- **Quality:** less makes smaller files with less detail. The browser remembers the shape, the format and the quality.
- **Before** and **After** show the size of the file and of the picture. **Result** above the picture shows it as it is
  saved, at its own size, and **Show the original** there the same part before it is written, to see the difference.
- **Add to** the campaign (GM, when the tab is in a campaign): choose what to **Use it as** (a map or background, a token,
  an object, a floor texture or a handout) and give it a **Name**, which is what you search for where you choose the
  picture. It is added just as **After** shows it.
  - Opened from the Pictures page, the kind shown there is chosen already, and **Pictures** leads back to what you added.
  - A token starts at the campaign's [size for tokens](#token-pictures), never larger than the crop; another size can be
    chosen, and the file can be at most 2 MB.
  - The picture stays, so you can add another part of it: the name suggested then is the next one, such as "cave 2".
- **Download** saves it under the file's own name. Without **Add to**, use it in a campaign by choosing **Upload...**
  where the picture is picked. A player does that for a token of their own.

A picture that moves, such as an animated GIF, stands still once it is saved here. Large pictures are
[made smaller](#large-pictures) by themselves when you upload them, so the page is for when you want to choose. The
picture is not kept: leaving the page with a crop or size you have not downloaded or added asks first.

## Image library

The **Image library** page (linked from the home page, the object generator and the Objects panel) holds ready-made
pictures for maps: objects, tokens and backgrounds. Anyone signed in, with an account or in a campaign, can browse it.

- **Samples:** above the library's own pictures, **Samples** holds pictures that come with RemoteRPG, so there is
  something to start with on any server: a map (River crossing) and tokens for heroes, goblins, undead, dogs, horses, a
  cow and a forest spirit. Where a picture is chosen for a campaign, it shows only those for that use (the map for a
  background, the tokens for a token). They are searched, selected, labeled and downloaded as the library's own
  pictures, but cannot be renamed or deleted. They start folded away once the library has pictures of its own: click
  **Samples** to fold or unfold them, which the library remembers in this browser. A search unfolds them while it finds
  some. A sample used in a campaign is copied there once, in the folder "Samples", as a library picture is, and players
  can use the token samples for their own tokens.

- **Finding pictures:** type part of a name, and choose labels to filter by: a picture must carry every chosen label
  (e.g. "lion" and "statue"). The labels not chosen are listed A to Z with how many pictures (samples too) carry them:
  the 30 most used, with how many more there are. Type in **Find a label** to narrow the list (labels that start with
  what you type come first), then click one (or press Enter for the first). A chosen label's **×** takes it off the
  filter, and **Clear labels** shows all pictures again. The newest come first; **Show more** fetches the next ones.
  When nothing matches, the library says what it looked for, and **Clear search and labels** shows all pictures again;
  an empty library says so, and how to go on (an admin uploads, and in a campaign you can upload your own).
- **Selecting pictures:** click a picture to select it; **Cmd**+click (**Ctrl**+click on Windows and Linux) adds
  another or takes it away, and **Shift**+click selects the run of pictures from the one clicked last. Each picture
  also has a check box in its corner (shown when you point at it, and on all of them once one is selected) that adds it
  or takes it away, from the keyboard too. **Escape**, a click between the pictures or **Select none** lets go;
  **Select all … shown** (or **Cmd+A**) selects every picture shown (**Show more** first for the rest). Showing more
  keeps what is selected; another search keeps the selected pictures it still shows, and says how many others were let
  go.
- **The panel beside the pictures** is about those selected (above them in a narrow window). For one picture it shows
  it larger with its type, size in pixels and the day it was added; for several, how many and small pictures of them.
  It lists their labels: those on all of them, and dashed those on some, with how many ("goblin 2 of 5").
  **Download** saves one picture whole, not the small preview; **Download 5 pictures** saves several as one ZIP file
  (with an approved account; at most 50 at a time, one such download at a time; one that would take longer than 20
  minutes is stopped, so choose fewer pictures on a slow connection). The ZIP file also holds
  `library-labels.json`, which tells the pictures' names and labels, so that a library they are uploaded to gets them
  too. The download icon on a picture (when you point at it) saves just that one, without its labels.
- **Showing the pictures:** the three icons above the pictures show them, the samples too, as **Large icons**,
  **Small icons** (more at once, with only their names) or a **List** (one line each: a small picture, then its name,
  labels, size, type and the day it was added). The library remembers the choice in this browser.
- **Using a picture:** wherever you choose a picture in a campaign (an object in the Objects panel, a token's picture, a
  map's background), **Upload...** takes a file from your computer, the search field under it finds the pictures the
  campaign already has (type words of their name or folder), and **Library...** opens the library; click a picture to
  use it. For a token's picture, **Token maker** opens the [page that makes tokens](#token-maker) in another tab. The
  campaign gets its own copy the first time (in the folder "Library"), so it stays when the library changes and travels
  with campaign downloads; using it again reuses that copy. A file the campaign already has is not stored again:
  uploaded under the same name, it is that picture; under another, a new picture showing the same file. Players can use
  library pictures for their own tokens; what they bring is a picture of their own (the same one again when they bring
  it again soon), unless a PC on a map they see has it already.
- **Admins** (without the sign-in gate, any game master) also change the library:
  - **Upload pictures** (PNG, JPEG, GIF or WebP, up to 20 MB each): they are named after their files and get the
    labels chosen in the filter. The **+** after the filter's **Find a label** creates a label and adds it to the
    filter, so the next uploads get it. Once uploaded, the new pictures are selected, with the panel's **Find a label**
    ready to type in, so they can be labeled at once (more than 60 are not selected).
  - **Upload pictures** takes ZIP files as well, several at once. When pictures come with labels, as those downloaded
    from an image library do, you are first asked **Put these labels on the pictures?**: untick those you do not want
    (**None** takes them all away), and **Upload 300 pictures**; **Cancel** uploads nothing. A label the library lacks
    is created with the first picture that has it. If your browser unpacked the ZIP file (Safari does), choose all the
    files in its folder, `library-labels.json` too. Before more than 50 pictures, or 200 MB of them, are uploaded from
    ZIP files without labels, you are asked too. The pictures in one ZIP file may be 510 MB together once unpacked.
  - A picture the library already has, a sample too, is not added again: it keeps its name and only gets the labels it
    lacks. The notice after an upload says how many were added and how many were there, with **Undo**, which moves the
    new pictures to the trash and takes the labels off the others again.
  - While pictures are uploaded you see how many are done, with **Stop**; keep the page open. Pictures that fail are
    listed with the reason, and **Try again** uploads only those. When the server cannot be reached or you were signed
    out, the upload stops, and **Continue** goes on where it was. When the connection broke while a picture was sent, it
    may have been uploaded all the same: **Continue** finds out, so that **Undo** takes it too.
  - **Download the whole library...** (with an approved account) saves every picture with its name and labels, and the
    samples that have labels, as ZIP files of at most 50 pictures, one after the other: a copy to keep, or to upload to
    another RemoteRPG by choosing all the ZIP files at once. Let the browser download several files if it asks. When
    one fails, **Try again** goes on from it. Pictures in the trash are not in it.
  - **Only pictures with no label** shows the pictures still to be labeled (choosing a label turns it off).
  - The panel changes the selected pictures. Rename one picture in its name field. Take a label off all of them with
    its **×**; a label on only some has a **+** that puts it on the others and a **×** that takes it off those. To add
    labels, type part of a name in **Find a label**: the labels not on all of them that match are listed A to Z; click
    one, or press Enter for the first, and it goes on every selected picture that lacks it. For a label that does not
    exist yet, click **+** after the search: a field opens with what you typed; press Enter to create the label and put
    it on the pictures (a label that already has that name, in any case, is put on instead), or Escape to leave it. A
    change to several pictures says what it did, with **Undo**. Labeled pictures stay shown even when they no longer
    match the search, until the next one. The panel stays in view while you scroll, so you can label one picture
    after another.
  - Samples are labeled in the same way, alone or together with uploaded pictures. A server that had no labels got a
    few to start with, such as "goblin", "undead" and "animal", on the samples: they are labels as any other, to
    rename, take off or delete.
  - **Delete 5 pictures...** (or the **Delete** key) asks first, then moves them to the trash, with **Undo**;
    campaigns that use them keep their copies. Samples among them stay (**Delete 3 of 5 pictures...**). **Trash** shows
    the deleted pictures instead of the library, with how many days each has left: select them to **Restore** them
    (with their labels) or **Delete for good...** at once. After 7 days in the trash (unless the server is set to another time) a picture is deleted for good;
    **Back to the library** shows the library again.
  - **Manage labels** lists the labels the same way, with a **Find a label** search and **Unused only** for the
    labels on no picture. Click a label to select it: rename it in its name field (Escape puts the name back; the
    pictures keep the label), click **show them** to filter the pictures by it, or delete it with the trashcan. A label
    on no picture goes at once; for one in use you are first told on how many pictures it is (they keep their other
    labels). With **Unused only** on, **Delete all … unused labels** deletes every label on no picture at once. The
    library can have 500 labels.

## Feedback

Something wrong, confusing or missing? **Feedback** at the top right of the home page tells how to reach the maker of
RemoteRPG: by email, which needs no account and which nobody else reads, or as an issue on GitHub, which everybody can
read and which needs a GitHub account. It is there too in the line of links at the top of these pages, in the menu with
your name on the board (it opens in the help tab, so the game stays), and in the generators and the token maker (in a
new tab, so what you are making stays). **Tell me** above the contents here and at the end of each step-by-step guide
leads to it as well.

The version of RemoteRPG is filled in for you when the server tells it, and nothing else about you or your game is. A
problem in your game, such as a code that does not work, is for your Game Master; one with your account or with the
server is for whoever runs it (**Terms & privacy** says who); and a security hole is reported in private, with the link
at the end of the page.
