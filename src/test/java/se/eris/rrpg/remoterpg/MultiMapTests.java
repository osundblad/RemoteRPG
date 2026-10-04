package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A campaign has several maps; the GM decides which ones the players know about. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MultiMapTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;
    UUID dungeon;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        town = sessions.snapshot(gm, sessionId).maps().get(0).id();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private List<UUID> mapsSeenBy(ParticipantPrincipal who) {
        return sessions.snapshot(who, sessionId).maps().stream().map(MapBoardDto::id).toList();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return sessions.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private void reveal(UUID mapId, boolean revealed) {
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(revealed));
    }

    @Test
    void aNewCampaignStartsWithOneRevealedMapAndNewMapsAreHidden() {
        assertThat(mapsSeenBy(gm)).containsExactly(town, dungeon);
        assertThat(mapsSeenBy(player)).containsExactly(town);
        assertThat(map(gm, town).revealed()).isTrue();
        assertThat(map(gm, town).name()).isEqualTo("Map 1");
        assertThat(map(gm, dungeon).revealed()).isFalse();
        assertThat(map(gm, dungeon).name()).isEqualTo("Dungeon");
    }

    @Test
    void onlyTheGmManagesMaps() {
        assertThatThrownBy(() -> maps.addMap(player, sessionId, new AddMapCommand("Mine")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.setRevealed(player, sessionId, dungeon, new RevealMapCommand(true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.renameMap(player, sessionId, town, new RenameMapCommand("Hacked")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.removeMap(player, sessionId, town))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.updateFogSettings(player, sessionId, town, new FogSettings(true, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void revealingAndHidingAMapChangesWhatPlayersGet() {
        board.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));

        reveal(dungeon, true);
        assertThat(mapsSeenBy(player)).containsExactly(town, dungeon);
        assertThat(map(player, dungeon).tokens()).hasSize(1);

        reveal(dungeon, false);
        assertThat(mapsSeenBy(player)).containsExactly(town);
        assertThat(map(gm, dungeon).tokens()).hasSize(1); // nothing was deleted
    }

    @Test
    void playersCannotTouchAMapThatIsHidden() {
        UUID rat = board.addToken(gm, sessionId, dungeon,
                new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null)).token().id();
        board.updateSettings(gm, sessionId, new se.eris.rrpg.remoterpg.dto.SessionSettings(true, true, true));

        // Indistinguishable from a map that does not exist.
        assertThatThrownBy(() -> board.moveToken(player, sessionId, dungeon, new MoveTokenCommand(rat, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> board.addToken(player, sessionId, dungeon,
                new AddTokenCommand(TokenType.PC, "Sneak", null, 1, 1, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> board.addStroke(player, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> board.clearPlayerStrokes(player, sessionId, dungeon))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> board.moveToken(player, sessionId, UUID.randomUUID(), new MoveTokenCommand(rat, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        reveal(dungeon, true);
        assertThat(board.addStroke(player, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))).stroke().playerDrawn()).isTrue();
    }

    @Test
    void everythingBelongsToExactlyOneMap() {
        UUID pc = board.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null)).token().id();
        board.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));
        board.addWall(gm, sessionId, dungeon, new AddWallCommand(0, 0, 100, 0, WallKind.DOOR));
        board.addStroke(gm, sessionId, dungeon, new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0)));

        assertThat(map(gm, town).tokens()).hasSize(1);
        assertThat(map(gm, town).walls()).isEmpty();
        assertThat(map(gm, town).strokes()).isEmpty();
        assertThat(map(gm, dungeon).tokens()).hasSize(1);
        assertThat(map(gm, dungeon).walls()).hasSize(1);
        assertThat(map(gm, dungeon).strokes()).hasSize(1);

        // A token cannot be moved through the wrong map.
        assertThatThrownBy(() -> board.moveToken(gm, sessionId, dungeon, new MoveTokenCommand(pc, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        // Clearing drawings only affects one map.
        board.clearStrokes(gm, sessionId, town);
        assertThat(map(gm, dungeon).strokes()).hasSize(1);
        board.clearStrokes(gm, sessionId, dungeon);
        assertThat(map(gm, dungeon).strokes()).isEmpty();
    }

    @Test
    void fogIsConfiguredPerMap() {
        board.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 900, 900, "#00ff00", null, null));
        reveal(dungeon, true);

        maps.updateFogSettings(gm, sessionId, dungeon, new FogSettings(true, false));

        assertThat(map(player, dungeon).fogEnabled()).isTrue();
        assertThat(map(player, dungeon).tokens()).isEmpty(); // no PC, so nothing is in sight
        assertThat(map(gm, dungeon).tokens()).hasSize(1);
        assertThat(map(player, dungeon).fog()).isNotNull();
        assertThat(map(player, town).fogEnabled()).isFalse();
        assertThat(map(player, town).fog()).isNull();
    }

    @Test
    void eventsForHiddenMapsNeverReachPlayers() {
        BoardEvent hiddenToken = board.addToken(gm, sessionId, dungeon,
                new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));
        BoardEvent hiddenStroke = board.addStroke(gm, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0)));
        BoardEvent hiddenClear = board.clearStrokes(gm, sessionId, dungeon);
        BoardEvent shownToken = board.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.NPC, "Dog", null, 10, 10, "#00ff00", null, null));

        assertThat(filter.forPlayers(hiddenToken)).isNull();
        assertThat(filter.forPlayers(hiddenStroke)).isNull();
        assertThat(filter.forPlayers(hiddenClear)).isNull();
        // Token events reach players without the GM's private description.
        assertThat(filter.forPlayers(shownToken)).isEqualTo(BoardEvent.tokenAdded(town, shownToken.token().redacted()));

        // Hiding a map that was shown tells players to drop it; revealing tells them it exists.
        BoardEvent shown = maps.setRevealed(gm, sessionId, dungeon, new RevealMapCommand(true));
        assertThat(filter.forPlayers(shown)).isEqualTo(shown);
        assertThat(filter.forPlayers(hiddenToken)).isEqualTo(BoardEvent.tokenAdded(dungeon, hiddenToken.token().redacted()));
        BoardEvent hidden = maps.setRevealed(gm, sessionId, dungeon, new RevealMapCommand(false));
        BoardEvent forPlayers = filter.forPlayers(hidden);
        assertThat(forPlayers.type()).isEqualTo(EventType.MAP_REMOVED);
        assertThat(forPlayers.mapId()).isEqualTo(dungeon);
        assertThat(filter.forPlayers(hiddenToken)).isNull();

        BoardEvent renamedHidden = maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand("Crypt"));
        assertThat(filter.forPlayers(renamedHidden).type()).isEqualTo(EventType.MAP_REMOVED);
        BoardEvent added = maps.addMap(gm, sessionId, new AddMapCommand("Secret"));
        assertThat(filter.forPlayers(added)).isNull();
    }

    @Test
    void imagesOfHiddenMapsAreNotServedToPlayers() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0};
        UUID image = images.store(gm, sessionId, new MockMultipartFile("file", "m.png", "image/png", png),
                ImageType.BACKGROUND);
        maps.setImage(gm, sessionId, dungeon, image, 1000, 800);

        assertThatThrownBy(() -> images.get(player, sessionId, image))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThat(images.get(gm, sessionId, image)).isNotNull();

        reveal(dungeon, true);
        assertThat(images.get(player, sessionId, image)).isNotNull();
    }

    @Test
    void mapsCanBeRenamedAndRemovedButTheLastOneStays() {
        assertThat(maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand("  Crypt ")).map().name())
                .isEqualTo("Crypt");
        assertThatThrownBy(() -> maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand(" ")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");

        board.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));
        BoardEvent removed = maps.removeMap(gm, sessionId, dungeon);
        assertThat(removed.type()).isEqualTo(EventType.MAP_REMOVED);
        assertThat(mapsSeenBy(gm)).containsExactly(town);
        assertThatThrownBy(() -> board.moveToken(gm, sessionId, dungeon, new MoveTokenCommand(UUID.randomUUID(), 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        assertThatThrownBy(() -> maps.removeMap(gm, sessionId, town))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void aCampaignHasAReasonableMaximumOfMaps() {
        for (int i = 2; i < 20; i++) {
            maps.addMap(gm, sessionId, new AddMapCommand(""));
        }
        assertThat(mapsSeenBy(gm)).hasSize(20);
        assertThatThrownBy(() -> maps.addMap(gm, sessionId, new AddMapCommand("One too many")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void mapsOfOtherCampaignsAreOutOfReach() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> maps.removeMap(mallory, other.sessionId(), town))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> maps.removeMap(mallory, sessionId, town))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.addToken(mallory, other.sessionId(), town,
                new AddTokenCommand(TokenType.NPC, "X", null, 1, 1, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
    }
}
