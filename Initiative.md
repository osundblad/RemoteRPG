# Initiative

A plan for initiative as an optional campaign feature: who acts when in a fight, for Dungeons & Dragons, RuneQuest,
Drakar & Demoner and the other games people run on RemoteRPG. It builds on the turns, acted marks and states maps
already have, so a campaign that leaves initiative off plays as today. Phases 1 to 3 are built (see §8 for what they
left out or do differently); phases 4 and 5 are not.

Sections:

1. What RemoteRPG has today
2. What the games need
3. What other tools do, and where they fall short
4. The design
5. Server
6. Frontend
7. Presets for the bundled systems
8. Phases
9. Decisions to make (with a recommendation each)
10. Left out on purpose
11. Sources

## 1. What RemoteRPG has today

- **Turns per map** (`TurnTracker`, the map's Turns box): a counter (`GameMap.turn`), **New turn** (GM), and an acted
  mark per token (`Token.acted`) that the GM sets on any PC/NPC and a player on those they control (button or A). The
  counter is really a round counter: New turn clears every acted mark.
- **States per map**: campaign states (Stunned, Prone...) with "lasts turns" and "may act". New turn counts the turns
  down. A token in a state that may not act is marked as having acted. The turns left can be kept from the players
  (`PlayerFilter` leaves them out).
- **Sheets**: stats, attributes (`$ras`), skills, gear and derived values. Formulas are `DiceExpression`s that read the
  sheet, roll tables and can already roll dice (`d(20)`, `nd(1, 10)`, `ndh`, `ndl`). Derived values forbid dice only
  so that a sheet shows the same value every time (`DerivedValues.NO_DICE`).
- **Dice log** (`DiceRolls`): server-side rolls, hidden rolls, "Roll for all PCs", labels.
- **Visibility on the server**: `PlayerFilter` never sends unrevealed NPCs, or NPCs outside the PCs' field of vision.
- **One instance, play state in memory**: every command takes its campaign's turn (`CampaignOrder`). Maps are written
  in the committing transaction, so a fight's state on the map is safe across a restart.

Initiative therefore needs no new kind of turn. It adds *an order* to the round the map already counts.

## 2. What the games need

The research covered D&D (AD&D 1e/2e, 3.5, 4e, 5e, 2024), Pathfinder 2e, RuneQuest (RQ2, RQ3, RQG), Mythras, BRP,
Call of Cthulhu, every Drakar och Demoner edition (rule texts from 1982, 1984, Expert, 1987, 1991, 1994, 2000 and the
2023 Fria Ligan edition), Savage Worlds, Shadowrun 5e/6e, WFRP 4e, the Year Zero Engine games, Genesys, Symbaroum,
13th Age, B/X and OSE, Hero, Feng Shui 2, Shadow of the Demon Lord, Lancer, Daggerheart, Marvel Multiverse and Cypher.

| Game | What gets a place | Value | When | Order | Ties | Extra turns, changing places |
|---|---|---|---|---|---|---|
| D&D 5e (2014) | each creature; one roll per group of identical monsters (optional) | d20 + DEX mod | once | high first | DM / players decide | Ready; lair actions on 20, losing ties; legendary actions after others' turns |
| D&D 2024 | as 5e | as 5e; surprised roll with disadvantage | once | high | as 5e | Alert: swap with a willing ally |
| AD&D 2e | side (optional: each) | d10 per side (+ weapon speed, casting time) | every round | **low** first | simultaneous | second attacks after everyone's first |
| D&D 3.5 / 4e | each | d20 + mods | once | high | higher mod, then roll-off | Delay (new place for good), Ready; surprise round |
| Pathfinder 2e | each | Perception, or a skill that fits | once | high | foes beat PCs | Delay (rejoin after any turn, place kept) |
| RuneQuest Glorantha | each action | strike rank = DEX SR + SIZ SR + weapon SR (+5 to ready, +1 per 3 m) | every round, from what each one declared | **low** first, 1–12 | higher DEX, then simultaneous | several actions at later SRs; over 12 goes on into the next round |
| Mythras | each | d10 + (DEX+INT)/2 − armour | once | high | simultaneous | action points spent in cycles |
| BRP / CoC 7e | each | DEX (readied firearm: DEX + 50) | fixed | high | BRP: missiles, then weapon length, then skill | — |
| DoD 1982 | each | SKI, static | — | high; intent declared lowest first | — | missiles before melee |
| DoD 1984 / Expert | side, then each | T10 per side picks who declares and moves first; strikes by SMI | every round | high | simultaneous | Expert: extra attacks last in the round |
| **DoD 1987–1994** (the bundled DoD's stats) | each | **1T10 + SMI** | **every round** | high | **reroll among the tied** | 1991: magic before melee; second attacks after everyone's first |
| DoD 2000 (Riotminds) | each, or a group | 1T10 ± modifier | every round | **low** | simultaneous | wait: +X to the value, −X to the skill |
| **DoD 2023 / Dragonbane** | each; NPCs may share a card (only 10 cards) | **cards 1–10** | **every round** | **low** | — (no two alike) | monsters draw one card per Ferocity; **wait = swap cards with someone who has not acted**; Veteran keeps last round's card; Lightning Fast draws two, keeps one; surprise: choose any card |
| Year Zero Engine | each; NPC groups share | cards 1–10 | once (hidden variant: every round) | low | — | swap with anyone not acted, who cannot refuse |
| Savage Worlds | each; Extras share | 54 cards with Jokers | every round | Ace high | suit ♠ ♥ ♦ ♣ | Jokers act any time, reshuffle after; Level Headed draws more; Hold |
| Shadowrun 5e | each | REA + INT + Nd6 | every round | high | Edge, REA, INT | passes: −10 per pass while above 0 |
| WFRP 4e, Symbaroum, 13th Age, Marvel | each (13th Age, Marvel: one roll per monster group) | a stat, or roll + stat | fixed / once | high | a second stat, or PCs first | — |
| B/X, OSE | side | d6 per side | every round | high | simultaneous / reroll | phases: move, missiles, spells, melee |
| Genesys, Cypher, SotDL | **slots** per side; any unacted member takes one | roll / test / fast or slow | once | slots ranked | PC | players choose within their side |
| Lancer, Daggerheart | — | none: popcorn, spotlight | — | the actor picks who is next | — | — |
| Hero, Feng Shui 2 | each | SPD chart / shot counter | clock | — | DEX | a clock rather than a list |

What actually varies, so what the design must be able to say:

- **The value**: a stat, a roll plus modifiers, a sum of parts that depends on the declared action (strike ranks), or
  a card.
- **When it is decided**: once per fight, or anew every round.
- **The order**: highest or lowest first, sometimes in phases first (magic before melee, fast before slow).
- **Ties**: a list of tie-breakers ending in reroll, simultaneous, PCs or foes first, or the GM's choice.
- **Who has a place**: each creature, a group of alike monsters sharing one value, a whole side, or open slots.
- **More than one turn a round**: extra cards (Ferocity), passes, later strike ranks, legendary actions.
- **Changing the order**: hold and act later, delay for good, swap cards, wait at a penalty.
- **Surprise**: skip the first turn, a worse roll, a modifier, or the attacker picks a card.
- **Bookkeeping**: states lasting rounds, or until the start or end of somebody's next turn.

## 3. What other tools do, and where they fall short

Looked at: Foundry VTT (core, dnd5e, pf2e, the RuneQuest Glorantha system, the official Dragonbane system with Year
Zero Combat, SWADE, and the modules people add), Roll20, Fantasy Grounds, Owlbear Rodeo, Improved Initiative, Avrae,
D&D Beyond Maps, Shard, and MapTool, whose code is in `../maptool`. Reddit could not be read (it blocks automated
fetches), so the complaints come from GitHub issues, the vendors' own forums and module pages.

Where they fall short, and the evidence:

1. **Games that are not "d20, highest first" are bolted on.**
   - Foundry's RuneQuest system has strike ranks typed in by hand, extra actions made by duplicating the entry, and a
     `TODO` about simultaneous ties.
   - Card initiative needs a whole module (Year Zero Combat, SWADE).
   - Fantasy Grounds' BRP ruleset leaves out the weapon SR.
   - Roll20 users call Dragonbane initiative time-consuming.
2. **Timed effects run out at the wrong moment.**
   - Fantasy Grounds counts durations by initiative number, so ties, "until the end of your next turn" and rerolling
     every round break them (forum threads).
   - Foundry needed modules until v14, and v14 disables an expired effect rather than removing it.
   - pf2e issue #18990: on whose turn does it run out?
3. **Setting up a fight with many monsters is tedious.**
   - Rolling each one is slow.
   - Groups of monsters were requested in Foundry from 2019 (#1087) and are API-only since v13.
   - On Roll20, deleting the token rolled for a group drops the whole group.
4. **Players miss their turn.**
   - Foundry has four or more modules for "your turn" and "up next" notices.
   - A marker for who is next is an open request (#14339).
5. **There are no entries without a token** (lair actions, hazards, countdowns).
   - The Foundry request has been open since 2020 (#2042).
   - dnd5e 6.0 crashed on a placeholder (#7499).
6. **Players cannot type a roll of physical dice** (Foundry #4488, open since 2021).
7. **Reordering, delaying and going back are clumsy.**
   - In Foundry, reordering moves whose turn it is (#12990).
   - Fantasy Grounds has no delay, and D&D Beyond Maps cannot reorder.
8. **Hidden information is all or nothing.**
   - Foundry can hide a creature but not just its value (#4534).
   - MapTool sends hidden NPCs to every player and hides them only on screen. Its permission checks are made only in
     the player's own app (`InitiativeList`, `ServerMessageHandler`).
9. **Tokens move out of turn.** Locking movement to the one whose turn it is has been requested in Foundry since
   2020 (#3577). MapTool's lock is checked only in the player's own app and is easy to get round.
10. **Turn events depend on a client.** Foundry runs start- and end-of-turn effects on one chosen GM client.
11. **Order kept as a position in a list.** MapTool and Roll20 point at the current entry by its index. MapTool drops
    an update for a token that is in the list twice.
12. **Tablets and phones are an afterthought.** D&D Beyond's Start Combat button falls off an iPad screen. Foundry has
    no real touch support.

What the better tools got right, and this plan takes:

- **Improved Initiative**: durations tied to the start or end of a given creature's turn, which Previous puts back.
- **Avrae**: free entries at a fixed value (`add 20 "Lair Action"`) and monster groups with one roll and numbered
  names.
- **SWADE**: Hold with "act now" and "act after this one".
- **Year Zero Combat**: one card deck for the fight, extra cards from a stat, and swapping cards.
- **RuneQuest 6.0**: values gathered first, then the GM starts the round.
- **Fantasy Grounds**: "show the order to the players: all, friendly, none", and "skip the hidden ones so their turn
  cannot be guessed".

### How RemoteRPG can do better

1. **One engine with settings, plus presets per game.** Strike ranks are worked out from the sheet, cards are part of
   the engine rather than a module, values are drawn anew each round if the game says so, and extra turns come from a
   sheet value.
2. **Durations count on turns, on the server, and Previous undoes them.** An expiry is announced, never silent.
3. **Starting a fight is one click.** The tokens on the map are picked already, alike NPCs share a value, the server
   rolls the NPCs, and players roll on their own device or type what their own dice showed.
4. **Nothing hidden reaches a player's browser.** That covers unrevealed and unseen NPCs, and NPC values when the GM
   keeps them.
5. **Whose turn it is points at an entry, not a position.** Moving entries around never changes whose turn it is.
   Hold, act now and swap are moves of their own.
6. **Free entries**: lair actions, a trap that goes off, reinforcements in 3 rounds, the escalation die.
7. **Everybody sees whose turn it is.** A ring on the current token, a fainter one on the next, "Your turn" and
   "You're next" notices, and an End turn button and key for the player.
8. **Optional: only the current PC/NPC moves**, checked on the server.
9. **Made for tablets and phones**: a compact strip of who acts next, and big buttons.

## 4. The design

### 4.1 Campaign: initiative rules

Initiative is a campaign option, off by default, next to hit points on the **Campaign** page. It goes in the
campaign settings file and the campaign archive like the other rules. Turning it on adds **Start fight** to the
Turns box of every map. Picking a preset fills in every field below, and each one can then be changed.

| Setting | Values | Default |
|---|---|---|
| Value from | **Roll** (a formula), **Cards** (a deck), **Typed** (the GM and players type it) | Roll |
| Formula | an expression like derived values, but it may roll dice. It reads stats, attributes and derived values that are numbers (`$dexmod`). | `d(20)` |
| Without a sheet | a formula for PCs/NPCs without a sheet, or without a stat the formula reads; empty: typed | `d(20)` |
| When | **Once** per fight, **Every round** | Once |
| Order | **Highest first**, **Lowest first** | Highest first |
| Ties | up to three tie-breaker formulas (`$DEX`), then: **PCs first**, **NPCs first**, **Roll again**, **As placed** (the GM drags), **At the same time** (later phase) | As placed |
| NPCs alike | **One value each**, **One per name** (Orc 1–5 share a value) | One per name |
| Players roll | the players roll, draw or type their own PCs' values; otherwise the server rolls every one | on |
| NPC values | **GM only** or shown | GM only |
| Surprise | **Nothing**, **Skip the first turn**, **Other formula** (D&D 2024: roll twice, keep the lower), **Modifier** (Mythras −10, RQG +3 SR) | Nothing |
| Next round | **Starts by itself** after the last turn, or **New round** is pressed | pressed |

The settings should be be stored as yaml, json, or jsonb in DB not one attribute per columns, as there should be no need for foreign constraints, joining tables, etc.

Later phases add the deck (§4.5), extra turns (§4.7), phases within a round, a declaration step, a weapon's initiative
modifier and the movement lock.

The **formula** uses the expression language derived values already use, so a game's tables work in it too, for
example a DoD table that turns SMI into a modifier. Two small changes to the language:

- Expressions accept dice as they are written in the dice log, `d20`, `1d10` and `1T10`, besides `d(20)`.
- An initiative formula reads the sheet's derived values by name, so a game defines `dexmod` once and uses it on the
  sheet and in initiative.

The **dice log** shows each roll with its dice, not just the total (the evaluator records the dice it rolls).

### 4.2 Map: the fight

A fight belongs to a map, as turns and states do. Starting one turns on the map's turns and starts at round 1. The
round is the counter the map already has (`GameMap.turn`), so states keep counting down as they do now.

A fight is a list of **entries** in the order they act, plus what is going on now. Each entry has:

- `id`: whose turn it is points at this id, never at a place in the list.
- `tokens`: one PC/NPC usually. Several for a group sharing a value (Orc 1–5, Dragonbane NPCs on one card, Savage
  Worlds Extras) or for a whole side. None for a free entry.
- `label` for a free entry ("Lair actions", "The ceiling collapses").
- `value`: a number. It may be missing while it is still to be rolled, drawn or typed.
- `ties`: the tie-breakers worked out when the value came, so reloading changes nothing.
- `card`: phase 2.
- `acted`, and for a group, which of its tokens have acted.
- `held`: holding its action.
- `waited`: has already swapped this round.
- `surprised`.
- `hidden` (free entries only; an NPC entry follows its token).
- `extraOf`: the entry this one is an extra turn of (phase 2 and later).

What is going on now:

- `stage`: **Gathering**, **Running** or **Round over**.
  - *Gathering*: the values are being rolled, drawn or typed; it is nobody's turn.
  - *Running*: `current` is the entry whose turn it is.
  - *Round over*: everybody has acted and New round has not been pressed yet.
- `current`.
- The deck (phase 2).

**Token.acted stays the mark the board draws.** The server sets it when all of a token's entries this round are done
and clears it at a new round. So dimming, the green tick and "may act" keep working unchanged, and a token outside
the fight keeps its own mark by hand as today.

### 4.3 Turn flow

1. **Start fight (GM).**
   - A box lists the map's PCs/NPCs, ticked: every PC, and the NPCs shown to the players. Hidden NPCs are listed
     unticked, and the GM can tick them.
   - NPCs with the same name apart from their number are grouped when the rules say "one per name". The GM can split
     a group or put tokens together.
   - **Surprised** checkboxes.
   - **+ Entry** adds a free entry.
2. **Gathering.**
   - The server rolls or draws every NPC at once. Rolls go to the dice log, hidden for NPCs when their values are the
     GM's.
   - With "players roll", each player gets **Roll initiative** for their PCs, and a field to type what their own dice
     showed instead.
   - The GM sees **Waiting for: Anna, Erik**, and has **Roll for the rest** and a field per entry.
   - When the last value is in, the round starts. The GM can also press **Start round** before then, and entries
     without a value wait at the end. That is what RuneQuest needs every round, and what a game that rerolls each
     round needs.
3. **Running.**
   - **Next** (GM, or the player controlling the current entry, also with the A key or End turn) marks the current
     entry acted and moves on to the next entry that has not acted and is not held.
   - Entries whose tokens are all in a state that may not act are skipped. They are shown passed over, with the
     state's icon, as their tokens are marked acted today.
   - A group's turn lets its tokens act in any order, ticked as today. Next ends the group's turn.
4. **The end of a round.**
   - After the last entry the stage is *Round over*. **New round** (or the setting "starts by itself") counts the
     round on, counts the states down as New turn does now, and clears the acted marks.
   - With **Every round** the values are cleared and gathered again (back to 2). With **Once** the next round starts
     at the top.
5. **Previous (GM)** goes back one turn, also into the round before. In the first phase that means only `current`
   and the acted marks. Phase 3 also puts back what the turn changed: states counted down or run out, values rolled
   for the round.
6. **Joining part way.**
   - A PC/NPC added to a running fight gets a value as in 2 and is put in its place.
   - When that place is before `current`, it acts from the next round (D&D's rule). The GM can press **Act now** for
     it.
7. **End fight (GM)** clears the fight and leaves the map's turns on, as they were before.

### 4.4 Values, order and ties

- **Order.** Entries are ordered by phase (later), then by value (highest or lowest first), then by the tie-breakers.
  A tie that is left is handled as the rules say:
  - *Roll again* rolls a d100 among the tied, kept as the last tie-breaker.
  - *PCs first* and *NPCs first* do what they say.
  - *As placed* keeps the order the entries came in, and the GM drags them.
- **The GM can always drag an entry** to another place in the order. Dragging leaves its value as it is. Whose turn it
  is stays the same, because `current` is an id.
- **Typed values** are always possible:
  - The GM types any entry's value, and a player their own PCs' values while gathering. The order follows at once.
  - For DoD 2000's "wait": the player types the higher value and takes the penalty to the skill themselves.
- **A value worked out from the sheet**: when the formula fails (missing stat, time up) the entry falls back to
  "Without a sheet". When that is empty, the entry waits for a typed value, and the GM sees why on it.

### 4.5 Cards (phase 2)

- **The deck belongs to the fight.** Settings:
  - **1–10**, for Dragonbane and the Year Zero Engine.
  - **54 with suits and two Jokers**, for Savage Worlds. Order by rank, then suit ♠ ♥ ♦ ♣. A Joker goes first and
    reshuffles after the round.
- **When the deck is shuffled**: every round (Dragonbane), after a Joker (Savage Worlds), or once (Year Zero Engine).
- **Drawing.** The server draws, so nobody can pick their card, and every draw is shown in the dice log. A deck
  smaller than the fight (Dragonbane's 10 cards) refuses to deal more and suggests grouping NPCs.
- **Per PC/NPC, from the sheet** (formulas reading attributes):
  - **cards drawn, keep the best**: Dragonbane's Lightning Fast, Savage Worlds' Level Headed.
  - **turns per round**: Dragonbane's Ferocity, Year Zero's Speed. Each extra turn is an entry of its own with its
    own card.
- **Moves with cards:**
  - **Wait / swap** (Dragonbane, Year Zero). On its own turn an entry swaps cards with one that has not acted and has
    not waited. The other cannot refuse, and the turn passes to whoever now holds the lower card. A player can swap
    their own PCs, the GM any entry.
  - **Keep last round's card** (Dragonbane's Veteran) is ticked before the round's draw.
  - **Choose a card** (surprise in Dragonbane and the Year Zero Engine) is for the GM: the next draw for that entry is
    the card picked.

### 4.6 Changing the order

- **Hold.**
  - On its turn an entry can hold. It moves to a **Held** row under the order and the turn passes on.
  - Its controller, or the GM, later presses **Act now**. Pressed during someone else's turn, a menu offers **Now**
    (interrupt: the held entry becomes current, and the one interrupted carries on afterwards) or **After this turn**.
  - The rules say whether the new place is kept in later rounds: D&D 3.5 and PF2e delay keep it, and Savage Worlds'
    hold carries over into the next round.
- **Delay** is Hold followed by Act now at a chosen place.
- **Ready** (D&D 5e) is Hold with a note of what triggers it, shown on the entry.
- A held entry still **counts down its states** at the round's end.

### 4.7 More than one turn a round (phases 2 and 4)

- **Extra entries per PC/NPC**, from a formula, e.g. `($grymhet ?? 1) - 1` for Dragonbane monsters.
- **Where an extra entry goes:**
  - **Same rule** (draws its own card, or rolls its own value).
  - **Value + N**: RuneQuest's next action at a later SR.
  - **Value − 10 in the next pass, while above 0**: Shadowrun 5e passes, kept apart with phases.
  - **After everyone's first turn**: AD&D 2e, DoD Expert and DoD 1991 second attacks.
- **+ Action** while gathering adds one by hand, at a value typed. That is how RuneQuest declares a second attack or
  a spell.
- **Strike ranks over 12** (a setting: a round is N long, the rest goes on) leave an entry in the next round at the
  value minus 12. A 17-SR spell goes off on SR 5 of the next round.

### 4.8 States and durations (phase 3)

- **Each campaign state gets "counts down at"**:
  - **New round**, as today, and the default, so nothing changes for existing campaigns.
  - **Start of its turn**.
  - **End of its turn**.
- In a fight, a state on a token counts at its own entry's turn, or at the new round when the token is not in the
  fight.
- **"Until the end of the caster's next turn."** When a state is put on a token during another entry's turn, the ring
  menu's turn picker offers **…on [current]'s turns**. The state then counts down on that entry's turns, not its
  bearer's. That covers 4e, 5e and PF2e without the GM having to pick anyone.
- **Done on the server.** It needs no GM client, so it works with the GM's tab closed or two GMs connected.
- **Announced.** When a state runs out, a line says so ("Stunned is over: Orc 2"), shown to whoever may see that
  state's turns.
- **Previous puts back** what the turn counted down or cleared.
- **The fight log.** A short in-memory log of the fight (rounds, turns, values, holds, swaps, expiries) can be read
  from the tracker. It is gone after a restart, like the dice log.

### 4.9 Players and visibility

All filtering is done on the server, in `PlayerFilter`, as for everything else. Hidden things never leave it.

- **Entries of unrevealed NPCs are not sent.**
- **Entries of revealed NPCs outside the PCs' field of vision** are sent as their token id and place, without the
  value, and the players' tracker leaves out entries whose token it has not got. (Stricter alternative: §9.)
- **NPC values for the GM only**: the server leaves out NPC values and cards. Players see the order, not the numbers.
- **A hidden entry's turn.**
  - Players see **GM's turn** with no place in the order, so they cannot work out where the hidden NPC sits, or
    nothing (the rule "skip hidden turns").
  - The GM sees the turn as usual, dimmed.
- **What players may do:**
  - roll, draw or type values for the PCs they control, while gathering;
  - end their own turn;
  - hold and act now with their own entries;
  - swap with an unacted entry when the cards allow it.
- **Everything else is the GM's.** Every check is made on the server.
- **Player view (GM).** The GM's player view shows the tracker as the players see it.

### 4.10 On the board

- **Current entry's token(s)**: a ring for everybody. The next entry's token(s) get a fainter ring.
- **"Your turn"**: a notice at the top of the board for whoever controls the current entry, with **End turn**.
  - The tab's title says "Your turn" while the browser shows another tab.
  - Settings (Misc tab) has a sound, and phone vibration. Both are opt-in.
- **"You're next"**: a small notice.
- **Pan to the current token**: a setting, off by default. On for "my turn" only, if wanted.
- **Turn strip (optional)**: a compact strip along the top of the board with the next few entries' colors or
  pictures. It is made for phones and tablets, where the side panel is usually closed.
- **Keys** (changeable on the Keyboard shortcuts tab):
  - **N**: Next (GM, and whoever controls the current entry).
  - **Shift+N**: Previous (GM).
  - **A**: End turn on one's own current entry; otherwise the acted mark as today.
  - **H**: Hold.
- **Only the current one moves** (phase 4, off by default). Players move only the tokens of the current entry. The
  move and drag commands refuse others on the server, and the GM is not limited.
- **Movement this turn** (phase 4, an idea).
  - The current token shows how far it has moved since its turn started.
  - A derived value named in the rules gives the limit, such as DoD's `förflyttning` or D&D's speed, and going over
    it is shown.
  - No tool surveyed does this for every game.

### 4.11 Free entries

- **What they are**: a label, a value, hidden or shown, and optionally a counter per round.
- **The counter** goes up or down each round and the entry says when it reaches a number. Examples:
  - "Reinforcements: 3, 2, 1".
  - 13th Age's escalation die: up by 1 from round 2, at most 6.
- **Ties**: they lose ties (lair actions on 20), unless their own tie setting says otherwise.

## 5. Server

- **Rules.** `InitiativeRules` is a record on `CampaignRules`: `initiative`, null for off. It is JSON, like the other
  options, with defaults filled in by the record. It goes in the campaign settings file, which the frontend converts
  in `campaign-settings-yaml.ts`, and in the campaign archive. The rules are checked when saved, as derived values
  are, against sample stats, so a bad formula is refused with a reason.
- **A fight on a map.** `Combat` is JSON in a new column `game_map.combat`, from a new Flyway migration (`JsonColumn`,
  `Rows.GameMapRow`, `Kinds`), so it is written with the map in the committing transaction. `StoreSchemaTests` checks
  that the row and table match. No migration rewrites data. Entries refer to token ids:
  - Deleting a token takes it out of its entries, and removes an entry left with no tokens. `TokenCommands`,
    `UndoService` restores the entry when the token is undeleted, and deleting a map takes the fight with it.
- **Service.** A new `InitiativeService`, or `CombatTracker`, beside `TurnTracker`.
  - It does start, end, next, previous, new round, value, roll, draw, move, hold, act now, swap, add and remove
    entry, group and split.
  - It reuses `TurnTracker`'s countdown of states and its "may act" check, moved to where both can call them.
  - Rolling uses the sheet's variables (`DerivedValues.variables`, plus numeric derived values) and a shared time
    limit for all the sheets a command works out, as `SheetCampaign.derivedBudget` does.
  - Rolls go to the dice log through a new `DiceRolls` method for rolls the server makes, labelled "Initiative".
- **Commands.** STOMP commands under `/session/{id}/map/{mapId}/combat/...`, in `BoardMessageController`.
  - Each command is checked on the server: the GM may do anything; a player only acts on entries whose tokens they
    all control, and swaps only as the rules allow.
  - They take the campaign's turn as every command does.
  - The player limits on how often they may roll apply.
- **Events.** One event, `COMBAT_UPDATED`, carries the whole fight. It is small: at most a few hundred entries, and
  usually a dozen. That is simpler and safer than updates to single entries by place (MapTool's problem in §3).
  - `PlayerFilter` decides what the players get (§4.9). Every event type is decided there already, so the new one
    must be.
  - `BoardSnapshots` includes the fight in a board load.
- **Limits** (`BoardValidation`):
  - 600 entries (the 500 tokens of a map plus free entries);
  - labels of at most 100 characters;
  - formulas of at most 500 characters;
  - three tie-breakers;
  - ten phases;
  - values from −9999 to 9999.
- **Previous.** A bounded list per map, in memory, of what each turn change did (as `UndoService` keeps undos). It is
  gone after a restart; then Previous only moves `current`.
- **Archives.** The campaign archive keeps the rules and a running fight, so a backup taken mid-fight restores it.
  Map files (`MapFileService`) leave the fight out. `BundledDataCopiesTests` checks the test copies when the bundled
  settings get initiative presets.

## 6. Frontend

- **`CombatCommands`** (`core/commands/`, like `TurnCommands`) sends the commands. The board store keeps the fight of
  the shown map from `COMBAT_UPDATED` and the board load.
- **The tracker** takes the place of the turn bar at the top of the PC/NPC list while a fight runs:
  - **Round N**, Next, Previous (GM), and New round when the round is over.
  - The ordered rows: value or card, name, state icons, acted, a ring on the current row.
  - A **Held** row and a **Waiting for** line while gathering.
  - The list's other tokens follow under **Not in the fight**.
  - The GM drags rows; the menu on each row has hold, act now, swap, remove, value and split from group.
- **Start fight** opens in the panel, as Copy from other maps does.
- **Campaign page → Initiative**: a preset menu, then the fields of §4.1 with their own Save, as Hit points and
  Derived values have. **Try it** rolls the formula for a chosen PC/NPC and shows the dice.
- **On the board**:
  - the rings, in `token-layer.ts`;
  - the "your turn" and "you're next" notices;
  - the optional strip;
  - the keys, in `board-shortcuts.ts`.
- **Settings**: sound, vibration and pan to the current token, on the Misc tab.

## 7. Presets for the bundled systems

The presets go into `systems/*/campaign settings.yaml`, and their test copies, under `initiative:`. The formulas use
the expression language as it is today. With the dice literals of §4.1, `d(10)` could be written `1T10`.

```yaml
# Dungeons & Dragons (5e; 2024: surprised roll twice and keep the lower)
initiative:
  value: roll
  formula: d(20) + floor(($DEX - 10) / 2)
  without sheet: d(20)
  when: once
  order: highest first
  ties: [$DEX]
  last tie: as placed
  npcs alike: one per name
  surprise: other formula
  surprised formula: ndl(1, 2, 20) + floor(($DEX - 10) / 2)
```

```yaml
# Drakar & Demoner, 1987-1994 rules (the bundled sheets' STY, SMI, STO...)
initiative:
  value: roll
  formula: d(10) + $SMI
  without sheet: d(10)
  when: every round
  order: highest first
  last tie: roll again
```

```yaml
# RuneQuest (strike ranks; the bundled sheets have AGI where RQG has DEX)
initiative:
  value: roll           # no dice: the formula works out the base SR, adjusted while gathering
  formula: >-
    ($AGI <= 5 ? 5 : $AGI <= 8 ? 4 : $AGI <= 12 ? 3 : $AGI <= 15 ? 2 : $AGI <= 18 ? 1 : 0)
    + ($SIZ <= 6 ? 3 : $SIZ <= 14 ? 2 : $SIZ <= 21 ? 1 : 0)
  when: every round
  order: lowest first
  ties: [$AGI]
  last tie: as placed     # "at the same time" once phase 4 has it
```

Presets offered on the Campaign page besides those three:

| Preset | Formula and settings |
|---|---|
| D&D 2024 | as D&D above |
| Pathfinder 2e | Perception: a formula on a skill value |
| Drakar och Demoner 2023 / Dragonbane | cards 1–10, every round, lowest first, extra cards from `grymhet` |
| Year Zero Engine | cards 1–10, once, lowest first |
| Savage Worlds | 54 cards, every round, after a Joker |
| Call of Cthulhu / BRP | `$DEX`, once, highest first |
| Mythras | `d(10) + ceil(($DEX + $INT) / 2)`, once |
| WFRP 4e | `$I`, ties by `$Ag` |
| Side initiative (B/X) | `d(6)` per side, phase 4 |
| Custom | — |

To check against the books before shipping:

- the RuneQuest SR tables above;
- that the bundled DoD system's derived value names fit;
- which attribute the bundled DoD monsters would use for Ferocity, if DoD 2023 monsters are added.

## 8. Phases

Each phase ends with its tests, USAGE.md and a TODO.md "Done" line, as CLAUDE.md asks. Each one is usable on its own.

### Phase 1: the order

Covers D&D, PF2e, classic DoD, CoC/BRP, Mythras, WFRP, 13th Age and Marvel, and RuneQuest with strike ranks worked
out and adjusted by hand.

- The rules with formula, without-sheet, once or every round, order, ties, NPCs alike, players roll, NPC values, and
  next round. The dice literals and derived values in formulas.
- The fight on a map:
  - start, gathering, running, Next, Previous (current only), new round, end;
  - typed values;
  - groups;
  - free entries (no counter);
  - joining part way;
  - drag;
  - Hold and Act now;
  - skipping those that may not act.
- Server filtering, rings, "your turn" and "you're next", the keys, and the presets for D&D, DoD and RuneQuest.

**As built**, phase 1 differs from the plan above in these ways:

- **Previous** goes back within the round only (and from Round over to its last turn). Going back into the round
  before would leave the states counted down at New round as they are, so it waits for phase 3, which puts back what
  a turn changed.
- **Surprise** has *Nothing*, *Skip the first turn* and *Other formula*; a *Modifier* is written into the surprised
  formula (Mythras: `... - 10`).
- An initiative formula cannot roll a table itself; it reads the derived values, which can. Derived values are read
  by name with spaces written as `_`, and worked out only when a formula reads a name the stats and attributes lack.
- A value that is not whole is rounded down. The last tie *Roll again* draws a number (1 to 1 000 000) with each
  value rather than a d100 when the tie happens, so a tie is decided the same way on every reload.
- The players' view leaves out unrevealed NPCs and hidden free entries, and the NPCs' values when they are the GM's or
  the NPC is out of sight (the simple way of §9.4). Revealing or hiding an NPC in the fight sends the fight again.
- A token deleted leaves the fight; Undo brings the token back but not its place in the fight.
- The dice log shows each roll's dice (those of each size together), then what the rest of the formula added. Dice
  that do not count (the lower of `ndh`) are left out.
- **Try it** on the Campaign page, sounds, vibration, panning to the current token and the turn strip are not built.
- Grouping in Start fight is by name only (with Separate); in the tracker the GM groups an entry with the next one
  (its menu's **Group with next**) and splits off a group's last PC/NPC (**Split**).

**Tests:**

- Unit tests for ordering and ties: parameterised over the presets, with every last-tie rule, and ties that stay put
  across reloads.
- Formula rolls with recorded dice.
- Spring tests through the service:
  - the whole flow;
  - whose turn it is after a drag, a hold or a token deleted;
  - every refusal, with its status and message (`Refusals.refused`);
  - what players receive (unrevealed, unseen and hidden values);
  - the archive round trip.
- `StoreSchemaTests`.
- Frontend specs for the tracker and the YAML conversion.

### Phase 2: cards and extra turns

- The deck:
  - 1–10 and 54 with Jokers;
  - when it is shuffled;
  - cards drawn and kept;
  - turns per round from the sheet;
  - wait/swap;
  - keep last card;
  - choose a card.
- The Dragonbane, Year Zero and Savage Worlds presets.
- **Tests:** the deck as a unit, with a seeded random; who may swap with whom; the deck running out.

**As built**, phase 2 differs from the plan above in these ways:

- The rules get **Deck** (1 to 10, or 52 and two Jokers), **Shuffled** (every round, after a round with a Joker,
  only when the deck runs out), **Cards drawn** and **Turns per round** (formulas by the sheet, 1 by default, at
  most 5 cards and 10 turns), **Wait** and **Keep card**. Waiting works with rolled values too, not only cards.
- A card is a number (1 to 10; of the 54, 1 to 52 by rank and then suit, the deuce of clubs lowest, and 53 and 54
  the Jokers). Its value is the card, both Jokers 53, so two Jokers are a tie for the last tie to settle. The deck
  keeps the cards still to draw; the rest are held or put aside, and come back when it is shuffled, or when it runs
  out. Cards drawn and not kept, cards of entries taken out, and cards typed over go back into the deck.
- **After a Joker** shuffles when an entry holds a Joker as the round ends, so a Joker the GM swapped away does not.
- **Choose a card** gives the entry the card at once rather than at the next draw; who held it gets the entry's
  (or draws another when the entry had none).
- **Keep card** is ticked during the round (by the player or the GM) and kept once, at the next round.
- **Turns per round** is counted whenever an entry's values are gathered (at the start, on joining, and at each new
  round when values are decided every round). Each extra turn is an entry with `extraOf` and the same PCs/NPCs,
  numbered in the tracker; grouping and splitting go through the PC/NPC's own entry.
- The deck is not reshuffled to make room when every card is held: the deal is refused, and NPCs are grouped.
- Formula checks refuse names the campaign lacks even with a `??` fallback, so the presets keep Cards drawn and Turns
  per round at 1, and their notes say what to write.

### Phase 3: durations on turns

- "Counts down at" per state.
- "…on [current]'s turns".
- Expiry notices.
- The fight log.
- Previous with everything a turn changed.
- **Tests:** expiry at start and end of turns with ties, holds and rerolls (the cases Fantasy Grounds gets wrong);
  Previous restoring states.

**As built**, phase 3 differs from the plan above in these ways:

- **Counts down at** is a field of each campaign state (`counts_at`, V103), offered for states with a duration. In a
  fight a state counts at its PC/NPC's own entry, not at its extra turns.
- **Once a round.** Each entry notes whether its turn has started and ended this round; a state counts as its turn
  starts or ends, once, and one whose turn never started or ended counts at New round. So a held turn, a wait (the
  turn comes again later), acting now and values rolled again never count a state twice or not at all. A passed-over
  entry's turn starts and ends at once; what counts as it starts may let it act.
- **"…on [current]'s turns"** stores the entry's id on the token's state (`token_state.turn_of`). It counts at the
  start of that entry's turns for a state that counts at a turn's start, else at their end. When that entry leaves,
  or the fight ends, the state counts on its own again. The archive keeps it, with the fight's new entry ids.
- **Announced** with a `STATES_ENDED` event, also for a map's New turn without a fight, shown as a notice; players
  hear of the PCs/NPCs they see, only when the turns left are not the GM's.
- **The fight log** has rounds, turns, holds, acting now, waits, joining and leaving, passing over and states that
  ran out; values stay in the dice log. Lines about hidden NPCs or entries, or turns the GM keeps, are the GM's. It
  comes with board loads and in `COMBAT_LOGGED` events, at most 200 lines.
- **Previous** keeps, per map in memory, the last 50 turn changes (Next, Hold, New round, acting now, waiting,
  starting the round): the fight and the tokens before and after. It puts back a step only while the fight is as the
  step left it; tokens changed since keep their own. Otherwise it goes back within the round as in phase 1.

### Phase 4: the rest of the games

- Ties at the same time (one turn for several entries).
- Phases within a round:
  - fast/slow;
  - magic before melee;
  - B/X move, missiles, spells, melee.
- Sides (AD&D, B/X, DoD 1984), with members in any order or by a second value.
- Extra turns by passes and "after everyone's first".
- The declaration step (RuneQuest, BRP, DoD 1982/84, AD&D 2e): intents written while gathering, read out in the
  rules' order.
- Strike ranks over 12 going on into the next round.
- A weapon's initiative modifier: RuneQuest weapon SR, AD&D speed factor, DoD 2000. That needs a field on
  `WeaponStats`, and the declared weapon.
- Only the current one moves.
- Movement this turn.

### Phase 5: maybe

- Slots (Genesys, Cypher).
- Popcorn handing over (Lancer), with "alternate sides".
- A turn timer.
- Browser notifications.
- Saved fights: a group of NPCs to start a fight with.

## 9. Decisions to make

Each has a recommendation; the plan above follows it.

1. **A fight per map or per campaign?** Per map, as turns and states already are. Two maps can have fights at once,
   and a fight never spans maps.
2. **"Turn" or "Round"?** In a fight the counter reads **Round N** and the button **New round**, and "turn" means one
   entry's turn, as the games say. Without initiative the Turns box stays as it is.
3. **Which DoD for the bundled system?** The bundled stats (STO, Fysik) are the 1984–1994 ones, so the 1987–1994 rule
   (1T10 + SMI every round, reroll ties). Dragonbane gets its own preset in phase 2.
4. **Revealed NPCs outside the PCs' field of vision.** The plan sends their place in the order, without the value,
   and the players' tracker leaves them out. Stricter: the server leaves them out too, and resends the fight to the
   players whenever such an NPC comes into or goes out of view. That is safer, but needs a hook in the fog's
   visibility changes. Recommendation: the simple way first, because the GM already chose to reveal those NPCs.
5. **Players roll their own by default?** Yes. Rolling is part of the fun, and the GM has Roll for the rest.
6. **Should "Start fight" also reveal NPCs?** No. Hidden NPCs can be in the fight, unseen by the players, until the
   GM reveals them.
7. **Does Ctrl+Z undo fight commands?** No. Previous covers the turn order, and Ctrl+Z stays with the map. A dragged
   entry can be dragged back.

## 10. Left out on purpose

- **Hero's speed chart and Feng Shui 2's shot counter** are clocks, not lists.
  - Phases can stand in for Hero's segments (12 phases, an entry per segment it acts in).
  - Feng Shui needs "after acting, the value moves by the action's cost". That is a small addition to phase 4 if
    anyone plays it.
- **Daggerheart's spotlight** has no order to track. The acted marks already cover it.
- **Automation of rules** is left to the people at the table: attacks of opportunity, legendary action counts,
  reactions used, concentration.

## 11. Sources

- **MapTool:** `../maptool/src/main/java/net/rptools/maptool/model/InitiativeList.java`,
  `client/ui/tokenpanel/InitiativePanel.java` and `server/ServerMessageHandler.java`.
- **Foundry:** the API documentation for `Combat`, `Combatant` and `CombatantGroup` (v13); issues
  [#1087](https://github.com/foundryvtt/foundryvtt/issues/1087),
  [#2042](https://github.com/foundryvtt/foundryvtt/issues/2042),
  [#3577](https://github.com/foundryvtt/foundryvtt/issues/3577),
  [#4488](https://github.com/foundryvtt/foundryvtt/issues/4488),
  [#4534](https://github.com/foundryvtt/foundryvtt/issues/4534),
  [#12990](https://github.com/foundryvtt/foundryvtt/issues/12990),
  [#13983](https://github.com/foundryvtt/foundryvtt/issues/13983) and
  [#14339](https://github.com/foundryvtt/foundryvtt/issues/14339).
- **Foundry systems:** dnd5e `module/documents/combat.mjs` and issues
  [#5489](https://github.com/foundryvtt/dnd5e/issues/5489) and
  [#7499](https://github.com/foundryvtt/dnd5e/issues/7499); pf2e `src/module/encounter/document.ts` and issue
  [#18990](https://github.com/foundryvtt/pf2e/issues/18990); the RuneQuest Glorantha system
  (`sun-dragon-cult/fvtt-system-rqg`, `src/combat/`); Year Zero Combat (`fvtt-fria-ligan/yearzero-combat-fvtt`).
- **Roll20:** the Turn Tracker's Tome of Tips, and forum threads 494739 and 12207173.
- **Fantasy Grounds:** the CoreRPG Combat Tracker and Options – Combat wiki pages, and forum threads 64767, 68957 and
  81381.
- **Other tools:** Owlbear Rodeo (`owlbear-rodeo/initiative-tracker`), Improved Initiative
  (`danlite/improved-initiative`), Avrae (`cogs5e/initiative`, the DM cheat sheet), the D&D Beyond Maps help article,
  and Shard's blog on encounters.
- **Rules:**
  - D&D 5e SRD; the AD&D 2e PHB;
  - RQG: rqwiki.chaosium.com/rules/combat.html, and the RQG Q&A on wellofdaliath.chaosium.com;
  - BRP SRD (brp.chaosium.com); cocwiki.chaosium.com;
  - Year Zero Engine SRD (callmepartario.github.io/og-yzesrd);
  - Marvel on the Roll20 compendium;
  - the Drakar och Demoner rule texts on archive.org ("Drakar_och_Demoner_Regler") and the DoD 2000 scan;
  - Dragonbane: the Fria Ligan forum and EN World threads.
- Points the research could not confirm are not used above, or are marked "to check".
