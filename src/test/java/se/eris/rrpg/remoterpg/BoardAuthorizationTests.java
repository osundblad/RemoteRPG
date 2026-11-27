package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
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
import se.eris.rrpg.remoterpg.dto.SettingsChange;

import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BoardAuthorizationTests {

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
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        player = joinAs(gmInfo.joinCode(), "Alice");
        otherPlayer = joinAs(gmInfo.joinCode(), "Bob");

        pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
        npcToken = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 50, 50, "#00ff00", null, null)).token().id();
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void playerPermissionsAreEnabledByDefault() {
        SessionSettings settings = snapshots.snapshot(gm, sessionId).settings();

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
        BoardEvent event = tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pcToken, 20, 30, true));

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
        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pcToken, 99, 99, false));

        assertThat(mapOf(player).tokens())
                .filteredOn(t -> t.id().equals(pcToken))
                .singleElement()
                .satisfies(t -> assertThat(t.x()).isEqualTo(10));
    }

    @Test
    void playerCannotMoveAnotherPlayersPcToken() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, true));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void playerCannotMoveNpcToken() {
        assertThatThrownBy(() -> tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void gmCanHandOverAnUnownedPcTokenToAPlayer() {
        UUID unowned = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Bob", null, 0, 0, "#0000ff", null, null)).token().id();
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, true));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(unowned, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        List<BoardEvent> events = tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(unowned, otherPlayer.participantId()));

        assertThat(events).singleElement().satisfies(event -> assertThat(event.type()).isEqualTo(EventType.TOKEN_UPDATED));
        tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(unowned, 1, 1, true));
    }

    @Test
    void onlyTheGmCanAssignOwnersAndOnlyForPcTokens() {
        assertThatThrownBy(() -> tokenCommands.assignOwner(player, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(pcToken, gm.participantId())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void gmCanLetPlayersMoveEveryPcTokenButNeverNpcTokens() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        assertThatThrownBy(() -> boardSettings.updateSettings(player, sessionId, new SessionSettings(true, false, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        BoardEvent event = boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, false, false));
        assertThat(event.settings().playersMoveAnyPc()).isTrue();
        assertThat(snapshots.snapshot(player, sessionId).settings().playersMoveAnyPc()).isTrue();

        tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 1, 1, true));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(pcToken, 2, 2, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void gmSetsTheDoorThicknessWithinRangeAndItReachesEverybody() {
        assertThat(snapshots.snapshot(player, sessionId).settings().doorThickness()).isEqualTo(16); // the default

        BoardEvent event = boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 28, TokenSnap.FREE));
        assertThat(event.settings().doorThickness()).isEqualTo(28);
        assertThat(snapshots.snapshot(player, sessionId).settings().doorThickness()).isEqualTo(28);

        // Out-of-range values are refused, and only the GM may change the rules at all.
        assertThatThrownBy(() -> boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 1, TokenSnap.FREE)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 41, TokenSnap.FREE)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> boardSettings.updateSettings(player, sessionId, new SessionSettings(true, true, true, 20, TokenSnap.FREE)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    /**
     * A change of one rule keeps the others as they are now, so two changes made one after the other by a client that
     * has not yet heard back about the first both stay.
     */
    @Test
    void aChangeOfOneRuleKeepsTheOthers() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, true, true, 20, TokenSnap.FREE));

        boardSettings.updateSettings(gm, sessionId, new SettingsChange(false, null, null, null, null));
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, false, null, null, null));
        BoardEvent last = boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 30, null));

        assertThat(last.settings()).isEqualTo(new SessionSettings(false, false, true, 30, TokenSnap.FREE));
        assertThatThrownBy(() -> boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 2, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersCanAddTheirOwnPcTokensOnlyWhenAllowed() {
        var request = new AddTokenCommand(TokenType.NPC, "Sneaky", null, 5, 5, "#123456", otherPlayer.participantId(), null);

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> tokenCommands.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
        var added = tokenCommands.addToken(player, sessionId, mapId, request).token();

        // The server overrides what the client asked for: always a PC token owned by the player adding it.
        assertThat(added.type()).isEqualTo(TokenType.PC);
        assertThat(added.ownerParticipantId()).isEqualTo(player.participantId());
        assertThat(added.imageId()).isNull();
        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(added.id(), 9, 9, true));
        assertThatThrownBy(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, new MoveTokenCommand(added.id(), 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> tokenCommands.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCannotAddUnlimitedTokens() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
        var request = new AddTokenCommand(TokenType.PC, "Clone", null, 5, 5, "#123456", null, null);
        // Alice already owns one PC token from setUp().
        for (int i = 1; i < BoardValidation.MAX_TOKENS_PER_PLAYER; i++) {
            tokenCommands.addToken(player, sessionId, mapId, request);
        }
        assertThatThrownBy(() -> tokenCommands.addToken(player, sessionId, mapId, request))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        tokenCommands.addToken(otherPlayer, sessionId, mapId, request); // the limit is per player
    }

    @Test
    void gmCanMoveAnyToken() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(npcToken, 5, 5, true));
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pcToken, 6, 6, true));
    }

    @Test
    void playersRemoveOnlyTheirOwnTokensAndOnlyWhileTheyMayAddTokens() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, false, false));
        assertThatThrownBy(() -> tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(true, true, false));
        assertThatThrownBy(() -> tokenCommands.removeToken(otherPlayer, sessionId, mapId, new RemoveTokenCommand(pcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(npcToken)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        BoardEvent event = tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pcToken));
        assertThat(event.type()).isEqualTo(EventType.TOKEN_REMOVED);
        assertThat(mapOf(gm).tokens()).noneSatisfy(t -> assertThat(t.id()).isEqualTo(pcToken));
    }

    @Test
    void gmCanRemoveAnyTokenRegardlessOfPlayerRules() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(pcToken));
        tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(npcToken));
        assertThat(mapOf(gm).tokens()).isEmpty();
    }

    private void allowPlayersToDraw() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
    }

    @Test
    void acceptsStrokeWidthsAboveTheDefaultClientMaximum() {
        var stroke = new AddStrokeCommand("#000000", 200, List.of(0.0, 0.0, 10.0, 10.0));

        assertThat(drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke().width()).isEqualTo(200);
    }

    /** The pen's widest setting is the widest stroke; a wider one would cover the whole board for everyone. */
    @Test
    void refusesAStrokeWiderThanThePenGoes() {
        assertThat(drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 1000,
                List.of(0.0, 0.0, 10.0, 10.0))).stroke().width()).isEqualTo(1000);
        assertThatThrownBy(() -> drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 1000.5,
                List.of(0.0, 0.0, 10.0, 10.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 0.5 to 1000");
    }

    @Test
    void refusesAStrokeWithAMissingPoint_ratherThanFailing() {
        var stroke = new AddStrokeCommand("#000000", 3, java.util.Arrays.asList(0.0, null, 10.0, 10.0));

        assertThatThrownBy(() -> drawingCommands.addStroke(gm, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersCannotDrawUntilTheGmAllowsIt() {
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> drawingCommands.addStroke(player, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> drawingCommands.clearPlayerStrokes(player, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(snapshots.snapshot(player, sessionId).settings().playersDraw()).isFalse();

        allowPlayersToDraw();
        assertThat(drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke().playerDrawn()).isTrue();
        assertThat(snapshots.snapshot(player, sessionId).settings().playersDraw()).isTrue();

        // Switching the rule off stops new drawings; what is already there stays until somebody clears it.
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> drawingCommands.addStroke(player, sessionId, mapId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(mapOf(player).strokes()).hasSize(1);
        drawingCommands.clearPlayerStrokes(gm, sessionId, mapId);
        assertThat(mapOf(player).strokes()).isEmpty();
    }

    @Test
    void playersEraseOnlyPlayerDrawingsAndNeverTheGms() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();

        assertThatThrownBy(() -> drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(gmLine.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(mine.id())).type())
                .isEqualTo(EventType.STROKE_ERASED);
        drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(theirs.id()));
        assertThatThrownBy(() -> drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(mine.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThat(mapOf(gm).strokes()).singleElement().satisfies(s -> assertThat(s.id()).isEqualTo(gmLine.id()));
        drawingCommands.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(gmLine.id()));
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void playersCannotEraseWhenTheyMayNotDraw() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var drawn = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(drawn.id())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCanDrawButOnlyTheGmCanAddTokensAndWalls() {
        allowPlayersToDraw();
        assertThatThrownBy(() -> wallCommands.addWall(player, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.DOOR)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.addToken(player, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Cheat", null, 0, 0, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersClearOnlyPlayerDrawingsAndOnlyTheGmClearsEverything() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        drawingCommands.addStroke(gm, sessionId, mapId, stroke);
        drawingCommands.addStroke(player, sessionId, mapId, stroke);
        drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke);

        BoardEvent cleared = drawingCommands.clearPlayerStrokes(otherPlayer, sessionId, mapId); // any player clears all player drawings
        assertThat(cleared.type()).isEqualTo(EventType.PLAYER_STROKES_CLEARED);
        assertThat(mapOf(gm).strokes()).singleElement()
                .satisfies(s -> assertThat(s.playerDrawn()).isFalse());

        drawingCommands.addStroke(player, sessionId, mapId, stroke);
        assertThatThrownBy(() -> drawingCommands.clearStrokes(player, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(mapOf(gm).strokes()).hasSize(2);

        drawingCommands.clearStrokes(gm, sessionId, mapId);
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void everybodyClearsOnlyTheirOwnDrawingsWithClearMine() {
        allowPlayersToDraw();
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var mineToo = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();
        assertThat(mine.authorParticipantId()).isEqualTo(player.participantId());

        List<BoardEvent> cleared = drawingCommands.clearMyStrokes(player, sessionId, mapId);
        assertThat(cleared).allSatisfy(e -> assertThat(e.type()).isEqualTo(EventType.STROKE_ERASED));
        assertThat(cleared).extracting(BoardEvent::strokeId).containsExactlyInAnyOrder(mine.id(), mineToo.id());
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactlyInAnyOrder(gmLine.id(), theirs.id());

        drawingCommands.clearMyStrokes(gm, sessionId, mapId);
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactly(theirs.id());

        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));
        assertThatThrownBy(() -> drawingCommands.clearMyStrokes(otherPlayer, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void outsidersCannotDrawOrClearInAnotherSession() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> drawingCommands.addStroke(mallory, sessionId, mapId,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> drawingCommands.clearPlayerStrokes(mallory, sessionId, mapId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void participantsCannotTouchOtherSessions() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> tokenCommands.moveToken(mallory, sessionId, mapId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> snapshots.snapshot(mallory, sessionId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void rejectsInvalidInput() {
        assertThatThrownBy(() -> tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(npcToken, Double.NaN, 0, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("red", 3, List.of(0.0, 0.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersDoNotSeeJoinCode() {
        assertThat(snapshots.snapshot(gm, sessionId).joinCode()).isNotNull();
        assertThat(snapshots.snapshot(player, sessionId).joinCode()).isNull();
    }
}
