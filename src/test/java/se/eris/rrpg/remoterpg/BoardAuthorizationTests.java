package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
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
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

@ApplicationTest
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
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Test campaign");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = joinAs(made.joinCode(), "Alice");
        otherPlayer = joinAs(made.joinCode(), "Bob");

        pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
        npcToken = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Goblin", null, 50, 50, "#00ff00", null, null)).token().id();
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null), null).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void playerPermissionsAreEnabledByDefault() {
        SessionSettings settings = board(snapshots, gm, sessionId).settings();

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
        BoardEvent event = tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pcToken, 20, 30, true));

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
        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pcToken, 99, 99, false));

        assertThat(mapOf(player).tokens())
                .filteredOn(t -> t.id().equals(pcToken))
                .singleElement()
                .satisfies(t -> assertThat(t.x()).isEqualTo(10));
    }

    @Test
    void playerCannotMoveAnotherPlayersPcToken() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, true, true));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(pcToken, 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");
    }

    @Test
    void playerCannotMoveNpcToken() {
        refused(() -> tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(npcToken, 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");
    }

    @Test
    void gmCanHandOverAnUnownedPcTokenToAPlayer() {
        UUID unowned = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Bob", null, 0, 0, "#0000ff", null, null)).token().id();
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, true, true));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(unowned, 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");

        List<BoardEvent> events = tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(unowned, otherPlayer.participantId()));

        assertThat(events).singleElement().satisfies(event -> assertThat(event.type()).isEqualTo(EventType.TOKEN_UPDATED));
        tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(unowned, 1, 1, true));
    }

    @Test
    void onlyTheGmCanAssignOwnersAndOnlyForPcTokens() {
        refused(() -> tokenCommands.assignOwner(player, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(npcToken, player.participantId())),
                HttpStatus.BAD_REQUEST, "Only PC tokens can be controlled by a player");
        refused(() -> tokenCommands.assignOwner(gm, sessionId, mapId,
                new AssignOwnerCommand(pcToken, gm.participantId())),
                HttpStatus.BAD_REQUEST, "Only players can own a PC token");
    }

    @Test
    void gmCanLetPlayersMoveEveryPcTokenButNeverNpcTokens() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(pcToken, 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");

        refused(() -> boardSettings.updateSettings(player, sessionId, Dtos.settings(true, false, false)),
                HttpStatus.FORBIDDEN, "Only the game master");
        BoardEvent event = boardSettings.updateSettings(gm, sessionId, Dtos.settings(true, false, false));
        assertThat(event.settings().playersMoveAnyPc()).isTrue();
        assertThat(board(snapshots, player, sessionId).settings().playersMoveAnyPc()).isTrue();

        tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(pcToken, 1, 1, true));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(npcToken, 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(pcToken, 2, 2, true)),
                HttpStatus.FORBIDDEN, "your own PC token");
    }

    @Test
    void gmSetsTheDoorThicknessWithinRangeAndItReachesEverybody() {
        assertThat(board(snapshots, player, sessionId).settings().doorThickness()).isEqualTo(16); // the default

        BoardEvent event = boardSettings.updateSettings(gm, sessionId, new SettingsChange(true, true, true, 28));
        assertThat(event.settings().doorThickness()).isEqualTo(28);
        assertThat(board(snapshots, player, sessionId).settings().doorThickness()).isEqualTo(28);

        // Out-of-range values are refused, and only the GM may change the rules at all.
        refused(() -> boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(true, true, true, 1)),
                HttpStatus.BAD_REQUEST, "door thickness");
        refused(() -> boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(true, true, true, 41)),
                HttpStatus.BAD_REQUEST, "door thickness");
        refused(() -> boardSettings.updateSettings(player, sessionId,
                new SettingsChange(true, true, true, 20)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void theGmChoosesHowLargeTokenPicturesAreMade_256ByDefault() {
        assertThat(board(snapshots, gm, sessionId).settings().tokenPictureSize()).isEqualTo(256);

        BoardEvent event = boardSettings.updateSettings(gm, sessionId, SettingsChange.ofTokenPictureSize(512));

        assertThat(event.settings().tokenPictureSize()).isEqualTo(512);
        // A change of another setting leaves it as it is.
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 20));
        assertThat(board(snapshots, player, sessionId).settings().tokenPictureSize()).isEqualTo(512);
        refused(() -> boardSettings.updateSettings(gm, sessionId, SettingsChange.ofTokenPictureSize(300)),
                HttpStatus.BAD_REQUEST, "128, 256 or 512");
        refused(() -> boardSettings.updateSettings(player, sessionId, SettingsChange.ofTokenPictureSize(128)),
                HttpStatus.FORBIDDEN, "game master");
    }

    /**
     * A change of one rule keeps the others as they are now, so two changes made one after the other by a client that
     * has not yet heard back about the first both stay.
     */
    @Test
    void aChangeOfOneRuleKeepsTheOthers() {
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(true, true, true, 20));

        boardSettings.updateSettings(gm, sessionId, new SettingsChange(false, null, null, null));
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, false, null, null));
        BoardEvent last = boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 30));

        assertThat(last.settings()).isEqualTo(new SessionSettings(false, false, true, 30, TokenSnap.FREE, null, 0, 0,
                null, null, null, true, null, false, BoardTool.FIRST_DEFAULTS, 256));
        refused(() -> boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 2)),
                HttpStatus.BAD_REQUEST, "door thickness");
    }

    @Test
    void playersCanAddTheirOwnPcTokensOnlyWhenAllowed() {
        var request = Dtos.addToken(TokenType.NPC, "Sneaky", null, 5, 5, "#123456", otherPlayer.participantId(), null);

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> tokenCommands.addToken(player, sessionId, mapId, request),
                HttpStatus.FORBIDDEN, "not allowed players to add tokens");

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, true, false));
        var added = tokenCommands.addToken(player, sessionId, mapId, request).token();

        // The server overrides what the client asked for: always a PC token owned by the player adding it.
        assertThat(added.type()).isEqualTo(TokenType.PC);
        assertThat(added.ownerParticipantId()).isEqualTo(player.participantId());
        assertThat(added.imageId()).isNull();
        tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(added.id(), 9, 9, true));
        refused(() -> tokenCommands.moveToken(otherPlayer, sessionId, mapId, Dtos.moveToken(added.id(), 1, 1, true)),
                HttpStatus.FORBIDDEN, "your own PC token");

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> tokenCommands.addToken(player, sessionId, mapId, request),
                HttpStatus.FORBIDDEN, "not allowed players to add tokens");
    }

    @Test
    void playersCannotAddUnlimitedTokens() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, true, false));
        var request = Dtos.addToken(TokenType.PC, "Clone", null, 5, 5, "#123456", null, null);
        // Alice already owns one PC token from setUp().
        for (int i = 1; i < BoardValidation.MAX_TOKENS_PER_PLAYER; i++) {
            tokenCommands.addToken(player, sessionId, mapId, request);
        }
        refused(() -> tokenCommands.addToken(player, sessionId, mapId, request),
                HttpStatus.BAD_REQUEST, "10 tokens on this map, the most you can have");
        tokenCommands.addToken(otherPlayer, sessionId, mapId, request); // the limit is per player
    }

    @Test
    void gmCanMoveAnyToken() {
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(npcToken, 5, 5, true));
        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(pcToken, 6, 6, true));

        assertThat(mapOf(gm).tokens()).filteredOn(t -> t.id().equals(npcToken)).singleElement()
                .satisfies(t -> assertThat(List.of(t.x(), t.y())).containsExactly(5.0, 5.0));
        assertThat(mapOf(player).tokens()).filteredOn(t -> t.id().equals(pcToken)).singleElement()
                .satisfies(t -> assertThat(List.of(t.x(), t.y())).containsExactly(6.0, 6.0));
    }

    @Test
    void playersRemoveOnlyTheirOwnTokensAndOnlyWhileTheyMayAddTokens() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(true, false, false));
        refused(() -> tokenCommands.removeToken(player, sessionId, mapId, Dtos.removeToken(pcToken)),
                HttpStatus.FORBIDDEN, "a token you own");

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(true, true, false));
        refused(() -> tokenCommands.removeToken(otherPlayer, sessionId, mapId, Dtos.removeToken(pcToken)),
                HttpStatus.FORBIDDEN, "a token you own");
        refused(() -> tokenCommands.removeToken(player, sessionId, mapId, Dtos.removeToken(npcToken)),
                HttpStatus.FORBIDDEN, "a token you own");

        BoardEvent event = tokenCommands.removeToken(player, sessionId, mapId, Dtos.removeToken(pcToken));
        assertThat(event.type()).isEqualTo(EventType.TOKEN_REMOVED);
        assertThat(mapOf(gm).tokens()).noneSatisfy(t -> assertThat(t.id()).isEqualTo(pcToken));
    }

    @Test
    void gmCanRemoveAnyTokenRegardlessOfPlayerRules() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(pcToken));
        tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(npcToken));
        assertThat(mapOf(gm).tokens()).isEmpty();
    }

    private void allowPlayersToDraw() {
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));
    }

    @Test
    void acceptsStrokeWidthsAboveTheDefaultClientMaximum() {
        var stroke = Dtos.addStroke("#000000", 200, List.of(0.0, 0.0, 10.0, 10.0));

        assertThat(drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke().width()).isEqualTo(200);
    }

    /** The pen's widest setting is the widest stroke; a wider one would cover the whole board for everyone. */
    @Test
    void refusesAStrokeWiderThanThePenGoes() {
        assertThat(drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 1000,
                List.of(0.0, 0.0, 10.0, 10.0))).stroke().width()).isEqualTo(1000);
        refused(() -> drawingCommands.addStroke(gm, sessionId, mapId, Dtos.addStroke("#000000", 1000.5,
                List.of(0.0, 0.0, 10.0, 10.0))), HttpStatus.BAD_REQUEST, "from 0.5 to 1000");
    }

    @Test
    void refusesAStrokeWithAMissingPoint_ratherThanFailing() {
        var stroke = Dtos.addStroke("#000000", 3, java.util.Arrays.asList(0.0, null, 10.0, 10.0));

        refused(() -> drawingCommands.addStroke(gm, sessionId, mapId, stroke),
                HttpStatus.BAD_REQUEST, "Invalid stroke points");
    }

    @Test
    void playersCannotDrawUntilTheGmAllowsIt() {
        var stroke = Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> drawingCommands.addStroke(player, sessionId, mapId, stroke),
                HttpStatus.FORBIDDEN, "not allowed players to draw");
        refused(() -> drawingCommands.clearPlayerStrokes(player, sessionId, mapId, null),
                HttpStatus.FORBIDDEN, "not allowed players to draw");
        assertThat(board(snapshots, player, sessionId).settings().playersDraw()).isFalse();

        allowPlayersToDraw();
        assertThat(drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke().playerDrawn()).isTrue();
        assertThat(board(snapshots, player, sessionId).settings().playersDraw()).isTrue();

        // Switching the rule off stops new drawings; what is already there stays until somebody clears it.
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> drawingCommands.addStroke(player, sessionId, mapId, stroke),
                HttpStatus.FORBIDDEN, "not allowed players to draw");
        assertThat(mapOf(player).strokes()).hasSize(1);
        drawingCommands.clearPlayerStrokes(gm, sessionId, mapId, null);
        assertThat(mapOf(player).strokes()).isEmpty();
    }

    @Test
    void playersEraseOnlyPlayerDrawingsAndNeverTheGms() {
        allowPlayersToDraw();
        var stroke = Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();

        refused(() -> drawingCommands.eraseStroke(player, sessionId, mapId, Dtos.eraseStroke(gmLine.id())),
                HttpStatus.FORBIDDEN, "Players can only erase");
        assertThat(drawingCommands.eraseStroke(player, sessionId, mapId, Dtos.eraseStroke(mine.id())).type())
                .isEqualTo(EventType.STROKE_ERASED);
        drawingCommands.eraseStroke(player, sessionId, mapId, Dtos.eraseStroke(theirs.id()));
        refused(() -> drawingCommands.eraseStroke(player, sessionId, mapId, Dtos.eraseStroke(mine.id())),
                HttpStatus.NOT_FOUND, "Stroke not found");
        assertThat(mapOf(gm).strokes()).singleElement().satisfies(s -> assertThat(s.id()).isEqualTo(gmLine.id()));
        drawingCommands.eraseStroke(gm, sessionId, mapId, Dtos.eraseStroke(gmLine.id()));
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void playersCannotEraseWhenTheyMayNotDraw() {
        allowPlayersToDraw();
        var stroke = Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var drawn = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> drawingCommands.eraseStroke(player, sessionId, mapId, Dtos.eraseStroke(drawn.id())),
                HttpStatus.FORBIDDEN, "not allowed players to draw");
    }

    @Test
    void playersCanDrawButOnlyTheGmCanAddTokensAndWalls() {
        allowPlayersToDraw();
        refused(() -> wallCommands.addWall(player, sessionId, mapId, Dtos.addWall(0, 0, 70, 0, WallKind.DOOR)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> tokenCommands.addToken(player, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Cheat", null, 0, 0, "#000000", null, null)),
                HttpStatus.FORBIDDEN, "not allowed players to add tokens");
    }

    @Test
    void playersClearOnlyPlayerDrawingsAndOnlyTheGmClearsEverything() {
        allowPlayersToDraw();
        var stroke = Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        drawingCommands.addStroke(gm, sessionId, mapId, stroke);
        drawingCommands.addStroke(player, sessionId, mapId, stroke);
        drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke);

        BoardEvent cleared = drawingCommands.clearPlayerStrokes(otherPlayer, sessionId, mapId, null); // any player clears all player drawings
        assertThat(cleared.type()).isEqualTo(EventType.PLAYER_STROKES_CLEARED);
        assertThat(mapOf(gm).strokes()).singleElement()
                .satisfies(s -> assertThat(s.playerDrawn()).isFalse());

        drawingCommands.addStroke(player, sessionId, mapId, stroke);
        refused(() -> drawingCommands.clearStrokes(player, sessionId, mapId, null),
                HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(mapOf(gm).strokes()).hasSize(2);

        drawingCommands.clearStrokes(gm, sessionId, mapId, null);
        assertThat(mapOf(gm).strokes()).isEmpty();
    }

    @Test
    void everybodyClearsOnlyTheirOwnDrawingsWithClearMine() {
        allowPlayersToDraw();
        var stroke = Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        var gmLine = drawingCommands.addStroke(gm, sessionId, mapId, stroke).stroke();
        var mine = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var mineToo = drawingCommands.addStroke(player, sessionId, mapId, stroke).stroke();
        var theirs = drawingCommands.addStroke(otherPlayer, sessionId, mapId, stroke).stroke();
        assertThat(mine.authorParticipantId()).isEqualTo(player.participantId());

        List<BoardEvent> cleared = drawingCommands.clearMyStrokes(player, sessionId, mapId, null);
        assertThat(cleared).allSatisfy(e -> assertThat(e.type()).isEqualTo(EventType.STROKE_ERASED));
        assertThat(cleared).extracting(BoardEvent::strokeId).containsExactlyInAnyOrder(mine.id(), mineToo.id());
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactlyInAnyOrder(gmLine.id(), theirs.id());

        drawingCommands.clearMyStrokes(gm, sessionId, mapId, null);
        assertThat(mapOf(gm).strokes()).extracting(StrokeDto::id).containsExactly(theirs.id());

        boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
        refused(() -> drawingCommands.clearMyStrokes(otherPlayer, sessionId, mapId, null),
                HttpStatus.FORBIDDEN, "not allowed players to draw");
    }

    @Test
    void outsidersCannotDrawOrClearInAnotherSession() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"), null);
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        refused(() -> drawingCommands.addStroke(mallory, sessionId, mapId,
                Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))), HttpStatus.FORBIDDEN, "Not a participant");
        refused(() -> drawingCommands.clearPlayerStrokes(mallory, sessionId, mapId, null),
                HttpStatus.FORBIDDEN, "Not a participant");
    }

    @Test
    void participantsCannotTouchOtherSessions() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"), null);
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        refused(() -> tokenCommands.moveToken(mallory, sessionId, mapId, Dtos.moveToken(npcToken, 1, 1, true)),
                HttpStatus.FORBIDDEN, "Not a participant");
        refused(() -> board(snapshots, mallory, sessionId), HttpStatus.FORBIDDEN, "Not a participant");
    }

    @Test
    void rejectsInvalidInput() {
        refused(() -> tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(npcToken, Double.NaN, 0, true)),
                HttpStatus.BAD_REQUEST, "Coordinate out of range");
        refused(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("red", 3, List.of(0.0, 0.0))), HttpStatus.BAD_REQUEST, "hex value");
        refused(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 1.0))), HttpStatus.BAD_REQUEST, "Invalid stroke points");
    }

    @Test
    void playersDoNotSeeJoinCode() {
        assertThat(board(snapshots, gm, sessionId).joinCode()).isNotNull();
        assertThat(board(snapshots, player, sessionId).joinCode()).isNull();
    }
}
