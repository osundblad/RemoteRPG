package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand;
import se.eris.rrpg.remoterpg.dto.MoveWallsCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveStrokesCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.StyleWallsCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Fog of war rules: hidden things never reach the players, and without auto recalculation, moving PCs around
 * reveals nothing until the GM presses the button.
 */
@ApplicationTest
class FogOfWarTests {

    /** Every fog change published, the automatic recalculations' on their own thread too. */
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
    BoardSettings boardSettings;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    FogService fog;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;
    @Autowired
    ObjectImportService objectImports;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    MapObjectRepository objectRepository;
    @Autowired
    WallRepository walls;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pc;
    UUID nearNpc;
    UUID farNpc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Fog", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();

        // PC at (210,210) is explicitly activated to see 6 squares = 420 px.
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", null, 210, 210, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 6));
        nearNpc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Near goblin", null, 350, 210, "#00ff00", null, null)).token().id();
        farNpc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Far dragon", null, 1800, 1200, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(nearNpc, true));
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(farNpc, true));
    }

    private void settings(boolean fogEnabled, boolean auto) {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(fogEnabled, auto));
    }
    /** The map as the participant gets it, once the automatic fog recalculations are done (see {@link AwaitFog}). */
    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }


    /** The fog changes of the test's map published so far, once the automatic recalculations are done. */
    private List<FogChanged> fogChanges() {
        AwaitFog.done(fog);
        return recorder.changes.stream().filter(c -> c.mapId().equals(mapId)).toList();
    }

    private FogUpdate lastPlayerFogUpdate() {
        return fogChanges().stream()
                .filter(c -> c.players() != null)
                .reduce((first, second) -> second)
                .orElseThrow()
                .players()
                .fogUpdate();
    }

    /** What the players know of the map, once the automatic fog recalculations are done. */
    private FogContext known() {
        AwaitFog.done(fog);
        return fog.context(mapId);
    }

    private List<UUID> tokenIdsSeenBy(ParticipantPrincipal who) {
        return mapOf(who).tokens().stream().map(TokenDto::id).toList();
    }

    @Test
    void withoutFogPlayersSeeEverything() {
        assertThat(tokenIdsSeenBy(player)).contains(pc, nearNpc, farNpc);
        assertThat(mapOf(player).fog()).isNull();
    }

    @Test
    void enablingFogHidesWhatThePcsCannotSee() {
        settings(true, false);

        assertThat(tokenIdsSeenBy(player)).contains(pc, nearNpc).doesNotContain(farNpc);
        assertThat(tokenIdsSeenBy(gm)).contains(pc, nearNpc, farNpc);
        assertThat(mapOf(player).fog()).isNotNull();
    }

    @Test
    void theGmsPlayerViewLooksFromAPreviewPc_withoutThePlayersGainingAnything() {
        settings(true, false);
        wallCommands.recalculateFog(gm, sessionId, mapId);
        MapBoardDto before = mapOf(player);
        int changesBefore = fogChanges().size();

        // A preview PC beside the far dragon sees it, with the map's default vision (6 squares).
        MapBoardDto preview = snapshots.previewMap(gm, sessionId, mapId, 1750, 1200);

        assertThat(preview.tokens()).extracting(TokenDto::id).contains(pc, nearNpc, farNpc);
        assertThat(preview.fog().explored()).isNotEqualTo(before.fog().explored());
        // What the players know stays as it was: nothing was saved or sent.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);
        assertThat(mapOf(player).fog()).isEqualTo(before.fog());
        assertThat(fogChanges()).hasSize(changesBefore);
    }

    @Test
    void onlyTheGmPreviews_alsoAMapHiddenFromThePlayers_butNoneOfAnotherCampaign() {
        settings(true, false);
        refused(() -> snapshots.previewMap(player, sessionId, mapId, 100, 100),
                HttpStatus.FORBIDDEN, "Only the game master");
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
        assertThat(snapshots.previewMap(gm, sessionId, mapId, 1750, 1200).tokens()).extracting(TokenDto::id)
                .contains(farNpc);
        assertThat(board(snapshots, player, sessionId).maps()).isEmpty();
        UUID theirMap = TestCampaign.create(sessions, snapshots, "Another campaign").mapId();
        refused(() -> snapshots.previewMap(gm, sessionId, theirMap, 100, 100),
                HttpStatus.NOT_FOUND, "Map not found");
    }

    @Test
    void withoutFogThePreviewIsWhatThePlayersSee() {
        assertThat(snapshots.previewMap(gm, sessionId, mapId, 1750, 1200)).isEqualTo(mapOf(player));
    }

    @Test
    void hiddenNpcMovesAreNotRelayedToPlayers() {
        settings(true, false);

        BoardEvent hiddenMove = tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(farNpc, 1700, 1200, false));
        assertThat(filter.forPlayers(hiddenMove)).isNull();

        BoardEvent hiddenDrop = tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(farNpc, 1700, 1200, true));
        // Stays out of sight, but players that knew about the token are told to forget it.
        assertThat(filter.forPlayers(hiddenDrop).type()).isEqualTo(EventType.TOKEN_REMOVED);

        BoardEvent intoView = tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(farNpc, 300, 300, true));
        // Passed through, but without the character id.
        assertThat(filter.forPlayers(intoView)).isEqualTo(BoardEvent.tokenMoved(mapId, intoView.token().redacted(true), true));
    }

    @Test
    void movingPcsRevealsNothingUntilTheGmRecalculates() {
        settings(true, false);
        MapBoardDto before = mapOf(player);

        // The player walks their PC right next to the dragon...
        BoardEvent move = tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));

        // ...and learns nothing: the bitmap and the visible tokens are unchanged.
        MapBoardDto after = mapOf(player);
        assertThat(after.fog()).isEqualTo(before.fog());
        assertThat(after.tokens().stream().map(TokenDto::id)).doesNotContain(farNpc);
        assertThat(filter.forPlayers(move)).isNotNull(); // the PC itself is always known

        // The GM presses the button.
        wallCommands.recalculateFog(gm, sessionId, mapId);

        MapBoardDto revealed = mapOf(player);
        assertThat(revealed.tokens().stream().map(TokenDto::id)).contains(farNpc);
        assertThat(revealed.fog().visible()).isNotEqualTo(before.fog().visible());
    }

    @Test
    void autoRecalculateRevealsWhileMoving() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }

    /**
     * A PC moved many times in a row: the recalculations run in the background, merged, and the fog ends up as the last
     * position has it. Positions in between may be merged away, so what they would have explored is not asked for. The
     * moves stay within the burst a player's moves stopped by walls may make at once ({@code WallStopPace}).
     */
    @Test
    void manyMovesInARowEndWithTheFogOfTheLastPosition() {
        settings(true, true);

        for (int i = 0; i < 18; i++) {
            tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, i % 2 == 0 ? 1750 : 210, 1150, true));
        }
        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
        assertThat(known().visible().at(1750, 1150)).isTrue();
        assertThat(known().visible().at(210, 1150)).isFalse();
    }

    @Test
    void exploredAreasStayExploredButNpcsLeaveTheFieldOfVision() {
        settings(true, true);
        drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 3, List.of(200.0, 250.0, 260.0, 250.0)));
        assertThat(mapOf(player).strokes()).hasSize(1);

        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));

        // The goblin is out of sight again, but the drawing stays: that area has been explored.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(mapOf(player).strokes()).hasSize(1);
        FogContext known = known();
        assertThat(known.explored().at(210, 210)).isTrue();
        assertThat(known.visible().at(210, 210)).isFalse();
    }

    @Test
    void drawingsInUnexploredAreasAreHidden() {
        settings(true, false);

        BoardEvent far = drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(far)).isNull();
        assertThat(mapOf(player).strokes()).isEmpty();
        assertThat(mapOf(gm).strokes()).hasSize(1);
    }

    @Test
    void aDrawingMovedIntoUnexploredAreasIsGoneForPlayers_andOneMovedIntoSightComes() {
        settings(true, false);
        StrokeDto near = drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 4,
                List.of(210.0, 250.0, 280.0, 250.0))).stroke();

        BoardEvent away = drawingCommands.moveStrokes(gm, sessionId, mapId,
                new MoveStrokesCommand(List.of(near.id()), 1400, 800)).getFirst();
        assertThat(away.type()).isEqualTo(EventType.STROKE_UPDATED);
        BoardEvent known = filter.forPlayers(away);
        assertThat(known.type()).isEqualTo(EventType.STROKE_ERASED);
        assertThat(known.strokeId()).isEqualTo(near.id());

        BoardEvent back = drawingCommands.moveStrokes(gm, sessionId, mapId,
                new MoveStrokesCommand(List.of(near.id()), -1400, -800)).getFirst();
        assertThat(filter.forPlayers(back)).isEqualTo(back);
    }

    @Test
    void ofADrawingErasedInPartPlayersGetThePiecesInExploredAreas() {
        settings(true, false);
        drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 4,
                List.of(210.0, 250.0, 1600.0, 250.0)));

        BoardEvent split = drawingCommands.eraseAlong(gm, sessionId, mapId,
                Dtos.eraseAlong(List.of(1000.0, 250.0), 8)).getFirst();

        assertThat(split.strokes()).hasSize(2);
        BoardEvent known = filter.forPlayers(split);
        assertThat(known.strokeId()).isEqualTo(split.strokeId());
        assertThat(known.strokes()).singleElement().satisfies(s -> assertThat(s.points()[0]).isEqualTo(210));
        assertThat(mapOf(player).strokes()).isEqualTo(known.strokes());
    }

    @Test
    void ofADrawingErasedInPartOnAHiddenMapPlayersHearNothing() {
        UUID hidden = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        assertThat(filter.forPlayers(BoardEvent.strokeSplit(hidden, UUID.randomUUID(), List.of()))).isNull();
    }

    @Test
    void playerDrawingsAreNeverHiddenByFog() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));

        BoardEvent far = drawingCommands.addStroke(player, sessionId, mapId, Dtos.addStroke("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(far)).isEqualTo(far);
        assertThat(mapOf(player).strokes()).hasSize(1);
    }

    @Test
    void wallsBlockVisionAndAreKnownOnceExplored() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.WALL)).getFirst();
        BoardEvent far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1000, 100, 1000, 170, WallKind.WALL)).getFirst();

        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(filter.forPlayers(wall)).isEqualTo(wall);
        assertThat(filter.forPlayers(far)).isNull();
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(wall.wall().id(), far.wall().id());
    }

    @Test
    void aWallIsKnownOnceAPartOfItHasBeenSeen() {
        // The PC at (210,210) sees 420 px: this wall starts in sight and runs far out of it.
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(400, 100, 1600, 100, WallKind.WALL)).getFirst()
                .wall().id();

        settings(true, false);

        // The players only get the part in sight: up to x = 210 + sqrt(420² - 110²) = 615, rounded up to the end
        // of that 35 px piece of wall.
        assertThat(mapOf(player).walls()).containsExactly(
                new WallDto(wall, 400, 100, 645, 100, WallKind.WALL, false, false, null));
        assertThat(mapOf(gm).walls()).extracting(WallDto::x2).containsExactly(1600.0);

        // Seeing the other end too makes the whole wall known; the fog update sends it again, now in full.
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1400, 210, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        WallDto full = new WallDto(wall, 400, 100, 1600, 100, WallKind.WALL, false, false, null);
        assertThat(lastPlayerFogUpdate().revealedWalls()).containsExactly(full);
        assertThat(mapOf(player).walls()).containsExactly(full);
    }

    /**
     * What the PCs saw of a wall or door was seen where it lay: moved by the GM into unexplored land, it is gone for the
     * players (who knew it) until a PC looks at it where it is now.
     */
    @Test
    void aSeenWallOrDoorMovedIntoUnexploredLandIsGoneForThePlayers() {
        settings(true, false);
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(400, 100, 500, 100, WallKind.WALL)).getFirst()
                .wall().id();
        UUID door = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(300, 400, 370, 400, WallKind.DOOR)).getFirst()
                .wall().id();
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).contains(wall, door);

        List<BoardEvent> events = wallCommands.moveWalls(gm, sessionId, mapId,
                new MoveWallsCommand(List.of(wall, door), 1300, 800));

        assertThat(wallIdsSeenBy(player)).doesNotContain(wall, door);
        assertThat(events).map(filter::forPlayers).extracting(BoardEvent::type)
                .containsOnly(EventType.WALL_REMOVED).hasSize(2);
        assertThat(wallIdsSeenBy(gm)).contains(wall, door);
    }

    /**
     * A wall added with the id of a seen wall deleted before the next recalculation (the client chooses new walls' ids)
     * is not known for what was seen of the old one: in unexplored land it is unknown to the players.
     */
    @Test
    void aWallAddedWithTheIdOfASeenWallDeletedSinceIsNotKnownForIt() {
        settings(true, false);
        UUID id = UUID.randomUUID();
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(400, 100, 500, 100, WallKind.WALL, null, id));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).contains(id);
        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(id));

        BoardEvent added = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(1700, 900, 1800, 900, WallKind.WALL, null, id)).getFirst();

        assertThat(filter.forPlayers(added)).isNull();
        assertThat(wallIdsSeenBy(player)).doesNotContain(id);
    }

    /** As above, for walls added several at once. */
    @Test
    void wallsAddedTogetherWithTheIdOfASeenWallDeletedSinceAreNotKnownForIt() {
        settings(true, false);
        UUID id = UUID.randomUUID();
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(400, 100, 500, 100, WallKind.WALL, null, id));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(id));

        List<BoardEvent> added = wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(List.of(
                new AddWallsCommand.WallSegment(1700, 900, 1800, 900, id),
                new AddWallsCommand.WallSegment(1800, 900, 1800, 1000, null)), WallKind.WALL, null));

        assertThat(added).map(filter::forPlayers).containsOnlyNulls();
        assertThat(wallIdsSeenBy(player)).doesNotContain(id);
    }

    /** Walls put somewhere else by the GM (turned, or put back) are seen again only where they are now. */
    @Test
    void aSeenWallPutInUnexploredLandIsGoneForThePlayers() {
        settings(true, false);
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(400, 100, 500, 100, WallKind.WALL)).getFirst()
                .wall().id();
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).contains(wall);

        List<BoardEvent> events = wallCommands.placeWalls(gm, sessionId, mapId,
                new PlaceWallsCommand(List.of(new PlaceWallsCommand.Place(wall, 1700, 900, 1800, 900))));

        assertThat(wallIdsSeenBy(player)).doesNotContain(wall);
        assertThat(events).map(filter::forPlayers).extracting(BoardEvent::type).containsExactly(EventType.WALL_REMOVED);
    }

    /** The walls of an object moved into unexplored land go with it, and are seen again only where they are now. */
    @Test
    void theSeenWallsOfAnObjectMovedIntoUnexploredLandAreGoneForThePlayers() {
        settings(true, false);
        objectImports.importObjects(gm, sessionId, mapId, "Shed.objects.zip", new ByteArrayInputStream(ObjectsArchives.of(
                """
                [{"name":"Shed","width":4,"height":3,"walls":[{"x1":-2,"y1":-1.5,"x2":2,"y2":-1.5,"kind":"WALL"}]}]""")),
                210, 420, false);
        UUID shed = objectRepository.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).getFirst().getId();
        UUID wall = walls.findByObjectIdOrderByCreatedAt(shed).getFirst().getId();
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).contains(wall);

        List<BoardEvent> events = objectCommands.moveObject(gm, sessionId, mapId,
                new MoveObjectCommand(shed, 1700, 1100, 0, true));

        assertThat(wallIdsSeenBy(player)).doesNotContain(wall);
        assertThat(events).filteredOn(e -> e.type() == EventType.WALL_UPDATED).map(filter::forPlayers)
                .extracting(BoardEvent::type).containsExactly(EventType.WALL_REMOVED);
    }

    @Test
    void aPassageBehindAClosedSecretDoorStaysUnknown() {
        settings(true, false);
        // The PC's room has its right wall at x=280, with a secret door from y=150 to 270 and a passage behind it.
        UUID above = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 0, 280, 150, WallKind.WALL)).getFirst().wall().id();
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 150, 280, 270, WallKind.SECRET_DOOR)).getFirst()
                .wall().id();
        UUID below = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 270, 280, 560, WallKind.WALL)).getFirst().wall().id();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 150, 560, 150, WallKind.WALL));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 270, 560, 270, WallKind.WALL));

        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(above, secret, below);
    }

    @Test
    void wallsKeepTheirColorAndASecretDoorShownAsAWallKeepsItsOwn() {
        settings(true, true);
        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 0, 280, 150, WallKind.WALL, "#8B8680")).getFirst();
        UUID secret = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(280, 150, 280, 270, WallKind.SECRET_DOOR, "#8b8680")).getFirst().wall().id();

        assertThat(wall.wall().color()).isEqualTo("#8b8680");
        assertThat(mapOf(player).walls()).extracting(WallDto::color).containsOnly("#8b8680");
        assertThat(mapOf(player).walls()).filteredOn(w -> w.id().equals(secret))
                .extracting(WallDto::kind).containsExactly(WallKind.WALL);

        refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(0, 0, 70, 0, WallKind.WALL, "brown")), HttpStatus.BAD_REQUEST, "Wall color");
    }

    @Test
    void aSecretDoorShownAsAWallLooksLikeTheWallItLiesIn_whateverItWasDrawnIn() {
        settings(true, true);
        // A thick wall of the default color with round ends, and a thin black secret door with flat ends in it: as
        // drawn, the door would stand out from the wall, and so would the hatching along it.
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 0, 280, 150, WallKind.WALL, null, null,
                null, WallThickness.THICK));
        BoardEvent added = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 150, 280, 270,
                WallKind.SECRET_DOOR, "#000000", null, null, WallThickness.THIN, WallCap.BUTT)).getFirst();
        UUID secret = added.wall().id();

        assertThat(mapOf(player).walls()).filteredOn(w -> w.id().equals(secret))
                .extracting(WallDto::kind, WallDto::color, WallDto::thickness, WallDto::cap)
                .containsExactly(tuple(WallKind.WALL, null, WallThickness.THICK, WallCap.ROUND));
        // The same as it comes, live.
        assertThat(filter.forPlayers(added).wall())
                .extracting(WallDto::kind, WallDto::color, WallDto::thickness, WallDto::cap)
                .containsExactly(WallKind.WALL, null, WallThickness.THICK, WallCap.ROUND);
        // The GM sees it as it was drawn.
        assertThat(mapOf(gm).walls()).filteredOn(w -> w.id().equals(secret))
                .extracting(WallDto::kind, WallDto::color).containsExactly(tuple(WallKind.SECRET_DOOR, "#000000"));
    }

    @Test
    void aSecretDoorInNoWallLooksAsItWasDrawn() {
        settings(true, true);
        // A wall nearby, but neither in line with the door nor touching it.
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(140, 0, 140, 150, WallKind.WALL));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 300, 280, 400, WallKind.WALL));
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 150, 280, 270,
                WallKind.SECRET_DOOR, "#000000", null, null, WallThickness.THICK, WallCap.BUTT)).getFirst().wall().id();

        assertThat(mapOf(player).walls()).filteredOn(w -> w.id().equals(secret))
                .extracting(WallDto::kind, WallDto::color, WallDto::thickness, WallDto::cap)
                .containsExactly(tuple(WallKind.WALL, "#000000", WallThickness.THICK, WallCap.BUTT));
    }

    @Test
    void exploringAWallSendsItWithTheFogUpdate() {
        settings(true, false);
        UUID far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100, WallKind.WALL)).getFirst()
                .wall().id();
        assertThat(wallIdsSeenBy(player)).isEmpty();

        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1450, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactly(far);
        assertThat(lastPlayerFogUpdate().revealedWalls()).extracting(WallDto::id).containsExactly(far);
    }

    @Test
    void withoutFogPlayersAlsoSeePlainWalls() {
        // The map starts without fog, so a plain wall is shared with the players (they draw it as a black line).
        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.WALL)).getFirst();
        assertThat(filter.forPlayers(wall)).isEqualTo(wall);
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());

        BoardEvent far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100, WallKind.WALL)).getFirst();
        assertThat(filter.forPlayers(far)).isEqualTo(far);

        // Turning fog on takes the unexplored walls back from the players; the GM keeps them.
        settings(true, false);
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(wall.wall().id(), far.wall().id());

        // A wall added in unexplored territory while fog is on is not relayed to the players either.
        BoardEvent another = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1000, 100, 1000, 170, WallKind.WALL)).getFirst();
        assertThat(filter.forPlayers(another)).isNull();
    }

    @Test
    void doorsBlockOnlyWhileClosed() {
        settings(true, true);
        UUID door = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.DOOR)).getFirst()
                .wall().id();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);
    }

    @Test
    void windowsBlockOnlyWhileClosed() {
        settings(true, true);
        UUID window = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.WINDOW)).getFirst()
                .wall().id();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        BoardEvent opened = wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(window));
        assertThat(opened.wall().doorOpen()).isTrue();
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(window));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
    }

    @Test
    void playersOnlyKnowWindowsOnceTheirCenterHasBeenSeen() {
        UUID near = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 400, 210, 560, WallKind.WINDOW)).getFirst()
                .wall().id();
        UUID far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100, WallKind.WINDOW)).getFirst()
                .wall().id();

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(near).doesNotContain(far);
        assertThat(mapOf(player).walls()).extracting(WallDto::kind).containsExactly(WallKind.WINDOW);
    }

    private List<UUID> wallIdsSeenBy(ParticipantPrincipal who) {
        return mapOf(who).walls().stream().map(WallDto::id).toList();
    }

    @Test
    void playersOnlyKnowDoorsInExploredAreas() {
        UUID near = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(100, 100, 100, 300, WallKind.DOOR)).getFirst().wall().id();
        UUID far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100, WallKind.DOOR)).getFirst()
                .wall().id();
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(700, 700, 700, 800, WallKind.WALL)).getFirst().wall().id();
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far, wall); // no fog: doors and plain walls

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(near);
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(near, far, wall);

        // Exploring the far door makes it known, and the update says so.
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1500, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far);

        // Opening a known door is shown to the players; walls in unexplored territory are not.
        BoardEvent opened = wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(near));
        assertThat(filter.forPlayers(opened)).isEqualTo(opened);
        BoardEvent newWall = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1000, 100, 1000, 170, WallKind.WALL)).getFirst();
        assertThat(filter.forPlayers(newWall)).isNull();
    }

    @Test
    void aDoorIsOnlyKnownOnceItsCenterHasBeenSeen() {
        // The PC at (210,210) sees 420 px. This door's upper end is in sight, its center (210,780) is not.
        UUID longDoor = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 560, 210, 1000, WallKind.DOOR)).getFirst()
                .wall().id();
        // This one's center (210,480) is within sight.
        UUID shortDoor = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 400, 210, 560, WallKind.DOOR)).getFirst()
                .wall().id();

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(shortDoor).doesNotContain(longDoor);
    }

    @Test
    void secretDoorsAreHiddenUntilTheGmRevealsThemAndThenBehaveLikeDoors() {
        settings(true, true);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.SECRET_DOOR)).getFirst()
                .wall().id();

        // It blocks the view like a wall, and to the players it is just that: a plain wall.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(mapOf(player).walls()).containsExactly(
                new WallDto(secret, 280, 100, 280, 400, WallKind.WALL, false, false, null));
        assertThat(wallIdsSeenBy(gm)).containsExactly(secret);
        refused(() -> wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(secret)),
                HttpStatus.BAD_REQUEST, "Only doors and windows can be opened");
        refused(() -> wallCommands.revealSecretDoor(player, sessionId, mapId, new WallIdCommand(secret)),
                HttpStatus.FORBIDDEN, "Only the game master");

        // Revealed, it works as a closed door in an explored area: seen, but still blocking.
        BoardEvent revealed = wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        assertThat(revealed.wall().kind()).isEqualTo(WallKind.SECRET_DOOR); // stays secret, so it stays dashed
        assertThat(revealed.wall().revealed()).isTrue();
        assertThat(revealed.wall().doorOpen()).isFalse();
        assertThat(filter.forPlayers(revealed)).isEqualTo(revealed);
        assertThat(wallIdsSeenBy(player)).containsExactly(secret);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);
        refused(() -> wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret)),
                HttpStatus.BAD_REQUEST, "Only hidden secret doors can be revealed");
    }

    @Test
    void aWallNotDrawnAtAllStillBlocksTheView() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.WALL, "#00000000"));

        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(mapOf(player).walls()).extracting(WallDto::color).containsExactly("#00000000");
    }

    @Test
    void theGmHidesAFoundSecretDoorAgain_closed_andAPlainWallToThePlayersOnceMore() {
        settings(true, true);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.SECRET_DOOR))
                .getFirst().wall().id();
        // The players look at it (as a plain wall) before it is found. Without waiting for that, the automatic
        // recalculations after adding, revealing and opening it may run as one, with the door open: the players never
        // saw it closed, and know nothing of it once it is hidden again (aSecretDoorThePlayersOnlySawOpen_...).
        WallDto plain = new WallDto(secret, 280, 100, 280, 400, WallKind.WALL, false, false, null);
        assertThat(mapOf(player).walls()).containsExactly(plain);
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        BoardEvent hidden = wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));

        assertThat(hidden.wall().kind()).isEqualTo(WallKind.SECRET_DOOR);
        assertThat(hidden.wall().revealed()).isFalse();
        assertThat(hidden.wall().doorOpen()).isFalse();
        // To the players a plain wall again, which blocks the view once more.
        assertThat(filter.forPlayers(hidden).wall()).isEqualTo(plain);
        assertThat(mapOf(player).walls()).containsExactly(plain);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        // And it can be found again.
        assertThat(wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret)).wall().revealed())
                .isTrue();
    }

    @Test
    void aSecretDoorThePlayersOnlySawOpen_isGoneForThemWhenHidden_untilTheyLookAtItClosed() {
        settings(true, false);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.SECRET_DOOR))
                .getFirst().wall().id();
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        // Found and opened before the players looked: an open door blocks no view, so they never saw it as a wall.
        wallCommands.recalculateFog(gm, sessionId, mapId);

        BoardEvent hidden = wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));

        assertThat(filter.forPlayers(hidden)).isEqualTo(BoardEvent.wallRemoved(mapId, secret));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(mapOf(player).walls())
                .containsExactly(new WallDto(secret, 280, 100, 280, 400, WallKind.WALL, false, false, null));
    }

    @Test
    void onlyTheGmHidesSecretDoors_andOnlyFoundOnes() {
        settings(true, true);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400, WallKind.SECRET_DOOR))
                .getFirst().wall().id();
        UUID door = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(560, 100, 560, 170, WallKind.DOOR))
                .getFirst().wall().id();

        for (UUID notFound : List.of(secret, door)) {
            refused(() -> wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(notFound)),
                    HttpStatus.BAD_REQUEST, "Only found secret doors can be hidden again");
        }
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        refused(() -> wallCommands.hideSecretDoor(player, sessionId, mapId, new WallIdCommand(secret)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void aWallThePlayersKnewButKnowNothingOfAfterAChange_isGoneForThem_andOfOneTheyNeverKnewTheyHearNothing() {
        settings(true, false);
        WallDto far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100,
                WallKind.WALL)).getFirst().wall();

        assertThat(filter.forPlayers(BoardEvent.wallUpdated(mapId, far, true)))
                .isEqualTo(BoardEvent.wallRemoved(mapId, far.id()));
        assertThat(filter.forPlayers(BoardEvent.wallUpdated(mapId, far, false))).isNull();
        assertThat(filter.forPlayers(BoardEvent.wallUpdated(mapId, far))).isNull();
    }

    @Test
    void hidingAFoundSecretDoorTellsWhetherThePlayersKnewIt() {
        settings(true, false);
        // In unexplored territory: found, then hidden again, before the players knew anything of it.
        UUID far = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100,
                WallKind.SECRET_DOOR)).getFirst().wall().id();
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(far));
        BoardEvent unknown = wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(far));
        assertThat(unknown.playersKnew()).isFalse();
        assertThat(filter.forPlayers(unknown)).isNull();

        // In sight: they knew it.
        UUID near = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 100, 280, 400,
                WallKind.SECRET_DOOR)).getFirst().wall().id();
        wallCommands.recalculateFog(gm, sessionId, mapId);
        wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(near));
        assertThat(wallCommands.hideSecretDoor(gm, sessionId, mapId, new WallIdCommand(near)).playersKnew())
                .isTrue();
    }

    @Test
    void aSecretDoorRevealedInUnexploredTerritoryAppearsWhenItGetsExplored() {
        settings(true, false);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1500, 1000, 1500, 1100, WallKind.SECRET_DOOR)).getFirst()
                .wall().id();
        BoardEvent revealed = wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));

        assertThat(filter.forPlayers(revealed)).isNull();
        assertThat(wallIdsSeenBy(player)).isEmpty();

        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1450, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactly(secret);
    }

    @Test
    void aSecretDoorSeenAsAWallTurnsIntoADoorWhenFoundAndExplored() {
        settings(true, false);
        // The PC at (210,210) sees 420 px: the upper end is in sight, the center (250,780) is not.
        BoardEvent added = wallCommands.addWall(gm, sessionId, mapId,
                Dtos.addWall(250, 560, 250, 1000, WallKind.SECRET_DOOR)).getFirst();
        wallCommands.recalculateFog(gm, sessionId, mapId);
        added = BoardEvent.wallAdded(mapId, added.wall());
        UUID secret = added.wall().id();
        assertThat(filter.forPlayers(added).wall().kind()).isEqualTo(WallKind.WALL);

        // Found while its center is still unexplored, it keeps looking like a wall to the players.
        BoardEvent revealed = wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        assertThat(filter.forPlayers(revealed).wall().kind()).isEqualTo(WallKind.WALL);

        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 300, 780, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(lastPlayerFogUpdate().revealedWalls()).containsExactly(WallDto.from(walls.findById(secret).orElseThrow()));
        assertThat(mapOf(player).walls()).extracting(WallDto::kind).containsExactly(WallKind.SECRET_DOOR);
    }

    @Test
    void visionRadiusDecidesWhatIsSeen() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 0));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 30));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc, farNpc);
    }

    @Test
    void addingADormantPcDoesNotRevealItsPlacementAreaWithAutomaticFog() {
        settings(true, true);

        BoardEvent added = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Dormant", null, 1750, 1150, "#0000ff", null, null));

        assertThat(added.token().visionRadius()).isZero();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);
        assertThat(known().explored().at(1750, 1150)).isFalse();

        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(added.token().id(), 6));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
        assertThat(known().explored().at(1750, 1150)).isTrue();
    }

    @Test
    void activatingADormantPcWaitsForManualFogRecalculation() {
        settings(true, false);
        UUID dormant = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Dormant", null, 1750, 1150, "#0000ff", null, null))
                .token().id();

        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(dormant, 6));

        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);
        assertThat(known().explored().at(1750, 1150)).isFalse();

        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
        assertThat(known().explored().at(1750, 1150)).isTrue();
    }

    @Test
    void resettingExplorationHidesEverythingUntilTheGmRecalculates() {
        settings(true, false);
        // The starting spot is explored as soon as fog is turned on.
        assertThat(known().explored().at(210, 210)).isTrue();

        // Walk the PC to the far corner and reveal it: now both areas are explored.
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(known().explored().at(210, 210)).isTrue();
        assertThat(known().explored().at(1750, 1150)).isTrue();

        // Reset: the players see nothing at all until the GM recalculates.
        wallCommands.resetExploration(gm, sessionId, mapId);
        assertThat(known().explored().at(1750, 1150)).isFalse();
        assertThat(known().visible().at(1750, 1150)).isFalse();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        // Then only what the PC can see from where it stands now comes back.
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(known().explored().at(1750, 1150)).isTrue();
        assertThat(known().explored().at(210, 210)).isFalse();
        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }

    @Test
    void withAutoRecalculationResettingExplorationKeepsTheCurrentView() {
        settings(true, true);
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pc, 1750, 1150, true));
        assertThat(known().explored().at(210, 210)).isTrue();

        wallCommands.resetExploration(gm, sessionId, mapId);
        assertThat(known().explored().at(1750, 1150)).isTrue();
        assertThat(known().explored().at(210, 210)).isFalse();
    }

    @Test
    void onlyTheGmControlsFogWallsAndVision() {
        settings(true, false);

        refused(() -> wallCommands.recalculateFog(player, sessionId, mapId),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> wallCommands.resetExploration(player, sessionId, mapId),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> wallCommands.addWall(player, sessionId, mapId, Dtos.addWall(0, 0, 100, 0, WallKind.WALL)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> tokenCommands.setVision(player, sessionId, mapId, Dtos.setVision(pc, 30)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> boardSettings.updateSettings(player, sessionId, Dtos.settings(false, false, false)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void recalculatingWithoutFogIsRejected() {
        refused(() -> wallCommands.recalculateFog(gm, sessionId, mapId),
                HttpStatus.BAD_REQUEST, "Fog of war is not enabled");
        refused(() -> wallCommands.resetExploration(gm, sessionId, mapId),
                HttpStatus.BAD_REQUEST, "Fog of war is not enabled");
    }

    @Test
    void switchingFogOffRevealsEverythingAgain() {
        settings(true, false);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        settings(false, false);

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }
}
