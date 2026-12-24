package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledPart;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledRoll;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledTerm;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Initiative values rolled from a sheet, with the dice kept for the log, and the rules' formulas checked. */
class InitiativeRollsTests {

    private final GameSession session = new GameSession("Fight", "CODE");
    private final CampaignStat dex = new CampaignStat(session.getId(), "Dexterity", "DEX", 0);
    private final SheetCampaign campaign = new SheetCampaign(session, List.of(dex),
            new SheetCampaign.Tables(List.of(), Map.of()));
    private final CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
    private final SheetProjection projection = mock(SheetProjection.class);
    /** The faces the dice come up, in order; then 1. */
    private final Deque<Integer> faces = new ArrayDeque<>();
    private final InitiativeRolls rolls = new InitiativeRolls(sheets, projection,
            sides -> faces.isEmpty() ? 1 : faces.removeFirst());

    /** A token whose character has a sheet with this DEX. */
    private Token withDex(int value) {
        Token token = new Token(session.getId(), UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000000", null,
                null);
        CharacterSheet sheet = new CharacterSheet(token.getCharacterId(), session.getId());
        sheet.getStats().add(new CharacterSheet.StatValue(dex.getId(), value));
        when(sheets.findIn(session.getId(), token.getCharacterId())).thenReturn(Optional.of(sheet));
        return token;
    }

    @Test
    void aProblemIsCutToWhatFitsInAnEntry() {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, InitiativeRules.DEFAULT
                .withFormula("'" + "x".repeat(300) + "'").withWithoutSheet(""), withDex(1), false);

