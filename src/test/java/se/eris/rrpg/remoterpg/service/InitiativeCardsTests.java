package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Deck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Order;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.function.IntUnaryOperator;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The initiative decks as a unit: their cards, what each is worth and called, and drawing, with seeded dice. */
class InitiativeCardsTests {

    /** Dice from a seed, as the server's give a number from 1 to the sides. */
    private static IntUnaryOperator seeded(long seed) {
        Random random = new Random(seed);
        return sides -> random.nextInt(sides) + 1;
    }

    /** Dice that always give 1: the first card left in the deck. */
    private static final IntUnaryOperator FIRST = _ -> 1;

    private static CombatDeck fresh(Deck kind) {
        return InitiativeCards.deckOf(null, kind, List.of());
    }

    @Nested
    class Decks {

        @Test
        void tenCardsAreWorthTheirNumbers() {
            assertThat(InitiativeCards.all(Deck.ONE_TO_TEN)).containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
            assertThat(IntStream.rangeClosed(1, 10).map(c -> InitiativeCards.value(Deck.ONE_TO_TEN, c)))
                    .containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
            assertThat(InitiativeCards.name(Deck.ONE_TO_TEN, 7)).isEqualTo("7");
            assertThat(InitiativeCards.joker(Deck.ONE_TO_TEN, 10)).isFalse();
        }

        @ParameterizedTest
        @CsvSource({"1, 2♣", "2, 2♦", "3, 2♥", "4, 2♠", "5, 3♣", "33, 10♣", "36, 10♠", "37, J♣", "48, K♠",
                "49, A♣", "52, A♠", "53, Joker", "54, Joker"})
        void playingCardsGoByRankThenSuit(int card, String name) {
            assertThat(InitiativeCards.name(Deck.PLAYING_CARDS, card)).isEqualTo(name);
        }

        @Test
        void aHigherPlayingCardIsWorthMore_andTheJokersTie() {
            assertThat(InitiativeCards.all(Deck.PLAYING_CARDS)).hasSize(54);
            for (int card = 1; card < 52; card++) {
                assertThat(InitiativeCards.value(Deck.PLAYING_CARDS, card + 1))
                        .isGreaterThan(InitiativeCards.value(Deck.PLAYING_CARDS, card));
            }
            assertThat(InitiativeCards.value(Deck.PLAYING_CARDS, 53)).isEqualTo(53)
                    .isEqualTo(InitiativeCards.value(Deck.PLAYING_CARDS, 54));
            assertThat(InitiativeCards.joker(Deck.PLAYING_CARDS, 53)).isTrue();
            assertThat(InitiativeCards.joker(Deck.PLAYING_CARDS, 54)).isTrue();
            assertThat(InitiativeCards.joker(Deck.PLAYING_CARDS, 52)).isFalse();
        }

        @ParameterizedTest
        @CsvSource({"ONE_TO_TEN, 0, false", "ONE_TO_TEN, 1, true", "ONE_TO_TEN, 10, true", "ONE_TO_TEN, 11, false",
                "PLAYING_CARDS, 54, true", "PLAYING_CARDS, 55, false"})
        void aCardIsOneOfTheDecksOrNot(Deck kind, int card, boolean valid) {
            assertThat(InitiativeCards.valid(kind, card)).isEqualTo(valid);
            assertThat(InitiativeCards.valid(kind, null)).isFalse();
        }

        @Test
        void theDiceLogShowsACardByItsName() {
            var shown = InitiativeCards.shown(Deck.PLAYING_CARDS, 48);
            assertThat(shown.total()).isEqualTo(48);
            assertThat(shown.parts()).singleElement().satisfies(part -> {
                assertThat(part.label()).isEqualTo("K♠");
                assertThat(part.terms()).isEmpty();
            });
        }
    }

    @Nested
    class Drawing {

        @ParameterizedTest
        @EnumSource(Deck.class)
        void aDeckDealsEachCardOnce_andThenNoMore(Deck kind) {
            CombatDeck deck = fresh(kind);
            IntUnaryOperator dice = seeded(7);
            List<Integer> held = new ArrayList<>();
            for (int i = 0; i < InitiativeCards.size(kind); i++) {
                held.add(InitiativeCards.draw(deck, held, 1, Order.LOWEST_FIRST, dice).kept());
            }
            assertThat(new HashSet<>(held)).containsExactlyInAnyOrderElementsOf(InitiativeCards.all(kind));
            assertThatThrownBy(() -> InitiativeCards.draw(deck, held, 1, Order.LOWEST_FIRST, dice))
                    .isInstanceOf(InitiativeCards.OutOfCards.class)
                    .hasMessage("The deck is out of cards: each of its %d cards is held. Group PCs/NPCs to share a card"
                            .formatted(InitiativeCards.size(kind)));
        }

