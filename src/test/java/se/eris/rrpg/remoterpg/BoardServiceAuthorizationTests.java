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
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;

import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BoardServiceAuthorizationTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID mapId;
    UUID pcToken;
    UUID npcToken;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Test campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        player = joinAs(gmInfo.joinCode(), "Alice");
        otherPlayer = joinAs(gmInfo.joinCode(), "Bob");

        pcToken = board.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
        npcToken = board.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 50, 50, "#00ff00", null, null)).token().id();
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        return sessions.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = sessions.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void playerPermissionsAreEnabledByDefault() {
        SessionSettings settings = sessions.snapshot(gm, sessionId).settings();

        assertThat(settings.playersMoveAnyPc()).isTrue();
        assertThat(settings.playersAddTokens()).isTrue();
        assertThat(settings.playersDraw()).isTrue();
    }

    @Test
    void newlyCreatedPcsStartWithoutVision() {
        assertThat(mapOf(gm).tokens())
                .filteredOn(token -> token.id().equals(pcToken))
                .singleElement()
                .satisfies(token -> assertThat(token.visionRadius()).isZero());
    }

    @Test
    void playerCanMoveOwnPcToken() {
        BoardEvent event = board.moveToken(player, sessionId, mapId, new MoveTokenCommand(pcToken, 20, 30, true));

        assertThat(event.token().x()).isEqualTo(20);
        assertThat(event.token().y()).isEqualTo(30);
        assertThat(mapOf(player).tokens())
                .anySatisfy(t -> {
                    assertThat(t.id()).isEqualTo(pcToken);
                    assertThat(t.x()).isEqualTo(20);
                });
    }

    @Test
    void inFlightMovesAreNotPersisted() {
        board.moveToken(player, sessionId, mapId, new MoveTokenCommand(pcToken, 99, 99, false));

        assertThat(mapOf(player).tokens())
                .filteredOn(t -> t.id().equals(pcToken))
                .singleElement()
                .satisfies(t -> assertThat(t.x()).isEqualTo(10));
    }

    @Test
    void playerCannotMoveAnotherPlayersPcToken() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, true, true));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void playerCannotMoveNpcToken() {
        assertThatThrownBy(() -> board.moveToken(player, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void gmCanHandOverAnUnownedPcTokenToAPlayer() {
        UUID unowned = board.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Bob", null, 0, 0, "#0000ff", null, null)).token().id();
        board.updateSettings(gm, sessionId, new SessionSettings(false, true, true));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(unowned, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        BoardEvent event = board.assignOwner(gm, sessionId, mapId, new AssignOwnerCommand(unowned, otherPlayer.participantId()));

        assertThat(event.type()).isEqualTo(EventType.TOKEN_UPDATED);
        board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(unowned, 1, 1, true));
    }

    @Test
    void onlyTheGmCanAssignOwnersAndOnlyForPcTokens() {
        assertThatThrownBy(() -> board.assignOwner(player, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(pcToken, gm.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void gmCanLetPlayersMoveEveryPcTokenButNeverNpcTokens() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        assertThatThrownBy(() -> board.updateSettings(player, sessionId, new SessionSettings(true, false, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        BoardEvent event = board.updateSettings(gm, sessionId, new SessionSettings(true, false, false));
        assertThat(event.settings().playersMoveAnyPc()).isTrue();
        assertThat(sessions.snapshot(player, sessionId).settings().playersMoveAnyPc()).isTrue();

        board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 2, 2, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void gmSetsTheDoorThicknessWithinRangeAndItReachesEverybody() {
        assertThat(sessions.snapshot(player, sessionId).settings().doorThickness()).isEqualTo(16); // the default

        BoardEvent event = board.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 28));
        assertThat(event.settings().doorThickness()).isEqualTo(28);
        assertThat(sessions.snapshot(player, sessionId).settings().doorThickness()).isEqualTo(28);

        // Out-of-range values are refused, and only the GM may change the rules at all.
        assertThatThrownBy(() -> board.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 1)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 41)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.updateSettings(player, sessionId, new SessionSettings(true, true, true, 20)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCanAddTheirOwnPcTokensOnlyWhenAllowed() {
        var request = new AddTokenCommand(TokenType.NPC, "Sneaky", null, 5, 5, "#123456", otherPlayer.participantId(), null);

        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        board.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
        var added = board.addToken(player, sessionId, mapId, request).token();

        // The server overrides what the client asked for: always a PC token owned by the player adding it.
        assertThat(added.type()).isEqualTo(TokenType.PC);
        assertThat(added.ownerParticipantId()).isEqualTo(player.participantId());
        assertThat(added.imageId()).isNull();
        board.moveToken(player, sessionId, mapId, new MoveTokenCommand(added.id(), 9, 9, true));
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(added.id(), 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCannotAddUnlimitedTokens() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
        var request = new AddTokenCommand(TokenType.PC, "Clone", null, 5, 5, "#123456", null, null);
        // Alice already owns one PC token from setUp().
        for (int i = 1; i < BoardService.MAX_TOKENS_PER_PLAYER; i++) {
            board.addToken(player, sessionId, mapId, request);
        }
        assertThatThrownBy(() -> board.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        board.addToken(otherPlayer, sessionId, mapId, request); // the limit is per player
    }

    @Test
    void gmCanMoveAnyToken() {
        board.moveToken(gm, sessionId, mapId, new MoveTokenCommand(npcToken, 5, 5, true));
        board.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pcToken, 6, 6, true));
    }

    @Test
    void playersRemoveOnlyTheirOwnTokensAndOnlyWhileTheyMayAddTokens() {
        board.updateSettings(gm, sessionId, new SessionSettings(true, false, false));
        assertThatThrownBy(() -> board.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        board.updateSettings(gm, sessionId, new SessionSettings(true, true, false));
        assertThatThrownBy(() -> board.removeToken(otherPlayer, sessionId, mapId, new RemoveTokenCommand(pcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.removeToken(player, sessionId, mapId, new RemoveTokenCommand(npcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        BoardEvent event = board.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pcToken));
        assertThat(event.type()).isEqualTo(EventType.TOKEN_REMOVED);
        assertThat(mapOf(gm).tokens()).noneSatisfy(t -> assertThat(t.id()).isEqualTo(pcToken));
    }

    @Test
    void gmCanRemoveAnyTokenRegardlessOfPlayerRules() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        board.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(pcToken));
        board.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(npcToken));
        assertThat(mapOf(gm).tokens()).isEmpty();
    }

    private void allowPlayersToDraw() {
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
    }

    @Test
    void acceptsStrokeWidthsAboveTheDefaultClientMaximum() {
        var stroke = new AddStrokeCommand("#000000", 200, List.of(0.0, 0.0, 10.0, 10.0));

        assertThat(board.addStroke(gm, sessionId, mapId, stroke).stroke().width()).isEqualTo(200);
    }

    /** The pen's widest setting is the widest stroke; a wider one would cover the whole board for everyone. */
    @Test
    void refusesAStrokeWiderThanThePenGoes() {
        assertThat(board.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 1000,
                List.of(0.0, 0.0, 10.0, 10.0))).stroke().width()).isEqualTo(1000);
        assertThatThrownBy(() -> board.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 1000.5,
                List.of(0.0, 0.0, 10.0, 10.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 0.5 to 1000");
    }

    @Test
    void refusesAStrokeWithAMissingPoint_ratherThanFailing() {
        var stroke = new AddStrokeCommand("#000000", 3, java.util.Arrays.asList(0.0, null, 10.0, 10.0));

        assertThatThrownBy(() -> board.addStroke(gm, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersCannotDrawUntilTheGmAllowsIt() {
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.addStroke(player, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.clearPlayerStrokes(player, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(sessions.snapshot(player, sessionId).settings().playersDraw()).isFalse();

        allowPlayersToDraw();
        assertThat(board.addStroke(player, sessionId, mapId, stroke).stroke().playerDrawn()).isTrue();
        assertThat(sessions.snapshot(player, sessionId).settings().playersDraw()).isTrue();

        // Switching the rule off stops new drawings; what is already there stays until somebody clears it.
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.addStroke(player, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(mapOf(player).strokes()).hasSize(1);
        board.clearPlayerStrokes(gm, sessionId, mapId);
        assertThat(mapOf(player).strokes()).isEmpty();
    }

    @Test
    void playersEraseOnlyPlayerDrawingsAndNeverTheGms() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = board.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = board.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = board.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();

        assertThatThrownBy(() -> board.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(gmLine.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(board.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(mine.id())).type())
                .isEqualTo(EventType.STROKE_ERASED);
        board.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(theirs.id()));
        assertThatThrownBy(() -> board.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(mine.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThat(mapOf(gm).strokes()).singleElement().satisfies(s -> assertThat(s.id()).isEqualTo(gmLine.id()));
        board.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(gmLine.id()));
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void playersCannotEraseWhenTheyMayNotDraw() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var drawn = board.addStroke(player, sessionId, mapId, stroke).stroke();
        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(drawn.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCanDrawButOnlyTheGmCanAddTokensAndWalls() {
        allowPlayersToDraw();
        assertThatThrownBy(() -> board.addWall(player, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.DOOR)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.addToken(player, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Cheat", null, 0, 0, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersClearOnlyPlayerDrawingsAndOnlyTheGmClearsEverything() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        board.addStroke(gm, sessionId, mapId, stroke);
        board.addStroke(player, sessionId, mapId, stroke);
        board.addStroke(otherPlayer, sessionId, mapId, stroke);

        BoardEvent cleared = board.clearPlayerStrokes(otherPlayer, sessionId, mapId); // any player clears all player drawings
        assertThat(cleared.type()).isEqualTo(EventType.PLAYER_STROKES_CLEARED);
        assertThat(mapOf(gm).strokes()).singleElement()
                .satisfies(s -> assertThat(s.playerDrawn()).isFalse());

        board.addStroke(player, sessionId, mapId, stroke);
        assertThatThrownBy(() -> board.clearStrokes(player, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(mapOf(gm).strokes()).hasSize(2);

        board.clearStrokes(gm, sessionId, mapId);
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void everybodyClearsOnlyTheirOwnDrawingsWithClearMine() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = board.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = board.addStroke(player, sessionId, mapId, stroke).stroke();
        var mineToo = board.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = board.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();
        assertThat(mine.authorParticipantId()).isEqualTo(player.participantId());

        List<BoardEvent> cleared = board.clearMyStrokes(player, sessionId, mapId);
        assertThat(cleared).allSatisfy(e -> assertThat(e.type()).isEqualTo(EventType.STROKE_ERASED));
        assertThat(cleared).extracting(BoardEvent::strokeId).containsExactlyInAnyOrder(mine.id(), mineToo.id());
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactlyInAnyOrder(gmLine.id(), theirs.id());

        board.clearMyStrokes(gm, sessionId, mapId);
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactly(theirs.id());

        board.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> board.clearMyStrokes(otherPlayer, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void outsidersCannotDrawOrClearInAnotherSession() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> board.addStroke(mallory, sessionId, mapId,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.clearPlayerStrokes(mallory, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void participantsCannotTouchOtherSessions() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> board.moveToken(mallory, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> sessions.snapshot(mallory, sessionId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void rejectsInvalidInput() {
        assertThatThrownBy(() -> board.moveToken(gm, sessionId, mapId, new MoveTokenCommand(npcToken, Double.NaN, 0, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("red", 3, List.of(0.0, 0.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersDoNotSeeJoinCode() {
        assertThat(sessions.snapshot(gm, sessionId).joinCode()).isNotNull();
        assertThat(sessions.snapshot(player, sessionId).joinCode()).isNull();
    }
}
