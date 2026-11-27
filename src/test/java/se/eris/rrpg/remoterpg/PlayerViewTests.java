package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The GM looking at the board as the players see it. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class PlayerViewTests {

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
    NoteCommands noteCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    MapService maps;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Preview campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo playerInfo = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(playerInfo.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void theGmCanGetExactlyWhatThePlayersGet() {
        tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", "Secretly cursed", 10, 10, "#ff0000", player.participantId(), null));
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Lurker", null, 20, 20, "#00ff00", null, null));
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Trap", 40, 40));
        maps.addMap(gm, sessionId, new AddMapCommand("Hidden cellar"));

        BoardSnapshot asGm = snapshots.snapshot(gm, sessionId);
        BoardSnapshot asPlayers = snapshots.snapshot(gm, sessionId, true);
        BoardSnapshot ofPlayer = snapshots.snapshot(player, sessionId);

        assertThat(asGm.maps()).hasSize(2);
        assertThat(asPlayers.maps()).extracting(MapBoardDto::id).containsExactly(mapId);
        MapBoardDto previewed = asPlayers.maps().getFirst();
        MapBoardDto real = ofPlayer.maps().getFirst();
        assertThat(previewed.tokens()).isEqualTo(real.tokens());
        assertThat(previewed.tokens()).singleElement()
                .satisfies(t -> assertThat(t.description()).isEqualTo("Secretly cursed"));
        assertThat(previewed.notes()).isEqualTo(real.notes()).isEmpty();
        assertThat(previewed.walls()).isEqualTo(real.walls());
        // The GM keeps the join code; it is part of the header, not of the board.
        assertThat(asPlayers.joinCode()).isEqualTo(asGm.joinCode()).isNotNull();
    }

    @Test
    void theGmAlsoGetsAHiddenMapTheyAskFor_asThePlayersWouldGetIt() {
        UUID hidden = maps.addMap(gm, sessionId, new AddMapCommand("Hidden cellar")).map().id();
        maps.addMap(gm, sessionId, new AddMapCommand("Another"));
        tokenCommands.addToken(gm, sessionId, hidden, new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", null, null));
        tokenCommands.addToken(gm, sessionId, hidden, new AddTokenCommand(TokenType.NPC, "Lurker", null, 20, 20, "#00ff00", null, null));
        noteCommands.addNote(gm, sessionId, hidden, new AddNoteCommand(UUID.randomUUID(), "Trap", 40, 40));

        List<MapBoardDto> asPlayers = snapshots.snapshot(gm, sessionId, true, hidden).maps();

        assertThat(asPlayers).extracting(MapBoardDto::id).containsExactly(mapId, hidden);
        assertThat(asPlayers.getLast().revealed()).isFalse();
        assertThat(asPlayers.getLast().tokens()).extracting("label").containsExactly("Alice");
        assertThat(asPlayers.getLast().notes()).isEmpty();
        assertThat(snapshots.snapshot(gm, sessionId, true, UUID.randomUUID()).maps()).hasSize(1);
        assertThat(snapshots.snapshot(gm, sessionId, false, hidden).maps()).hasSize(3);
    }

    @Test
    void playersGetNoHiddenMapByAskingForIt() {
        UUID hidden = maps.addMap(gm, sessionId, new AddMapCommand("Hidden cellar")).map().id();

        assertThat(snapshots.snapshot(player, sessionId, true, hidden).maps()).extracting(MapBoardDto::id)
                .containsExactly(mapId);
        assertThat(snapshots.snapshot(player, sessionId, false, hidden).maps()).hasSize(1);
    }

    @Test
    void theFlagChangesNothingForPlayers() {
        tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Lurker", null, 20, 20, "#00ff00", null, null));

        assertThat(snapshots.snapshot(player, sessionId, false)).isEqualTo(snapshots.snapshot(player, sessionId, true));
    }

    @Test
    void theGmCanDrawLikeAPlayer() {
        boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
        List<Double> points = List.of(0.0, 0.0, 10.0, 10.0);

        var asPlayer = drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 3, points, true)).stroke();
        var asGm = drawingCommands.addStroke(gm, sessionId, mapId, new AddStrokeCommand("#000000", 3, points)).stroke();

        assertThat(asPlayer.playerDrawn()).isTrue();
        assertThat(asGm.playerDrawn()).isFalse();
        assertThat(drawingCommands.eraseStroke(player, sessionId, mapId, new EraseStrokeCommand(asPlayer.id())).type())
                .isEqualTo(EventType.STROKE_ERASED);
    }
}
