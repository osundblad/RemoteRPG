package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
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

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Fog of war rules: hidden things never reach the players, and without auto recalculation, moving PCs around
 * reveals nothing until the GM presses the button.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@RecordApplicationEvents
class FogOfWarTests {

    @Autowired
    ApplicationEvents events;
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
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Fog", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);

        // PC at (210,210) is explicitly activated to see 6 squares = 420 px.
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 210, 210, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        nearNpc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Near goblin", null, 350, 210, "#00ff00", null, null)).token().id();
        farNpc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Far dragon", null, 1800, 1200, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(nearNpc, true));
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(farNpc, true));
    }

    private void settings(boolean fogEnabled, boolean auto) {
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(fogEnabled, auto));
    }
    /** The map as the participant gets it, once the automatic fog recalculations are done (see {@link AwaitFog}). */
    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return snapshots.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }


    private FogUpdate lastPlayerFogUpdate() {
        return events.stream(FogChanged.class)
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
        long fogChanges = events.stream(FogChanged.class).count();

        // A preview PC beside the far dragon sees it, with the map's default vision (6 squares).
        MapBoardDto preview = snapshots.previewMap(gm, sessionId, mapId, 1750, 1200);

        assertThat(preview.tokens()).extracting(TokenDto::id).contains(pc, nearNpc, farNpc);
        assertThat(preview.fog().explored()).isNotEqualTo(before.fog().explored());
        // What the players know stays as it was: nothing was saved or sent.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);
        assertThat(mapOf(player).fog()).isEqualTo(before.fog());
        assertThat(events.stream(FogChanged.class).count()).isEqualTo(fogChanges);
    }

    @Test
    void onlyTheGmPreviews_alsoAMapHiddenFromThePlayers_butNoneOfAnotherCampaign() {
        settings(true, false);
        assertThatThrownBy(() -> snapshots.previewMap(player, sessionId, mapId, 100, 100))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
        assertThat(snapshots.previewMap(gm, sessionId, mapId, 1750, 1200).tokens()).extracting(TokenDto::id)
                .contains(farNpc);
        assertThat(snapshots.snapshot(player, sessionId).maps()).isEmpty();
        assertThatThrownBy(() -> snapshots.previewMap(gm, sessionId, UUID.randomUUID(), 100, 100))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
    }

    @Test
    void withoutFogThePreviewIsWhatThePlayersSee() {
        assertThat(snapshots.previewMap(gm, sessionId, mapId, 1750, 1200)).isEqualTo(mapOf(player));
    }

    @Test
    void hiddenNpcMovesAreNotRelayedToPlayers() {
        settings(true, false);

        BoardEvent hiddenMove = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(farNpc, 1700, 1200, false));
        assertThat(filter.forPlayers(hiddenMove)).isNull();

        BoardEvent hiddenDrop = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(farNpc, 1700, 1200, true));
        // Stays out of sight, but players that knew about the token are told to forget it.
        assertThat(filter.forPlayers(hiddenDrop).type()).isEqualTo(EventType.TOKEN_REMOVED);

        BoardEvent intoView = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(farNpc, 300, 300, true));
        // Passed through, but without the character id.
        assertThat(filter.forPlayers(intoView)).isEqualTo(BoardEvent.tokenMoved(mapId, intoView.token().redacted(true), true));
    }

    @Test
    void movingPcsRevealsNothingUntilTheGmRecalculates() {
        settings(true, false);
        MapBoardDto before = mapOf(player);

        // The player walks their PC right next to the dragon...
        BoardEvent move = tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));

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

        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }

    /**
     * A PC moved many times in a row: the recalculations run in the background, merged, and the fog ends up as the last
     * position has it. Positions in between may be merged away, so what they would have explored is not asked for.
     */
    @Test
    void manyMovesInARowEndWithTheFogOfTheLastPosition() {
        settings(true, true);

        for (int i = 0; i < 30; i++) {
            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, i % 2 == 0 ? 1750 : 210, 1150, true));
        }
        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
        assertThat(known().visible().at(1750, 1150)).isTrue();
        assertThat(known().visible().at(210, 1150)).isFalse();
    }

    @Test
    void exploredAreasStayExploredButNpcsLeaveTheFieldOfVision() {
        settings(true, true);
        drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 3, List.of(200.0, 250.0, 260.0, 250.0)));
        assertThat(mapOf(player).strokes()).hasSize(1);

        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));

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

        BoardEvent far = drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(far)).isNull();
        assertThat(mapOf(player).strokes()).isEmpty();
        assertThat(mapOf(gm).strokes()).hasSize(1);
    }

    @Test
    void ofADrawingErasedInPartPlayersGetThePiecesInExploredAreas() {
        settings(true, false);
        drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 4,
                List.of(210.0, 250.0, 1600.0, 250.0)));

        BoardEvent split = drawingCommands.eraseAlong(gm, sessionId, mapId,
                new EraseAlongCommand(List.of(1000.0, 250.0), 8)).getFirst();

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
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));

        BoardEvent far = drawingCommands.addStroke(player, sessionId, mapId, new AddStrokeCommand("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(far)).isEqualTo(far);
        assertThat(mapOf(player).strokes()).hasSize(1);
    }

    @Test
    void wallsBlockVisionAndAreKnownOnceExplored() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.WALL));
        BoardEvent far = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1000, 100, 1000, 170, WallKind.WALL));

        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(filter.forPlayers(wall)).isEqualTo(wall);
        assertThat(filter.forPlayers(far)).isNull();
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(wall.wall().id(), far.wall().id());
    }

    @Test
    void aWallIsKnownOnceAPartOfItHasBeenSeen() {
        // The PC at (210,210) sees 420 px: this wall starts in sight and runs far out of it.
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(400, 100, 1600, 100, WallKind.WALL))
                .wall().id();

        settings(true, false);

        // The players only get the part in sight: up to x = 210 + sqrt(420² - 110²) = 615, rounded up to the end
        // of that 35 px piece of wall.
        assertThat(mapOf(player).walls()).containsExactly(
                new WallDto(wall, 400, 100, 645, 100, WallKind.WALL, false, false, null));
        assertThat(mapOf(gm).walls()).extracting(WallDto::x2).containsExactly(1600.0);

        // Seeing the other end too makes the whole wall known; the fog update sends it again, now in full.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1400, 210, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        WallDto full = new WallDto(wall, 400, 100, 1600, 100, WallKind.WALL, false, false, null);
        assertThat(lastPlayerFogUpdate().revealedWalls()).containsExactly(full);
        assertThat(mapOf(player).walls()).containsExactly(full);
    }

    @Test
    void aPassageBehindAClosedSecretDoorStaysUnknown() {
        settings(true, false);
        // The PC's room has its right wall at x=280, with a secret door from y=150 to 270 and a passage behind it.
        UUID above = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 0, 280, 150, WallKind.WALL)).wall().id();
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 150, 280, 270, WallKind.SECRET_DOOR))
                .wall().id();
        UUID below = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 270, 280, 560, WallKind.WALL)).wall().id();
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 150, 560, 150, WallKind.WALL));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 270, 560, 270, WallKind.WALL));

        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(above, secret, below);
    }

    @Test
    void wallsKeepTheirColorAndASecretDoorShownAsAWallKeepsItsOwn() {
        settings(true, true);
        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(280, 0, 280, 150, WallKind.WALL, "#8B8680"));
        UUID secret = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(280, 150, 280, 270, WallKind.SECRET_DOOR, "#8b8680")).wall().id();

        assertThat(wall.wall().color()).isEqualTo("#8b8680");
        assertThat(mapOf(player).walls()).extracting(WallDto::color).containsOnly("#8b8680");
        assertThat(mapOf(player).walls()).filteredOn(w -> w.id().equals(secret))
                .extracting(WallDto::kind).containsExactly(WallKind.WALL);

        assertThatThrownBy(() -> wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(0, 0, 70, 0, WallKind.WALL, "brown")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void exploringAWallSendsItWithTheFogUpdate() {
        settings(true, false);
        UUID far = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL))
                .wall().id();
        assertThat(wallIdsSeenBy(player)).isEmpty();

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1450, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactly(far);
        assertThat(lastPlayerFogUpdate().revealedWalls()).extracting(WallDto::id).containsExactly(far);
    }

    @Test
    void withoutFogPlayersAlsoSeePlainWalls() {
        // The map starts without fog, so a plain wall is shared with the players (they draw it as a black line).
        BoardEvent wall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.WALL));
        assertThat(filter.forPlayers(wall)).isEqualTo(wall);
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());

        BoardEvent far = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WALL));
        assertThat(filter.forPlayers(far)).isEqualTo(far);

        // Turning fog on takes the unexplored walls back from the players; the GM keeps them.
        settings(true, false);
        assertThat(wallIdsSeenBy(player)).containsExactly(wall.wall().id());
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(wall.wall().id(), far.wall().id());

        // A wall added in unexplored territory while fog is on is not relayed to the players either.
        BoardEvent another = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1000, 100, 1000, 170, WallKind.WALL));
        assertThat(filter.forPlayers(another)).isNull();
    }

    @Test
    void doorsBlockOnlyWhileClosed() {
        settings(true, true);
        UUID door = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.DOOR))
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
        UUID window = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.WINDOW))
                .wall().id();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        BoardEvent opened = wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(window));
        assertThat(opened.wall().doorOpen()).isTrue();
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(window));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
    }

    @Test
    void playersOnlyKnowWindowsOnceTheirCentreHasBeenSeen() {
        UUID near = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(210, 400, 210, 560, WallKind.WINDOW))
                .wall().id();
        UUID far = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.WINDOW))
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
        UUID near = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(100, 100, 100, 300, WallKind.DOOR)).wall().id();
        UUID far = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.DOOR))
                .wall().id();
        UUID wall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(700, 700, 700, 800, WallKind.WALL)).wall().id();
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far, wall); // no fog: doors and plain walls

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(near);
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(near, far, wall);

        // Exploring the far door makes it known, and the update says so.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1500, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far);

        // Opening a known door is shown to the players; walls in unexplored territory are not.
        BoardEvent opened = wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(near));
        assertThat(filter.forPlayers(opened)).isEqualTo(opened);
        BoardEvent newWall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1000, 100, 1000, 170, WallKind.WALL));
        assertThat(filter.forPlayers(newWall)).isNull();
    }

    @Test
    void aDoorIsOnlyKnownOnceItsCentreHasBeenSeen() {
        // The PC at (210,210) sees 420 px. This door's upper end is in sight, its centre (210,780) is not.
        UUID longDoor = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(210, 560, 210, 1000, WallKind.DOOR))
                .wall().id();
        // This one's centre (210,480) is within sight.
        UUID shortDoor = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(210, 400, 210, 560, WallKind.DOOR))
                .wall().id();

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(shortDoor).doesNotContain(longDoor);
    }

    @Test
    void secretDoorsAreHiddenUntilTheGmRevealsThemAndThenBehaveLikeDoors() {
        settings(true, true);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 100, 280, 400, WallKind.SECRET_DOOR))
                .wall().id();

        // It blocks the view like a wall, and to the players it is just that: a plain wall.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(mapOf(player).walls()).containsExactly(
                new WallDto(secret, 280, 100, 280, 400, WallKind.WALL, false, false, null));
        assertThat(wallIdsSeenBy(gm)).containsExactly(secret);
        assertThatThrownBy(() -> wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> wallCommands.revealSecretDoor(player, sessionId, mapId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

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
        assertThatThrownBy(() -> wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void aSecretDoorRevealedInUnexploredTerritoryAppearsWhenItGetsExplored() {
        settings(true, false);
        UUID secret = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.SECRET_DOOR))
                .wall().id();
        BoardEvent revealed = wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));

        assertThat(filter.forPlayers(revealed)).isNull();
        assertThat(wallIdsSeenBy(player)).isEmpty();

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1450, 1050, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(wallIdsSeenBy(player)).containsExactly(secret);
    }

    @Test
    void aSecretDoorSeenAsAWallTurnsIntoADoorWhenFoundAndExplored() {
        settings(true, false);
        // The PC at (210,210) sees 420 px: the upper end is in sight, the centre (250,780) is not.
        BoardEvent added = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(250, 560, 250, 1000, WallKind.SECRET_DOOR));
        wallCommands.recalculateFog(gm, sessionId, mapId);
        added = BoardEvent.wallAdded(mapId, added.wall());
        UUID secret = added.wall().id();
        assertThat(filter.forPlayers(added).wall().kind()).isEqualTo(WallKind.WALL);

        // Found while its centre is still unexplored, it keeps looking like a wall to the players.
        BoardEvent revealed = wallCommands.revealSecretDoor(gm, sessionId, mapId, new WallIdCommand(secret));
        assertThat(filter.forPlayers(revealed).wall().kind()).isEqualTo(WallKind.WALL);

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 300, 780, true));
        wallCommands.recalculateFog(gm, sessionId, mapId);

        assertThat(lastPlayerFogUpdate().revealedWalls()).containsExactly(WallDto.from(walls.findById(secret).orElseThrow()));
        assertThat(mapOf(player).walls()).extracting(WallDto::kind).containsExactly(WallKind.SECRET_DOOR);
    }

    @Test
    void visionRadiusDecidesWhatIsSeen() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 0));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 30));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc, farNpc);
    }

    @Test
    void addingADormantPcDoesNotRevealItsPlacementAreaWithAutomaticFog() {
        settings(true, true);

        BoardEvent added = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Dormant", null, 1750, 1150, "#0000ff", null, null));

        assertThat(added.token().visionRadius()).isZero();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);
        assertThat(known().explored().at(1750, 1150)).isFalse();

        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(added.token().id(), 6));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
        assertThat(known().explored().at(1750, 1150)).isTrue();
    }

    @Test
    void activatingADormantPcWaitsForManualFogRecalculation() {
        settings(true, false);
        UUID dormant = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Dormant", null, 1750, 1150, "#0000ff", null, null))
                .token().id();

        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(dormant, 6));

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
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));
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
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 1750, 1150, true));
        assertThat(known().explored().at(210, 210)).isTrue();

        wallCommands.resetExploration(gm, sessionId, mapId);
        assertThat(known().explored().at(1750, 1150)).isTrue();
        assertThat(known().explored().at(210, 210)).isFalse();
    }

    @Test
    void onlyTheGmControlsFogWallsAndVision() {
        settings(true, false);

        assertThatThrownBy(() -> wallCommands.recalculateFog(player, sessionId, mapId)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThatThrownBy(() -> wallCommands.resetExploration(player, sessionId, mapId)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThatThrownBy(() -> wallCommands.addWall(player, sessionId, mapId, new AddWallCommand(0, 0, 100, 0, WallKind.WALL)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.setVision(player, sessionId, mapId, new SetVisionCommand(pc, 30)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> boardSettings.updateSettings(player, sessionId, new SessionSettings(false, false, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void recalculatingWithoutFogIsRejected() {
        assertThatThrownBy(() -> wallCommands.recalculateFog(gm, sessionId, mapId)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
        assertThatThrownBy(() -> wallCommands.resetExploration(gm, sessionId, mapId)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
    }

    @Test
    void switchingFogOffRevealsEverythingAgain() {
        settings(true, false);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        settings(false, false);

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }
}