        assertThat(rolled.problem()).hasSize(InitiativeRolls.MAX_PROBLEM).startsWith("'xxx").endsWith("\u2026");
    }

    /** By a sheet a formula may roll more dice than when the rules were checked. */
    @Test
    void aFormulaThatRollsTooManyDiceIsAProblem() {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, InitiativeRules.DEFAULT.withFormula("nd($DEX, 6)")
                .withWithoutSheet("").withTies(List.of("nd($DEX, 6)")), withDex(101), false);

        assertThat(rolled.value()).isNull();
        assertThat(rolled.dice()).isNull();
        assertThat(rolled.problem()).isEqualTo("Roll at most 100 dice at once");

        assertThat(rolls.roll(campaign, InitiativeRules.DEFAULT.withFormula("nd($DEX, 6)")
                .withTies(List.of("nd($DEX, 6) + d6")), withDex(100), false).ties()).containsExactly((Double) null);
    }

    private Token withoutSheet() {
        Token token = new Token(session.getId(), UUID.randomUUID(), TokenType.NPC, "Rat", 0, 0, "#000000", null,
                null);
        when(sheets.findIn(session.getId(), token.getCharacterId())).thenReturn(Optional.empty());
        return token;
    }

    private static InitiativeRules rules(String formula) {
        return InitiativeRules.DEFAULT.withFormula(formula).withWithoutSheet("");
    }

    private static RolledTerm dice(int sides, Integer... faces) {
        return new RolledTerm(1, faces.length, sides, List.of(faces), List.of(faces).stream().mapToInt(i -> i).sum());
    }

    /** Dice of which those at the places {@code dropped} do not count. */
    private static RolledTerm dropping(int sides, List<Integer> faces, int value, Integer... dropped) {
        return new RolledTerm(1, faces.size(), sides, faces, value, List.of(dropped), List.of(), List.of());
    }

    private static RolledTerm number(int value) {
        return new RolledTerm(value < 0 ? -1 : 1, 0, 0, List.of(), value);
    }

    private static RolledRoll shown(int total, RolledTerm... terms) {
        return new RolledRoll(List.of(new RolledPart(null, List.of(terms), total)), total);
    }

    @Test
    void theFormulaIsRolledAgainstTheSheet_withItsDiceForTheLog() {
        faces.add(13);
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("d20 + floor(($DEX - 10) / 2)"), withDex(14),
                false);

        assertThat(rolled.value()).isEqualTo(15);
        assertThat(rolled.problem()).isNull();
        assertThat(rolled.formula()).isEqualTo("d20 + floor(($DEX - 10) / 2)");
        assertThat(rolled.dice()).isEqualTo(shown(15, dice(20, 13), number(2)));
    }

    @Test
    void theDiceWrittenTogetherGoTogether_withThoseThatDoNotCount() {
        faces.addAll(List.of(4, 9, 3, 5));
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("1T10 + ndh(1, 2, 10) + d6 - 2"), withDex(10),
                false);

        // the 3 of the two d10 of ndh does not count
        assertThat(rolled.value()).isEqualTo(4 + 9 + 5 - 2);
        assertThat(rolled.dice()).isEqualTo(shown(16, dice(10, 4), dropping(10, List.of(9, 3), 9, 1), dice(6, 5),
                number(-2)));
    }

    @Test
    void theShortFormsOfDiceAreShownAsTheDiceLogShowsThem() {
        faces.addAll(List.of(13, 5));
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("2d20kl1 + 2"), withDex(10), false);

        assertThat(rolled.value()).isEqualTo(7);
        assertThat(rolled.dice()).isEqualTo(shown(7, dropping(20, List.of(13, 5), 5, 0), number(2)));
    }

    @Test
    void aSurprisedPcNpcRollsTheSurprisedFormulaInTheFirstRound() {
        faces.addAll(List.of(13, 5));
        InitiativeRules rules = rules("d20 + 2").withSurprise(InitiativeRules.Surprise.OTHER_FORMULA)
                .withSurprisedFormula("ndl(1, 2, 20) + 2");

        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules, withDex(10), true);

        assertThat(rolled.value()).isEqualTo(7);
        assertThat(rolled.formula()).isEqualTo("ndl(1, 2, 20) + 2");
        assertThat(rolled.dice()).isEqualTo(shown(7, dropping(20, List.of(13, 5), 5, 0), number(2)));
    }

    @Test
    void aFormulaWithoutDiceIsItsValue() {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("$DEX"), withDex(17), false);

        assertThat(rolled.value()).isEqualTo(17);
        assertThat(rolled.dice()).isEqualTo(shown(17, number(17)));
    }

    @Test
    void aValueThatIsNotWholeIsRoundedDown() {
        assertThat(rolls.roll(campaign, rules("$DEX / 4"), withDex(14), false).value()).isEqualTo(3);
        assertThat(rolls.roll(campaign, rules("-$DEX / 4"), withDex(14), false).value()).isEqualTo(-4);
    }

    @Test
    void aPcNpcWithoutASheetRollsTheFormulaWithoutOne() {
        faces.add(4);
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("d20 + $DEX").withWithoutSheet("d10"),
                withoutSheet(), false);

        assertThat(rolled.value()).isEqualTo(4);
        assertThat(rolled.problem()).isNull();
        assertThat(rolled.formula()).isEqualTo("d10");
    }

    @Test
    void aSheetTheFormulaCannotBeWorkedOutForRollsWithoutIt_andSaysWhy() {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("d20 + $SPD").withWithoutSheet("d10"),
                withDex(12), false);

        assertThat(rolled.value()).isEqualTo(1);
        assertThat(rolled.problem()).isEqualTo("Rolled without its sheet: The variable SPD is not set");
    }

    @Test
    void withoutAFormulaWithoutASheetTheValueIsTyped() {
        InitiativeRolls.Rolled none = rolls.roll(campaign, rules("d20 + $DEX"), withoutSheet(), false);
        assertThat(none.value()).isNull();
        assertThat(none.dice()).isNull();
        assertThat(none.problem()).isEqualTo("It has no sheet: type its value");

        InitiativeRolls.Rolled failed = rolls.roll(campaign, rules("d20 + $SPD"), withDex(12), false);
        assertThat(failed.value()).isNull();
        assertThat(failed.problem()).isEqualTo("The variable SPD is not set");
    }

    @ParameterizedTest
    @ValueSource(strings = {"10000", "-10000", "'fast'", "1 / 0"})
    void aValueThatIsNoNumberOrTooLargeIsAProblem(String formula) {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules(formula), withDex(12), false);
        assertThat(rolled.value()).isNull();
        assertThat(rolled.problem()).isNotBlank();
    }

    @Test
    void theFormulaReadsTheSheetsDerivedValues_spacesAsUnderscores() {
        Token token = withDex(12);
        when(projection.derivedValues(any(), any())).thenReturn(List.of(
                new CharacterSheetDto.Value("Dex mod", "stats", "+2", null),
                new CharacterSheetDto.Value("Speed", "stats", "fast", null),
                new CharacterSheetDto.Value("Broken", "stats", null, "no")));
        faces.add(10);

        assertThat(rolls.roll(campaign, rules("d20 + $Dex_mod"), token, false).value()).isEqualTo(12);
        assertThat(rolls.roll(campaign, rules("$Speed == 'fast' ? 5 : 0"), token, false).value()).isEqualTo(5);
        assertThat(rolls.roll(campaign, rules("$Broken ?? 3"), token, false).value()).isEqualTo(3);
    }

    @Test
    void theDerivedValuesAreOnlyWorkedOutWhenAFormulaReadsOne() {
        rolls.roll(campaign, rules("d20 + $DEX").withTies(List.of("$DEX")), withDex(12), false);
        verify(projection, never()).derivedValues(any(), any());
    }

    @Test
    void theTieBreakersAreWorkedOutWithTheValue_oneThatFailsAsNone() {
        InitiativeRolls.Rolled rolled = rolls.roll(campaign, rules("d20").withTies(List.of("$DEX", "$SPD")),
                withDex(16), false);
        assertThat(rolled.ties()).containsExactly(16.0, null);
        assertThat(rolls.ties(campaign, rules("d20").withTies(List.of("$DEX")), withDex(9))).containsExactly(9.0);
        assertThat(rolls.ties(campaign, rules("d20").withTies(List.of("$DEX")), withoutSheet())).containsOnlyNulls();
    }

    @Nested
    class Counts {

        @Test
        void aCountIsWorkedOutFromTheSheet_roundedDown() {
            assertThat(rolls.count(campaign, withDex(15), "$DEX >= 15 ? 2 : 1", 10)).isEqualTo(2);
            assertThat(rolls.count(campaign, withDex(12), "$DEX >= 15 ? 2 : 1", 10)).isEqualTo(1);
            assertThat(rolls.count(campaign, withDex(15), "$DEX / 4", 10)).isEqualTo(3);
        }

        @Test
        void aCountIsFrom1ToItsMost() {
            assertThat(rolls.count(campaign, withDex(40), "$DEX", 10)).isEqualTo(10);
            assertThat(rolls.count(campaign, withDex(-3), "$DEX", 10)).isEqualTo(1);
        }

        @Test
        void withoutASheet_orAFormulaThatFails_itIs1() {
            assertThat(rolls.count(campaign, withoutSheet(), "$DEX", 10)).isEqualTo(1);
            assertThat(rolls.count(campaign, withoutSheet(), "2", 10)).isEqualTo(2);
            assertThat(rolls.count(campaign, withDex(12), "$SPD", 10)).isEqualTo(1);
        }

        @Test
        void theCountOf1ReadsNoSheet() {
            Token token = withoutSheet();
            assertThat(rolls.count(campaign, token, "1", 10)).isEqualTo(1);
            verify(sheets, never()).findIn(any(), any());
        }
    }

    @Nested
    class Checking {

        private final Set<String> names = Set.of("DEX", "SMI", "AGI", "SIZ", "Dex_mod");

        private void check(InitiativeRules rules) {
            InitiativeRolls.validate(rules, names);
        }

        @Test
        void aFormulaRollsAtMostAHundredDice() {
            check(InitiativeRules.DEFAULT.withFormula("50d6 + 50d6"));
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("50d6 + 51d6")))
                    .hasMessage("The formula: Roll at most 100 dice at once");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withTies(List.of("101d6"))))
                    .hasMessage("Tie-breaker 1: Roll at most 100 dice at once");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("nd(-1000, 6) + 101d6")))
                    .hasMessage("The formula: Roll at most 100 dice at once");
        }

        @Test
        void theBundledPresetsPass() {
            check(InitiativeRules.DEFAULT.withFormula("d(20) + floor(($DEX - 10) / 2)").withTies(List.of("$DEX"))
                    .withSurprisedFormula("ndl(1, 2, 20) + floor(($DEX - 10) / 2)"));
            check(InitiativeRules.DEFAULT.withFormula("1T10 + $SMI").withWithoutSheet("1T10"));
            check(InitiativeRules.DEFAULT.withFormula("($AGI <= 5 ? 5 : $AGI <= 8 ? 4 : 3) + ($SIZ <= 6 ? 3 : 2)")
                    .withWithoutSheet("").withTies(List.of("$AGI")));
            check(InitiativeRules.DEFAULT.withFormula("d20 + $Dex_mod"));
        }

        @Test
        void aFormulaReadsOnlyWhatTheSheetsHave() {
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("d20 + $SPD")))
                    .hasMessage("The formula: there is no stat, attribute or derived value SPD");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withTies(List.of("$DEX", "$SPD ?? 0"))))
                    .hasMessage("Tie-breaker 2: there is no stat, attribute or derived value SPD");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withSurprisedFormula("d20 + $Q")))
                    .hasMessage("The formula when surprised: there is no stat, attribute or derived value Q");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withCardsDrawn("$Lightning ? 2 : 1")))
                    .hasMessage("The cards drawn: there is no stat, attribute or derived value Lightning");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withTurns("$Ferocity")))
                    .hasMessage("The turns a round: there is no stat, attribute or derived value Ferocity");
            check(InitiativeRules.DEFAULT.withTurns("$AGI > 15 ? 2 : 1").withCardsDrawn("$Dex_mod > 2 ? 2 : 1"));
        }

        @Test
        void theFormulaWithoutASheetReadsNothingButWithAFallback() {
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withWithoutSheet("d20 + $DEX")))
                    .hasMessage("The formula without a sheet reads DEX, which a PC/NPC without a sheet does not have");
            check(InitiativeRules.DEFAULT.withWithoutSheet("d20 + ($DEX ?? 0)"));
        }

        @Test
        void aFormulaMustGiveANumber() {
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("'fast'")))
                    .hasMessage("The formula gives 'fast', which is not a number");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("d20 +")))
                    .hasMessageStartingWith("The formula: Unexpected end");
        }

        @Test
        void theRulesKeepToTheirLimits() {
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withFormula("1+".repeat(250) + "1")))
                    .hasMessage("The formula can be at most 500 characters");
            assertThatThrownBy(() -> check(InitiativeRules.DEFAULT.withTies(List.of("1", "2", "3", "4"))))
                    .hasMessage("Initiative has at most 3 tie-breakers");
        }
    }

    @Test
    void theDefaultsFillInWhatIsMissing() {
        InitiativeRules rules = new InitiativeRules(null, " ", null, null, null, List.of(" ", "$DEX "), null, null,
                null, null, null, " ", null, null, null, " ", null, null, null);
        assertThat(rules.formula()).isEqualTo("d20");
        assertThat(rules.withoutSheet()).isEqualTo("d20");
        assertThat(rules.ties()).containsExactly("$DEX");
        assertThat(rules.surprisedFormula()).isNull();
        assertThat(rules.playersRoll()).isTrue();
        assertThat(rules.npcValuesGmOnly()).isTrue();
        assertThat(rules.roundStartsItself()).isFalse();
        assertThat(rules.formulaFor(true)).isEqualTo("d20");
        assertThat(rules.withWithoutSheet(" ").withoutSheet()).isEmpty();
        assertThat(rules.deck()).isEqualTo(InitiativeRules.Deck.ONE_TO_TEN);
        assertThat(rules.shuffle()).isEqualTo(InitiativeRules.Shuffle.EVERY_ROUND);
        assertThat(rules.cardsDrawn()).isEqualTo("1");
        assertThat(rules.turns()).isEqualTo("1");
        assertThat(rules.swap()).isFalse();
        assertThat(rules.keepCard()).isFalse();
    }

    @Test
    void aCardIsKeptOnlyWhenTheCardsAreDrawnEveryRound() {
        InitiativeRules cards = InitiativeRules.DEFAULT.withValue(InitiativeRules.ValueFrom.CARDS).withKeepCard(true);
        assertThat(cards.cards()).isTrue();
        assertThat(cards.rolled()).isFalse();
        assertThat(cards.cardsKept()).isFalse();
        assertThat(cards.withWhen(InitiativeRules.When.EVERY_ROUND).cardsKept()).isTrue();
        assertThat(cards.withWhen(InitiativeRules.When.EVERY_ROUND).withKeepCard(false).cardsKept()).isFalse();
        assertThat(InitiativeRules.DEFAULT.withWhen(InitiativeRules.When.EVERY_ROUND).withKeepCard(true).cardsKept())
                .isFalse();
    }
}
