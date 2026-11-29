package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MoveStrokesCommand;
import se.eris.rrpg.remoterpg.dto.PlaceStrokesCommand;
import se.eris.rrpg.remoterpg.dto.PlaceStrokesCommand.Place;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.StyleStrokesCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Drawings already made restyled, moved, turned or put back with the line select tool. */
@ApplicationTest
class StrokeEditTests {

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

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Drawings", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));
    }

    private UUID draw(ParticipantPrincipal who, Double... points) {
        return drawingCommands.addStroke(who, sessionId, mapId, Dtos.addStroke("#123456", 4, List.of(points)))
                .stroke().id();
    }

    private StrokeDto drawing(UUID id) {
        return board(snapshots, gm, sessionId).maps().getFirst().strokes().stream()
                .filter(s -> s.id().equals(id)).findFirst().orElseThrow();
    }

    @Test
    void theirColorAndWidthAreChanged_whatIsLeftOutStaysAsItIs() {
        UUID a = draw(gm, 0.0, 0.0, 70.0, 0.0);
        UUID b = draw(gm, 0.0, 70.0, 70.0, 70.0);

        List<BoardEvent> events = drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(a, b), "#ff0000", null));
        drawingCommands.styleStrokes(gm, sessionId, mapId, new StyleStrokesCommand(List.of(b), null, 12.0));

        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.STROKE_UPDATED).hasSize(2);
        assertThat(List.of(drawing(a), drawing(b))).extracting(StrokeDto::color, StrokeDto::width)
                .containsExactly(tuple("#ff0000", 4.0), tuple("#ff0000", 12.0));
    }

    @Test
    void theyAreMovedTogether_orPutWhereEachIsSaid() {
        UUID a = draw(gm, 0.0, 0.0, 70.0, 0.0, 70.0, 70.0);
        UUID b = draw(gm, 140.0, 0.0, 210.0, 0.0);

        drawingCommands.moveStrokes(gm, sessionId, mapId, new MoveStrokesCommand(List.of(a, b), 35, 70.004));
        assertThat(drawing(a).points()).containsExactly(35, 70, 105, 70, 105, 140);
        assertThat(drawing(b).points()).containsExactly(175, 70, 245, 70);

        drawingCommands.placeStrokes(gm, sessionId, mapId, new PlaceStrokesCommand(List.of(
                new Place(a, List.of(0.0, 0.0, 0.0, 70.0)))));
        assertThat(drawing(a).points()).containsExactly(0, 0, 0, 70);
        assertThat(drawing(b).points()).containsExactly(175, 70, 245, 70);
    }

    @Test
    void playersChangeDrawingsMadeByPlayers_neverTheGms_andOnlyWhileTheyMayDraw() {
        UUID theirs = draw(player, 0.0, 0.0, 70.0, 0.0);
        UUID gms = draw(gm, 0.0, 70.0, 70.0, 70.0);

        drawingCommands.moveStrokes(player, sessionId, mapId, new MoveStrokesCommand(List.of(theirs), 0, 35));
        assertThat(drawing(theirs).points()).containsExactly(0, 35, 70, 35);
        refused(() -> drawingCommands.styleStrokes(player, sessionId, mapId,
                new StyleStrokesCommand(List.of(theirs, gms), "#ff0000", null)), HttpStatus.FORBIDDEN,
                "Players can only change drawings made by players");
        assertThat(drawing(theirs).color()).isEqualTo("#123456");

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> drawingCommands.moveStrokes(player, sessionId, mapId,
                new MoveStrokesCommand(List.of(theirs), 0, 35)), HttpStatus.FORBIDDEN,
                "not allowed players to draw");
    }

    @Test
    void allOrNone_offTheBoardOrAWrongListRefused() {
        UUID a = draw(gm, 0.0, 0.0, 70.0, 0.0);
        UUID b = draw(gm, 0.0, 70.0, 70.0, 70.0);

        refused(() -> drawingCommands.moveStrokes(gm, sessionId, mapId,
                new MoveStrokesCommand(List.of(a, b), -1_000_000, 0)), HttpStatus.BAD_REQUEST, "Coordinate");
        refused(() -> drawingCommands.placeStrokes(gm, sessionId, mapId, new PlaceStrokesCommand(List.of(
                new Place(a, List.of(0.0, 0.0)), new Place(b, List.of(0.0))))), HttpStatus.BAD_REQUEST,
                "Invalid stroke points");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(a), null, 0.1)), HttpStatus.BAD_REQUEST, "Stroke width");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(a), "red", null)), HttpStatus.BAD_REQUEST, "Color must be");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(a, UUID.randomUUID()), "#ff0000", null)), HttpStatus.NOT_FOUND,
                "Stroke not found");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(), "#ff0000", null)), HttpStatus.BAD_REQUEST, "Strokes are required");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(List.of(a, a), "#ff0000", null)), HttpStatus.BAD_REQUEST,
                "Each stroke can be listed once");
        refused(() -> drawingCommands.styleStrokes(gm, sessionId, mapId,
                new StyleStrokesCommand(Collections.nCopies(129, a), "#ff0000", null)), HttpStatus.BAD_REQUEST,
                "Too many strokes at once");
        refused(() -> drawingCommands.placeStrokes(gm, sessionId, mapId,
                new PlaceStrokesCommand(Arrays.asList(new Place(a, List.of(0.0, 0.0)), null))),
                HttpStatus.BAD_REQUEST, "Stroke is required");
        refused(() -> drawingCommands.placeStrokes(gm, sessionId, mapId, new PlaceStrokesCommand(null)),
                HttpStatus.BAD_REQUEST, "Strokes are required");

        assertThat(List.of(drawing(a), drawing(b))).extracting(StrokeDto::color, s -> s.points()[1])
                .containsExactly(tuple("#123456", 0.0), tuple("#123456", 70.0));
    }
}
