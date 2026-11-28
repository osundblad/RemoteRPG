package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Combat.Stage;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.ActNowCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GroupEntriesCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveEntryCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.RollInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SplitEntryCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Fights on a map, in a campaign that uses initiative: who acts when, whose turn it is, and what the players get of
 * it. The rules roll each PC/NPC's AGI, which makes the values known.
 */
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
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(type, label, null, 35, 35,
                "#ff0000", owner, null, agi == null ? null : Dtos.sheetInput(Map.of("AGI", agi, "STR", 10), null,
                        null))).token().id();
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
                    .endsWith(EventType.COMBAT_UPDATED);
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
