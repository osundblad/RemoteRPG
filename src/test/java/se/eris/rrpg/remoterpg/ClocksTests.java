package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ClockDto;
import se.eris.rrpg.remoterpg.dto.ClockFilledDto;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FillClockRequest;
import se.eris.rrpg.remoterpg.dto.RemoveClockCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.UpdateClockCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.web.ClockController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Clocks: named circles of segments on no map, a danger coming closer or a goal getting nearer. The GM makes, changes
 * and deletes them (a deletion can be undone) and fills them; the players see only shown ones, and fill those the GM
 * lets them. Filling a shown clock goes in the Dice log, and the one who did it can take it back.
 */
@ApplicationTest
class ClocksTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ClockCommands clocks;
    @Autowired
    ClockController controller;
    @Autowired
    UndoService undo;
    @Autowired
    PlayerFilter filter;

    TestCampaign campaign;
    UUID sessionId;
    ParticipantPrincipal gm;
    ParticipantPrincipal alice;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Clocks", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        alice = campaign.player();
    }

    @Nested
    class Making {

        @Test
        void aNewClockIsEmptyAndOffTheBoard_andHiddenOnesAreTheGmsAlone() {
            BoardEvent made = clocks.add(gm, sessionId,
                    new AddClockCommand(UUID.randomUUID(), " Guards alerted ", 6, ClockKind.DANGER, false));

            assertThat(made.type()).isEqualTo(EventType.CLOCK_UPDATED);
            assertThat(made.clock()).extracting(ClockDto::name, ClockDto::segments, ClockDto::filled,
                            ClockDto::kind, ClockDto::shown, ClockDto::pinned, ClockDto::playersFill)
                    .containsExactly("Guards alerted", 6, 0, ClockKind.DANGER, false, false, false);
            assertThat(filter.forPlayers(made)).isNull();
            assertThat(seen(gm)).extracting(ClockDto::name).containsExactly("Guards alerted");
            assertThat(seen(alice)).isEmpty();
        }

        @Test
        void aShownClockReachesThePlayers_inTheOrderTheyWereMade() {
            BoardEvent made = clocks.add(gm, sessionId,
                    new AddClockCommand(UUID.randomUUID(), "Win the Duke's trust", 8, ClockKind.PROGRESS, true));
            add("Ritual", true);

            assertThat(filter.forPlayers(made)).isEqualTo(made);
            assertThat(seen(alice)).extracting(ClockDto::name, ClockDto::kind)
                    .containsExactly(tuple("Win the Duke's trust", ClockKind.PROGRESS),
                            tuple("Ritual", ClockKind.DANGER));
        }

        @Test
        void aBlankNameIsClock_andAMissingKindADanger() {
            ClockDto clock = clocks.add(gm, sessionId, new AddClockCommand(UUID.randomUUID(), "  ", 4, null, false))
                    .clock();

            assertThat(clock).extracting(ClockDto::name, ClockDto::kind).containsExactly("Clock", ClockKind.DANGER);
        }

        @ParameterizedTest
        @ValueSource(ints = {0, 1, 13})
        void aClockHasFrom2To12Segments(int segments) {
            refused(() -> clocks.add(gm, sessionId, new AddClockCommand(UUID.randomUUID(), "Odd", segments, null,
                    false)), HttpStatus.BAD_REQUEST, "A clock has from 2 to 12 segments");
        }

        @Test
        void theIdIsRequiredAndNew_theNameAtMost100Characters() {
            UUID id = add("Ritual", false).id();

            refused(() -> clocks.add(gm, sessionId, new AddClockCommand(id, "Again", 4, null, false)),
                    HttpStatus.BAD_REQUEST, "Clock already exists");
            refused(() -> clocks.add(gm, sessionId, new AddClockCommand(null, "Again", 4, null, false)),
                    HttpStatus.BAD_REQUEST, "Clock id is required");
            refused(() -> add("x".repeat(101), false), HttpStatus.BAD_REQUEST,
                    "Clock name must be at most 100 characters");
        }

        @Test
        void aCampaignHasAtMostItsLimitOfClocks() {
            for (int i = 0; i < BoardValidation.MAX_CLOCKS_PER_CAMPAIGN; i++) {
                add("Clock " + i, false);
            }

            refused(() -> add("One too many", false), HttpStatus.BAD_REQUEST, "100 clocks, the most it can have");
        }

        @Test
        void onlyTheGmMakesChangesAndDeletesClocks() {
            ClockDto ritual = add("Ritual", true);

            refused(() -> clocks.add(alice, sessionId, new AddClockCommand(UUID.randomUUID(), "Mine", 4, null, true)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> update(alice, ritual, "Mine", null, null, null), HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> clocks.remove(alice, sessionId, new RemoveClockCommand(ritual.id(), null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }
    }

    @Nested
    class Changing {

        @Test
        void changingAndDeletingNeedACommandWithTheClocksId() {
            refused(() -> clocks.update(gm, sessionId, null), HttpStatus.BAD_REQUEST, "Clock id is required");
            refused(() -> clocks.update(gm, sessionId, new UpdateClockCommand(null, "Ritual", null, null, null, null,
                    null)), HttpStatus.BAD_REQUEST, "Clock id is required");
            refused(() -> clocks.remove(gm, sessionId, null), HttpStatus.BAD_REQUEST, "Clock id is required");
            refused(() -> clocks.remove(gm, sessionId, new RemoveClockCommand(null, null)),
                    HttpStatus.BAD_REQUEST, "Clock id is required");
        }

        @Test
        void theGmRenamesItAndChangesItsSegmentsAndKind_fewerSegmentsThanFilledMakeItFull() {
            ClockDto ritual = add("Ritual", false);
            fill(gm, ritual, 5);

            ClockDto changed = clocks.update(gm, sessionId, new UpdateClockCommand(ritual.id(), "The ritual", 4,
                    ClockKind.PROGRESS, null, null, null)).clock();

            assertThat(changed).extracting(ClockDto::name, ClockDto::segments, ClockDto::filled, ClockDto::kind)
                    .containsExactly("The ritual", 4, 4, ClockKind.PROGRESS);
        }

        @Test
        void whatTheCommandLeavesOutStaysAsItIs() {
            ClockDto ritual = add("Ritual", true);
            update(gm, ritual, null, true, true, null);

            ClockDto changed = update(gm, ritual, null, null, null, null).clock();

            assertThat(changed).extracting(ClockDto::name, ClockDto::segments, ClockDto::shown, ClockDto::pinned,
                    ClockDto::playersFill).containsExactly("Ritual", 6, true, true, true);
        }

        @Test
        void hidingAShownClock_thePlayersLoseIt_andOfAHiddenOneTheyHearNothing() {
            ClockDto ritual = add("Ritual", true);

            BoardEvent hidden = update(gm, ritual, null, null, null, false);
            BoardEvent stillHidden = update(gm, ritual, "Secret ritual", null, null, null);
            BoardEvent shown = update(gm, ritual, null, null, null, true);

            assertThat(filter.forPlayers(hidden)).satisfies(event -> {
                assertThat(event.type()).isEqualTo(EventType.CLOCK_REMOVED);
                assertThat(event.clockId()).isEqualTo(ritual.id());
            });
            assertThat(filter.forPlayers(stillHidden)).isNull();
            assertThat(filter.forPlayers(shown)).isEqualTo(shown);
        }
    }

    @Nested
    class Filling {

        @Test
        void theGmSetsOrAddsTo_fromNoneToEverySegment() {
            ClockDto ritual = add("Ritual", false);

            assertThat(fill(gm, ritual, 4).clock().filled()).isEqualTo(4);
            assertThat(add(gm, ritual, 5).clock().filled()).isEqualTo(6);
            assertThat(add(gm, ritual, -10).clock().filled()).isZero();
        }

        @Test
        void eitherHowManyOrHowManyMore_notBoth() {
            ClockDto ritual = add("Ritual", false);

            refused(() -> controller.fill(sessionId, ritual.id(), new FillClockRequest(1, 1, null), gm),
                    HttpStatus.BAD_REQUEST, "Give either how many segments are filled or how many to add");
            refused(() -> controller.fill(sessionId, ritual.id(), new FillClockRequest(null, null, null), gm),
                    HttpStatus.BAD_REQUEST, "Give either how many segments are filled or how many to add");
        }

        @Test
        void aShownClocksChangeGoesInTheDiceLog_quickOnesOnOneLine() {
            ClockDto guards = add("Guards alerted", true);

            ClockFilledDto first = add(gm, guards, 1);
            ClockFilledDto second = add(gm, guards, 2);

            assertThat(second.line()).isEqualTo(first.line());
            assertThat(second.from()).isZero();
            assertThat(lines(alice)).singleElement().satisfies(line -> {
                assertThat(line.note()).isEqualTo("Guards alerted 0/6 → 3/6");
                assertThat(line.undone()).isFalse();
            });
        }

        @Test
        void aHiddenClocksChangeStaysOutOfTheLog_andSoDoesOneThatChangesNothing() {
            ClockDto ritual = add("Ritual", false);
            ClockDto guards = add("Guards alerted", true);

            ClockFilledDto hidden = add(gm, ritual, 1);
            ClockFilledDto nothing = add(gm, guards, -1);

            assertThat(hidden.line()).isNull();
            assertThat(nothing.line()).isNull();
            assertThat(lines(gm)).isEmpty();
        }

        @Test
        void undoingAChange_putsBackWhatWasFilledAndStrikesItsLineThrough() {
            ClockDto guards = add("Guards alerted", true);
            ClockFilledDto filled = add(gm, guards, 2);

            ClockFilledDto back = controller.fill(sessionId, guards.id(),
                    new FillClockRequest(filled.from(), null, filled.line()), gm);

            assertThat(back.clock().filled()).isZero();
            assertThat(back.line()).isNull();
            assertThat(lines(alice)).singleElement().satisfies(line -> assertThat(line.undone()).isTrue());
        }

        @Test
        void playersFillOnlyShownClocksTheGmLetsThem_andHearNothingOfHiddenOnes() {
            ClockDto ritual = add("Ritual", false);
            ClockDto guards = add("Guards alerted", true);

            refused(() -> add(alice, ritual, 1), HttpStatus.NOT_FOUND, "Clock not found");
            refused(() -> add(alice, guards, 1), HttpStatus.FORBIDDEN, "Only the GM fills this clock");

            update(gm, guards, null, null, true, null);
            ClockFilledDto filled = add(alice, guards, 1);

            assertThat(filled.clock().filled()).isEqualTo(1);
            assertThat(lines(gm)).singleElement().satisfies(line -> {
                assertThat(line.note()).isEqualTo("Guards alerted 0/6 → 1/6");
                assertThat(line.participantId()).isEqualTo(alice.participantId());
            });
        }
    }

    @Nested
    class Deleting {

        @Test
        void thePlayersLoseAShownOne_andTheGmPutsItBackAsItWas() {
            ClockDto guards = add("Guards alerted", true);
            update(gm, guards, null, true, true, null);
            fill(gm, guards, 3);
            UUID undoId = UUID.randomUUID();

            BoardEvent removed = clocks.remove(gm, sessionId, new RemoveClockCommand(guards.id(), undoId));
            assertThat(seen(alice)).isEmpty();
            List<BoardEvent> back = undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(removed.type()).isEqualTo(EventType.CLOCK_REMOVED);
            assertThat(filter.forPlayers(removed)).isEqualTo(removed);
            assertThat(back).singleElement().satisfies(event -> assertThat(event.clock())
                    .extracting(ClockDto::id, ClockDto::filled, ClockDto::pinned, ClockDto::playersFill)
                    .containsExactly(guards.id(), 3, true, true));
            assertThat(seen(alice)).extracting(ClockDto::id).containsExactly(guards.id());
        }

        @Test
        void ofAHiddenOneThePlayersHearNothing_andItIsNotPutBackTwice() {
            ClockDto ritual = add("Ritual", false);
            UUID undoId = UUID.randomUUID();

            BoardEvent removed = clocks.remove(gm, sessionId, new RemoveClockCommand(ritual.id(), undoId));
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(filter.forPlayers(removed)).isNull();
            refused(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)), HttpStatus.NOT_FOUND,
                    "Too late to bring that back");
        }
    }

    private ClockDto add(String name, boolean shown) {
        return clocks.add(gm, sessionId, new AddClockCommand(UUID.randomUUID(), name, 6, ClockKind.DANGER, shown))
                .clock();
    }

    private BoardEvent update(ParticipantPrincipal actor, ClockDto clock, String name, Boolean pinned,
                              Boolean playersFill, Boolean shown) {
        return clocks.update(actor, sessionId, new UpdateClockCommand(clock.id(), name, null, null, shown, pinned,
                playersFill));
    }

    private ClockFilledDto fill(ParticipantPrincipal actor, ClockDto clock, int value) {
        return controller.fill(sessionId, clock.id(), new FillClockRequest(value, null, null), actor);
    }

    private ClockFilledDto add(ParticipantPrincipal actor, ClockDto clock, int add) {
        return controller.fill(sessionId, clock.id(), new FillClockRequest(null, add, null), actor);
    }

    /** The clocks the participant gets with the board. */
    private List<ClockDto> seen(ParticipantPrincipal participant) {
        return board(snapshots, participant, sessionId).clocks();
    }

    /** The lines of the Dice log that are no rolls, as the participant gets them. */
    private List<RollDto> lines(ParticipantPrincipal participant) {
        return board(snapshots, participant, sessionId).rolls().stream().filter(r -> r.note() != null).toList();
    }
}
