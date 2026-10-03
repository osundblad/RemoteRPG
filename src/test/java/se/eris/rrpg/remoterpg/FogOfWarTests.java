package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.FogService;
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
class FogOfWarTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    FogService fog;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID pc;
    UUID nearNpc;
    UUID farNpc;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Fog", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice")).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);

        // PC at (210,210) sees 6 squares = 420 px.
        pc = board.addToken(gm, sessionId,
                new AddTokenCommand(TokenType.PC, "Alice", 210, 210, "#ff0000", player.participantId(), null))
                .token().id();
        nearNpc = board.addToken(gm, sessionId,
                new AddTokenCommand(TokenType.NPC, "Near goblin", 350, 210, "#00ff00", null, null)).token().id();
        farNpc = board.addToken(gm, sessionId,
                new AddTokenCommand(TokenType.NPC, "Far dragon", 1800, 1200, "#00ff00", null, null)).token().id();
    }

    private void settings(boolean fogEnabled, boolean auto) {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false, fogEnabled, auto));
    }

    private List<UUID> tokenIdsSeenBy(ParticipantPrincipal who) {
        return sessions.snapshot(who, sessionId).tokens().stream().map(TokenDto::id).toList();
    }

    @Test
    void withoutFogPlayersSeeEverything() {
        assertThat(tokenIdsSeenBy(player)).contains(pc, nearNpc, farNpc);
        assertThat(sessions.snapshot(player, sessionId).fog()).isNull();
    }

    @Test
    void enablingFogHidesWhatThePcsCannotSee() {
        settings(true, false);

        assertThat(tokenIdsSeenBy(player)).contains(pc, nearNpc).doesNotContain(farNpc);
        assertThat(tokenIdsSeenBy(gm)).contains(pc, nearNpc, farNpc);
        assertThat(sessions.snapshot(player, sessionId).fog()).isNotNull();
    }

    @Test
    void hiddenNpcMovesAreNotRelayedToPlayers() {
        settings(true, false);

        BoardEvent hiddenMove = board.moveToken(gm, sessionId, new MoveTokenCommand(farNpc, 1700, 1200, false));
        assertThat(filter.forPlayers(sessionId, hiddenMove)).isNull();

        BoardEvent hiddenDrop = board.moveToken(gm, sessionId, new MoveTokenCommand(farNpc, 1700, 1200, true));
        // Stays out of sight, but players that knew about the token are told to forget it.
        assertThat(filter.forPlayers(sessionId, hiddenDrop).type()).isEqualTo(EventType.TOKEN_REMOVED);

        BoardEvent intoView = board.moveToken(gm, sessionId, new MoveTokenCommand(farNpc, 300, 300, true));
        assertThat(filter.forPlayers(sessionId, intoView)).isEqualTo(intoView);
    }

    @Test
    void movingPcsRevealsNothingUntilTheGmRecalculates() {
        settings(true, false);
        BoardSnapshot before = sessions.snapshot(player, sessionId);

        // The player walks their PC right next to the dragon...
        BoardEvent move = board.moveToken(player, sessionId, new MoveTokenCommand(pc, 1750, 1150, true));

        // ...and learns nothing: the bitmap and the visible tokens are unchanged.
        BoardSnapshot after = sessions.snapshot(player, sessionId);
        assertThat(after.fog()).isEqualTo(before.fog());
        assertThat(after.tokens().stream().map(TokenDto::id)).doesNotContain(farNpc);
        assertThat(filter.forPlayers(sessionId, move)).isNotNull(); // the PC itself is always known

        // The GM presses the button.
        board.recalculateFog(gm, sessionId);

        BoardSnapshot revealed = sessions.snapshot(player, sessionId);
        assertThat(revealed.tokens().stream().map(TokenDto::id)).contains(farNpc);
        assertThat(revealed.fog().visible()).isNotEqualTo(before.fog().visible());
    }

    @Test
    void autoRecalculateRevealsWhileMoving() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        board.moveToken(player, sessionId, new MoveTokenCommand(pc, 1750, 1150, true));

        assertThat(tokenIdsSeenBy(player)).contains(farNpc);
    }

    @Test
    void exploredAreasStayExploredButNpcsLeaveTheFieldOfVision() {
        settings(true, true);
        board.addStroke(gm, sessionId, new AddStrokeCommand("#000000", 3, List.of(200.0, 250.0, 260.0, 250.0)));
        assertThat(sessions.snapshot(player, sessionId).strokes()).hasSize(1);

        board.moveToken(player, sessionId, new MoveTokenCommand(pc, 1750, 1150, true));

        // The goblin is out of sight again, but the drawing stays: that area has been explored.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(sessions.snapshot(player, sessionId).strokes()).hasSize(1);
        FogContext known = fog.context(sessionId);
        assertThat(known.explored().at(210, 210)).isTrue();
        assertThat(known.visible().at(210, 210)).isFalse();
    }

    @Test
    void drawingsInUnexploredAreasAreHidden() {
        settings(true, false);

        BoardEvent far = board.addStroke(gm, sessionId, new AddStrokeCommand("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(sessionId, far)).isNull();
        assertThat(sessions.snapshot(player, sessionId).strokes()).isEmpty();
        assertThat(sessions.snapshot(gm, sessionId).strokes()).hasSize(1);
    }

    @Test
    void playerDrawingsAreNeverHiddenByFog() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, true, true, false));

        BoardEvent far = board.addStroke(player, sessionId, new AddStrokeCommand("#000000", 3,
                List.of(1500.0, 1000.0, 1600.0, 1000.0)));

        assertThat(filter.forPlayers(sessionId, far)).isEqualTo(far);
        assertThat(sessions.snapshot(player, sessionId).strokes()).hasSize(1);
    }

    @Test
    void wallsBlockVisionAndAreOnlyKnownToTheGm() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        BoardEvent wall = board.addWall(gm, sessionId, new AddWallCommand(280, 100, 280, 400, WallKind.WALL));

        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(filter.forPlayers(sessionId, wall)).isNull();
        assertThat(sessions.snapshot(player, sessionId).walls()).isEmpty();
        assertThat(sessions.snapshot(gm, sessionId).walls()).hasSize(1);
    }

    @Test
    void doorsBlockOnlyWhileClosed() {
        settings(true, true);
        UUID door = board.addWall(gm, sessionId, new AddWallCommand(280, 100, 280, 400, WallKind.DOOR))
                .wall().id();
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        board.toggleDoor(gm, sessionId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);

        board.toggleDoor(gm, sessionId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        board.removeWall(gm, sessionId, new WallIdCommand(door));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);
    }

    private List<UUID> wallIdsSeenBy(ParticipantPrincipal who) {
        return sessions.snapshot(who, sessionId).walls().stream().map(WallDto::id).toList();
    }

    @Test
    void playersOnlyKnowDoorsInExploredAreas() {
        UUID near = board.addWall(gm, sessionId, new AddWallCommand(100, 100, 100, 300, WallKind.DOOR)).wall().id();
        UUID far = board.addWall(gm, sessionId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.DOOR))
                .wall().id();
        UUID wall = board.addWall(gm, sessionId, new AddWallCommand(700, 700, 700, 800, WallKind.WALL)).wall().id();
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far); // no fog: all doors, never walls

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(near);
        assertThat(wallIdsSeenBy(gm)).containsExactlyInAnyOrder(near, far, wall);

        // Exploring the far door makes it known, and the update says so.
        board.moveToken(gm, sessionId, new MoveTokenCommand(pc, 1500, 1050, true));
        board.recalculateFog(gm, sessionId);
        assertThat(wallIdsSeenBy(player)).containsExactlyInAnyOrder(near, far);

        // Opening a known door is shown to the players; walls never are.
        BoardEvent opened = board.toggleDoor(gm, sessionId, new WallIdCommand(near));
        assertThat(filter.forPlayers(sessionId, opened)).isEqualTo(opened);
        BoardEvent newWall = board.addWall(gm, sessionId, new AddWallCommand(0, 0, 0, 70, WallKind.WALL));
        assertThat(filter.forPlayers(sessionId, newWall)).isNull();
    }

    @Test
    void aDoorIsOnlyKnownOnceItsCentreHasBeenSeen() {
        // The PC at (210,210) sees 420 px. This door's upper end is in sight, its centre (210,780) is not.
        UUID longDoor = board.addWall(gm, sessionId, new AddWallCommand(210, 560, 210, 1000, WallKind.DOOR))
                .wall().id();
        // This one's centre (210,480) is within sight.
        UUID shortDoor = board.addWall(gm, sessionId, new AddWallCommand(210, 400, 210, 560, WallKind.DOOR))
                .wall().id();

        settings(true, false);

        assertThat(wallIdsSeenBy(player)).containsExactly(shortDoor).doesNotContain(longDoor);
    }

    @Test
    void secretDoorsAreHiddenUntilTheGmRevealsThemAndThenBehaveLikeDoors() {
        settings(true, true);
        UUID secret = board.addWall(gm, sessionId, new AddWallCommand(280, 100, 280, 400, WallKind.SECRET_DOOR))
                .wall().id();

        // It blocks the view like a wall, and the players know nothing about it.
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);
        assertThat(wallIdsSeenBy(player)).isEmpty();
        assertThat(wallIdsSeenBy(gm)).containsExactly(secret);
        assertThatThrownBy(() -> board.toggleDoor(gm, sessionId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.revealSecretDoor(player, sessionId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        // Revealed, it works as a closed door in an explored area: seen, but still blocking.
        BoardEvent revealed = board.revealSecretDoor(gm, sessionId, new WallIdCommand(secret));
        assertThat(revealed.wall().kind()).isEqualTo(WallKind.SECRET_DOOR); // stays secret, so it stays dashed
        assertThat(revealed.wall().revealed()).isTrue();
        assertThat(revealed.wall().doorOpen()).isFalse();
        assertThat(filter.forPlayers(sessionId, revealed)).isEqualTo(revealed);
        assertThat(wallIdsSeenBy(player)).containsExactly(secret);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        board.toggleDoor(gm, sessionId, new WallIdCommand(secret));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc);
        assertThatThrownBy(() -> board.revealSecretDoor(gm, sessionId, new WallIdCommand(secret)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void aSecretDoorRevealedInUnexploredTerritoryAppearsWhenItGetsExplored() {
        settings(true, false);
        UUID secret = board.addWall(gm, sessionId, new AddWallCommand(1500, 1000, 1500, 1100, WallKind.SECRET_DOOR))
                .wall().id();
        BoardEvent revealed = board.revealSecretDoor(gm, sessionId, new WallIdCommand(secret));

        assertThat(filter.forPlayers(sessionId, revealed)).isNull();
        assertThat(wallIdsSeenBy(player)).isEmpty();

        board.moveToken(gm, sessionId, new MoveTokenCommand(pc, 1450, 1050, true));
        board.recalculateFog(gm, sessionId);

        assertThat(wallIdsSeenBy(player)).containsExactly(secret);
    }

    @Test
    void visionRadiusDecidesWhatIsSeen() {
        settings(true, true);
        assertThat(tokenIdsSeenBy(player)).doesNotContain(farNpc);

        board.setVision(gm, sessionId, new SetVisionCommand(pc, 0));
        assertThat(tokenIdsSeenBy(player)).doesNotContain(nearNpc);

        board.setVision(gm, sessionId, new SetVisionCommand(pc, 30));
        assertThat(tokenIdsSeenBy(player)).contains(nearNpc, farNpc);
    }

    @Test
    void onlyTheGmControlsFogWallsAndVision() {
        settings(true, false);

        assertThatThrownBy(() -> board.recalculateFog(player, sessionId)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThatThrownBy(() -> board.addWall(player, sessionId, new AddWallCommand(0, 0, 100, 0, WallKind.WALL)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.setVision(player, sessionId, new SetVisionCommand(pc, 30)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.updateSettings(player, sessionId, new SessionSettings(false, false, false, false, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void recalculatingWithoutFogIsRejected() {
        assertThatThrownBy(() -> board.recalculateFog(gm, sessionId)).isInstanceOf(ResponseStatusException.class)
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
