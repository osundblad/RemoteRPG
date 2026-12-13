# UX personas

Five people every design is checked against before it is built. A new feature with something users see or do
(screens, controls, wording, flows) gets a UX review once its design is drafted and before the first line of code: a
UX expert walks the design through each persona below, says in a sentence or two how it works for them, and points out
where two of them pull apart. Purely internal work (refactors, tests, performance) needs no review.

Each persona starts with how they were first described, then what they mean for a design.

## 1. The tech-loving GM

"A GM who loves tech and always wants to use all features, including the latest."

They try every new feature (Dyson hatching, line of fire, calendar feeds, Discord) and combine them.

- **Needs:** depth they can find, features that work together, and quick ways to do what they do often.
- **Let down by:** advanced options buried too deep, or a new feature that ignores the existing ones.

## 2. The smooth-game GM

"A GM who wants to run a smooth game with the features needed to do so."

They use what keeps the table moving: the map, fog, tokens, initiative and dice. Preparing may take time; live play
must not stall.

- **Needs:** few clicks during play, nothing that interrupts the session, compact controls for what is used all
  session, and the freedom to leave a feature unused.
- **Let down by:** extra steps, questions or clutter in the middle of a session.

## 3. The keep-it-simple GM

"A newbie GM, or a GM who just wants something simple, e.g. move tokens on a map."

It is their first game, or they want nothing more than a map and tokens.

- **Needs:** defaults that work with no setup, plain words without jargon, and new features out of the way until
  they want them.
- **Let down by:** many options at once, or a feature they must understand before they can do the simple thing.

## 4. The curious player

"A player who is comfortable with computers and learning new stuff."

They explore the menus and use what players may: sheet rolls, the ruler, handouts, the calendar.

- **Needs:** features they can reach from the player's side without the GM setting them up, and clear signs of what
  they may do.
- **Let down by:** GM-only power with no explanation, or player tools hidden in the GM's screens.

## 5. The reluctant player

"A player who thinks mail and chat are complicated."

They join through the link the GM sent, usually as a guest, type a name and play. They don't read instructions or
open menus.

- **Needs:** nothing they must do or understand, one obvious action when an action is needed, plain words, and no
  harm from a wrong click.
- **Let down by:** anything that stands between the link and the board.

## Using them in a review

- Give the reviewer the design, the screens and code it touches, the parts of `USAGE.md` it changes, and this file.
  Ask for a critique, not for agreement with a design already argued for.
- Walk the design through each persona: what they see, what they need, where they stumble. One short verdict each.
- Where personas pull apart (1 wants options and 3 wants none; 4 explores and 5 never will), ask how one design
  serves both: defaults that work, depth shown on demand, and nothing required of the reluctant player.
- The verdicts go to the person deciding, with the changes they suggest, before the design is settled.
