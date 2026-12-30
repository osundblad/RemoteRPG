package se.eris.rrpg.remoterpg;

import org.assertj.core.api.InstanceOfAssertFactories;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.CampaignState.CountsAt;
import se.eris.rrpg.remoterpg.domain.Combat.Stage;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Deck;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Order;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Shuffle;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.ValueFrom;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.When;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.ActNowCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.ChooseCardCommand;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.dto.DeleteLogRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GroupEntriesCommand;
import se.eris.rrpg.remoterpg.dto.KeepCardCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveEntryCommand;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PastSessionLogDto;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.RollInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SplitEntryCommand;
import se.eris.rrpg.remoterpg.dto.StateEndedDto;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.SwapEntriesCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TokenStateDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.FightLog;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.PastSessions;
import se.eris.rrpg.remoterpg.service.PlayersFights;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.BoardMessageController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Fights on a map, in a campaign that uses initiative: who acts when, whose turn it is, and what the players get of
 * it. The rules roll each PC/NPC's AGI, which makes the values known.
 */
@Tag(TestTags.SLOW)
@ApplicationTest
class CombatTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    CampaignStates campaignStates;
    @Autowired
    ArchiveService archives;
    @Autowired
    BrokerMessageRecorder broker;
    @Autowired
    PlayerFilter filter;
    @Autowired
    MapService maps;
    @Autowired
    FightLogRepository fightLogs;
    @Autowired
    PastSessions pastSessions;
    @Autowired
    FogService fog;
    @Autowired
    BoardEventPublisher publisher;
    @Autowired
    JsonMapper json;
    @Autowired
    BoardMessageController board;
    @Autowired
    PlayersFights fights;

    /** AGI is each one's value; who has no sheet has theirs typed. The players roll their own. */
    static final InitiativeRules RULES = InitiativeRules.DEFAULT.withFormula("$AGI").withWithoutSheet("")
            .withTies(List.of("$STR"));

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    /** The player's PC, AGI 14. */
    UUID hero;
    /** Revealed NPCs, AGI 12 and 9. */
    UUID orc1;
    UUID orc2;
    /** An NPC the players do not know of, without a sheet. */
    UUID ghost;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Fights", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        hero = add(TokenType.PC, "Hero", 14, player.participantId());
        orc1 = add(TokenType.NPC, "Orc 1", 12, null);
        orc2 = add(TokenType.NPC, "Orc 2", 9, null);
        ghost = add(TokenType.NPC, "Ghost", null, null);
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(orc1, true));
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(orc2, true));
        rules(RULES);
    }

    private UUID add(TokenType type, String label, Integer agi, UUID owner) {
        return add(type, label, agi, 10, owner);
    }

    private UUID add(TokenType type, String label, Integer agi, int str, UUID owner) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(type, label, null, 35, 35,
                "#ff0000", owner, null, agi == null ? null : Dtos.sheetInput(Map.of("AGI", agi, "STR", str), null,
                        null), null)).token().id();
    }

    private void rules(InitiativeRules rules) {
        initiative.update(gm, sessionId, rules);
    }

    private static NewEntry of(UUID... tokens) {
        return new NewEntry(List.of(tokens), null, null, null, null);
    }

    private CombatTracker.Change start(NewEntry... entries) {
        return combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(entries)));
    }

    private CombatTracker.Change start(UUID... tokens) {
        return start(Stream.of(tokens).map(CombatTests::of).toArray(NewEntry[]::new));
    }

    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().getFirst();
    }

    private CombatDto combat() {
        return map().combat();
    }

    private CombatDto playersCombat() {
        return board(snapshots, player, sessionId).maps().getFirst().combat();
    }

    private CombatDto.Entry entry(UUID token) {
        return combat().entries().stream().filter(e -> e.tokenIds().contains(token)).findFirst().orElseThrow();
    }

    private UUID entryId(UUID token) {
        return entry(token).id();
    }

    /** Whose turn it is, by its first token; null for nobody's. */
    private UUID turn() {
        CombatDto combat = combat();
        return combat.entries().stream().filter(e -> e.id().equals(combat.current())).findFirst()
                .map(e -> e.tokenIds().isEmpty() ? null : e.tokenIds().getFirst()).orElse(null);
    }

    /** The order, by each entry's first token, or its label. */
    private List<Object> order() {
        return combat().entries().stream()
                .<Object>map(e -> e.tokenIds().isEmpty() ? e.label() : e.tokenIds().getFirst()).toList();
    }

    private boolean acted(UUID token) {
        return map().tokens().stream().filter(t -> t.id().equals(token)).findFirst().map(TokenDto::acted)
                .orElseThrow();
    }

    private void heroRolls() {
        combats.roll(player, sessionId, mapId, new RollInitiativeCommand(List.of(entryId(hero)), null));
    }

    /** The call is refused for want of the entry it is about. */
    private static void needsAnEntry(ThrowingCallable call) {
        refused(call, HttpStatus.BAD_REQUEST, "Entry id is required");
    }

    private void next(ParticipantPrincipal who) {
        combats.next(who, sessionId, mapId, new CombatEntryCommand(null));
    }

    /** A fight of the hero and the two orcs, running: the hero's turn. */
    private void running() {
        start(hero, orc1, orc2);
        heroRolls();
        assertThat(turn()).isEqualTo(hero);
    }

    @Nested
    class Starting {

        @Test
        void onlyACampaignThatUsesInitiativeHasFights() {
            rules(null);
            refused(() -> start(hero), HttpStatus.BAD_REQUEST, "does not use initiative");
            assertThat(map().combat()).isNull();
        }

        @Test
        void aFightStartsAtRoundOne_rollsTheNpcs_andWaitsForThePlayersToRoll() {
            turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
            turnTracker.setTurn(gm, sessionId, mapId, new se.eris.rrpg.remoterpg.dto.SetTurnCommand(7));

            CombatTracker.Change change = start(hero, orc1, orc2);

            assertThat(map().turnsEnabled()).isTrue();
            assertThat(map().turn()).isEqualTo(1);
            assertThat(combat().stage()).isEqualTo(Stage.GATHERING);
            assertThat(combat().current()).isNull();
            assertThat(entry(orc1).value()).isEqualTo(12);
            assertThat(entry(orc2).value()).isEqualTo(9);
            assertThat(entry(hero).value()).isNull();
            assertThat(order()).containsExactly(orc1, orc2, hero);
            assertThat(change.events()).extracting(BoardEvent::type).startsWith(EventType.MAP_UPDATED)
                    .endsWith(EventType.COMBAT_UPDATED, EventType.COMBAT_LOGGED);
            // the NPCs' values are the GM's: their roll too
            assertThat(change.rolls()).singleElement().satisfies(roll -> {
                assertThat(roll.label()).isEqualTo("Initiative");
                assertThat(roll.notation()).isEqualTo("$AGI");
                assertThat(roll.hidden()).isTrue();
                assertThat(roll.participantId()).isEqualTo(gm.participantId());
                assertThat(roll.pcs()).extracting(RollDto.PcRoll::name).containsExactly("Orc 1", "Orc 2");
                assertThat(roll.pcs().getFirst().results().getFirst().total()).isEqualTo(12);
            });
        }

        @Test
        void onceThePlayerHasRolledTheRoundStarts_highestFirst() {
            start(hero, orc1, orc2);

            CombatTracker.Change change = combats.roll(player, sessionId, mapId,
                    new RollInitiativeCommand(List.of(entryId(hero)), null));

            assertThat(entry(hero).value()).isEqualTo(14);
            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
            assertThat(order()).containsExactly(hero, orc1, orc2);
            assertThat(turn()).isEqualTo(hero);
            assertThat(change.rolls()).singleElement().satisfies(roll -> {
                assertThat(roll.hidden()).isFalse();
                assertThat(roll.participantId()).isEqualTo(player.participantId());
            });
        }

        @Test
        void aPlayerMayTypeWhatTheirOwnDiceShowed() {
            start(hero, orc1);
            combats.setValue(player, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 3));

            assertThat(order()).containsExactly(orc1, hero);
            assertThat(turn()).isEqualTo(orc1);
            refused(() -> combats.setValue(player, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 18)),
                    HttpStatus.BAD_REQUEST, "have been gathered");
        }

        @Test
        void withoutThePlayersRollingTheServerRollsEveryone() {
            rules(RULES.withPlayersRoll(false));
            start(hero, orc1);

            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
            assertThat(turn()).isEqualTo(hero);
            refused(() -> combats.setValue(player, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 3)),
                    HttpStatus.FORBIDDEN, "The game master gives the values");
        }

        @Test
        void thoseWithoutASheetWaitForTheirValue_andTheGmSeesWhy() {
            start(orc1, ghost);

            assertThat(entry(ghost).value()).isNull();
            assertThat(entry(ghost).problem()).isEqualTo("It has no sheet: type its value");
            assertThat(combat().stage()).isEqualTo(Stage.GATHERING);

            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ghost), 30));
            assertThat(entry(ghost).problem()).isNull();
            assertThat(order()).containsExactly(ghost, orc1);
            assertThat(turn()).isEqualTo(ghost);
        }

        @Test
        void theGmMayStartTheRoundBeforeEveryValueIsIn_thoseWithoutOneGoLast() {
            start(hero, orc1, orc2);
            combats.begin(gm, sessionId, mapId);

            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
            assertThat(order()).containsExactly(orc1, orc2, hero);
            assertThat(turn()).isEqualTo(orc1);
            refused(() -> combats.begin(gm, sessionId, mapId), HttpStatus.BAD_REQUEST, "started already");
        }

        @Test
        void theGmRollsForTheRest() {
            start(hero, orc1);
            combats.roll(gm, sessionId, mapId, new RollInitiativeCommand(null, true));

            assertThat(entry(hero).value()).isEqualTo(14);
            assertThat(turn()).isEqualTo(hero);
            refused(() -> combats.roll(gm, sessionId, mapId, new RollInitiativeCommand(null, true)),
                    HttpStatus.BAD_REQUEST, "Every PC and NPC has a value");
        }

        @Test
        void typedValuesAreTheRule_whenTheCampaignSaysSo() {
            rules(RULES.withValue(InitiativeRules.ValueFrom.TYPED));
            CombatTracker.Change change = start(hero, orc1);

            assertThat(entry(orc1).value()).isNull();
            assertThat(change.rolls()).isEmpty();
            refused(() -> heroRolls(), HttpStatus.BAD_REQUEST, "typed in this campaign");
        }

        @Test
        void startingIsRefusedWhatItCannotDo() {
            refused(() -> combats.start(player, sessionId, mapId, new CombatEntriesCommand(List.of(of(hero)))),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> start(new NewEntry[0]), HttpStatus.BAD_REQUEST, "needs someone in it");
            refused(() -> start(of(hero), of(hero)), HttpStatus.BAD_REQUEST, "Hero is in the fight already");
            refused(() -> start(UUID.randomUUID()), HttpStatus.NOT_FOUND, "Token not found");
            refused(() -> start(new NewEntry(List.of(), " ", null, null, null)), HttpStatus.BAD_REQUEST,
                    "An entry's name must be 1-100 characters");
            refused(() -> start(new NewEntry(List.of(hero), null, 10_000, null, null)), HttpStatus.BAD_REQUEST,
                    "A value is from -9999 to 9999");
            refused(() -> start(new NewEntry(List.of(hero), null, Integer.MIN_VALUE, null, null)),
                    HttpStatus.BAD_REQUEST, "A value is from -9999 to 9999");
            refused(() -> combats.start(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST, "Entries are required");
            assertThat(map().combat()).isNull();

            start(hero);
            refused(() -> start(orc1), HttpStatus.CONFLICT, "going on on this map already");
        }
    }

    @Nested
    class Turns {

        @Test
        void nextGoesDownTheOrder_marksWhoActed_andThenTheRoundIsOver() {
            running();
            assertThat(acted(hero)).isFalse();

            next(player);
            assertThat(turn()).isEqualTo(orc1);
            assertThat(acted(hero)).isTrue();
            assertThat(entry(hero).acted()).isTrue();

            next(gm);
            next(gm);
            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
            assertThat(combat().current()).isNull();
            assertThat(acted(orc2)).isTrue();
            refused(() -> next(gm), HttpStatus.BAD_REQUEST, "nobody's turn");
        }

        @Test
        void aPlayerEndsOnlyTheirOwnTurn_andATurnOnlyOnce() {
            running();
            UUID heroEntry = entryId(hero);
            combats.next(player, sessionId, mapId, new CombatEntryCommand(heroEntry));

            refused(() -> next(player), HttpStatus.FORBIDDEN, "your own turn");
            // a second Next for the hero's turn, sent before the first came back, moves nothing
            refused(() -> combats.next(gm, sessionId, mapId, new CombatEntryCommand(heroEntry)),
                    HttpStatus.CONFLICT, "over already");
            assertThat(turn()).isEqualTo(orc1);
        }

        @Test
        void aNewRoundCountsOn_clearsTheMarks_andStartsAtTheTop() {
            running();
            next(gm);
            next(gm);
            next(gm);

            combats.newRound(gm, sessionId, mapId);

            assertThat(map().turn()).isEqualTo(2);
            assertThat(turn()).isEqualTo(hero);
            assertThat(acted(hero)).isFalse();
            assertThat(combat().entries()).noneMatch(CombatDto.Entry::acted);
            refused(() -> combats.newRound(player, sessionId, mapId), HttpStatus.FORBIDDEN, "Only the game master");
        }

        @Test
        void valuesDecidedEveryRoundAreGatheredAgain() {
            rules(RULES.withWhen(InitiativeRules.When.EVERY_ROUND));
            running();
            combats.newRound(gm, sessionId, mapId);

            assertThat(combat().stage()).isEqualTo(Stage.GATHERING);
            assertThat(entry(orc1).value()).isEqualTo(12);
            assertThat(entry(hero).value()).isNull();
            heroRolls();
            assertThat(turn()).isEqualTo(hero);
        }

        @Test
        void theNextRoundMayStartByItself() {
            rules(RULES.withRoundStartsItself(true));
            running();
            next(gm);
            next(gm);
            next(gm);

            assertThat(map().turn()).isEqualTo(2);
            assertThat(turn()).isEqualTo(hero);
        }

        @Test
        void aNewRoundCountsTheStatesDown() {
            UUID stunned = stunnedState();
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
            running();
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2, stunned, true, 1));

            combats.newRound(gm, sessionId, mapId);

            assertThat(map().tokens().stream().filter(t -> t.id().equals(orc2)).findFirst().orElseThrow().states())
                    .isEmpty();
        }

        @Test
        void previousGoesBackWithinTheRound() {
            running();
            next(gm);
            assertThat(acted(hero)).isTrue();

            combats.previous(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(hero);
            assertThat(acted(hero)).isFalse();
            assertThat(entry(hero).acted()).isFalse();
            refused(() -> combats.previous(gm, sessionId, mapId), HttpStatus.BAD_REQUEST, "round's first turn");
            refused(() -> combats.previous(player, sessionId, mapId), HttpStatus.FORBIDDEN, "Only the game master");

            next(gm);
            next(gm);
            next(gm);
            combats.previous(gm, sessionId, mapId);
            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
            assertThat(turn()).isEqualTo(orc2);
        }

        @Test
        void thoseInAStateThatKeepsThemFromActingArePassedOver() {
            UUID stunned = stunnedState();
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
            running();
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc1, stunned, true, null));

            next(player);

            assertThat(turn()).isEqualTo(orc2);
            assertThat(entry(orc1).passed()).isTrue();
            assertThat(acted(orc1)).isTrue();
            // and Previous does not go back to it
            combats.previous(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(hero);
        }

        @Test
        void theSurprisedSkipTheFirstRound_whenTheRulesSaySo() {
            rules(RULES.withSurprise(InitiativeRules.Surprise.SKIP_FIRST_TURN));
            start(of(hero), new NewEntry(List.of(orc1), null, null, true, null));
            heroRolls();
            next(player);

            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
            assertThat(entry(orc1).passed()).isTrue();
            combats.newRound(gm, sessionId, mapId);
            next(player);
            assertThat(turn()).isEqualTo(orc1);
        }

        private UUID stunnedState() {
            return campaignStates.list(sessionId).stream().filter(s -> Boolean.FALSE.equals(s.mayAct()))
                    .findFirst().orElseThrow().id();
        }
    }

    @Nested
    class ChangingTheOrder {

        @Test
        void changingAnEntryNeedsACommandWithItsId() {
            running();

            needsAnEntry(() -> combats.setValue(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(null, 5)));
            needsAnEntry(() -> combats.move(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.move(gm, sessionId, mapId, new MoveEntryCommand(null, null)));
            needsAnEntry(() -> combats.actNow(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.actNow(gm, sessionId, mapId, new ActNowCommand(null, null)));
            needsAnEntry(() -> combats.remove(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.remove(gm, sessionId, mapId, new CombatEntryCommand(null)));
            needsAnEntry(() -> combats.split(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.split(gm, sessionId, mapId, new SplitEntryCommand(null, List.of(hero))));
            assertThat(order()).containsExactly(hero, orc1, orc2);
        }

        @Test
        void draggingAnEntryKeepsWhoseTurnItIs() {
            running();
            next(gm);
            combats.move(gm, sessionId, mapId, new MoveEntryCommand(entryId(orc2), entryId(hero)));

            assertThat(order()).containsExactly(orc2, hero, orc1);
            assertThat(turn()).isEqualTo(orc1);
            assertThat(entry(orc2).value()).isEqualTo(9);
            combats.move(gm, sessionId, mapId, new MoveEntryCommand(entryId(orc2), null));
            assertThat(order()).containsExactly(hero, orc1, orc2);
            refused(() -> combats.move(player, sessionId, mapId, new MoveEntryCommand(entryId(orc2), null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }

        @Test
        void aHeldTurnInterrupts_andWhoWasInterruptedCarriesOn() {
            running();
            combats.hold(player, sessionId, mapId, new CombatEntryCommand(entryId(hero)));
            assertThat(turn()).isEqualTo(orc1);
            assertThat(entry(hero).held()).isTrue();
            assertThat(acted(hero)).isFalse();

            combats.actNow(player, sessionId, mapId, new ActNowCommand(entryId(hero), false));
            assertThat(turn()).isEqualTo(hero);
            assertThat(order()).containsExactly(hero, orc1, orc2);
            next(player);
            assertThat(turn()).isEqualTo(orc1);
        }

        @Test
        void aHeldTurnMayComeAfterTheOneUnderWay_andKeepsThatPlace() {
            running();
            combats.hold(player, sessionId, mapId, new CombatEntryCommand(null));
            combats.actNow(player, sessionId, mapId, new ActNowCommand(entryId(hero), true));

            assertThat(order()).containsExactly(orc1, hero, orc2);
            next(gm);
            assertThat(turn()).isEqualTo(hero);
            next(player);
            next(gm);
            combats.newRound(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(orc1);
        }

        @Test
        void holdingAndActingNowAreRefusedWhatTheyCannotDo() {
            running();
            refused(() -> combats.actNow(player, sessionId, mapId, new ActNowCommand(entryId(orc2), false)),
                    HttpStatus.FORBIDDEN, "Only the game master lets an entry act out of turn");
            refused(() -> combats.actNow(gm, sessionId, mapId, new ActNowCommand(entryId(hero), false)),
                    HttpStatus.BAD_REQUEST, "its turn already");
            next(player);
            refused(() -> combats.hold(player, sessionId, mapId, new CombatEntryCommand(null)),
                    HttpStatus.FORBIDDEN, "your own turn");
            // the GM lets anybody act now
            combats.actNow(gm, sessionId, mapId, new ActNowCommand(entryId(orc2), false));
            assertThat(turn()).isEqualTo(orc2);
        }

        @Test
        void oneWhoJoinsAfterTheirPlaceHasPassedActsFromTheNextRound() {
            start(hero, orc1);
            heroRolls();
            next(player);
            UUID fast = add(TokenType.NPC, "Wolf", 20, null);
            UUID slow = add(TokenType.NPC, "Rat", 2, null);

            combats.add(gm, sessionId, mapId, new CombatEntriesCommand(List.of(of(fast), of(slow))));

            assertThat(order()).containsExactly(fast, hero, orc1, slow);
            assertThat(turn()).isEqualTo(orc1);
            next(gm);
            assertThat(turn()).isEqualTo(slow);
            next(gm);
            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
            combats.newRound(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(fast);
        }

        @Test
        void takingAnEntryOutPassesItsTurnOn() {
            running();
            combats.remove(gm, sessionId, mapId, new CombatEntryCommand(entryId(hero)));

            assertThat(order()).containsExactly(orc1, orc2);
            assertThat(turn()).isEqualTo(orc1);
            assertThat(map().tokens()).extracting(TokenDto::id).contains(hero);
        }
    }

    @Nested
    class Groups {

        @Test
        void aGroupSharesAValueAndATurn() {
            CombatTracker.Change change = start(of(orc1, orc2), of(hero));

            assertThat(entry(orc2).id()).isEqualTo(entryId(orc1));
            assertThat(entry(orc1).value()).isEqualTo(12);
            assertThat(change.rolls().getFirst().pcs()).extracting(RollDto.PcRoll::name)
                    .containsExactly("Orc 1, Orc 2");
            heroRolls();
            next(player);
            assertThat(turn()).isEqualTo(orc1);
            next(gm);
            assertThat(acted(orc1)).isTrue();
            assertThat(acted(orc2)).isTrue();
        }

        @Test
        void aGroupSplitsAndJoinsAgain() {
            start(of(orc1, orc2), of(hero));
            combats.split(gm, sessionId, mapId, new SplitEntryCommand(entryId(orc1), List.of(orc2)));

            assertThat(entryId(orc2)).isNotEqualTo(entryId(orc1));
            assertThat(entry(orc2).value()).isEqualTo(12);
            assertThat(order()).containsExactly(orc1, orc2, hero);
            refused(() -> combats.split(gm, sessionId, mapId, new SplitEntryCommand(entryId(orc1), List.of(orc1))),
                    HttpStatus.BAD_REQUEST, "keeps at least one");
            refused(() -> combats.split(gm, sessionId, mapId, new SplitEntryCommand(entryId(orc1), List.of(hero))),
                    HttpStatus.BAD_REQUEST, "Choose PCs/NPCs of the entry");

            combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(orc1), entryId(orc2))));
            assertThat(entry(orc2).id()).isEqualTo(entryId(orc1));
            assertThat(entry(orc1).tokenIds()).containsExactly(orc1, orc2);
            refused(() -> combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(orc1)))),
                    HttpStatus.BAD_REQUEST, "at least two");
        }

        @Test
        void aPlayerDoesNotControlAGroupWithSomebodyElsesPc() {
            UUID bard = add(TokenType.PC, "Bard", 11, null);
            // nor does the player roll for it: the server does
            start(of(hero, bard), of(orc1));

            assertThat(turn()).isEqualTo(hero);
            refused(() -> next(player), HttpStatus.FORBIDDEN, "your own turn");
        }
    }

    @Nested
    class FreeEntries {

        @Test
        void aFreeEntryHasItsValue_losesTies_andHidden_isTheGmsTurnForThePlayers() {
            start(new NewEntry(List.of(), "Lair actions", 14, null, true), of(hero), of(orc1));
            heroRolls();

            assertThat(order()).containsExactly(hero, "Lair actions", orc1);
            next(player);
            assertThat(combat().current()).isEqualTo(combat().entries().get(1).id());

            CombatDto players = playersCombat();
            assertThat(players.entries()).extracting(CombatDto.Entry::label).doesNotContain("Lair actions");
            assertThat(players.stage()).isEqualTo(Stage.RUNNING);
            assertThat(players.current()).isNull();
            refused(() -> next(player), HttpStatus.FORBIDDEN, "your own turn");
        }

        @Test
        void aFreeEntryCannotBeRolled() {
            start(new NewEntry(List.of(), "Trap", null, null, null), of(orc1));
            UUID trap = combat().entries().stream().filter(e -> "Trap".equals(e.label())).findFirst().orElseThrow()
                    .id();
            refused(() -> combats.roll(gm, sessionId, mapId, new RollInitiativeCommand(List.of(trap), null)),
                    HttpStatus.BAD_REQUEST, "free entry's value is typed");
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(trap, 5));
            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
        }
    }

    @Nested
    class WhatPlayersGet {

        @Test
        void playersDoNotLearnOfNpcsTheyDoNotKnow_norTheNpcsValues() {
            start(hero, orc1, ghost);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ghost), 30));
            heroRolls();
            assertThat(turn()).isEqualTo(ghost);

            CombatDto players = playersCombat();
            assertThat(players.entries()).flatExtracting(CombatDto.Entry::tokenIds).containsExactly(hero, orc1);
            assertThat(players.current()).isNull();
            CombatDto.Entry orc = players.entries().get(1);
            assertThat(orc.value()).isNull();
            assertThat(orc.valueHidden()).isTrue();
            assertThat(players.entries().getFirst().value()).isEqualTo(14);
            // the GM in the player view gets the same
            assertThat(board(snapshots, gm, sessionId, true).maps().getFirst().combat()).isEqualTo(players);
        }

        @Test
        void npcValuesShownAreSent_butAHiddenNpcsRollIsStillTheGms() {
            rules(RULES.withNpcValuesGmOnly(false));
            UUID shadow = add(TokenType.NPC, "Shadow", 5, null);
            CombatTracker.Change change = start(hero, orc1, shadow);

            assertThat(playersCombat().entries()).filteredOn(e -> e.tokenIds().contains(orc1)).singleElement()
                    .satisfies(e -> assertThat(e.value()).isEqualTo(12));
            assertThat(change.rolls()).filteredOn(RollDto::hidden).singleElement()
                    .satisfies(roll -> assertThat(roll.pcs()).extracting(RollDto.PcRoll::name)
                            .containsExactly("Shadow"));
            assertThat(change.rolls()).filteredOn(roll -> !roll.hidden()).singleElement()
                    .satisfies(roll -> assertThat(roll.pcs()).extracting(RollDto.PcRoll::name)
                            .containsExactly("Orc 1"));
        }

        @Test
        void theEventGoesToThePlayersAsTheBoardLoadHasIt_butOfAHiddenMapTheyHearNothing() {
            start(hero, orc1, ghost);
            BoardEvent event = BoardEvent.combatUpdated(mapId, combat());
            BoardEvent over = BoardEvent.combatUpdated(mapId, null);

            assertThat(filter.forPlayers(event).combat()).isEqualTo(playersCombat());
            assertThat(filter.forPlayers(over)).isEqualTo(over);
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
            assertThat(filter.forPlayers(event)).isNull();
            assertThat(filter.forPlayers(over)).isNull();
        }

        @Test
        void revealingAnNpcInTheFightTellsThePlayers() {
            start(hero, ghost);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(ghost, true));

                assertThat(watch.payloads()).anySatisfy(payload -> {
                    assertThat(payload).contains("COMBAT_UPDATED");
                    assertThat(payload).contains(ghost.toString());
                });
            }
            assertThat(playersCombat().entries()).flatExtracting(CombatDto.Entry::tokenIds).contains(ghost);
        }
    }

    /** On a map with fog of war: the hero sees the orcs beside it, and an ogre stands far off. */
    @Nested
    class InSight {

        static final InitiativeRules SHOWN = RULES.withNpcValuesGmOnly(false);

        /** A revealed NPC, AGI 20, out of the hero's sight. */
        UUID ogre;

        @BeforeEach
        void fog() {
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(hero, 6));
            ogre = add(TokenType.NPC, "Ogre", 20, null);
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(ogre, true));
            place(ogre, 1800, 1200);
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
            fog.recalculateNow(mapId);
            assertThat(board(snapshots, player, sessionId).maps().getFirst().tokens()).extracting(TokenDto::id)
                    .contains(hero, orc1).doesNotContain(ogre);
        }

        /** Moves the token and sends it, as a drag that ends there does. */
        private void place(UUID token, double x, double y) {
            publisher.publish(sessionId, tokenCommands.moveToken(gm, sessionId, mapId,
                    Dtos.moveToken(token, x, y, true)));
        }

        /** What the players get of a command's events and rolls, as text. */
        private String playersGet(CombatTracker.Change change) {
            return Stream.concat(change.events().stream(), change.rolls().stream().map(BoardEvent::rolled))
                    .map(filter::forPlayers).filter(Objects::nonNull).map(json::writeValueAsString)
                    .collect(Collectors.joining("\n"));
        }

        private List<String> playersLog() {
            return board(snapshots, player, sessionId).maps().getFirst().combatLog().stream()
                    .map(CombatLogLine::text).toList();
        }

        private List<UUID> playersOrder() {
            return playersCombat().entries().stream().flatMap(e -> e.tokenIds().stream()).toList();
        }

        @Test
        void thePlayersGetTheFightOfThoseTheySee() {
            rules(SHOWN);
            String started = playersGet(start(hero, orc1, ogre));
            String rolled = playersGet(combats.roll(player, sessionId, mapId,
                    new RollInitiativeCommand(List.of(entryId(hero)), null)));

            assertThat(turn()).isEqualTo(ogre);
            assertThat(started).contains("Orc 1", orc1.toString());
            assertThat(started + rolled).doesNotContain("Ogre", ogre.toString());
            assertThat(playersOrder()).containsExactly(hero, orc1);
            assertThat(playersCombat().current()).isNull();
            assertThat(playersGet(combats.next(gm, sessionId, mapId, new CombatEntryCommand(null))))
                    .contains("Hero's turn").doesNotContain("Ogre", ogre.toString());
            assertThat(playersLog()).containsExactly("The fight starts", "Round 1", "Hero's turn");
            assertThat(map().combatLog()).extracting(CombatLogLine::text)
                    .containsExactly("The fight starts", "Round 1", "Ogre's turn", "Hero's turn");
        }

        @Test
        void aGroupIsNamedByThoseThePlayersSee_andItsRollIsTheGms() {
            rules(SHOWN);
            CombatTracker.Change change = start(of(ogre, orc1, ghost), of(orc2));

            assertThat(playersGet(change)).contains("Orc 1's turn")
                    .doesNotContain("Ogre", "Ghost", ogre.toString(), ghost.toString());
            assertThat(playersOrder()).containsExactly(orc1, orc2);
            assertThat(change.rolls()).filteredOn(RollDto::hidden).singleElement()
                    .satisfies(roll -> assertThat(roll.pcs()).extracting(RollDto.PcRoll::name)
                            .containsExactly("Ogre, Orc 1, Ghost"));
        }

        @Test
        void aPcsRollIsEverybodys_namingThoseInItsGroupThePlayersSee() {
            rules(RULES.withPlayersRoll(false));
            CombatTracker.Change change = start(of(ogre, hero, ghost));

            assertThat(change.rolls().stream().flatMap(r -> r.pcs().stream())).isNotEmpty().allSatisfy(pc -> {
                assertThat(pc.name()).isEqualTo("Hero");
                assertThat(pc.tokenId()).isEqualTo(hero);
            });
            assertThat(playersGet(change)).contains("Hero")
                    .doesNotContain("Ogre", "Ghost", ogre.toString(), ghost.toString());
        }

        @Test
        void cardsDrawnAreEverybodysForThoseTheySee() {
            rules(CARDS.withNpcValuesGmOnly(false));
            CombatTracker.Change change = start(orc1, ogre);

            assertThat(change.rolls()).filteredOn(roll -> !roll.hidden())
                    .flatExtracting(RollDto::pcs).extracting(RollDto.PcRoll::name).containsExactly("Orc 1");
            assertThat(change.rolls()).filteredOn(RollDto::hidden)
                    .flatExtracting(RollDto::pcs).extracting(RollDto.PcRoll::name).containsExactly("Ogre");
        }

        private void showMap(boolean shown) {
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(shown)).forEach(publisher.to(sessionId));
        }

        @Test
        void aFightOnAMapHiddenFromThePlayersIsTheGmsAlone() {
            rules(SHOWN);
            showMap(false);
            Instant from = Instant.now().minusSeconds(60);
            Instant to = from.plusSeconds(600);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                board.startCombat(sessionId, mapId, new CombatEntriesCommand(List.of(of(hero), of(orc1),
                        new NewEntry(List.of(), "Trap", 3, null, null))), gm);
                board.rollInitiative(sessionId, mapId,
                        new RollInitiativeCommand(List.of(entryId(hero)), null), gm);
                board.nextCombatTurn(sessionId, mapId, new CombatEntryCommand(null), gm);
                assertThat(watch.payloads()).isEmpty();
            }

            assertThat(map().combatLog()).extracting(CombatLogLine::text)
                    .contains("The fight starts", "Round 1", "Hero's turn", "Orc 1's turn");
            assertThat(board(snapshots, gm, sessionId).rolls()).isNotEmpty().allMatch(RollDto::hidden);
            assertThat(board(snapshots, player, sessionId).rolls()).isEmpty();
            assertThat(pastSessions.list(player, sessionId)).isEmpty();
            assertThat(pastSessions.log(player, sessionId, from, to).rolls()).isEmpty();
            assertThat(pastSessions.log(player, sessionId, from, to).fights()).isEmpty();
            assertThat(pastSessions.log(gm, sessionId, from, to).fights()).hasSize(1);
        }

        @Test
        void theLogIsThePlayersFromWhenTheMapIsShown_untilItIsHiddenAgain() {
            showMap(false);
            start(orc1, orc2, hero);
            combats.roll(gm, sessionId, mapId, new RollInitiativeCommand(List.of(entryId(hero)), null));
            assertThat(turn()).isEqualTo(hero);
            showMap(true);
            assertThat(playersLog()).isEmpty();
            next(gm);
            assertThat(playersLog()).containsExactly("Orc 1's turn");
            showMap(false);
            next(gm);
            showMap(true);
            assertThat(playersLog()).containsExactly("Orc 1's turn");
        }

        @Test
        void anNpcThatComesIntoSightTakesItsPlace_andLeavesItOutOfSight() {
            publishAll(start(hero, orc1, ogre));
            assertThat(playersOrder()).doesNotContain(ogre);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                place(ogre, 105, 35);
                assertThat(fights(watch)).singleElement(InstanceOfAssertFactories.STRING).contains(ogre.toString());
                place(ogre, 105, 105); // still in sight: nothing new of the fight
                assertThat(fights(watch)).hasSize(1);
                place(ogre, 1800, 1200);
                assertThat(fights(watch)).hasSize(2).last(InstanceOfAssertFactories.STRING)
                        .doesNotContain(ogre.toString());
                place(ogre, 1800, 1100); // where nobody sees it: nothing
                assertThat(fights(watch)).hasSize(2);
            }
        }

        @Test
        void aChangeOfTheFogTellsThePlayersOfTheFight_whenItChangesWhoTheySee() {
            publishAll(start(hero, orc1, ogre));
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                fog.recalculateNow(mapId); // the same fog
                assertThat(fights(watch)).isEmpty();
                place(hero, 1765, 1200);
                fog.recalculateNow(mapId);
                assertThat(fights(watch)).singleElement(InstanceOfAssertFactories.STRING).contains(ogre.toString())
                        .doesNotContain(orc1.toString());
                maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(false, false));
                assertThat(fights(watch)).hasSize(2).last(InstanceOfAssertFactories.STRING)
                        .contains(ogre.toString(), orc1.toString());
            }
        }

        @Test
        void withoutAFight_orOnAMapThePlayersDoNotKnow_aMoveTellsNothingOfOne() {
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                place(ogre, 105, 35);
                publishAll(start(hero, ogre));
                assertThat(fights(watch)).hasSize(1);
                maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false)).forEach(publisher.to(sessionId));
                place(ogre, 1800, 1200);
                assertThat(fights(watch)).hasSize(1);
                maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true)).forEach(publisher.to(sessionId));
                publishAll(combats.end(gm, sessionId, mapId));
                assertThat(fights(watch)).hasSize(2);
                place(ogre, 105, 35);
                assertThat(fights(watch)).hasSize(2);
            }
        }

        @Test
        void theNpcsRollsAreTheGms_whenAPlayerEndsTheRound() {
            rules(RULES.withWhen(When.EVERY_ROUND).withRoundStartsItself(true).withOrder(Order.LOWEST_FIRST));
            board.startCombat(sessionId, mapId, new CombatEntriesCommand(List.of(of(hero), of(orc1), of(orc2))), gm);
            board.rollInitiative(sessionId, mapId, new RollInitiativeCommand(List.of(entryId(hero)), null), player);
            next(gm);
            next(gm);
            assertThat(turn()).isEqualTo(hero);
            board.nextCombatTurn(sessionId, mapId, new CombatEntryCommand(null), player);

            assertThat(map().turn()).isEqualTo(2);
            assertThat(board(snapshots, gm, sessionId).rolls()).flatExtracting(RollDto::pcs)
                    .extracting(RollDto.PcRoll::name)
                    .containsExactlyInAnyOrder("Orc 1", "Orc 2", "Hero", "Orc 1", "Orc 2");
            assertThat(board(snapshots, player, sessionId).rolls()).flatExtracting(RollDto::pcs)
                    .extracting(RollDto.PcRoll::name).containsExactly("Hero");
            Instant now = Instant.now();
            assertThat(pastSessions.log(player, sessionId, now.minusSeconds(3600), now.plusSeconds(60)).rolls())
                    .flatExtracting(RollDto::pcs).extracting(RollDto.PcRoll::name).containsExactly("Hero");
            assertThat(pastSessions.list(player, sessionId)).singleElement()
                    .satisfies(past -> assertThat(past.rolls()).isEqualTo(1));
            assertThat(pastSessions.list(gm, sessionId).getFirst().rolls()).isGreaterThan(1);
        }

        @Test
        void aPlayerNamesOnlyEntriesOfThoseTheySee() {
            rules(RULES.withSwap(true));
            place(ogre, 105, 35);
            start(hero, orc1, ogre);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ogre), 10));
            heroRolls();
            UUID unseen = entryId(ogre);
            place(ogre, 1800, 1200);

            for (UUID id : List.of(unseen, UUID.randomUUID())) {
                refused(() -> combats.swap(player, sessionId, mapId, new SwapEntriesCommand(null, id)),
                        HttpStatus.NOT_FOUND, "Entry not found");
                refused(() -> combats.roll(player, sessionId, mapId, new RollInitiativeCommand(List.of(id), null)),
                        HttpStatus.NOT_FOUND, "Entry not found");
            }
            assertThat(entry(hero).value()).isEqualTo(14);
            next(player);
            next(gm);
            assertThat(turn()).isEqualTo(ogre);
            for (UUID id : List.of(unseen, entryId(orc1), UUID.randomUUID())) {
                refused(() -> combats.next(player, sessionId, mapId, new CombatEntryCommand(id)),
                        HttpStatus.CONFLICT, "That turn is over already");
            }
            combats.next(gm, sessionId, mapId, new CombatEntryCommand(unseen));
            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
        }

        /** A state of the campaign's that counts down at a turn. */
        private UUID marked() {
            List<CampaignStateDto> states = new ArrayList<>(campaignStates.list(sessionId));
            states.add(new CampaignStateDto(null, "Marked", "frightened", true, true, CountsAt.TURN_START));
            campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(states));
            return campaignStates.list(sessionId).stream().filter(s -> s.name().equals("Marked")).findFirst()
                    .orElseThrow().id();
        }

        @Test
        void aPlayersStateCountsOnTheTurnsOfThoseTheySee() {
            UUID marked = marked();
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, false));
            start(hero, orc1, ogre);
            heroRolls();

            refused(() -> turnTracker.setTokenState(player, sessionId, mapId,
                            new SetTokenStateCommand(hero, marked, true, 1, entryId(ogre))),
                    HttpStatus.BAD_REQUEST, "an entry of the fight going on");
            turnTracker.setTokenState(player, sessionId, mapId,
                    new SetTokenStateCommand(hero, marked, true, 1, entryId(orc1)));
            BoardEvent onOrcs = turnTracker.setTokenState(gm, sessionId, mapId,
                    new SetTokenStateCommand(hero, marked, true, 1, entryId(orc1)));
            assertThat(filter.forPlayers(onOrcs).token().states()).singleElement()
                    .satisfies(s -> assertThat(s.turnOf()).isEqualTo(entryId(orc1)));

            BoardEvent onOgres = turnTracker.setTokenState(gm, sessionId, mapId,
                    new SetTokenStateCommand(hero, marked, true, 1, entryId(ogre)));
            assertThat(onOgres.token().states().getFirst().turnOf()).isEqualTo(entryId(ogre));
            assertThat(filter.forPlayers(onOgres).token().states()).singleElement().satisfies(s -> {
                assertThat(s.turnsLeft()).isEqualTo(1);
                assertThat(s.turnOf()).isNull();
            });
            assertThat(board(snapshots, player, sessionId).maps().getFirst().tokens())
                    .flatExtracting(TokenDto::states).extracting(TokenStateDto::turnOf).containsOnlyNulls();
        }

        @Test
        void theProblemWithAnNpcsValueIsTheGms_whateverEntryItIsInOrWasIn() {
            place(ogre, 105, 35);
            rules(RULES.withFormula("$AGI*1000").withSwap(true));
            start(of(ogre, hero), of(orc1));
            UUID group = entryId(hero);
            assertThat(entry(hero).problem()).isNotNull();
            assertThat(playersProblems()).isEmpty();
            combats.split(gm, sessionId, mapId, new SplitEntryCommand(group, List.of(hero)));
            assertThat(entry(ogre).problem()).isNotNull();
            assertThat(playersProblems()).isEmpty();
            combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(orc1), entryId(hero))));
            assertThat(entry(hero).problem()).isNotNull();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc1, null));
            assertThat(playersProblems()).isEmpty();
        }

        @Test
        void aProblemDoesNotGoWithTheValueToWhoWaits() {
            rules(RULES.withFormula("$AGI*1000").withWithoutSheet("5").withSwap(true));
            start(hero, orc1);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 20));
            assertThat(entry(orc1).problem()).isNotNull();
            swap(player, orc1);
            assertThat(combat().entries()).allSatisfy(e -> assertThat(e.problem()).isNull());
        }

        private List<String> playersProblems() {
            return playersCombat().entries().stream().map(CombatDto.Entry::problem).filter(Objects::nonNull).toList();
        }

        @Test
        void whetherTheNpcsValuesAreShownGoesToThePlayersWithTheRules() {
            rules(RULES);
            publishAll(start(hero, orc1));
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                publisher.publish(sessionId, initiative.update(gm, sessionId, SHOWN));
                assertThat(fights(watch)).singleElement(InstanceOfAssertFactories.STRING).contains("\"value\":12");
                publisher.publish(sessionId, initiative.update(gm, sessionId, RULES));
                assertThat(fights(watch)).hasSize(2).last(InstanceOfAssertFactories.STRING)
                        .doesNotContain("\"value\":12");
            }
        }

        @Test
        void theProblemWithAValueIsShown_whenItIsAPcs() {
            UUID bard = add(TokenType.PC, "Bard", null, null);
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(ghost, true));
            start(of(ghost, hero), of(bard));

            assertThat(combat().entries()).allSatisfy(e -> assertThat(e.problem()).isNotNull());
            assertThat(playersCombat().entries()).filteredOn(e -> e.tokenIds().contains(hero)).singleElement()
                    .satisfies(e -> assertThat(e.problem()).isNull());
            assertThat(playersCombat().entries()).filteredOn(e -> e.tokenIds().contains(bard)).singleElement()
                    .satisfies(e -> assertThat(e.problem()).isNotNull());
        }

        @Test
        void turnsThatShowThePlayersNothingNewAreNotSent() {
            rules(RULES);
            publishAll(start(hero, ogre, ghost));
            publishAll(combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ghost), 19)));
            publishAll(combats.roll(player, sessionId, mapId,
                    new RollInitiativeCommand(List.of(entryId(hero)), null)));
            assertThat(turn()).isEqualTo(ogre);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                publishAll(combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)));
                assertThat(turn()).isEqualTo(ghost);
                assertThat(watch.payloads()).isEmpty();
                publishAll(combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)));
                assertThat(turn()).isEqualTo(hero);
                assertThat(fights(watch)).hasSize(1);
            }
        }

        @Test
        void afterABoardLoadThePlayersAreNotSentTheFightTheyGotWithIt() {
            publishAll(start(hero, orc1, ogre));
            for (Runnable forgotten : List.<Runnable>of(() -> fights.forget(List.of(mapId)), // as after a restart
                    () -> {
                        showMap(false);
                        showMap(true);
                    })) {
                forgotten.run();
                board(snapshots, gm, sessionId, true); // the GM's own look tells nothing of what the players have
                board(snapshots, player, sessionId);
                try (BrokerMessageRecorder.Watch watch =
                             broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                    place(ogre, 1800, 1100);
                    place(ogre, 1800, 1200);
                    assertThat(watch.payloads()).isEmpty();
                    place(orc1, 1750, 1200);
                    assertThat(fights(watch)).singleElement(InstanceOfAssertFactories.STRING)
                            .doesNotContain(orc1.toString());
                    place(orc1, 105, 35);
                }
            }
        }

        @Test
        void aPlayerEndsTheTurnTheirPcSharesWithAnNpcTheyDoNotSee_forAllOfIt() {
            rules(RULES.withPlayersRoll(false).withSwap(true));
            start(of(ogre, hero), of(orc1));
            assertThat(turn()).isEqualTo(ogre);

            String got = playersGet(combats.next(player, sessionId, mapId, new CombatEntryCommand(entryId(hero))));

            assertThat(entry(ogre).acted()).isTrue();
            assertThat(acted(hero)).isTrue();
            assertThat(acted(ogre)).isTrue();
            assertThat(got).doesNotContain("Ogre", ogre.toString());
        }

        @Test
        void butNotOneTheirPcSharesWithSomebodyTheySee_orOfNobodyTheySee() {
            place(ogre, 105, 35);
            start(of(ogre, hero), of(orc1));

            refused(() -> combats.next(player, sessionId, mapId, new CombatEntryCommand(null)), HttpStatus.FORBIDDEN,
                    "your own turn");
            combats.end(gm, sessionId, mapId);
            place(ogre, 1800, 1200);
            start(ogre, orc1);
            refused(() -> combats.next(player, sessionId, mapId, new CombatEntryCommand(null)), HttpStatus.FORBIDDEN,
                    "your own turn");
        }

        @Test
        void thatTurnsTheyDoNotKnowOfNoLongerCountIsNotToldThePlayers() {
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, false));
            publishAll(start(hero, orc1, ogre));
            heroRolls();
            combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)); // the ogre's turn is over
            UUID state = marked();
            for (boolean seen : new boolean[]{false, true}) {
                UUID on = entryId(seen ? orc1 : ogre);
                publisher.publish(sessionId, turnTracker.setTokenState(gm, sessionId, mapId,
                        new SetTokenStateCommand(hero, state, true, 3, on)));
                board(snapshots, player, sessionId);
                try (BrokerMessageRecorder.Watch watch =
                             broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                    publishAll(combats.remove(gm, sessionId, mapId, new CombatEntryCommand(on)));

                    assertThat(watch.payloads().stream().filter(p -> p.contains("TOKEN_UPDATED"))).hasSize(seen ? 1 : 0);
                }
                assertThat(board(snapshots, gm, sessionId).maps().getFirst().tokens())
                        .flatExtracting(TokenDto::states).extracting(TokenStateDto::turnOf).containsOnlyNulls();
            }
        }

        @ParameterizedTest
        @ValueSource(booleans = {true, false})
        void splittingAPcFromAnNpcTheyDoNotSeeIsNotToldThePlayers_whicheverIsTakenOut(boolean pcOut) {
            rules(RULES.withPlayersRoll(false));
            publishAll(start(of(hero, ogre), of(orc1)));
            UUID entry = entryId(hero);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                publishAll(combats.split(gm, sessionId, mapId,
                        new SplitEntryCommand(entry, List.of(pcOut ? hero : ogre))));

                assertThat(watch.payloads()).isEmpty();
            }
            assertThat(entryId(hero)).isEqualTo(entry);
            assertThat(entryId(ogre)).isNotEqualTo(entry);
        }

        /** Once with rolled values and two turns a round, once with cards. */
        @ParameterizedTest
        @CsvSource({"true, false", "false, false", "true, true", "false, true"})
        void aSplitWhileTheMapIsHiddenLeavesThePlayersEntryAsItWas(boolean seenOut, boolean cards) {
            rules((cards ? CARDS : RULES.withTurns("2")).withPlayersRoll(false));
            for (UUID seen : List.of(hero, orc1)) {
                publishAll(start(of(ogre, seen), of(seen.equals(hero) ? orc1 : hero)));
                CombatDto before = board(snapshots, player, sessionId).maps().getFirst().combat();
                UUID entry = entryId(seen);
                showMap(false);
                publishAll(combats.split(gm, sessionId, mapId,
                        new SplitEntryCommand(entry, List.of(seenOut ? seen : ogre))));
                showMap(true);

                assertThat(board(snapshots, player, sessionId).maps().getFirst().combat()).isEqualTo(before);
                assertThat(entryId(ogre)).isNotEqualTo(entry);
                publishAll(combats.end(gm, sessionId, mapId));
            }
        }

        @Test
        void norWhenAnNpcTheyDoNotSeeIsDeleted() {
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, false));
            publishAll(start(hero, orc1, ogre));
            heroRolls();
            combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)); // the ogre's turn is over
            publisher.publish(sessionId, turnTracker.setTokenState(gm, sessionId, mapId,
                    new SetTokenStateCommand(hero, marked(), true, 3, entryId(ogre))));
            board(snapshots, player, sessionId);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                publisher.publish(sessionId, tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(ogre)));

                assertThat(watch.payloads()).isEmpty();
            }
        }

        @Test
        void aPlayerRollsForTheirPc_alsoGroupedWithAnNpcTheyDoNotSee() {
            CombatTracker.Change change = start(of(hero, ogre), of(orc1));

            assertThat(combat().stage()).isEqualTo(Stage.GATHERING);
            assertThat(entry(hero).value()).isNull();
            assertThat(change.rolls()).allSatisfy(r -> assertThat(r.pcs()).extracting(RollDto.PcRoll::tokenId)
                    .doesNotContain(hero));
        }

        @Test
        void aFightThatStartsReachesEverybody_alsoWhenAPlayerLoadsTheBoardBeforeItIsTold() {
            CombatTracker.Change change = start(hero, orc1);
            board(snapshots, player, sessionId);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                publishAll(change);

                assertThat(fights(watch)).hasSize(1);
            }
        }

        @Test
        void aGroupMadeOnAHiddenMapHasItsPcsValue() {
            rules(RULES.withPlayersRoll(false));
            showMap(false);
            start(of(ogre, hero), of(orc1));
            showMap(true);

            assertThat(entry(hero).value()).isEqualTo(14);
        }

        @Test
        void anEntryThePlayersSeeKeepsItsValueAndPlaceWhenGroupedWithOneTheyDoNot() {
            rules(RULES.withPlayersRoll(false));
            start(ogre, hero, orc1);
            UUID heros = entryId(hero);

            combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(ogre), heros)));

            assertThat(entry(ogre).id()).isEqualTo(heros);
            assertThat(entry(ogre).value()).isEqualTo(14);
            assertThat(entry(ogre).tokenIds()).containsExactly(hero, ogre);
        }

        @Test
        void aGroupsValueIsWorkedOutFromTheFirstThePlayersSee() {
            rules(RULES.withPlayersRoll(false));
            CombatTracker.Change change = start(of(ogre, hero), of(orc1));

            assertThat(entry(hero).value()).isEqualTo(14);
            assertThat(change.rolls()).filteredOn(r -> !r.hidden()).flatExtracting(RollDto::pcs)
                    .extracting(RollDto.PcRoll::tokenId).containsExactly(hero);
            combats.end(gm, sessionId, mapId);
            place(ogre, 105, 35);
            start(of(ogre, hero), of(orc1));
            assertThat(entry(hero).value()).isEqualTo(20);
        }

        @Test
        void whoseTurnsAStateCountsOnIsToldWhenTheyComeIntoSight_andNotWhenTheyHaveLeft() {
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, false));
            publishAll(start(hero, orc1, ogre));
            heroRolls();
            UUID state = marked();
            publisher.publish(sessionId, turnTracker.setTokenState(gm, sessionId, mapId,
                    new SetTokenStateCommand(hero, state, true, 3, entryId(ogre))));
            String ogres = "\"turnOf\":\"" + entryId(ogre) + "\"";
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                place(ogre, 105, 35);
                assertThat(watch.payloads()).last(InstanceOfAssertFactories.STRING)
                        .contains("TOKEN_UPDATED", hero.toString(), ogres);
                place(ogre, 1800, 1200);
                assertThat(watch.payloads()).last(InstanceOfAssertFactories.STRING)
                        .contains("TOKEN_UPDATED", hero.toString()).doesNotContain(ogres);
                int before = watch.payloads().size();
                place(ogre, 1800, 1100);
                assertThat(watch.payloads()).hasSize(before);

                turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, true));
                place(ogre, 105, 35);
                assertThat(watch.payloads()).noneMatch(p -> p.contains("TOKEN_UPDATED") && p.contains(ogres)
                        && watch.payloads().indexOf(p) >= before);
            }
        }

        @Test
        void theFightThePlayersHaveIsForgottenWithTheCampaign() {
            publishAll(start(hero, orc1));
            List<CombatDto> sent = new ArrayList<>();
            fights.sendIfChanged(mapId, sent::add);
            assertThat(sent).isEmpty();
            sessions.deleteCampaign(sessionId);
            fights.send(mapId, new CombatDto(Stage.RUNNING, null, List.of(), null, true), false, sent::add);
            assertThat(sent).hasSize(1);
            fights.forget(List.of(mapId));
        }

        private void publishAll(CombatTracker.Change change) {
            change.events().forEach(publisher.to(sessionId));
        }

        private static List<String> fights(BrokerMessageRecorder.Watch watch) {
            return watch.payloads().stream().filter(p -> p.contains("COMBAT_UPDATED")).toList();
        }
    }

    @Nested
    class TokensDeleted {

        @Test
        void aDeletedTokenLeavesTheFight_andItsTurnPassesOn() {
            running();
            next(player);
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.gmTopic(sessionId))) {
                tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc1, null));

                assertThat(watch.payloads()).anySatisfy(payload -> assertThat(payload).contains("COMBAT_UPDATED"));
            }
            assertThat(order()).containsExactly(hero, orc2);
            assertThat(turn()).isEqualTo(orc2);
        }

        @Test
        void aGroupKeepsItsOtherTokens() {
            start(of(orc1, orc2));
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc1, null));

            assertThat(combat().entries()).singleElement()
                    .satisfies(e -> assertThat(e.tokenIds()).containsExactly(orc2));
        }

        @Test
        void aTokenNotInTheFightChangesNothing() {
            running();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(ghost, null));
            assertThat(order()).containsExactly(hero, orc1, orc2);
        }
    }

    @Nested
    class WithTurns {

        @Test
        void aFightCountsTheRounds_soTheMapsNewTurnAndTurningTurnsOffWait() {
            start(hero);
            refused(() -> turnTracker.nextTurn(gm, sessionId, mapId), HttpStatus.BAD_REQUEST,
                    "New round counts its rounds");
            refused(() -> turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(false)),
                    HttpStatus.BAD_REQUEST, "end it first");
        }

        @Test
        void endingTheFightLeavesTheTurnsOn() {
            running();
            next(player);
            CombatTracker.Change change = combats.end(gm, sessionId, mapId);

            assertThat(map().combat()).isNull();
            assertThat(map().turnsEnabled()).isTrue();
            assertThat(acted(hero)).isTrue();
            assertThat(change.events().getLast().combat()).isNull();
            refused(() -> combats.end(player, sessionId, mapId), HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> combats.end(gm, sessionId, mapId), HttpStatus.BAD_REQUEST, "no fight on this map");
            turnTracker.nextTurn(gm, sessionId, mapId);
        }

        @Test
        void aCommandWithoutAFightIsRefused() {
            refused(() -> next(gm), HttpStatus.BAD_REQUEST, "no fight on this map");
            refused(() -> combats.roll(player, sessionId, mapId,
                    new RollInitiativeCommand(List.of(UUID.randomUUID()), null)), HttpStatus.BAD_REQUEST,
                    "no fight on this map");
        }
    }

    @Nested
    class Rules {

        @Test
        void theRulesAreCheckedAgainstTheCampaignsStats() {
            refused(() -> rules(RULES.withFormula("d20 + $DEX")), HttpStatus.BAD_REQUEST,
                    "The formula: there is no stat, attribute or derived value DEX");
            refused(() -> initiative.update(player, sessionId, RULES), HttpStatus.FORBIDDEN, "Only the game master");
        }

        @Test
        void theRulesGoOutWithTheSettings_andNullTurnsInitiativeOff() {
            BoardEvent event = initiative.update(gm, sessionId, RULES.withOrder(InitiativeRules.Order.LOWEST_FIRST));
            assertThat(event.type()).isEqualTo(EventType.SETTINGS_CHANGED);
            assertThat(event.settings().initiative().order()).isEqualTo(InitiativeRules.Order.LOWEST_FIRST);
            assertThat(board(snapshots, player, sessionId).settings().initiative().formula()).isEqualTo("$AGI");

            initiative.update(gm, sessionId, null);
            assertThat(board(snapshots, gm, sessionId).settings().initiative()).isNull();
        }

        @Test
        void aFightGoesOnByTheDefaultsWhenInitiativeIsTurnedOff() {
            running();
            rules(null);
            next(player);
            assertThat(turn()).isEqualTo(orc1);
        }
    }

    /**
     * Dragonbane's cards: 1 to 10, drawn every round, lowest first; waiting swaps cards, and a card may be kept. The
     * server deals, at random, so the tests choose the cards they need.
     */
    static final InitiativeRules CARDS = InitiativeRules.DEFAULT.withValue(ValueFrom.CARDS)
            .withOrder(Order.LOWEST_FIRST).withWhen(When.EVERY_ROUND).withPlayersRoll(false).withSwap(true)
            .withKeepCard(true);

    private void card(UUID token, int card) {
        combats.chooseCard(gm, sessionId, mapId, new ChooseCardCommand(entryId(token), card));
    }

    private List<Integer> cards() {
        return combat().entries().stream().map(CombatDto.Entry::card).toList();
    }

    private void swap(ParticipantPrincipal who, UUID with) {
        combats.swap(who, sessionId, mapId, new SwapEntriesCommand(null, entryId(with)));
    }

    /** Ends every turn of the round under way. */
    private void endRound() {
        while (combat().stage() == Stage.RUNNING) {
            next(gm);
        }
    }

    @Nested
    class Cards {

        @Test
        void theServerDealsEveryoneACardOfTheirOwn_lowestFirst() {
            rules(CARDS);
            CombatTracker.Change change = start(hero, orc1, orc2);

            CombatDto combat = combat();
            assertThat(combat.stage()).isEqualTo(Stage.RUNNING);
            assertThat(cards()).doesNotContainNull().doesNotHaveDuplicates().isSorted()
                    .allSatisfy(card -> assertThat(card).isBetween(1, 10));
            assertThat(combat.entries()).allSatisfy(e -> assertThat(e.value()).isEqualTo(e.card()));
            assertThat(combat.cardsLeft()).isEqualTo(7);
            assertThat(change.rolls()).extracting(RollDto::notation).containsOnly("1 card");
            assertThat(change.rolls()).flatExtracting(RollDto::pcs).extracting(RollDto.PcRoll::name)
                    .containsExactlyInAnyOrder("Hero", "Orc 1", "Orc 2");
            assertThat(change.rolls()).flatExtracting(RollDto::pcs).allSatisfy(pc -> assertThat(pc.results())
                    .singleElement().satisfies(r -> assertThat(r.parts().getFirst().label())
                            .isEqualTo(String.valueOf(r.total()))));
            // the NPCs' cards are the GM's, and the deck too
            assertThat(playersCombat().cardsLeft()).isNull();
            assertThat(playersCombat().entries()).filteredOn(e -> !e.tokenIds().contains(hero))
                    .allSatisfy(e -> assertThat(e.card()).isNull());
        }

        @Test
        void playersDrawTheirOwn_butCannotPickTheirCards() {
            rules(CARDS.withPlayersRoll(true));
            start(hero, orc1);
            assertThat(combat().stage()).isEqualTo(Stage.GATHERING);
            refused(() -> combats.setValue(player, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 1)),
                    HttpStatus.BAD_REQUEST, "The cards are drawn");

            heroRolls();
            assertThat(entry(hero).card()).isBetween(1, 10).isNotEqualTo(entry(orc1).card());
            assertThat(combat().stage()).isEqualTo(Stage.RUNNING);
        }

        @Test
        void theGmChoosesACard_andWhoHeldItGetsTheirsInExchange() {
            rules(CARDS);
            start(hero, orc1, orc2);
            card(hero, 4);
            card(orc1, 2);
            card(orc2, 9);
            assertThat(order()).containsExactly(orc1, hero, orc2);
            assertThat(combat().cardsLeft()).isEqualTo(7);

            card(hero, 2);
            assertThat(entry(hero).card()).isEqualTo(2);
            assertThat(entry(orc1).card()).isEqualTo(4);
            assertThat(order()).containsExactly(hero, orc1, orc2);

            // a card of the deck: the entry's own goes back in
            card(orc2, 1);
            assertThat(order()).containsExactly(orc2, hero, orc1);
            assertThat(combat().cardsLeft()).isEqualTo(7);
        }

        @Test
        void choosingACardIsRefusedWhatItCannotDo() {
            rules(CARDS);
            start(hero, orc1);
            refused(() -> card(hero, 11), HttpStatus.BAD_REQUEST, "no such card");
            refused(() -> combats.chooseCard(player, sessionId, mapId, new ChooseCardCommand(entryId(hero), 1)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            rules(RULES);
            refused(() -> card(hero, 1), HttpStatus.BAD_REQUEST, "not drawn from cards");
        }

        @Test
        void aDeckOfTenDealsTen_soMoreMustShareCards() {
            rules(CARDS);
            List<UUID> many = new java.util.ArrayList<>(List.of(hero, orc1, orc2, ghost));
            for (int i = 1; i <= 7; i++) {
                many.add(add(TokenType.NPC, "Rat " + i, 3, null));
            }
            refused(() -> start(many.toArray(UUID[]::new)), HttpStatus.BAD_REQUEST,
                    "The deck is out of cards: each of its 10 cards is held. Group PCs/NPCs to share a card");
            assertThat(map().combat()).isNull();

            start(of(hero), of(orc1), of(orc2), of(ghost), of(many.subList(4, 11).toArray(UUID[]::new)));
            assertThat(combat().cardsLeft()).isEqualTo(5);
        }

        @Test
        void theCardsAreDealtAgainEveryRound_butOneKeptStays() {
            rules(CARDS);
            start(hero, orc1, orc2);
            card(hero, 5);
            combats.keepCard(player, sessionId, mapId, new KeepCardCommand(entryId(hero), true));
            assertThat(entry(hero).keepCard()).isTrue();

            endRound();
            combats.newRound(gm, sessionId, mapId);

            assertThat(entry(hero).card()).isEqualTo(5);
            assertThat(entry(hero).keepCard()).isFalse();
            assertThat(cards()).doesNotContainNull().doesNotHaveDuplicates();
            assertThat(combat().cardsLeft()).isEqualTo(7);
        }

        @Test
        void choosingAndKeepingACardNeedACommandWithTheEntrysId() {
            rules(CARDS);
            start(hero, orc1);

            needsAnEntry(() -> combats.chooseCard(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.chooseCard(gm, sessionId, mapId, new ChooseCardCommand(null, 1)));
            needsAnEntry(() -> combats.keepCard(gm, sessionId, mapId, null));
            needsAnEntry(() -> combats.keepCard(gm, sessionId, mapId, new KeepCardCommand(null, true)));
        }

        @Test
        void keepingACardIsRefusedWhatItCannotDo() {
            rules(CARDS);
            start(hero, orc1);
            refused(() -> combats.keepCard(player, sessionId, mapId, new KeepCardCommand(entryId(orc1), true)),
                    HttpStatus.FORBIDDEN, "your own PCs' cards");
            rules(CARDS.withKeepCard(false));
            refused(() -> combats.keepCard(gm, sessionId, mapId, new KeepCardCommand(entryId(orc1), true)),
                    HttpStatus.BAD_REQUEST, "do not let a card be kept");
            rules(CARDS.withWhen(When.ONCE));
            refused(() -> combats.keepCard(gm, sessionId, mapId, new KeepCardCommand(entryId(orc1), true)),
                    HttpStatus.BAD_REQUEST, "do not let a card be kept");
        }

        @Test
        void withoutShufflingEveryRound_theCardsDealtStayOut_untilTheDeckRunsOut() {
            rules(CARDS.withShuffle(Shuffle.WHEN_OUT));
            start(hero, orc1, orc2);
            assertThat(combat().cardsLeft()).isEqualTo(7);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().cardsLeft()).isEqualTo(4);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().cardsLeft()).isEqualTo(1);
            endRound();
            // the last card, then the nine others shuffled back in
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().cardsLeft()).isEqualTo(7);
            assertThat(cards()).doesNotHaveDuplicates();
        }

        @Test
        void savageWorlds_aJokerGoesFirst_andTheDeckIsShuffledAfterItsRound() {
            InitiativeRules savage = CARDS.withDeck(Deck.PLAYING_CARDS).withOrder(Order.HIGHEST_FIRST)
                    .withShuffle(Shuffle.AFTER_JOKER).withSwap(false).withKeepCard(false);
            rules(savage);
            start(hero, orc1, orc2);
            card(hero, 20);
            card(orc1, 54);
            card(orc2, 52);
            assertThat(order()).containsExactly(orc1, orc2, hero);
            assertThat(entry(orc1).value()).isEqualTo(53);

            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().cardsLeft()).isEqualTo(51);

            // without a Joker the cards dealt stay out
            card(hero, 20);
            card(orc1, 30);
            card(orc2, 40);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().cardsLeft()).isEqualTo(48);
        }

        @Test
        void aCardDrawnShowsItsSuitInTheDiceLog() {
            rules(CARDS.withDeck(Deck.PLAYING_CARDS).withOrder(Order.HIGHEST_FIRST).withSwap(false)
                    .withKeepCard(false).withNpcValuesGmOnly(false));
            board.startCombat(sessionId, mapId, new CombatEntriesCommand(List.of(of(hero), of(orc1), of(orc2))), gm);

            assertThat(board(snapshots, gm, sessionId).rolls()).flatExtracting(RollDto::pcs)
                    .flatExtracting(RollDto.PcRoll::results).flatExtracting(DiceNotation.RolledRoll::parts)
                    .extracting(DiceNotation.RolledPart::label).hasSize(3)
                    .allMatch(label -> label.matches("(10|[2-9JQKA])[\u2660\u2663\u2665\u2666]|Joker"));
        }

        @Test
        void aSplitEntryDrawsACardOfItsOwn() {
            rules(CARDS);
            start(of(orc1, orc2), of(hero));
            combats.split(gm, sessionId, mapId, new SplitEntryCommand(entryId(orc1), List.of(orc2)));
            assertThat(entry(orc2).card()).isNotNull().isNotEqualTo(entry(orc1).card());
            assertThat(cards()).doesNotHaveDuplicates();
        }

        @Test
        void typingAValuePutsTheCardBack() {
            rules(CARDS);
            start(hero, orc1);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(orc1), 3));
            assertThat(entry(orc1).card()).isNull();
            assertThat(entry(orc1).value()).isEqualTo(3);
            assertThat(combat().cardsLeft()).isEqualTo(9);
        }
    }

    @Nested
    class Waiting {

        /** Hero 1, Orc 1 4, Orc 2 7: the hero's turn. */
        private void dealt() {
            rules(CARDS.withPlayersRoll(true));
            start(hero, orc1, orc2);
            card(orc1, 4);
            card(orc2, 7);
            card(hero, 1);
            assertThat(turn()).isEqualTo(hero);
        }

        @Test
        void waitingSwapsCardsWithOneStillToAct_whoThenHasTheTurn() {
            dealt();
            swap(player, orc2);

            assertThat(entry(hero).card()).isEqualTo(7);
            assertThat(entry(orc2).card()).isEqualTo(1);
            assertThat(order()).containsExactly(orc2, orc1, hero);
            assertThat(turn()).isEqualTo(orc2);
            assertThat(entry(hero).waited()).isTrue();
            assertThat(entry(hero).acted()).isFalse();

            // the GM waits for an NPC
            swap(gm, orc1);
            assertThat(order()).containsExactly(orc1, orc2, hero);
            assertThat(turn()).isEqualTo(orc1);
        }

        @Test
        void oneWhoHasWaitedThisRoundCannotBeSwappedWith_untilTheNextRound() {
            dealt();
            swap(player, orc2);
            refused(() -> swap(gm, hero), HttpStatus.BAD_REQUEST, "waited this round already");

            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(combat().entries()).noneMatch(CombatDto.Entry::waited);
        }

        @Test
        void waitingIsRefusedWhatItCannotDo() {
            dealt();
            refused(() -> combats.swap(player, sessionId, mapId, new SwapEntriesCommand(entryId(orc1),
                    entryId(orc2))), HttpStatus.CONFLICT, "That turn is over already");
            refused(() -> swap(player, hero), HttpStatus.BAD_REQUEST, "another entry");
            next(player);
            // the orc's turn: not the player's to wait, and the hero has acted
            refused(() -> swap(player, orc2), HttpStatus.FORBIDDEN, "wait on your own turn");
            refused(() -> swap(gm, hero), HttpStatus.BAD_REQUEST, "still to act after this turn");
            rules(CARDS.withSwap(false));
            refused(() -> swap(gm, orc2), HttpStatus.BAD_REQUEST, "do not let an entry wait");
        }

        @Test
        void waitingSwapsRolledValuesToo() {
            rules(RULES.withSwap(true));
            running();
            swap(player, orc2);
            assertThat(entry(hero).value()).isEqualTo(9);
            assertThat(entry(orc2).value()).isEqualTo(14);
            assertThat(order()).containsExactly(orc2, orc1, hero);
            assertThat(turn()).isEqualTo(orc2);
        }
    }

    @Nested
    class ExtraTurns {

        /** Two turns a round for STR 14 or more. */
        static final InitiativeRules TWO_FOR_THE_STRONG = RULES.withTurns("$STR >= 14 ? 2 : 1");

        UUID troll;

        @BeforeEach
        void troll() {
            troll = add(TokenType.NPC, "Troll", 7, 14, null);
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(troll, true));
        }

        private List<CombatDto.Entry> trolls() {
            return combat().entries().stream().filter(e -> e.tokenIds().contains(troll)).toList();
        }

        @Test
        void aPcNpcGetsAnEntryForEachTurn_andHasActedOnceAllAreDone() {
            // hero 24, orc 22, troll 21 twice
            rules(TWO_FOR_THE_STRONG.withFormula("$AGI + $STR"));
            start(hero, troll, orc1);
            heroRolls();

            assertThat(trolls()).hasSize(2).allSatisfy(e -> assertThat(e.value()).isEqualTo(21));
            assertThat(trolls().get(1).extraOf()).isEqualTo(trolls().getFirst().id());
            assertThat(trolls().getFirst().extraOf()).isNull();
            assertThat(order()).containsExactly(hero, orc1, troll, troll);
            next(player);
            next(gm);
            assertThat(turn()).isEqualTo(troll);
            next(gm);
            assertThat(turn()).isEqualTo(troll);
            assertThat(combat().current()).isEqualTo(trolls().get(1).id());
            assertThat(acted(troll)).isFalse();
            next(gm);
            assertThat(acted(troll)).isTrue();
            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
            // the players see both
            assertThat(playersCombat().entries()).filteredOn(e -> e.tokenIds().contains(troll)).hasSize(2);
        }

        @Test
        void eachTurnDrawsACardOfItsOwn() {
            rules(CARDS.withTurns("$STR >= 14 ? 3 : 1"));
            start(hero, troll);
            assertThat(trolls()).hasSize(3);
            assertThat(cards()).hasSize(4).doesNotContainNull().doesNotHaveDuplicates();
        }

        @Test
        void anExtraTurnGoesWithItsOwnEntry() {
            rules(TWO_FOR_THE_STRONG);
            start(hero, troll, orc1);
            UUID extra = trolls().get(1).id();
            refused(() -> combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(orc1),
                    extra))), HttpStatus.BAD_REQUEST, "An extra turn goes with its PC/NPC's own entry");
            refused(() -> combats.split(gm, sessionId, mapId, new SplitEntryCommand(extra, List.of(troll))),
                    HttpStatus.BAD_REQUEST, "An extra turn goes with its PC/NPC's own entry");

            // grouped with the orc, the troll's own turns are the group's, and the orc's turn is gone
            combats.group(gm, sessionId, mapId, new GroupEntriesCommand(List.of(entryId(troll), entryId(orc1))));
            assertThat(trolls()).hasSize(2).allSatisfy(e -> assertThat(e.tokenIds()).containsExactly(troll, orc1));
        }

        @Test
        void takingOutAnEntryTakesItsExtraTurns_andAnExtraTurnGoesAlone() {
            rules(TWO_FOR_THE_STRONG);
            start(hero, troll);
            combats.remove(gm, sessionId, mapId, new CombatEntryCommand(trolls().get(1).id()));
            assertThat(trolls()).hasSize(1);

            combats.remove(gm, sessionId, mapId, new CombatEntryCommand(entryId(troll)));
            assertThat(trolls()).isEmpty();
        }

        @Test
        void aDeletedTokenLeavesWithAllItsTurns() {
            rules(TWO_FOR_THE_STRONG);
            start(hero, troll);
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(troll, null));
            assertThat(combat().entries()).hasSize(1);
        }

        @Test
        void theTurnsAreCountedAgainWhenTheValuesAre() {
            rules(TWO_FOR_THE_STRONG.withWhen(When.EVERY_ROUND).withPlayersRoll(false));
            start(hero, troll);
            assertThat(trolls()).hasSize(2);
            rules(TWO_FOR_THE_STRONG.withWhen(When.EVERY_ROUND).withPlayersRoll(false).withTurns("1"));
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(trolls()).hasSize(1);
        }

        @Test
        void theArchiveKeepsTheExtraTurns_andTheCards() throws IOException {
            rules(CARDS.withTurns("$STR >= 14 ? 2 : 1"));
            start(hero, troll);
            List<Integer> cards = cards();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            archives.export(sessionId, out);

            SessionInfo imported = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan",
                    null);

            ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    Role.GM);
            CombatDto fight = board(snapshots, newGm, imported.sessionId()).maps().getFirst().combat();
            assertThat(fight.entries()).extracting(CombatDto.Entry::card).containsExactlyElementsOf(cards);
            assertThat(fight.cardsLeft()).isEqualTo(7);
            List<CombatDto.Entry> extras = fight.entries().stream().filter(e -> e.extraOf() != null).toList();
            assertThat(extras).singleElement().satisfies(extra -> {
                CombatDto.Entry own = fight.entries().stream().filter(e -> e.id().equals(extra.extraOf()))
                        .findFirst().orElseThrow();
                assertThat(extra.tokenIds()).isEqualTo(own.tokenIds()).hasSize(1);
            });
            assertThat(new HashSet<>(fight.entries().stream().map(CombatDto.Entry::id).toList())).hasSize(3);
        }
    }

    /**
     * States set for a number of turns in a fight: those that count at the new round, or at the start or the end of
     * their PC/NPC's turn, or of another entry's; each counts once a round, whatever the order, holds and values
     * rolled again do. AGI orders the fight: the hero 14, Orc 1 12, Orc 2 9.
     */
    @Nested
    class Durations {

        @BeforeEach
        void states() {
            List<CampaignStateDto> list = new java.util.ArrayList<>(campaignStates.list(sessionId));
            list.add(new CampaignStateDto(null, "Inspired", "blessed", true, true, CountsAt.TURN_START));
            list.add(new CampaignStateDto(null, "Dazed", "stunned", true, false, CountsAt.TURN_START));
            list.add(new CampaignStateDto(null, "Reeling", "stunned", true, false, CountsAt.TURN_END));
            list.add(new CampaignStateDto(null, "Marked", "frightened", true, true, CountsAt.TURN_END));
            list.add(new CampaignStateDto(null, "Hasted", "concentrating", true, true, CountsAt.NEW_ROUND));
            campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(list));
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, false));
        }

        private UUID state(String name) {
            return campaignStates.list(sessionId).stream().filter(s -> s.name().equals(name)).findFirst()
                    .orElseThrow().id();
        }

        private void put(UUID token, String state, int turns) {
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(token, state(state), true,
                    turns));
        }

        /** The turns left of the token's state; null when it is not in it. */
        private Integer left(UUID token, String state) {
            return map().tokens().stream().filter(t -> t.id().equals(token)).findFirst().orElseThrow().states()
                    .stream().filter(s -> s.stateId().equals(state(state))).findFirst()
                    .map(TokenStateDto::turnsLeft).orElse(null);
        }

        private List<String> log() {
            return map().combatLog().stream().map(CombatLogLine::text).toList();
        }

        @Test
        void aStateCountsAtTheStartOfItsTurn_onceARound() {
            running();
            put(orc1, "Inspired", 2);
            next(player);
            assertThat(left(orc1, "Inspired")).isEqualTo(1);
            endRound();
            // the orc's turn started this round: the new round does not count it again
            combats.newRound(gm, sessionId, mapId);
            assertThat(left(orc1, "Inspired")).isEqualTo(1);

            CombatTracker.Change change = combats.next(gm, sessionId, mapId, new CombatEntryCommand(null));
            assertThat(left(orc1, "Inspired")).isNull();
            assertThat(change.events()).filteredOn(e -> e.type() == EventType.STATES_ENDED).singleElement()
                    .satisfies(e -> assertThat(e.statesEnded()).extracting(StateEndedDto::tokenId)
                            .containsExactly(orc1));
            assertThat(log()).contains("Inspired is over: Orc 1");
        }

        @Test
        void aTurnTakenBackLeavesOutAStateTheCampaignHasDeletedSince() {
            running();
            put(orc1, "Inspired", 1);
            put(orc1, "Dazed", 3);
            next(player);
            assertThat(left(orc1, "Inspired")).as("over").isNull();
            List<CampaignStateDto> kept = campaignStates.list(sessionId).stream()
                    .filter(s -> !s.name().equals("Inspired")).toList();
            UUID dazed = state("Dazed");
            campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(kept));

            combats.previous(gm, sessionId, mapId);

            assertThat(turn()).isEqualTo(hero);
            assertThat(map().tokens()).filteredOn(t -> t.id().equals(orc1)).singleElement()
                    .satisfies(t -> assertThat(t.states()).extracting(TokenStateDto::stateId).containsExactly(dazed));
        }

        @Test
        void keptFromActingUntilTheStartOfItsTurn_itActsThen() {
            running();
            put(orc1, "Dazed", 1);
            assertThat(acted(orc1)).isTrue();
            next(player);
            assertThat(turn()).isEqualTo(orc1);
            assertThat(entry(orc1).passed()).isFalse();
            assertThat(acted(orc1)).isFalse();
        }

        @Test
        void keptFromActingUntilTheEndOfItsTurn_itIsPassedOver_andActsTheNextRound() {
            running();
            put(orc1, "Reeling", 1);
            next(player);
            assertThat(turn()).isEqualTo(orc2);
            assertThat(entry(orc1).passed()).isTrue();
            assertThat(left(orc1, "Reeling")).isNull();
            endRound();
            combats.newRound(gm, sessionId, mapId);
            next(gm);
            assertThat(turn()).isEqualTo(orc1);
        }

        @Test
        void aHeldTurnThatNeverEnds_countsAtTheNewRound() {
            running();
            put(hero, "Marked", 1);
            combats.hold(player, sessionId, mapId, new CombatEntryCommand(null));
            assertThat(left(hero, "Marked")).isEqualTo(1);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(left(hero, "Marked")).isNull();
        }

        @Test
        void aStateThatCountsAtTheNewRound_doesSo_andSoDoTheStatesOfThoseNotInTheFight() {
            UUID bystander = add(TokenType.NPC, "Bystander", 5, null);
            running();
            put(hero, "Hasted", 2);
            put(bystander, "Marked", 1);
            next(player);
            assertThat(left(hero, "Hasted")).isEqualTo(2);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(left(hero, "Hasted")).isEqualTo(1);
            assertThat(left(bystander, "Marked")).isNull();
        }

        @Test
        void valuesRolledAgainChangeTheOrder_butAStateStillCountsAtItsOwnTurn() {
            // the hero's turn first this round, the orcs': 30 and 20 the next
            rules(RULES.withWhen(InitiativeRules.When.EVERY_ROUND).withValue(InitiativeRules.ValueFrom.TYPED));
            start(hero, orc1, orc2);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(orc2), 1));
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(orc1), 2));
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 3));
            assertThat(order()).containsExactly(hero, orc1, orc2);
            next(gm);
            next(gm);
            // in Orc 2's turn: until the start of its next turn, which is the next round's
            put(orc2, "Inspired", 1);
            next(gm);
            combats.newRound(gm, sessionId, mapId);
            assertThat(left(orc2, "Inspired")).isEqualTo(1);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(hero), 3));
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(orc1), 20));
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(orc2), 30));
            assertThat(order()).containsExactly(orc2, orc1, hero);
            assertThat(turn()).isEqualTo(orc2);
            assertThat(left(orc2, "Inspired")).isNull();
        }

        @Test
        void aGroupsPcsNpcsCountAtItsTurn() {
            start(of(hero), of(orc1, orc2));
            heroRolls();
            put(orc1, "Inspired", 1);
            put(orc2, "Inspired", 1);
            next(player);
            assertThat(left(orc1, "Inspired")).isNull();
            assertThat(left(orc2, "Inspired")).isNull();
        }

        @Test
        void aStateMayCountOnAnotherEntrysTurns() {
            running();
            UUID heroEntry = entryId(hero);
            // until the end of the hero's next turn
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2, state("Marked"), true, 2,
                    heroEntry));
            assertThat(map().tokens().stream().filter(t -> t.id().equals(orc2)).findFirst().orElseThrow().states())
                    .containsExactly(new TokenStateDto(state("Marked"), 2, heroEntry));
            next(player);
            assertThat(left(orc2, "Marked")).isEqualTo(1);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            next(player);
            assertThat(left(orc2, "Marked")).isNull();
        }

        @Test
        void aStateCountsOnAnotherEntrysTurnsOnlyAsTheRulesAllow() {
            running();
            refused(() -> turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2,
                    state("Marked"), true, null, entryId(hero))), HttpStatus.BAD_REQUEST, "set for a number of turns");
            refused(() -> turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2,
                    state("Marked"), true, 1, UUID.randomUUID())), HttpStatus.BAD_REQUEST, "an entry of the fight");
        }

        @Test
        void anEntryThatLeaves_orAFightThatEnds_leavesTheStatesToCountOnTheirOwn() {
            running();
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2, state("Marked"), true, 2,
                    entryId(orc1)));
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc1, state("Marked"), true, 2,
                    entryId(hero)));
            combats.remove(gm, sessionId, mapId, new CombatEntryCommand(entryId(orc1)));
            assertThat(map().tokens().stream().filter(t -> t.id().equals(orc2)).findFirst().orElseThrow().states())
                    .containsExactly(new TokenStateDto(state("Marked"), 2, null));
            combats.end(gm, sessionId, mapId);
            assertThat(map().tokens()).flatExtracting(TokenDto::states).extracting(TokenStateDto::turnOf)
                    .containsOnlyNulls();
        }

        @Test
        void thePlayersHearOfStatesEnded_thatTheySee_whenTheTurnsAreNotTheGms() {
            UUID shadow = add(TokenType.NPC, "Shadow", 3, null);
            start(hero, orc1, shadow);
            heroRolls();
            put(orc1, "Inspired", 1);
            put(shadow, "Inspired", 1);
            next(player);
            CombatTracker.Change change = combats.next(gm, sessionId, mapId, new CombatEntryCommand(null));
            BoardEvent ended = change.events().stream().filter(e -> e.type() == EventType.STATES_ENDED)
                    .findFirst().orElseThrow();
            assertThat(ended.statesEnded()).extracting(StateEndedDto::tokenId).containsExactly(shadow);
            assertThat(filter.forPlayers(ended)).isNull();

            BoardEvent seen = combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)).events().stream()
                    .filter(e -> e.type() == EventType.STATES_ENDED).findFirst().orElse(null);
            assertThat(seen).isNull();
            endRound();
            put(orc1, "Inspired", 1);
            combats.newRound(gm, sessionId, mapId);
            BoardEvent orc = combats.next(player, sessionId, mapId, new CombatEntryCommand(null)).events().stream()
                    .filter(e -> e.type() == EventType.STATES_ENDED).findFirst().orElseThrow();
            assertThat(filter.forPlayers(orc).statesEnded()).extracting(StateEndedDto::tokenId)
                    .containsExactly(orc1);
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(null, true));
            assertThat(filter.forPlayers(orc)).isNull();
        }

        @Test
        void theFightKeepsALog_withoutWhatThePlayersMayNotKnowForThem() {
            start(hero, orc1, ghost);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ghost), 30));
            heroRolls();
            next(gm);
            combats.hold(player, sessionId, mapId, new CombatEntryCommand(null));

            assertThat(log()).containsExactly("The fight starts", "Round 1", "Ghost's turn", "Hero's turn",
                    "Hero holds", "Orc 1's turn");
            assertThat(board(snapshots, player, sessionId).maps().getFirst().combatLog())
                    .extracting(CombatLogLine::text)
                    .containsExactly("The fight starts", "Round 1", "Hero's turn", "Hero holds", "Orc 1's turn");
            BoardEvent logged = combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)).events().stream()
                    .filter(e -> e.type() == EventType.COMBAT_LOGGED).findFirst().orElseThrow();
            assertThat(logged.combatLog()).extracting(CombatLogLine::text).containsExactly("Round 1 is over");

            combats.end(gm, sessionId, mapId);
            start(hero);
            assertThat(log()).startsWith("The fight starts").doesNotContain("Hero holds");
        }

        @Test
        void theFightAndItsLogAreKept_readBackAfterARestart_andInThePastSessionsOnceItEnds() {
            start(hero, orc1, ghost);
            combats.setValue(gm, sessionId, mapId, new SetInitiativeCommand(entryId(ghost), 30));
            heroRolls();
            next(gm);
            List<String> lines = log();

            assertThat(new FightLog(fightLogs).lines(sessionId, mapId, true)).extracting(CombatLogLine::text)
                    .containsExactlyElementsOf(lines);
            assertThat(new FightLog(fightLogs).lines(sessionId, mapId, false)).extracting(CombatLogLine::text)
                    .containsExactlyElementsOf(board(snapshots, player, sessionId).maps().getFirst().combatLog()
                            .stream().map(CombatLogLine::text).toList());
            PastSessionDto today = pastSessions.list(gm, sessionId).getFirst();
            pastSessions.delete(gm, sessionId, new DeleteLogRequest(today.from(), Instant.now()));
            assertThat(log()).containsExactlyElementsOf(lines);
            assertThat(pastSessions.list(gm, sessionId).getFirst().fights()).isEqualTo(1);

            combats.end(gm, sessionId, mapId);

            assertThat(new FightLog(fightLogs).lines(sessionId, mapId, true)).isEmpty();
            PastSessionDto session = pastSessions.list(gm, sessionId).getFirst();
            assertThat(pastSessions.log(gm, sessionId, session.from(), session.to()).fights()).singleElement()
                    .satisfies(fight -> {
                        assertThat(fight.endedAt()).isNotNull();
                        assertThat(fight.lines()).extracting(PastSessionLogDto.Line::text)
                                .containsExactlyElementsOf(lines);
                    });
        }

        @Test
        void aNewFightLogsFromRound1_afterAFightThatEndedInALaterRound() {
            running();
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(map().turn()).isEqualTo(2);
            combats.end(gm, sessionId, mapId);

            start(hero, orc1);

            assertThat(map().combatLog()).extracting(CombatLogLine::text).startsWith("The fight starts");
            assertThat(map().combatLog()).extracting(CombatLogLine::round).containsOnly(1);
        }

        @Test
        void previousPutsBackWhatTheTurnChanged() {
            running();
            put(orc1, "Inspired", 1);
            next(player);
            assertThat(left(orc1, "Inspired")).isNull();

            combats.previous(gm, sessionId, mapId);

            assertThat(turn()).isEqualTo(hero);
            assertThat(left(orc1, "Inspired")).isEqualTo(1);
            assertThat(acted(hero)).isFalse();
            assertThat(log()).endsWith("Back to Hero's turn");
        }

        @Test
        void previousGoesBackIntoTheRoundBefore_withItsStatesAndValues() {
            rules(RULES.withWhen(InitiativeRules.When.EVERY_ROUND).withPlayersRoll(false));
            start(hero, orc1, orc2);
            put(hero, "Hasted", 2);
            endRound();
            combats.newRound(gm, sessionId, mapId);
            assertThat(map().turn()).isEqualTo(2);
            assertThat(left(hero, "Hasted")).isEqualTo(1);

            combats.previous(gm, sessionId, mapId);

            assertThat(map().turn()).isEqualTo(1);
            assertThat(combat().stage()).isEqualTo(Stage.ROUND_OVER);
            assertThat(left(hero, "Hasted")).isEqualTo(2);
            assertThat(combat().entries()).allSatisfy(e -> assertThat(e.acted()).isTrue());
            combats.previous(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(orc2);
        }

        @Test
        void aTokenChangedSince_keepsItsOwn_andAFightChangedOtherwiseGoesBackOnlyWithinTheRound() {
            running();
            put(orc1, "Inspired", 1);
            next(player);
            put(orc1, "Hasted", 3);
            combats.previous(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(hero);
            assertThat(left(orc1, "Inspired")).isNull();
            assertThat(left(orc1, "Hasted")).isEqualTo(3);

            next(player);
            combats.move(gm, sessionId, mapId, new MoveEntryCommand(entryId(orc2), entryId(hero)));
            combats.previous(gm, sessionId, mapId);
            assertThat(turn()).isEqualTo(hero);
            assertThat(order()).containsExactly(orc2, hero, orc1);
        }

        @Test
        void theArchiveKeepsTheEntryAStateCountsOn() throws IOException {
            running();
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc2, state("Marked"), true, 2,
                    entryId(hero)));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            archives.export(sessionId, out);

            SessionInfo imported = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan",
                    null);

            ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    Role.GM);
            MapBoardDto map = board(snapshots, newGm, imported.sessionId()).maps().getFirst();
            UUID newHero = map.tokens().stream().filter(t -> t.label().equals("Hero")).findFirst().orElseThrow().id();
            UUID heroEntry = map.combat().entries().stream().filter(e -> e.tokenIds().contains(newHero)).findFirst()
                    .orElseThrow().id();
            assertThat(map.tokens().stream().filter(t -> t.label().equals("Orc 2")).findFirst().orElseThrow()
                    .states()).extracting(TokenStateDto::turnOf).containsExactly(heroEntry);
            assertThat(board(snapshots, newGm, imported.sessionId()).states()).filteredOn(s -> s.name()
                    .equals("Inspired")).singleElement().satisfies(s -> assertThat(s.countsAt())
                    .isEqualTo(CountsAt.TURN_START));
        }
    }

    @Test
    void theArchiveKeepsTheRulesAndARunningFight() throws IOException {
        start(new NewEntry(List.of(), "Lair actions", 20, null, true), of(hero), of(orc1, orc2));
        heroRolls();
        next(gm);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(sessionId, out);

        SessionInfo imported = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        MapBoardDto map = board(snapshots, newGm, imported.sessionId()).maps().getFirst();
        assertThat(board(snapshots, newGm, imported.sessionId()).settings().initiative()).isEqualTo(RULES);
        Map<UUID, String> names = new java.util.HashMap<>();
        map.tokens().forEach(t -> names.put(t.id(), t.label()));
        CombatDto fight = map.combat();
        assertThat(fight.stage()).isEqualTo(Stage.RUNNING);
        assertThat(fight.entries()).extracting(e -> e.tokenIds().isEmpty() ? e.label()
                        : e.tokenIds().stream().map(names::get).toList().toString())
                .containsExactly("Lair actions", "[Hero]", "[Orc 1, Orc 2]");
        assertThat(fight.entries()).extracting(CombatDto.Entry::value).containsExactly(20, 14, 12);
        assertThat(fight.entries()).extracting(CombatDto.Entry::acted).containsExactly(true, false, false);
        assertThat(fight.current()).isEqualTo(fight.entries().get(1).id());
        assertThat(fight.entries().getFirst().hidden()).isTrue();
        assertThat(map.turnsEnabled()).isTrue();
        assertThat(Objects.requireNonNull(fight.entries().get(1).id())).isNotEqualTo(entryId(hero));
    }
}
