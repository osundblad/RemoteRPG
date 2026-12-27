package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Erasing the parts of drawings a sweep of the eraser touched, and undoing it. */
@ApplicationTest
class EraseAlongTests {

    private static final List<Double> LINE = List.of(0.0, 0.0, 100.0, 0.0);

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    UndoService undoService;
    @Autowired
    StrokeRepository strokes;
    @Autowired
    LimitSettings limitSettings;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Eraser campaign", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));
    }

    private StrokeDto draw(ParticipantPrincipal who, List<Double> points) {
        return drawingCommands.addStroke(who, sessionId, mapId, Dtos.addStroke("#12345680", 4, points)).stroke();
    }

    private List<BoardEvent> erase(ParticipantPrincipal who, UUID undoId, Double... path) {
        return drawingCommands.eraseAlong(who, sessionId, mapId, Dtos.eraseAlong(List.of(path), 8, undoId));
    }

    private List<StrokeDto> drawings() {
        return board(snapshots, gm, sessionId).maps().getFirst().strokes();
    }

    private List<BoardEvent> undo(ParticipantPrincipal who, UUID undoId) {
        return undoService.restore(who, sessionId, new RestoreCommand(undoId));
    }

    /** The pieces are drawings too: a player's are held to the limit in force, a GM's to the most there can be. */
    @Test
    void aPlayersPiecesStayWithinTheLimit() {
        for (int i = 0; i < 10; i++) {
            draw(player, List.of(0.0, 100.0 * i, 100.0, 100.0 * i));
        }
        limitSettings.change(Map.of("playerDrawingsPerMap", 10L), null);
        try {
            refused(() -> erase(player, null, 50.0, 0.0), HttpStatus.BAD_REQUEST, "too many pieces");
            erase(player, null, 0.0, 0.0); // an end: no more pieces than before
            assertThat(drawings()).hasSize(10);

            erase(gm, null, 50.0, 100.0);
            assertThat(drawings()).hasSize(11);
        } finally {
            limitSettings.change(Collections.singletonMap("playerDrawingsPerMap", null), null);
        }
    }

    /** The GM's may be where the player has not been. */
    @Test
    void aPlayerIsNotToldHowManyDrawingsAFullMapHas() {
        for (int i = 0; i < 11; i++) {
            draw(gm, LINE);
        }
        limitSettings.change(Map.of("drawingsPerMap", 10L), null);
        try {
            assertThatThrownBy(() -> draw(player, LINE)).hasMessageContaining("This map can have no more drawings")
                    .hasMessageNotContaining("11");
            refused(() -> draw(gm, LINE), HttpStatus.BAD_REQUEST, "This map has 11 drawings");
        } finally {
            limitSettings.change(Collections.singletonMap("drawingsPerMap", null), null);
        }
    }

    @Test
    void aPlayerPutsAnErasedDrawingBack_alsoOnAMapThatIsFullMeanwhile() {
        StrokeDto erased = draw(player, LINE);
        for (int i = 0; i < 9; i++) {
            draw(gm, LINE);
        }
        limitSettings.change(Map.of("drawingsPerMap", 10L), null);
        try {
            UUID undoId = UUID.randomUUID();
            drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(erased.id(), undoId));
            draw(gm, LINE);

            undo(player, undoId);

            assertThat(drawings()).hasSize(11).extracting(StrokeDto::id).contains(erased.id());
        } finally {
            limitSettings.change(Collections.singletonMap("drawingsPerMap", null), null);
        }
    }

    @Test
    void leavesWhatTheEraserDidNotTouch_asItWasDrawn() {
        StrokeDto line = draw(player, LINE);
        var drawn = strokes.findById(line.id()).map(Stroke::getCreatedAt).orElseThrow();

        List<BoardEvent> events = erase(gm, null, 50.0, 0.0);

        // Half the line's width beyond the eraser's 8: the round ends left reach no further than the eraser.
        assertThat(drawings()).extracting(s -> Arrays.toString(s.points()))
                .containsExactlyInAnyOrder("[0.0, 0.0, 40.0, 0.0]", "[60.0, 0.0, 100.0, 0.0]");
        assertThat(drawings()).allSatisfy(s -> {
            assertThat(s.color()).isEqualTo("#12345680");
            assertThat(s.width()).isEqualTo(4);
            assertThat(s.playerDrawn()).isTrue();
            assertThat(s.authorParticipantId()).isEqualTo(player.participantId());
            assertThat(strokes.findById(s.id()).map(Stroke::getCreatedAt)).contains(drawn);
        });
        assertThat(events).singleElement().satisfies(e -> {
            assertThat(e.type()).isEqualTo(EventType.STROKE_SPLIT);
            assertThat(e.strokeId()).isEqualTo(line.id());
            assertThat(e.strokes()).containsExactlyInAnyOrderElementsOf(drawings());
        });
    }

    @Test
    void piecesKeepTheirPlaceInTheStack() {
        draw(gm, LINE);
        StrokeDto above = draw(gm, List.of(50.0, 100.0, 50.0, 200.0));

        erase(gm, null, 50.0, 0.0);

        assertThat(drawings()).hasSize(3);
        assertThat(drawings().getLast().id()).isEqualTo(above.id());
    }

    @Test
    void aDrawingWhollyTouchedIsGone_andNothingHappensWhereThereIsNone() {
        StrokeDto line = draw(gm, LINE);

        assertThat(erase(gm, null, 500.0, 500.0)).isEmpty();
        assertThat(drawings()).containsExactly(line);

        assertThat(erase(gm, null, 0.0, 0.0, 100.0, 0.0)).singleElement()
                .satisfies(e -> assertThat(e.strokes()).isEmpty());
        assertThat(drawings()).isEmpty();
    }

    @Test
    void aPlayerErasesOnlyFromPlayerDrawings_andSoDoesTheGmAsAPlayer() {
        StrokeDto gms = draw(gm, LINE);
        draw(player, LINE);

        assertThat(erase(player, null, 50.0, 0.0)).hasSize(1);
        assertThat(drawings()).hasSize(3).contains(gms);

        drawingCommands.eraseAlong(gm, sessionId, mapId, new EraseAlongCommand(List.of(20.0, 0.0), 8, true, null));
        assertThat(drawings()).hasSize(4).contains(gms);

        erase(gm, null, 50.0, 0.0);
        assertThat(drawings()).doesNotContain(gms);
    }

    @Test
    void aPlayerWhoMayNotDrawMayNotErase() {
        draw(player, LINE);
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));

        refused(() -> erase(player, null, 50.0, 0.0), HttpStatus.FORBIDDEN, "not allowed players to draw");
        assertThat(drawings()).hasSize(1);
    }

    static List<Arguments> refusedErasers() {
        String path = "Invalid eraser path";
        String coordinate = "Coordinate out of range";
        String radius = "Eraser radius must be above 0";
        return List.of(
                arguments(null, 8.0, path), arguments(List.of(), 8.0, path), arguments(List.of(1.0), 8.0, path),
                arguments(List.of(1.0, 2.0, 3.0), 8.0, path), arguments(Arrays.asList(1.0, null), 8.0, path),
                arguments(List.of(Double.NaN, 0.0), 8.0, coordinate), arguments(List.of(1e9, 0.0), 8.0, coordinate),
                arguments(Collections.nCopies(514, 1.0), 8.0, path), arguments(List.of(50.0, 0.0), 0.0, radius),
                arguments(List.of(50.0, 0.0), -1.0, radius), arguments(List.of(50.0, 0.0), Double.NaN, radius),
                arguments(List.of(50.0, 0.0), 1001.0, radius));
    }

    @ParameterizedTest
    @MethodSource("refusedErasers")
    void refusesAnEraserThatIsNone(List<Double> path, double radius, String why) {
        draw(gm, LINE);

        refused(() -> drawingCommands.eraseAlong(gm, sessionId, mapId, Dtos.eraseAlong(path, radius)),
                HttpStatus.BAD_REQUEST, why);
        assertThat(drawings()).hasSize(1);
    }

    @Test
    void aSweepThatWouldLeaveTooManyPiecesIsRefusedWhole_butOneThatLeavesNoMoreIsNot() {
        for (int i = 0; i < BoardValidation.MAX_PLAYER_STROKES_PER_MAP; i++) {
            draw(player, List.of(0.0, i * 50.0, 100.0, i * 50.0));
        }

        refused(() -> erase(player, null, 50.0, 0.0, 50.0, 100.0), HttpStatus.BAD_REQUEST, "too many pieces");
        assertThat(drawings()).hasSize(BoardValidation.MAX_PLAYER_STROKES_PER_MAP);

        assertThat(erase(player, null, 0.0, 0.0)).hasSize(1); // only shortened
        assertThat(drawings()).hasSize(BoardValidation.MAX_PLAYER_STROKES_PER_MAP);

        // At the limit, a line that is cut in two fits once another is gone; undoing takes it back to the limit.
        erase(player, null, 0.0, 50.0, 100.0, 50.0);
        UUID undoId = UUID.randomUUID();
        erase(player, undoId, 50.0, 100.0);
        assertThat(drawings()).hasSize(BoardValidation.MAX_PLAYER_STROKES_PER_MAP);
        undo(player, undoId);
        assertThat(drawings()).hasSize(BoardValidation.MAX_PLAYER_STROKES_PER_MAP - 1);
    }

    @Test
    void undoPutsTheDrawingBackAndRemovesItsPieces() {
        StrokeDto line = draw(player, LINE);
        UUID undoId = UUID.randomUUID();
        erase(player, undoId, 50.0, 0.0);

        List<BoardEvent> events = undo(player, undoId);

        assertThat(events).extracting(BoardEvent::type)
                .containsExactly(EventType.STROKE_ERASED, EventType.STROKE_ERASED, EventType.STROKE_ADDED);
        assertThat(drawings()).containsExactly(line);
    }

    /** A long sweep is sent in several pieces, under one undo id: what one cut off, the next may cut again. */
    @Test
    void undoOfASweepThatCutItsOwnPiecesAgainPutsBackOnlyTheDrawing() {
        StrokeDto line = draw(gm, LINE);
        UUID undoId = UUID.randomUUID();
        erase(gm, undoId, 50.0, 0.0);
        erase(gm, undoId, 80.0, 0.0);
        erase(gm, undoId, 0.0, 0.0, 40.0, 0.0);
        assertThat(drawings()).hasSize(2);

        undo(gm, undoId);

        assertThat(drawings()).containsExactly(line);
    }

    @Test
    void sweepsAreUndoneOneByOne() {
        StrokeDto line = draw(gm, LINE);
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        erase(gm, first, 50.0, 0.0);
        List<StrokeDto> cutOnce = drawings();
        erase(gm, second, 80.0, 0.0);

        undo(gm, second);
        assertThat(drawings()).containsExactlyInAnyOrderElementsOf(cutOnce);

        undo(gm, first);
        assertThat(drawings()).containsExactly(line);
    }

    @Test
    void undoOfASweepThatTouchedNothingDoesNothing() {
        draw(gm, LINE);
        UUID undoId = UUID.randomUUID();
        erase(gm, undoId, 500.0, 500.0);

        assertThat(undo(gm, undoId)).isEmpty();
        assertThat(drawings()).hasSize(1);
    }
}
