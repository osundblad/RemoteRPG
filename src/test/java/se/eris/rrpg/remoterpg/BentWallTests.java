package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Part;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Span;
import se.eris.rrpg.remoterpg.dto.MoveWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand.Place;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StyleWallsCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** One wall with many points: kept, moved, placed, erased in part and put back whole. */
@ApplicationTest
class BentWallTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    UndoService undoService;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    JsonMapper json;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Bent walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    private static AddWallCommand command(WallKind kind, double x1, double y1, List<Double> bends, double x2,
                                          double y2, UUID undoId) {
        return new AddWallCommand(x1, y1, x2, y2, kind, null, null, undoId, null, null, bends);
    }

    /** 100 right, 100 down, 200 right: 400 long. */
    private UUID bent() {
        return wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, List.of(100.0, 0.0, 100.0, 100.0), 300, 100, null))
                .getFirst().wall().id();
    }

    @Test
    void isKeptWithItsBends_toTwoDecimals() {
        UUID id = wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, List.of(100.004, 0.006), 300, 100, null)).getFirst().wall().id();

        assertThat(walls()).singleElement().extracting(WallDto::bends).isEqualTo(List.of(100.0, 0.01));
        assertThat(jdbc.queryForObject("select bends from wall where id = ?", String.class, id))
                .isEqualTo("100.0,0.01");
    }

    @Test
    void movesAndIsPlacedWithItsBends() {
        UUID id = bent();

        wallCommands.moveWalls(gm, sessionId, mapId, new MoveWallsCommand(List.of(id), 35, 70));
        assertThat(walls()).singleElement().extracting(WallDto::x1, WallDto::bends, WallDto::y2)
                .containsExactly(35.0, List.of(135.0, 70.0, 135.0, 170.0), 170.0);

        wallCommands.placeWalls(gm, sessionId, mapId, new PlaceWallsCommand(List.of(
                new Place(id, 0, 0, 300, 100, List.of(100.0, 0.0, 100.0, 100.0)))));
        assertThat(walls()).singleElement().extracting(WallDto::x1, WallDto::bends)
                .containsExactly(0.0, List.of(100.0, 0.0, 100.0, 100.0));

        refused(() -> wallCommands.placeWalls(gm, sessionId, mapId,
                new PlaceWallsCommand(List.of(new Place(id, 0, 0, 300, 100)))), HttpStatus.BAD_REQUEST, "its bends");
    }

    @Test
    void severalAreAddedAtOnce_asCopiesPasted() {
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(List.of(
                new AddWallsCommand.WallSegment(0, 0, 70, 70, null, List.of(70.0, 0.0)),
                new AddWallsCommand.WallSegment(0, 140, 70, 140, null)), WallKind.WALL, null));

        assertThat(walls()).extracting(WallDto::bends).containsExactlyInAnyOrder(List.of(70.0, 0.0), null);
    }

    @Test
    void erasedInPartLeavesBentPieces_andUndoPutsItBackWhole() {
        UUID id = bent();
        WallDto before = walls().getFirst();
        UUID undoId = UUID.randomUUID();

        wallCommands.eraseWallParts(gm, sessionId, mapId, new EraseWallPartsCommand(
                List.of(new Part(id, List.of(new Span(0.625, 0.75)))), undoId));
        assertThat(walls()).extracting(WallDto::bends)
                .containsExactlyInAnyOrder(List.of(100.0, 0.0, 100.0, 100.0), null);

        undoService.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(walls()).containsExactly(before);
    }

    @Test
    void aCutNextToABendLeavesNoPointTwice_soThePieceCanStillBeMoved() {
        UUID id = bent();

        wallCommands.eraseWallParts(gm, sessionId, mapId, new EraseWallPartsCommand(
                List.of(new Part(id, List.of(new Span(0, 0.2499999)))), null));

        WallDto left = walls().getFirst();
        assertThat(left.bends()).containsExactly(100.0, 100.0);
        wallCommands.moveWalls(gm, sessionId, mapId, new MoveWallsCommand(List.of(left.id()), 35, 0));
    }

    @Test
    void aDoorAlongOneOfItsLinesTakesThatStretch() {
        bent();

        wallCommands.addWall(gm, sessionId, mapId, command(WallKind.DOOR, 150, 100, null, 200, 100,
                UUID.randomUUID()));

        assertThat(walls()).filteredOn(w -> w.kind() == WallKind.WALL).extracting(WallDto::x1, WallDto::x2)
                .containsExactlyInAnyOrder(tuple(0.0, 150.0),
                        tuple(200.0, 300.0));
    }

    @Test
    void aDoorRoundABendTakesItsPlace_andUndoPutsTheWallBackWhole() {
        bent();
        WallDto before = walls().getFirst();
        UUID undoId = UUID.randomUUID();

        wallCommands.addWall(gm, sessionId, mapId, command(WallKind.SECRET_DOOR, 60, 0, null, 100, 30, undoId));

        assertThat(walls()).filteredOn(w -> w.kind() == WallKind.WALL)
                .extracting(WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2, WallDto::bends)
                .containsExactlyInAnyOrder(tuple(0.0, 0.0, 60.0, 0.0, null),
                        tuple(100.0, 30.0, 300.0, 100.0, List.of(100.0, 100.0)));

        undoService.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(walls()).contains(before).filteredOn(w -> w.kind() == WallKind.WALL).hasSize(1);
    }

    @Test
    void aRingIsAWall_butADoorThatBendsOrAPointTwiceOrTooManyAreRefused() {
        wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, List.of(70.0, 0.0, 70.0, 70.0), 0, 0, null));

        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.DOOR, 0, 0, List.of(70.0, 0.0), 70, 70, null)), HttpStatus.BAD_REQUEST,
                "Only plain walls can bend");
        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, List.of(70.0, 0.0, 70.001, 0.0), 70, 70, null)),
                HttpStatus.BAD_REQUEST, "too short");
        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, Collections.nCopies(1002, 5.0), 70, 70, null)), HttpStatus.BAD_REQUEST,
                "Invalid bends");
        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, List.of(70.0, 1e12), 70, 70, null)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        List<Double> zigzag = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            zigzag.addAll(List.of(i % 2 == 0 ? 90_000.0 : -90_000.0, 10.0 * i));
        }
        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, zigzag, 70, 70, null)), HttpStatus.BAD_REQUEST, "too long");
    }

    @ParameterizedTest
    @ValueSource(doubles = {10, 20, 30, 60})
    void aSecretDoorFollowsTheCurveItIsInWhenThatIsStyled_notAPassageBehindIt(double passageBend) {
        // A cave and, in the same look, a straight and a freehand wall of a passage from where the door will be
        bent();
        wallCommands.addWall(gm, sessionId, mapId, command(WallKind.WALL, 60, 0, null, 60, -200, null));
        UUID passage = wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 100, 30, List.of(150.0, passageBend), 160, -200, null)).getFirst().wall().id();
        UUID door = wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.SECRET_DOOR, 60, 0, null, 100, 30, UUID.randomUUID())).getFirst().wall().id();
        UUID cave = walls().stream().filter(w -> w.x1() == 100 && w.x2() == 300).findFirst().orElseThrow().id();
        UUID straightPiece = walls().stream().filter(w -> w.x2() == 60 && w.y2() == 0).findFirst().orElseThrow().id();

        assertThat(style(passage, "#aa0000")).containsExactly(passage);
        assertThat(colorShown(door)).isNull();

        assertThat(style(List.of(straightPiece, cave), "#0000ff")).containsExactly(straightPiece, cave, door);
        assertThat(colorShown(door)).isEqualTo("#0000ff");

        // Styled while it is found, and hidden again
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(door));
        assertThat(style(List.of(straightPiece, cave), "#00ff00")).containsExactly(straightPiece, cave);
        wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(door));
        assertThat(colorShown(door)).isEqualTo("#00ff00");
    }

    @Test
    void whichCurveASecretDoorIsInIsSentToNobody() throws Exception {
        bent();
        WallDto door = wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.SECRET_DOOR, 60, 0, null, 100, 30, UUID.randomUUID())).getFirst().wall();

        assertThat(door.curve()).isNotNull();
        assertThat(json.writeValueAsString(door)).doesNotContain("curve", door.curve().toString());
        assertThat(door.asPlainWallAmong(walls()).curve()).isNull();
    }

    /** Secret doors in copies of freehand walls, and in gaps of them. */
    @Nested
    class SecretDoorsOfACurve {

        private static final String BLUE = "#0000ff";
        private static final String RED = "#aa0000";

        @ParameterizedTest
        @CsvSource({"true, false", "false, false", "true, true", "false, true"})
        void aCopiedOneGoesWithTheCopiedCurve_notThePassageBehindItNorTheOriginal(boolean doorPastedFirst,
                                                                                  boolean originalsErased) {
            bent();
            UUID door = secretDoor(null);
            UUID passage = wallCommands.addWall(gm, sessionId, mapId,
                    command(WallKind.WALL, 100, 30, List.of(150.0, 20.0), 160, -200, null)).getFirst().wall().id();
            style(plainWalls().stream().filter(id -> !id.equals(passage)).toList(), BLUE);
            List<WallDto> originals = walls();
            if (originalsErased) {
                originals.forEach(w -> wallCommands.removeWall(gm, sessionId, mapId,
                        new WallIdCommand(w.id(), UUID.randomUUID())));
            }

            List<WallDto> copies = paste(originals, doorPastedFirst);

            UUID copiedDoor = copies.stream().filter(w -> w.kind() == WallKind.SECRET_DOOR).findFirst().orElseThrow()
                    .id();
            assertThat(colorShown(copiedDoor)).isEqualTo(BLUE);
            List<UUID> copiedCave = copies.stream()
                    .filter(w -> w.kind() == WallKind.WALL && BLUE.equals(w.color())).map(WallDto::id).toList();
            assertThat(copiedCave).hasSize(2);
            assertThat(style(copiedCave, RED)).containsExactlyInAnyOrder(copiedCave.get(0), copiedCave.get(1),
                    copiedDoor);
            assertThat(colorShown(copiedDoor)).isEqualTo(RED);
            if (!originalsErased) {
                assertThat(colorShown(door)).isEqualTo(BLUE);
            }
        }

        @Test
        void oneIsGivenTheNewLookOfItsCurveAsItsOwn() {
            bent();
            secretDoor(null);
            style(plainWalls(), BLUE);

            assertThat(walls()).filteredOn(w -> w.kind() == WallKind.SECRET_DOOR).singleElement()
                    .extracting(WallDto::color).isEqualTo(BLUE);
        }

        @ParameterizedTest
        @ValueSource(booleans = {true, false})
        void oneInTheGapOfAnErasedDoorIsInThatCurve_whateverIsBehindIt(boolean ring) {
            if (ring) {
                wallCommands.addWall(gm, sessionId, mapId,
                        command(WallKind.WALL, 0, 0, List.of(100.0, 0.0, 100.0, 100.0, 0.0, 100.0), 0, 0, null));
            } else {
                bent();
            }
            style(plainWalls(), BLUE);
            UUID door = wallCommands.addWall(gm, sessionId, mapId,
                    command(WallKind.DOOR, 60, 0, null, 100, 30, UUID.randomUUID())).getFirst().wall().id();
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(door, UUID.randomUUID()));
            List<UUID> cave = plainWalls();
            wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(List.of(
                    new AddWallsCommand.WallSegment(60, 0, 60, -200, null),
                    new AddWallsCommand.WallSegment(100, 30, 300, -200, null)), WallKind.WALL, RED));

            UUID secret = secretDoor(RED);

            assertThat(colorShown(secret)).isEqualTo(BLUE);
            assertThat(style(cave, "#00ff00")).contains(secret);
            assertThat(colorShown(secret)).isEqualTo("#00ff00");
        }

        /** The end of a corridor, with what is drawn behind it in another look: one freehand wall, or one a side. */
        @ParameterizedTest
        @ValueSource(booleans = {true, false})
        void oneThatOnlyJoinsWallsKeepsItsOwnLook_whateverIsDrawnOrRestyledAroundIt(boolean inOneStroke) {
            List<UUID> corridor = wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(List.of(
                    new AddWallsCommand.WallSegment(0, 0, 350, 0, null),
                    new AddWallsCommand.WallSegment(0, 70, 350, 70, null)), WallKind.WALL, BLUE)).stream()
                    .map(e -> e.wall().id()).toList();
            UUID end = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(350, 0, 350, 70,
                    WallKind.SECRET_DOOR, BLUE, null, UUID.randomUUID())).getFirst().wall().id();
            List<UUID> behind = wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(inOneStroke
                    ? List.of(new AddWallsCommand.WallSegment(350, 0, 350, 70, null,
                            List.of(500.0, -40.0, 600.0, 35.0, 500.0, 110.0)))
                    : List.of(new AddWallsCommand.WallSegment(350, 0, 600, 20, null, List.of(450.0, 20.0)),
                            new AddWallsCommand.WallSegment(350, 70, 600, 50, null, List.of(450.0, 50.0))),
                    WallKind.WALL, RED)).stream().map(e -> e.wall().id()).toList();
            assertThat(behind).doesNotContain(end);

            assertThat(colorShown(end)).isEqualTo(BLUE);
            for (List<UUID> restyled : List.of(corridor.subList(0, 1), corridor, behind)) {
                assertThat(style(restyled, "#00ff00")).doesNotContain(end);
                assertThat(colorShown(end)).isEqualTo(BLUE);
            }
            // Nor is a new one drawn there taken to be in the cave, though that has been cut elsewhere
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(end, UUID.randomUUID()));
            wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(520, -24, 580, 21, WallKind.DOOR, null,
                    null, UUID.randomUUID()));
            UUID anew = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(350, 0, 350, 70,
                    WallKind.SECRET_DOOR, BLUE, null, UUID.randomUUID())).getFirst().wall().id();
            assertThat(colorShown(anew)).isEqualTo(BLUE);
        }

        @Test
        void aCopyOfAnotherCampaignsWallOrOfNoneOrWithoutAPasteBelongsToNone() {
            UUID here = bent();
            ParticipantPrincipal otherGm = TestCampaign.create(sessions, members, snapshots, "Other", "Bob").gm();
            UUID otherMap = board(snapshots, otherGm, otherGm.sessionId()).maps().getFirst().id();

            assertThat(curveOfCopy(otherGm, otherMap, here, UUID.randomUUID())).isNull();
            assertThat(curveOfCopy(gm, mapId, UUID.randomUUID(), UUID.randomUUID())).isNull();
            assertThat(curveOfCopy(gm, mapId, here, null)).isNull();
            assertThat(curveOfCopy(gm, mapId, here, UUID.randomUUID())).isNotNull().isNotEqualTo(here);
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(here, UUID.randomUUID()));
            assertThat(curveOfCopy(otherGm, otherMap, here, UUID.randomUUID())).isNull();
            assertThat(curveOfCopy(gm, mapId, here, UUID.randomUUID())).isNotNull();
        }

        private UUID curveOfCopy(ParticipantPrincipal by, UUID map, UUID original, UUID pasteId) {
            return wallCommands.addWalls(by, by.sessionId(), map, new AddWallsCommand(List.of(
                    new AddWallsCommand.WallSegment(700, 700, 800, 700, null, null, original)), WallKind.WALL, null,
                    null, null, pasteId)).getFirst().wall().curve();
        }

        private List<UUID> plainWalls() {
            return walls().stream().filter(w -> w.kind() == WallKind.WALL).map(WallDto::id).toList();
        }

        private UUID secretDoor(String color) {
            return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(60, 0, 100, 30, WallKind.SECRET_DOOR,
                    color, null, UUID.randomUUID())).getFirst().wall().id();
        }

        /** The walls copied 1400 to the right as the board does: a command per kind and color. The copies. */
        private List<WallDto> paste(List<WallDto> originals, boolean doorFirst) {
            Set<UUID> before = walls().stream().map(WallDto::id).collect(Collectors.toSet());
            UUID pasteId = UUID.randomUUID();
            originals.stream().collect(Collectors.groupingBy(w -> w.kind() + "/" + w.color())).values().stream()
                    .sorted(Comparator.comparing(g -> (g.getFirst().kind() == WallKind.SECRET_DOOR) != doorFirst))
                    .forEach(group -> wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(group.stream()
                            .map(w -> new AddWallsCommand.WallSegment(w.x1() + 1400, w.y1(), w.x2() + 1400, w.y2(),
                                    UUID.randomUUID(), moved(w.bends()), w.id())).toList(),
                            group.getFirst().kind(), group.getFirst().color(), null, null, pasteId)));
            return walls().stream().filter(w -> !before.contains(w.id())).toList();
        }

        private static List<Double> moved(List<Double> bends) {
            return bends == null ? null : IntStream.range(0, bends.size())
                    .mapToObj(i -> bends.get(i) + (i % 2 == 0 ? 1400 : 0)).toList();
        }
    }

    private List<UUID> style(UUID wall, String color) {
        return style(List.of(wall), color);
    }

    private List<UUID> style(List<UUID> styled, String color) {
        return wallCommands.styleWalls(gm, sessionId, mapId, new StyleWallsCommand(styled, null, null, color))
                .stream().map(event -> event.wall().id()).toList();
    }

    /** The color the players are shown the secret door in. */
    private String colorShown(UUID door) {
        return walls().stream().filter(w -> w.id().equals(door)).findFirst().orElseThrow()
                .asPlainWallAmong(walls()).color();
    }

    @Test
    void aSecretDoorInACurveGetsTheLookOfTheWallItIsPutIn_notThatOfAPassageDrawnBefore() {
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(60, 0, 60, -200, WallKind.WALL, "#aa0000", null,
                null, WallThickness.THICK, null, null));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 300, 100, WallKind.WALL, "#123456", null,
                null, WallThickness.MEDIUM, WallCap.SQUARE, List.of(100.0, 0.0, 100.0, 100.0)));

        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(60, 0, 100, 30, WallKind.SECRET_DOOR, "#00ff00",
                null, UUID.randomUUID(), null, null, null));

        WallDto secret = walls().stream().filter(w -> w.kind() == WallKind.SECRET_DOOR).findFirst().orElseThrow();
        WallDto shown = secret.asPlainWallAmong(walls());
        assertThat(shown.color()).isEqualTo("#123456");
        assertThat(shown.thickness()).isEqualTo(WallThickness.MEDIUM);
        assertThat(shown.cap()).isEqualTo(WallCap.SQUARE);
    }

    @Test
    void countsAsItsLinesTowardTheMapsWalls() {
        List<Double> bends = IntStream.range(0, 1000).mapToObj(i -> i % 2 == 0 ? i + 1.0 : i % 4 * 10.0).toList();
        for (int i = 0; i < 3; i++) {
            wallCommands.addWall(gm, sessionId, mapId, command(WallKind.WALL, 0, 0, bends, 2000, 0, null));
        }

        // 3 x 501 lines are there; a fourth wall would make 2004
        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                command(WallKind.WALL, 0, 0, bends, 2000, 0, null)), HttpStatus.BAD_REQUEST, "wall");
    }
}
