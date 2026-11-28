package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;

import java.util.List;
import java.util.Objects;

/**
 * How the fights of a campaign decide who acts when: the campaign's initiative, kept with its other rules
 * ({@link CampaignRules#initiative()}, null while the campaign does not use it). An option that is missing (null, e.g.
 * one added after the rules were saved) gets its default here, so none is ever null.
 * <p>
 * The formulas are expressions like the derived values' (see
 * {@link se.eris.rrpg.remoterpg.generator.engine.DiceExpression}), but they may roll dice ({@code d20},
 * {@code 1T10}, {@code d(20)}), and they read the PC/NPC's stats ({@code $DEX}), attributes and derived values that
 * are numbers, by name with any spaces written as {@code _}.
 *
 * @param value            where a value comes from: rolled by the formula, or typed (default {@link ValueFrom#ROLL})
 * @param formula          the value of a PC/NPC with a sheet (default {@code d20})
 * @param withoutSheet     the value of a PC/NPC without a sheet, or whose sheet the formula cannot be worked out for
 *                         (a stat it reads is missing, say); blank: such a value is typed (default {@code d20})
 * @param when             whether the values are decided once per fight or anew each round (default
 *                         {@link When#ONCE})
 * @param order            highest or lowest value first (default {@link Order#HIGHEST_FIRST})
 * @param ties             formulas worked out with the value that decide between equal values, the first first, a
 *                         higher result going first, at most {@link #MAX_TIES} (default none)
 * @param lastTie          who goes first when the values and the tie-breakers are still equal (default
 *                         {@link LastTie#AS_PLACED})
 * @param npcsAlike        whether NPCs called the same but for their number share a value (default
 *                         {@link NpcsAlike#BY_NAME})
 * @param playersRoll      the players roll, or type, their own PCs' values; when not, the server rolls every one
 *                         (default true)
 * @param npcValuesGmOnly  the NPCs' values are shown to the GM only; the players see their place in the order (default
 *                         true)
 * @param surprise         what being surprised at the start of a fight does (default {@link Surprise#NOTHING})
 * @param surprisedFormula the value of a surprised PC/NPC in the first round, with {@link Surprise#OTHER_FORMULA}
 *                         (default: the formula)
 * @param roundStartsItself the next round starts by itself after the last turn of a round; when not, the GM presses
 *                         New round (default false)
 * @param deck             the cards drawn, with {@link ValueFrom#CARDS} (default {@link Deck#ONE_TO_TEN})
 * @param shuffle          when the cards dealt go back into the deck (default {@link Shuffle#EVERY_ROUND})
 * @param cardsDrawn       how many cards a PC/NPC draws, of which it keeps the best, by its sheet: Dragonbane's
 *                         Lightning Fast, Savage Worlds' Level Headed (default {@code 1})
 * @param turns            how many turns a PC/NPC has a round, by its sheet, each with a value of its own: Dragonbane's
 *                         Ferocity, the Year Zero Engine's Speed (default {@code 1})
 * @param swap             on its turn, an entry may wait: it swaps values with one still to act after it, which then
 *                         has the turn (Dragonbane, the Year Zero Engine; default false)
 * @param keepCard         an entry may keep its card for the next round rather than draw (Dragonbane's Veteran;
 *                         default false)
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record InitiativeRules(ValueFrom value, String formula, String withoutSheet, When when, Order order,
                              List<String> ties, LastTie lastTie, NpcsAlike npcsAlike, Boolean playersRoll,
                              Boolean npcValuesGmOnly, Surprise surprise, String surprisedFormula,
                              Boolean roundStartsItself, Deck deck, Shuffle shuffle, String cardsDrawn, String turns,
                              Boolean swap, Boolean keepCard) {

    /** The most tie-breakers the rules may have. */
    public static final int MAX_TIES = 3;
    /** The longest a formula may be. */
    public static final int MAX_FORMULA = 500;
    /** The formula of the defaults: a d20. */
    public static final String DEFAULT_FORMULA = "d20";
    /** The most turns a PC/NPC may have a round. */
    public static final int MAX_TURNS = 10;
    /** The most cards a PC/NPC may draw at once. */
    public static final int MAX_CARDS_DRAWN = 5;

    /** The rules with every option at its default. */
    public static final InitiativeRules DEFAULT = new InitiativeRules(null, null, null, null, null, null, null, null,
            null, null, null, null, null, null, null, null, null, null, null);

    /** Where the values come from. */
    public enum ValueFrom {
        /** Rolled by the formula: the server rolls, or a player presses Roll for their own. */
        ROLL,
        /** Typed: the GM and the players type the values, e.g. what their own dice showed. */
        TYPED,
        /** Drawn from a deck of cards ({@link #deck()}): the server draws, so nobody picks their card. */
        CARDS
    }

    /** The deck the cards are drawn from. */
    public enum Deck {
        /** Ten cards numbered 1 to 10 (Dragonbane, the Year Zero Engine). */
        ONE_TO_TEN,
        /**
         * 52 playing cards and two Jokers (Savage Worlds): by rank, the ace highest, then by suit, spades, hearts,
         * diamonds, clubs; a Joker beats them all.
         */
        PLAYING_CARDS
    }

    /** When the cards dealt go back into the deck to be drawn again. */
    public enum Shuffle {
        /** Before each round's cards are dealt. */
        EVERY_ROUND,
        /** After a round in which a Joker was dealt (Savage Worlds). */
        AFTER_JOKER,
        /** Only when the deck has run out (the Year Zero Engine, which deals once a fight). */
        WHEN_OUT
    }

    /** When the values are decided. */
    public enum When {
        /** Once, at the start of the fight; every round goes in the same order. */
        ONCE,
        /** Anew at the start of every round. */
        EVERY_ROUND
    }

    /** Which values go first. */
    public enum Order {
        HIGHEST_FIRST,
        LOWEST_FIRST
    }

    /** Who goes first when the values and the tie-breakers are equal. */
    public enum LastTie {
        /** As the entries were placed: in the order they came, which the GM can change by dragging them. */
        AS_PLACED,
        PCS_FIRST,
        NPCS_FIRST,
        /** As if the tied rolled again: a random order among them, rolled with the value so it stays. */
        ROLL_AGAIN
    }

    /** Whether NPCs share a value. */
    public enum NpcsAlike {
        /** Each NPC has a value of its own. */
        EACH,
        /** NPCs called the same but for their number (Orc 1, Orc 2) share one, and their turn. */
        BY_NAME
    }

    /** What being surprised does. */
    public enum Surprise {
        NOTHING,
        /** A surprised PC/NPC does not act in the first round. */
        SKIP_FIRST_TURN,
        /** A surprised PC/NPC's value in the first round comes from {@link #surprisedFormula()}. */
        OTHER_FORMULA
    }

    public InitiativeRules {
        value = value == null ? ValueFrom.ROLL : value;
        formula = formula == null || formula.isBlank() ? DEFAULT_FORMULA : formula.strip();
        withoutSheet = withoutSheet == null ? DEFAULT_FORMULA : withoutSheet.strip();
        when = when == null ? When.ONCE : when;
        order = order == null ? Order.HIGHEST_FIRST : order;
        ties = ties == null ? List.of()
                : ties.stream().filter(Objects::nonNull).map(String::strip).filter(t -> !t.isEmpty()).toList();
        lastTie = lastTie == null ? LastTie.AS_PLACED : lastTie;
        npcsAlike = npcsAlike == null ? NpcsAlike.BY_NAME : npcsAlike;
        playersRoll = playersRoll == null || playersRoll;
        npcValuesGmOnly = npcValuesGmOnly == null || npcValuesGmOnly;
        surprise = surprise == null ? Surprise.NOTHING : surprise;
        surprisedFormula = surprisedFormula == null || surprisedFormula.isBlank() ? null : surprisedFormula.strip();
        roundStartsItself = Boolean.TRUE.equals(roundStartsItself);
        deck = deck == null ? Deck.ONE_TO_TEN : deck;
        shuffle = shuffle == null ? Shuffle.EVERY_ROUND : shuffle;
        cardsDrawn = cardsDrawn == null || cardsDrawn.isBlank() ? "1" : cardsDrawn.strip();
        turns = turns == null || turns.isBlank() ? "1" : turns.strip();
        swap = Boolean.TRUE.equals(swap);
        keepCard = Boolean.TRUE.equals(keepCard);
    }

    /** Whether the values are drawn from a deck of cards. */
    public boolean cards() {
        return value == ValueFrom.CARDS;
    }

    /** Whether the values are rolled by the formulas rather than typed. */
    public boolean rolled() {
        return value == ValueFrom.ROLL;
    }

    /** The formula of a PC/NPC with a sheet; {@code surprised} in the first round of the fight. */
    public String formulaFor(boolean surprisedInFirstRound) {
        return surprisedInFirstRound && surprise == Surprise.OTHER_FORMULA && surprisedFormula != null
                ? surprisedFormula : formula;
    }

    /** Whether an entry's turn ends with it keeping its card for the next round: cards drawn anew every round. */
    public boolean cardsKept() {
        return cards() && keepCard && when == When.EVERY_ROUND;
    }
}
