package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.arguments;

/** Erasing the parts of drawings a sweep of the eraser touched, and undoing it. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Eraser campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo info = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(info.participantId(), sessionId, info.role());
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
    }

    private StrokeDto draw(ParticipantPrincipal who, List<Double> points) {
        return drawingCommands.addStroke(who, sessionId, mapId, new AddStrokeCommand("#12345680", 4, points)).stroke();
    }

    private List<BoardEvent> erase(ParticipantPrincipal who, UUID undoId, Double... path) {
        return drawingCommands.eraseAlong(who, sessionId, mapId, new EraseAlongCommand(List.of(path), 8, undoId));
    }

    private List<StrokeDto> drawings() {
        return snapshots.snapshot(gm, sessionId).maps().getFirst().strokes();
    }

    private List<BoardEvent> undo(ParticipantPrincipal who, UUID undoId) {
        return undoService.restore(who, sessionId, new RestoreCommand(undoId));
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
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));

        assertThatThrownBy(() -> erase(player, null, 50.0, 0.0))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(drawings()).hasSize(1);
    }

    static List<Arguments> refused() {
        return List.of(
                arguments(null, 8.0), arguments(List.of(), 8.0), arguments(List.of(1.0), 8.0),
                arguments(List.of(1.0, 2.0, 3.0), 8.0), arguments(Arrays.asList(1.0, null), 8.0),
                arguments(List.of(Double.NaN, 0.0), 8.0), arguments(List.of(1e9, 0.0), 8.0),
                arguments(Collections.nCopies(514, 1.0), 8.0), arguments(List.of(50.0, 0.0), 0.0),
                arguments(List.of(50.0, 0.0), -1.0), arguments(List.of(50.0, 0.0), Double.NaN),
                arguments(List.of(50.0, 0.0), 1001.0));
    }

    @ParameterizedTest
    @MethodSource("refused")
    void refusesAnEraserThatIsNone(List<Double> path, double radius) {
        draw(gm, LINE);

        assertThatThrownBy(() -> drawingCommands.eraseAlong(gm, sessionId, mapId, new EraseAlongCommand(path, radius)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThat(drawings()).hasSize(1);
    }

    @Test
    void aSweepThatWouldLeaveTooManyPiecesIsRefusedWhole_butOneThatLeavesNoMoreIsNot() {
        for (int i = 0; i < BoardValidation.MAX_PLAYER_STROKES_PER_MAP; i++) {
            draw(player, List.of(0.0, i * 50.0, 100.0, i * 50.0));
        }

        assertThatThrownBy(() -> erase(player, null, 50.0, 0.0, 50.0, 100.0))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("too many pieces");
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
