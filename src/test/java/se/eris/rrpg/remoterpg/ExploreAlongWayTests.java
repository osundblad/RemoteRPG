package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.KnownWallDto;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * While the fog follows the PCs by itself, what a PC sees on its way is explored too: here a corridor along the top of
 * the board, with a door in its lower wall halfway, which neither end of the corridor sees through.
 */
@ApplicationTest
class ExploreAlongWayTests {

    private static final double START_X = 210;
    private static final double END_X = 1820;
    /** The middle of the corridor, which the PC walks along. */
    private static final double Y = 210;
    /** The middle of the doorway, and a spot in the room below it. */
    private static final double DOOR_X = 1015;
    private static final double ROOM_Y = 400;

    @Autowired
    FogChangeRecorder recorder;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    MapService maps;
    @Autowired
    FogService fog;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pc;
    UUID door;
    UUID leftWall;
    UUID rightWall;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Corridor", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.FREE));
        leftWall = wall(0, 980, WallKind.WALL);
        door = wall(980, 1050, WallKind.DOOR);
        rightWall = wall(1050, 2100, WallKind.WALL);
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", null, START_X, Y, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
    }

    private UUID wall(double fromX, double toX, WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(fromX, 280, toX, 280, kind)).getFirst().wall()
                .id();
    }

    private void openDoor() {
        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
    }

    private void move(ParticipantPrincipal who, double x, double y, BoardPoint... waypoints) {
        tokenCommands.moveToken(who, sessionId, mapId,
                new MoveTokenCommand(pc, x, y, null, true, List.of(waypoints)));
    }

    private FogContext known() {
        AwaitFog.done(fog);
        return fog.context(mapId);
    }

    private boolean roomExplored() {
        return known().explored().at(DOOR_X, ROOM_Y);
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return board(snapshots, who, sessionId).maps().getFirst();
    }

    @Test
    void aPcMovedPastAnOpenDoorExploresTheRoomBehindIt_whichIsNotInView() {
        openDoor();

        move(player, END_X, Y);

        assertThat(roomExplored()).isTrue();
        assertThat(known().visible().at(DOOR_X, ROOM_Y)).isFalse();
        assertThat(known().visible().at(END_X, Y)).isTrue();
    }

    @Test
    void aClosedDoorKeepsTheRoomUnknown_whileTheCorridorIsExplored() {
        move(player, END_X, Y);

        assertThat(known().explored().at(DOOR_X, Y)).isTrue();
        assertThat(roomExplored()).isFalse();
    }

    @Test
    void anNpcPassedOnTheWayIsNotShown() {
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Goblin", null, DOOR_X, ROOM_Y, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin, true));
        openDoor();

        move(player, END_X, Y);

        assertThat(roomExplored()).isTrue();
        assertThat(mapOf(player).tokens()).extracting(TokenDto::id).containsExactly(pc);
        assertThat(recorder.changes.stream().filter(c -> c.mapId().equals(mapId)).map(FogChanged::players)
                .flatMap(e -> e.fogUpdate().revealedTokens().stream())).extracting(TokenDto::id)
                .doesNotContain(goblin);
    }

    @Test
    void withTheOptionOffOnlyWhereThePcLandsIsExplored_andItIsOnUnlessTurnedOff() {
        openDoor();
        assertThat(mapOf(gm).exploreAlongWay()).isTrue();

        assertThat(maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true, false)).map()
                .exploreAlongWay()).isFalse();
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true)); // says nothing of it
        move(player, END_X, Y);

        assertThat(mapOf(gm).exploreAlongWay()).isFalse();
        assertThat(known().explored().at(END_X, Y)).isTrue();
        assertThat(known().explored().at(DOOR_X, Y)).isFalse();
    }

    @Test
    void withoutAutoUpdateAWayIsNotRemembered() {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        openDoor();
        move(player, END_X, Y);

        fog.recalculateNow(mapId);
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));

        assertThat(roomExplored()).isFalse();
    }

    @ParameterizedTest
    @EnumSource(value = WallKind.class, names = {"WALL", "DOOR", "SECRET_DOOR", "WINDOW"})
    void aWayThroughAWallExploresNothingButWhereItLands_notEvenTheLegsBeforeIt(WallKind kind) {
        openDoor();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 0, 1500, 280, kind));

        move(gm, END_X, Y, new BoardPoint(DOOR_X, Y));

        assertThat(known().explored().at(END_X, Y)).isTrue();
        assertThat(known().explored().at(DOOR_X, Y)).isFalse();
        assertThat(roomExplored()).isFalse();
    }

    @Test
    void aPlayersWayThroughAWallExploresNothingEither_whereWallsDoNotStopTokens() {
        maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(false, null));
        openDoor();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 0, 1500, 280, WallKind.WALL));

        move(player, END_X, Y);

        assertThat(known().explored().at(END_X, Y)).isTrue();
        assertThat(roomExplored()).isFalse();
    }

    @Test
    void aWayStoppedByAWallExploresAsFarAsItGot() {
        openDoor();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 0, 1500, 280, WallKind.WALL));

        move(player, END_X, Y);

        assertThat(roomExplored()).isTrue();
        assertThat(known().explored().at(END_X, Y)).isFalse();
    }

    @Test
    void theWayGoesByTheWaypoints() {
        openDoor();

        // Down through the doorway and back up, then on: straight, no leg of it meets a wall.
        move(gm, START_X, 100, new BoardPoint(DOOR_X, Y), new BoardPoint(DOOR_X, 500), new BoardPoint(DOOR_X, Y));

        assertThat(known().explored().at(DOOR_X, 850)).isTrue();
    }

    @Test
    void aTokenPlacedRatherThanWalkedExploresNothingOnItsWay_norDoesOneThatEndsWhereItStarted() {
        openDoor();

        tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(pc, END_X, Y, null, true, null, null, true));
        assertThat(roomExplored()).isFalse();

        move(gm, END_X, Y, new BoardPoint(DOOR_X, Y));
        assertThat(roomExplored()).isFalse();
    }

    @Test
    void everyOneOfManyMovesInARowIsExploredAlong() {
        openDoor();

        for (int i = 1; i <= 15; i++) {
            move(player, START_X + (END_X - START_X) * i / 15, Y);
        }

        assertThat(roomExplored()).isTrue();
        for (double x = START_X; x <= END_X; x += 70) {
            assertThat(known().explored().at(x, Y)).as("the corridor at %s", x).isTrue();
        }
    }

    @Test
    void aBlindPcAndAnNpcExploreNothing() {
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 0));
        openDoor();
        move(player, END_X, Y);
        UUID scout = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Scout", null, START_X, Y, "#00ff00", null, null)).token().id();
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(scout, END_X, Y, true));

        assertThat(roomExplored()).isFalse();
    }

    @Test
    void onADarkMapThePcSeesByTheLightItCarriesAlong_andByNoneWithoutOne() {
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#000000", false, 100));
        openDoor();
        move(player, END_X, Y);
        assertThat(known().explored().at(DOOR_X, Y)).isFalse();

        tokenCommands.setLight(gm, sessionId, mapId,
                new SetTokenLightCommand(pc, new Light(4, "#ffaa33", 1, true, true)));
        move(player, START_X, Y);

        assertThat(roomExplored()).isTrue();
        assertThat(known().visible().at(DOOR_X, Y)).isFalse();
    }

    @Test
    void onADarkMapThePcSeesWhatOtherLightsShineOnOnTheWay() {
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#000000", false, 100));
        UUID lantern = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Lantern", null, DOOR_X, ROOM_Y, "#00ff00", null, null)).token().id();
        tokenCommands.setLight(gm, sessionId, mapId,
                new SetTokenLightCommand(lantern, new Light(1, "#ffaa33", 1, true, true)));
        openDoor();

        move(player, END_X, Y);

        assertThat(roomExplored()).isTrue();
        assertThat(known().explored().at(700, Y)).isFalse(); // the dark corridor
    }

    @Test
    void theExploredAreasResetWithAutoUpdateAreNotExploredAgainByAWayGoneBefore() {
        openDoor();
        move(player, END_X, Y);
        assertThat(roomExplored()).isTrue();

        fog.resetExploration(mapId);
        openDoor(); // closed again: worked out anew

        assertThat(roomExplored()).isFalse();
    }

    @Test
    void theGmIsToldWhatThePlayersKnowOfTheWalls_andThePlayersAreNot() {
        assertThat(mapOf(gm).fog().knownWalls()).extracting(KnownWallDto::id).containsExactly(leftWall);
        assertThat(mapOf(gm).fog().knownWalls().getFirst().from()).isZero();
        assertThat(mapOf(gm).fog().knownWalls().getFirst().to()).isBetween(0.4, 0.8);

        move(player, END_X, Y);

        assertThat(mapOf(gm).fog().knownWalls()).extracting(KnownWallDto::id)
                .containsExactlyInAnyOrder(leftWall, door, rightWall);
        assertThat(mapOf(gm).fog().knownWalls()).filteredOn(w -> w.id().equals(door)).singleElement()
                .isEqualTo(new KnownWallDto(door, 0, 1));
        FogChanged last = recorder.changes.stream().filter(c -> c.mapId().equals(mapId)).reduce((_, c) -> c)
                .orElseThrow();
        assertThat(last.gm().fogUpdate().fog().knownWalls()).isEqualTo(mapOf(gm).fog().knownWalls());
        assertThat(last.players().fogUpdate().fog().knownWalls()).isNull();
        assertThat(mapOf(player).fog().knownWalls()).isNull();
        assertThat(board(snapshots, gm, sessionId, true).maps().getFirst().fog().knownWalls()).isNull();
    }

    /** The campaign waits for the exploring: by a strong light among very many walls it is cut short. */
    @Test
    void aLongWayByAStrongLightAmongVeryManyWallsKeepsNobodyWaiting() {
        Random random = new Random(7);
        for (int batch = 0; batch < 19; batch++) {
            List<AddWallsCommand.WallSegment> segments = new ArrayList<>();
            for (int i = 0; i < 100; i++) {
                double x = random.nextDouble() * 1_900;
                double y = (i % 2 == 0 ? 0 : 1_100) + random.nextDouble() * 850;
                segments.add(Dtos.wallSegment(x, y, x + 20, y + 25));
            }
            wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(segments, WallKind.WALL, null));
        }
        move(gm, 50, 1_000);
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 30));
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#000000", false, 0));
        tokenCommands.setLight(player, sessionId, mapId,
                new SetTokenLightCommand(pc, new Light(30, "#ffaa33", 1, true, true)));
        AwaitFog.done(fog);
        BoardPoint[] zigzag = IntStream.range(0, 32)
                .mapToObj(i -> new BoardPoint(i % 2 == 0 ? 1_900 : 50, 1_000 + i % 7)).toArray(BoardPoint[]::new);

        long started = System.nanoTime();
        move(player, 60, 1_003, zigzag);
        AwaitFog.done(fog);
        Duration took = Duration.ofNanos(System.nanoTime() - started);
        System.out.printf("A long way by a strong light among 1900 walls: %d ms%n", took.toMillis());

        assertThat(took).isLessThan(Duration.ofMillis(1_000));
    }
}
