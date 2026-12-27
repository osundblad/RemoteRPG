package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.SheetRollCommand;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Rolling from a sheet: a test of a skill or a stat, judged by the campaign's test rules, or a weapon's damage, from
 * the sheet as it shows it now; the GM from every sheet, a player from their own PCs'; an NPC's hidden until shown.
 */
@ApplicationTest
class SheetRollsTests {

    @Autowired
    PartyNames names;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CharacterSheets characterSheets;
    @Autowired
    TokenRepository tokens;
    @Autowired
    CharacterSheetRepository sheets;
    @Autowired
    SheetCampaigns campaigns;
    @Autowired
    SheetProjection projection;
    @Autowired
    DiceRolls dice;
    @Autowired
    CampaignTests tests;
    @Autowired
    PlatformTransactionManager transactionManager;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID hero;
    UUID orc;
    /** What the dice come up as next, one after the other. */
    final Deque<Integer> nextDice = new ArrayDeque<>();
    SheetRolls rolls;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Rolls", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        player = made.player();
        otherPlayer = made.join(members, "Bob");
        hero = tokenCommands.addToken(gm, sessionId, made.mapId(), Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, made.mapId(), Dtos.addToken(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null)).token().id();
        rolls = new SheetRolls(tokens, sheets, campaigns, projection, dice, names, _ -> nextDice.removeFirst());
    }

    private RollDto roll(ParticipantPrincipal actor, UUID tokenId, SheetRollCommand.Kind kind, String name,
                         int... dice) {
        for (int d : dice) {
            nextDice.add(d);
        }
        return new TransactionTemplate(transactionManager).execute(
                _ -> rolls.roll(actor, sessionId, new SheetRollCommand(tokenId, kind, name)));
    }

    private void giveSheet(ParticipantPrincipal actor, UUID tokenId, SheetInput sheet) {
        characterSheets.replace(actor, sessionId, tokenId, sheet);
    }

    private static SheetInput heroSheet(List<SheetInput.Gear> gear, List<SheetInput.Gear> weapons) {
        return Dtos.sheetInput(Map.of("STR", 13, "AGI", 16), Map.of("Dodge", 30, "Sword", 55), null, null, null,
                gear, weapons, null);
    }

    private UUID statId(String abbreviation) {
        return board(snapshots, gm, sessionId).stats().stream().filter(s -> s.abbreviation().equals(abbreviation))
                .map(CampaignStatDto::id).findFirst().orElseThrow();
    }

    private static DiceNotation.RolledRoll result(RollDto roll) {
        return roll.results().getFirst();
    }

    @Test
    void aPlayerRollsASkillOfTheirPcAgainstItsValue() {
        giveSheet(player, hero, heroSheet(null, null));

        RollDto roll = roll(player, hero, SheetRollCommand.Kind.SKILL, "dodge", 25);

        assertThat(roll.name()).isEqualTo("Hero");
        assertThat(roll.tokenId()).isEqualTo(hero);
        assertThat(roll.participantId()).isEqualTo(player.participantId());
        assertThat(roll.label()).isEqualTo("Dodge 30");
        assertThat(roll.notation()).isEqualTo("d100");
        assertThat(roll.hidden()).isFalse();
        assertThat(result(roll).total()).isEqualTo(25);
        assertThat(result(roll).success()).isTrue();
        assertThat(dice.visibleTo(otherPlayer, sessionId, false)).extracting(RollDto::id).containsExactly(roll.id());
    }

    @Test
    void aStatIsRolledAgainstItsValueAsTheSheetShowsIt() {
        giveSheet(player, hero, heroSheet(List.of(Dtos.sheetInputGear("Belt of strength", true, null, null,
                Map.of("STR", 2), null)), null));

        RollDto roll = roll(player, hero, SheetRollCommand.Kind.STAT, statId("STR").toString(), 76);

        assertThat(roll.label()).isEqualTo("Strength 15");
        assertThat(result(roll).parts().getFirst().compared().total()).isEqualTo(75);
        assertThat(result(roll).success()).isFalse();
    }

    @Test
    void gearThatIsOnChangesTheSkillAndGearThatIsOffDoesNot() {
        giveSheet(player, hero, heroSheet(List.of(
                Dtos.sheetInputGear("Cloak", true, null, null, null, Map.of("Dodge", 10)),
                Dtos.sheetInputGear("Boots", false, null, null, null, Map.of("Dodge", 5))), null));

        assertThat(roll(player, hero, SheetRollCommand.Kind.SKILL, "Dodge", 1).label()).isEqualTo("Dodge 40");
    }

    @Test
    void theCampaignsLevelsJudgeTheRoll() {
        giveSheet(player, hero, heroSheet(null, null));
        tests.update(gm, sessionId, TestRules.DEFAULT.withLevels(List.of(
                new TestRules.Level("Critical", "$roll <= max(1, round($target / 20))", true),
                new TestRules.Level("Fumble", "$roll >= 96", false))));

        assertThat(result(roll(player, hero, SheetRollCommand.Kind.SKILL, "Sword", 3)).level())
                .isEqualTo("Critical");
        RollDto fumble = roll(player, hero, SheetRollCommand.Kind.SKILL, "Sword", 99);
        assertThat(result(fumble).level()).isEqualTo("Fumble");
        assertThat(result(fumble).success()).isFalse();
    }

    @Nested
    class AsHardAsChosen {

        private RollDto roll(String difficulty, Integer mod, int... dice) {
            for (int d : dice) {
                nextDice.add(d);
            }
            return new TransactionTemplate(transactionManager).execute(_ -> rolls.roll(player, sessionId,
                    new SheetRollCommand(hero, SheetRollCommand.Kind.SKILL, "Dodge", difficulty, mod)));
        }

        @BeforeEach
        void difficulties() {
            giveSheet(player, hero, heroSheet(null, null));
            tests.update(gm, sessionId, TestRules.DEFAULT.withSkillTarget("$value + $mod").withDifficulties(List.of(
                    new TestRules.Difficulty("Normal", "", null),
                    new TestRules.Difficulty("Hard", "floor($value / 2) + $mod", null),
                    new TestRules.Difficulty("Critical", "", new TestRules.Check("d20", "1")))));
        }

        @Test
        void theLabelNamesTheDifficultyAndTheModifier_unlessTheyAreTheFirstAndNone() {
            RollDto normal = roll(null, null, 30);
            assertThat(normal.label()).isEqualTo("Dodge 30");
            assertThat(result(normal).success()).isTrue();

            RollDto hard = roll("hard", -2, 14);
            assertThat(hard.label()).isEqualTo("Dodge 30, Hard, −2");
            assertThat(result(hard).parts().getFirst().compared().total()).isEqualTo(13);
            assertThat(result(hard).success()).isFalse();

            assertThat(roll("Normal", 5, 35).label()).isEqualTo("Dodge 30, +5");
        }

        @Test
        void whatADifficultyRollsFirstIsLogged() {
            RollDto critical = roll("Critical", null, 4);

            assertThat(result(critical).parts()).extracting(DiceNotation.RolledPart::label)
                    .containsExactly("Critical");
            assertThat(result(critical).success()).isFalse();
        }

        @Test
        void anUnknownDifficultyOrAModifierOutOfRangeIsRefused() {
            refused(() -> roll("Heroic", null), HttpStatus.BAD_REQUEST, "There is no difficulty Heroic");
            for (int mod : new int[]{100, -100, Integer.MAX_VALUE, Integer.MIN_VALUE}) {
                refused(() -> roll(null, mod), HttpStatus.BAD_REQUEST, "A roll's modifier is at most 99 either way");
            }
            assertThat(roll(null, -99, 1).label()).isEqualTo("Dodge 30, −99");
        }
    }

    @Test
    void aWeaponsDamageIsRolledAsWritten() {
        giveSheet(player, hero, heroSheet(null, List.of(Dtos.sheetInputGear("Sword", true, null, null, null, null,
                "1d8+1", null, null))));
        GearDto sword = characterSheets.get(player, sessionId, hero).gear().stream()
                .filter(g -> g.name().equals("Sword")).findFirst().orElseThrow();

        RollDto roll = roll(player, hero, SheetRollCommand.Kind.DAMAGE, sword.id().toString(), 6);

        assertThat(roll.label()).isEqualTo("Sword damage");
        assertThat(roll.notation()).isEqualTo("1d8+1");
        assertThat(result(roll).total()).isEqualTo(7);
        assertThat(result(roll).success()).isNull();
    }

    @Test
    void aRollFromAnNpcsSheetIsHiddenUntilTheGmShowsIt() {
        giveSheet(gm, orc, heroSheet(null, null));

        RollDto roll = roll(gm, orc, SheetRollCommand.Kind.SKILL, "Sword", 40);

        assertThat(roll.hidden()).isTrue();
        assertThat(dice.visibleTo(player, sessionId, false)).isEmpty();
        assertThat(dice.visibleTo(gm, sessionId, false)).extracting(RollDto::id).containsExactly(roll.id());
        refused(() -> dice.reveal(player, sessionId, roll.id()), HttpStatus.FORBIDDEN, "");

        RollDto shown = dice.reveal(gm, sessionId, roll.id());

        assertThat(shown.hidden()).isFalse();
        assertThat(shown.label()).isEqualTo("Sword 55");
        assertThat(dice.visibleTo(player, sessionId, false)).containsExactly(shown);
        refused(() -> dice.reveal(gm, sessionId, roll.id()), HttpStatus.NOT_FOUND, "Roll not found");
    }

    @Test
    void onlyTheGmAndThePlayerControllingThePcMayRollFromItsSheet() {
        giveSheet(player, hero, heroSheet(null, null));
        giveSheet(gm, orc, heroSheet(null, null));

        refused(() -> roll(otherPlayer, hero, SheetRollCommand.Kind.SKILL, "Dodge", 1), HttpStatus.FORBIDDEN,
                "PCs you control");
        refused(() -> roll(player, orc, SheetRollCommand.Kind.SKILL, "Dodge", 1), HttpStatus.FORBIDDEN,
                "PCs you control");
        assertThat(roll(gm, hero, SheetRollCommand.Kind.SKILL, "Dodge", 1).name()).isEqualTo("Hero");
    }

    @Test
    void whatTheSheetDoesNotHaveIsRefused() {
        refused(() -> roll(player, hero, SheetRollCommand.Kind.SKILL, "Dodge", 1), HttpStatus.BAD_REQUEST,
                "no sheet");
        giveSheet(player, hero, heroSheet(null, null));
        refused(() -> roll(player, hero, SheetRollCommand.Kind.SKILL, "Swim", 1), HttpStatus.BAD_REQUEST,
                "no skill Swim");
        refused(() -> roll(player, hero, SheetRollCommand.Kind.STAT, "not a stat", 1), HttpStatus.BAD_REQUEST,
                "no such stat");
        refused(() -> roll(player, hero, SheetRollCommand.Kind.STAT, statId("CHA").toString(), 1),
                HttpStatus.BAD_REQUEST, "no value for Charisma");
        refused(() -> roll(player, hero, SheetRollCommand.Kind.DAMAGE, UUID.randomUUID().toString(), 1),
                HttpStatus.BAD_REQUEST, "no such weapon");
        refused(() -> roll(player, UUID.randomUUID(), SheetRollCommand.Kind.SKILL, "Dodge", 1), HttpStatus.NOT_FOUND,
                "Token not found");
        refused(() -> roll(player, hero, null, "Dodge", 1), HttpStatus.BAD_REQUEST, "what to roll");
    }

    @Test
    void theGmSavesTheTestRulesAndEverybodyGetsThem() {
        TestRules dnd = new TestRules("d20 + $value", "", "d20 + floor(($value - 10) / 2)", "",
                TestRules.Compare.AT_LEAST, List.of(new TestRules.Level("Natural 20", "$dice == 20", null)));

        BoardEvent event = tests.update(gm, sessionId, dnd);

        assertThat(event.settings().tests()).isEqualTo(dnd);
        assertThat(board(snapshots, player, sessionId).settings().tests()).isEqualTo(dnd);
        assertThat(tests.update(gm, sessionId, null).settings().tests()).isEqualTo(TestRules.DEFAULT);
    }

    @Test
    void testRulesThatReadWhatTheSheetsLackOrComeFromAPlayerAreRefused() {
        refused(() -> tests.update(gm, sessionId, TestRules.DEFAULT.withSkillRoll("d100 + $LUCK")),
                HttpStatus.BAD_REQUEST, "no stat, attribute or derived value LUCK");
        refused(() -> tests.update(player, sessionId, TestRules.DEFAULT), HttpStatus.FORBIDDEN, "");
    }
}