        @Test
        void theSameSeedDealsTheSameCards() {
            List<Integer> first = deal(seeded(42));
            assertThat(deal(seeded(42))).isEqualTo(first);
            assertThat(deal(seeded(43))).isNotEqualTo(first);
        }

        private List<Integer> deal(IntUnaryOperator dice) {
            CombatDeck deck = fresh(Deck.PLAYING_CARDS);
            List<Integer> held = new ArrayList<>();
            for (int i = 0; i < 10; i++) {
                held.add(InitiativeCards.draw(deck, held, 1, Order.HIGHEST_FIRST, dice).kept());
            }
            return held;
        }

        @Test
        void outOfCards_theCardsPutAsideAreShuffledBackIn_butNotThoseHeld() {
            CombatDeck deck = new CombatDeck(Deck.ONE_TO_TEN, List.of());
            InitiativeCards.Drawn drawn = InitiativeCards.draw(deck, List.of(1, 2, 3, 4, 5, 6, 7, 8, 9), 1,
                    Order.LOWEST_FIRST, seeded(1));
            assertThat(drawn.kept()).isEqualTo(10);
            assertThat(deck.getLeft()).isEmpty();
        }

        @ParameterizedTest
        @CsvSource({"LOWEST_FIRST, 1", "HIGHEST_FIRST, 3"})
        void drawingSeveral_theBestIsKept_andTheOthersGoBack(Order order, int kept) {
            CombatDeck deck = new CombatDeck(Deck.ONE_TO_TEN, List.of(1, 2, 3));
            InitiativeCards.Drawn drawn = InitiativeCards.draw(deck, List.of(4, 5, 6, 7, 8, 9, 10), 3, order, FIRST);
            assertThat(drawn.drawn()).containsExactly(1, 2, 3);
            assertThat(drawn.kept()).isEqualTo(kept);
            assertThat(deck.getLeft()).containsExactlyInAnyOrderElementsOf(
                    Set.of(1, 2, 3).stream().filter(c -> c != kept).toList());
        }

        @Test
        void drawingMoreThanAreLeft_drawsWhatThereIs() {
            CombatDeck deck = new CombatDeck(Deck.ONE_TO_TEN, List.of(6));
            InitiativeCards.Drawn drawn = InitiativeCards.draw(deck, List.of(1, 2, 3, 4, 5, 7, 8, 9, 10), 2,
                    Order.LOWEST_FIRST, FIRST);
            assertThat(drawn.drawn()).containsExactly(6);
            assertThat(drawn.kept()).isEqualTo(6);
        }

        @Test
        void aShuffleLeavesOutTheCardsHeld() {
            CombatDeck deck = new CombatDeck(Deck.PLAYING_CARDS, List.of(2));
            InitiativeCards.shuffle(deck, List.of(53, 7));
            assertThat(deck.getLeft()).hasSize(52).doesNotContain(53, 7);
        }

        @Test
        void aJokerDrawnButNotKept_goesBack() {
            CombatDeck deck = new CombatDeck(Deck.PLAYING_CARDS, List.of(53, 2));
            InitiativeCards.Drawn drawn = InitiativeCards.draw(deck, List.of(), 2, Order.LOWEST_FIRST, FIRST);
            assertThat(drawn.kept()).isEqualTo(2);
            assertThat(deck.getLeft()).containsExactly(53);
        }
    }

    @Nested
    class TheDeckOfTheRules {

        @Test
        void aNewDeckHoldsEveryCardTheEntriesDoNot() {
            CombatDeck deck = InitiativeCards.deckOf(null, Deck.ONE_TO_TEN, List.of(3, 7));
            assertThat(deck.getKind()).isEqualTo(Deck.ONE_TO_TEN);
            assertThat(deck.getLeft()).containsExactlyInAnyOrder(1, 2, 4, 5, 6, 8, 9, 10);
        }

        @Test
        void theFightsDeckStays_whileItIsOfTheKindTheRulesName() {
            CombatDeck deck = new CombatDeck(Deck.ONE_TO_TEN, List.of(4));
            assertThat(InitiativeCards.deckOf(deck, Deck.ONE_TO_TEN, List.of())).isSameAs(deck);
            assertThat(InitiativeCards.deckOf(deck, Deck.PLAYING_CARDS, List.of()).getLeft()).hasSize(54);
        }

        @Test
        void aCardTakenOrPutBack() {
            CombatDeck deck = new CombatDeck(Deck.PLAYING_CARDS, List.of(1, 54));
            InitiativeCards.take(deck, 54);
            assertThat(deck.getLeft()).containsExactly(1);
            InitiativeCards.putBack(deck, 9);
            InitiativeCards.putBack(deck, 9);
            InitiativeCards.putBack(deck, 60);
            assertThat(deck.getLeft()).containsExactly(1, 9);
        }
    }
}
