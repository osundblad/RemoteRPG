package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MoveWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand.Place;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Walls already drawn moved, turned or put back together with the wall select tool. */
@ApplicationTest
class WallMoveTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallCommands wallCommands;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    private UUID wall(double x1, double y1, double x2, double y2, WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(x1, y1, x2, y2, kind, null, null))
                .getFirst().wall().id();
    }

    @Test
    void theGmMovesWallsAndDoorsTogether_leavingTheOthersWhereTheyAre() {
        UUID wall = wall(70, 70, 210, 70, WallKind.WALL);
        UUID door = wall(210, 70, 280, 70, WallKind.DOOR);
        UUID other = wall(70, 280, 210, 280, WallKind.WALL);

        List<BoardEvent> events = wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(wall, door), 35, 70.004));

        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.WALL_UPDATED).hasSize(2);
        assertThat(walls()).extracting(WallDto::id, WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2)
                .containsExactlyInAnyOrder(
                        tuple(wall, 105.0, 140.0, 245.0, 140.0),
                        tuple(door, 245.0, 140.0, 315.0, 140.0),
                        tuple(other, 70.0, 280.0, 210.0, 280.0));
    }

    @Test
    void allOrNone_offTheBoardOrAWallNotThereRefused_andOnlyTheGm() {
        UUID wall = wall(70, 70, 210, 70, WallKind.WALL);
        UUID edge = wall(0, 140, 140, 140, WallKind.WALL);

        refused(() -> wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(wall, edge), -1_000_000, 0)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        refused(() -> wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(wall, UUID.randomUUID()), 35, 0)), HttpStatus.NOT_FOUND,
                "Wall not found");
        refused(() -> wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(wall), Double.NaN, 0)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        refused(() -> wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(), 35, 0)), HttpStatus.BAD_REQUEST, "Walls are required");
        assertThat(walls()).extracting(WallDto::x1).containsExactlyInAnyOrder(70.0, 0.0);

        refused(() -> wallCommands.moveWalls(player, sessionId, mapId,
                new MoveWallsCommand(List.of(wall), 35, 0)), HttpStatus.FORBIDDEN, "game master");
    }

    @Test
    void theGmPutsWallsWhereEachIsSaid_turnedOrBack_roundedAsWallsAre() {
        UUID wall = wall(70, 70, 210, 70, WallKind.WALL);
        UUID door = wall(210, 70, 280, 70, WallKind.DOOR);

        List<BoardEvent> events = wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(wall, 140, 0, 140, 140.004), new Place(door, 140, 140, 140, 210))));

        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.WALL_UPDATED).hasSize(2);
        assertThat(walls()).extracting(WallDto::id, WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2)
                .containsExactlyInAnyOrder(tuple(wall, 140.0, 0.0, 140.0, 140.0),
                        tuple(door, 140.0, 140.0, 140.0, 210.0));
    }

    @Test
    void placingIsAllOrNone_andOnlyTheGms() {
        UUID wall = wall(70, 70, 210, 70, WallKind.WALL);
        UUID other = wall(70, 140, 210, 140, WallKind.WALL);

        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(wall, 0, 0, 70, 0), new Place(other, 0, 0, 0.5, 0)))), HttpStatus.BAD_REQUEST,
                "Wall is too short");
        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(wall, 0, 0, 70, 0), new Place(other, -1_000_000, 0, 0, 0)))), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(UUID.randomUUID(), 0, 0, 70, 0)))), HttpStatus.NOT_FOUND, "Wall not found");
        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(null)),
                HttpStatus.BAD_REQUEST, "Walls are required");
        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId,
                new PlaceWallsCommand(Arrays.asList(new Place(wall, 0, 0, 70, 0), null))),
                HttpStatus.BAD_REQUEST, "Wall is required");
        assertThat(walls()).extracting(WallDto::x1, WallDto::y1).containsExactlyInAnyOrder(
                tuple(70.0, 70.0), tuple(70.0, 140.0));

        refused(() -> wallCommands.placeWalls(player, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(wall, 0, 0, 70, 0)))), HttpStatus.FORBIDDEN, "game master");
    }
}
