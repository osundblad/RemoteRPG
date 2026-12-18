package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Deck;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.stream.IntStream;

/**
 * The decks initiative cards are drawn from, and drawing them. A card is a number:
 * <ul>
 *     <li>{@link Deck#ONE_TO_TEN}: 1 to 10, worth its number;</li>
 *     <li>{@link Deck#PLAYING_CARDS}: 1 to 52 by rank, the deuce lowest and the ace highest, and within a rank by suit,
 *     clubs, diamonds, hearts, spades (1 is the two of clubs, 52 the ace of spades), each worth its number; 53 and 54
 *     are the two Jokers, both worth 53, so that two Jokers tie.</li>
 * </ul>
 * The deck keeps the cards still to be drawn; the cards the entries hold, and those dealt and put aside, are the rest
 * of it, and go back in when it is shuffled.
 */
final class InitiativeCards {

    /** The cards of a deck of 52 and two Jokers. */
    private static final int PLAYING_CARDS = 54;
    /** The value of either Joker. */
    private static final int JOKER = 53;
    private static final String[] RANKS = {"2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"};
    private static final String[] SUITS = {"♣", "♦", "♥", "♠"};

    private InitiativeCards() {
    }

    /** A draw: the card kept, and every card drawn for it (the kept one among them), in the order drawn. */
    record Drawn(int kept, List<Integer> drawn) {
    }

    /** There is no card left to draw: every card of the deck is held by an entry. */
    static final class OutOfCards extends IllegalStateException {
        OutOfCards(Deck kind) {
            super("The deck is out of cards: each of its %d cards is held. Group PCs/NPCs to share a card"
                    .formatted(size(kind)));
        }
    }

    /** How many cards the deck has. */
    static int size(Deck kind) {
        return kind == Deck.ONE_TO_TEN ? 10 : PLAYING_CARDS;
    }

    /** Every card of the deck. */
    static @NonNull List<Integer> all(Deck kind) {
        return IntStream.rangeClosed(1, size(kind)).boxed().toList();
    }

    /** Whether the card is one of the deck's. */
    static boolean valid(Deck kind, @Nullable Integer card) {
        return card != null && card >= 1 && card <= size(kind);
    }

    /** What the card is worth in the order. */
    static int value(Deck kind, int card) {
        return joker(kind, card) ? JOKER : card;
    }

    /** Whether the card is a Joker. */
    static boolean joker(Deck kind, int card) {
        return kind == Deck.PLAYING_CARDS && card >= JOKER;
    }

    /** The card as it is written: "7", or "K♠", "10♥" and "Joker". */
    static String name(Deck kind, int card) {
        if (kind == Deck.ONE_TO_TEN) {
            return String.valueOf(card);
        }
        if (joker(kind, card)) {
            return "Joker";
        }
        return RANKS[(card - 1) / SUITS.length] + SUITS[(card - 1) % SUITS.length];
    }

    /** A card drawn as the dice log shows it: its name, worth its value. */
    static DiceNotation.@NonNull RolledRoll shown(Deck kind, int card) {
        int value = value(kind, card);
        return new DiceNotation.RolledRoll(List.of(new DiceNotation.RolledPart(name(kind, card), List.of(), value)),
                value);
    }

    /**
     * The deck of the kind the rules name: the fight's own while it is of that kind, else a new one holding every card
     * the entries do not ({@code held}).
     */
    static CombatDeck deckOf(@Nullable CombatDeck current, Deck kind, Collection<Integer> held) {
        if (current != null && current.getKind() == kind) {
            return current;
        }
        CombatDeck deck = new CombatDeck(kind, List.of());
        shuffle(deck, held);
        return deck;
    }

    /** Puts every card back into the deck but those the entries hold. */
    static void shuffle(CombatDeck deck, Collection<Integer> held) {
        List<Integer> left = new ArrayList<>(all(deck.getKind()));
        left.removeAll(held);
        deck.setLeft(left);
    }

    /**
     * Draws {@code count} cards (at least one) and keeps the best by the rules' order; the others go back into the deck.
     * When the deck runs out, the cards dealt and put aside are shuffled back in; when every card is held, fewer are
     * drawn, and none at all is refused.
     *
     * @param held   the cards the entries hold, which stay out of the deck
     * @param random gives a number from 1 to its argument
     * @throws OutOfCards when not a single card can be drawn
     */
    static @NonNull Drawn draw(CombatDeck deck, Collection<Integer> held, int count, InitiativeRules.Order order,
                               IntUnaryOperator random) {
        List<Integer> drawn = new ArrayList<>();
        for (int i = 0; i < Math.max(1, count); i++) {
            if (deck.getLeft().isEmpty()) {
                List<Integer> out = new ArrayList<>(held);
                out.addAll(drawn);
                shuffle(deck, out);
            }
            if (deck.getLeft().isEmpty()) {
                break;
            }
            drawn.add(deck.getLeft().remove(random.applyAsInt(deck.getLeft().size()) - 1));
        }
        if (drawn.isEmpty()) {
            throw new OutOfCards(deck.getKind());
        }
        Comparator<Integer> byValue = Comparator.comparingInt(card -> value(deck.getKind(), card));
        int kept = (order == InitiativeRules.Order.HIGHEST_FIRST ? drawn.stream().max(byValue)
                : drawn.stream().min(byValue)).orElseThrow();
        drawn.stream().filter(card -> card != kept).forEach(deck.getLeft()::add);
        return new Drawn(kept, List.copyOf(drawn));
    }

    /** Takes a card out of the deck, when it is in it, for an entry the GM gives it to. */
    static void take(CombatDeck deck, int card) {
        deck.getLeft().remove(Integer.valueOf(card));
    }

    /** Puts a card no entry holds any longer back into the deck, to be drawn again. */
    static void putBack(CombatDeck deck, int card) {
        if (valid(deck.getKind(), card) && !deck.getLeft().contains(card)) {
            deck.getLeft().add(card);
        }
    }
}
