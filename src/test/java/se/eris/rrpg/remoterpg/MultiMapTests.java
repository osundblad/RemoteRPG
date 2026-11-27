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
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.SpotDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ReorderMapsCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** A campaign has several maps; the GM decides which ones the players know about. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MultiMapTests {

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
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        town = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private List<UUID> mapsSeenBy(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().stream().map(MapBoardDto::id).toList();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return snapshots.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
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
        UUID rat = tokenCommands.addToken(gm, sessionId, dungeon,
                new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null)).token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, dungeon, new RevealTokenCommand(rat, true));

        reveal(dungeon, true);
        assertThat(mapsSeenBy(player)).containsExactly(town, dungeon);
        assertThat(map(player, dungeon).tokens()).hasSize(1);

        reveal(dungeon, false);
        assertThat(mapsSeenBy(player)).containsExactly(town);
        assertThat(map(gm, dungeon).tokens()).hasSize(1); // nothing was deleted
    }

    @Test
    void playersCannotTouchAMapThatIsHidden() {
        UUID rat = tokenCommands.addToken(gm, sessionId, dungeon,
                new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null)).token().id();
        boardSettings.updateSettings(gm, sessionId, new se.eris.rrpg.remoterpg.dto.SessionSettings(true, true, true));

        // Indistinguishable from a map that does not exist.
        assertThatThrownBy(() -> tokenCommands.moveToken(player, sessionId, dungeon, new MoveTokenCommand(rat, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> tokenCommands.addToken(player, sessionId, dungeon,
                new AddTokenCommand(TokenType.PC, "Sneak", null, 1, 1, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> drawingCommands.addStroke(player, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> drawingCommands.clearPlayerStrokes(player, sessionId, dungeon))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> tokenCommands.moveToken(player, sessionId, UUID.randomUUID(), new MoveTokenCommand(rat, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        reveal(dungeon, true);
        assertThat(drawingCommands.addStroke(player, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0))).stroke().playerDrawn()).isTrue();
    }

    @Test
    void aCopiedTokenIsTheSameCharacterWhateverItIsRenamedTo() {
        UUID aria = tokenCommands.addToken(gm, sessionId, town, new AddTokenCommand(TokenType.PC, "Aria", "Brave", 10, 10,
                "#ff0000", player.participantId(), null)).token().id();
        UUID hireling = tokenCommands.addToken(gm, sessionId, town, new AddTokenCommand(TokenType.PC, "Hireling", null, 90, 10,
                "#00ff00", player.participantId(), null)).token().id();
        assertThat(map(gm, town).tokens()).extracting(TokenDto::characterId).containsExactly(aria, hireling);

        // Both PCs of one player are copied, side by side, with their look, owner and description.
        List<BoardEvent> copied = tokenCommands.copyTokens(gm, sessionId, dungeon,
                new CopyTokensCommand(List.of(aria, hireling), 100, 200));
        assertThat(copied).extracting(e -> e.token().label()).containsExactly("Aria", "Hireling");
        assertThat(copied).extracting(e -> e.token().x()).containsExactly(100.0, 180.0);
        var ariaCopy = copied.getFirst().token();
        assertThat(ariaCopy.id()).isNotEqualTo(aria);
        assertThat(ariaCopy.characterId()).isEqualTo(aria);
        assertThat(ariaCopy.ownerParticipantId()).isEqualTo(player.participantId());
        assertThat(ariaCopy.description()).isEqualTo("Brave");
        assertThat(ariaCopy.color()).isEqualTo("#ff0000");

        // Renamed, the copy is still the same character, so it is not copied again; players never see the link.
        tokenCommands.updateToken(gm, sessionId, dungeon,
                new UpdateTokenCommand(ariaCopy.id(), "Aria the Bold", "#ff0000", null));
        assertThat(map(gm, town).tokens().getFirst().label()).isEqualTo("Aria");
        assertThat(map(gm, dungeon).tokens().getFirst().description()).isEqualTo("Brave");
        assertThat(tokenCommands.copyTokens(gm, sessionId, dungeon, new CopyTokensCommand(List.of(aria), 0, 0))).isEmpty();
        assertThat(map(gm, dungeon).tokens()).hasSize(2);
        reveal(dungeon, true);
        assertThat(map(player, dungeon).tokens()).extracting(TokenDto::characterId).containsOnlyNulls();

        assertThatThrownBy(() -> tokenCommands.copyTokens(player, sessionId, dungeon,
                new CopyTokensCommand(List.of(hireling), 0, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.copyTokens(gm, sessionId, dungeon,
                new CopyTokensCommand(java.util.Arrays.asList(aria, null), 0, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void copiesGoWhereTheClientPutsThem_inThePlacementAreas() {
        UUID aria = tokenCommands.addToken(gm, sessionId, town, new AddTokenCommand(TokenType.PC, "Aria", null, 10, 10,
                "#ff0000", player.participantId(), null)).token().id();
        UUID rat = tokenCommands.addToken(gm, sessionId, town, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10,
                "#777777", null, null)).token().id();

        List<BoardEvent> copied = tokenCommands.copyTokens(gm, sessionId, dungeon, new CopyTokensCommand(List.of(aria, rat),
                0, 0, List.of(new SpotDto(35, 35), new SpotDto(35, 1365))));

        assertThat(copied).extracting(e -> e.token().label(), e -> e.token().x(), e -> e.token().y())
                .containsExactly(tuple("Aria", 35.0, 35.0), tuple("Rat", 35.0, 1365.0));
        assertThatThrownBy(() -> tokenCommands.copyTokens(gm, sessionId, town, new CopyTokensCommand(List.of(aria), 0, 0,
                List.of())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void everythingBelongsToExactlyOneMap() {
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null)).token().id();
        tokenCommands.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));
        wallCommands.addWall(gm, sessionId, dungeon, new AddWallCommand(0, 0, 100, 0, WallKind.DOOR));
        drawingCommands.addStroke(gm, sessionId, dungeon, new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0)));

        assertThat(map(gm, town).tokens()).hasSize(1);
        assertThat(map(gm, town).walls()).isEmpty();
        assertThat(map(gm, town).strokes()).isEmpty();
        assertThat(map(gm, dungeon).tokens()).hasSize(1);
        assertThat(map(gm, dungeon).walls()).hasSize(1);
        assertThat(map(gm, dungeon).strokes()).hasSize(1);

        // A token cannot be moved through the wrong map.
        assertThatThrownBy(() -> tokenCommands.moveToken(gm, sessionId, dungeon, new MoveTokenCommand(pc, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        // Clearing drawings only affects one map.
        drawingCommands.clearStrokes(gm, sessionId, town);
        assertThat(map(gm, dungeon).strokes()).hasSize(1);
        drawingCommands.clearStrokes(gm, sessionId, dungeon);
        assertThat(map(gm, dungeon).strokes()).isEmpty();
    }

    @Test
    void fogIsConfiguredPerMap() {
        tokenCommands.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 900, 900, "#00ff00", null, null));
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
        BoardEvent hiddenToken = tokenCommands.addToken(gm, sessionId, dungeon,
                new AddTokenCommand(TokenType.PC, "Rat", null, 10, 10, "#00ff00", null, null));
        BoardEvent hiddenStroke = drawingCommands.addStroke(gm, sessionId, dungeon,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0, 1.0)));
        BoardEvent hiddenClear = drawingCommands.clearStrokes(gm, sessionId, dungeon);
        BoardEvent shownToken = tokenCommands.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.PC, "Dog", null, 10, 10, "#00ff00", null, null));

        assertThat(filter.forPlayers(hiddenToken)).isNull();
        assertThat(filter.forPlayers(hiddenStroke)).isNull();
        assertThat(filter.forPlayers(hiddenClear)).isNull();
        // Token events reach players without the character id.
        assertThat(filter.forPlayers(shownToken)).isEqualTo(BoardEvent.tokenAdded(town, shownToken.token().redacted(true)));

        // Hiding a map that was shown tells players to drop it; revealing tells them it exists.
        BoardEvent shown = maps.setRevealed(gm, sessionId, dungeon, new RevealMapCommand(true));
        assertThat(filter.forPlayers(shown)).isEqualTo(shown);
        assertThat(filter.forPlayers(hiddenToken)).isEqualTo(BoardEvent.tokenAdded(dungeon, hiddenToken.token().redacted(true)));
        BoardEvent hidden = maps.setRevealed(gm, sessionId, dungeon, new RevealMapCommand(false));
        BoardEvent forPlayers = filter.forPlayers(hidden);
        assertThat(forPlayers.type()).isEqualTo(EventType.MAP_REMOVED);
        assertThat(forPlayers.mapId()).isEqualTo(dungeon);
        assertThat(filter.forPlayers(hiddenToken)).isNull();

        // Of a hidden map they hear nothing more: not that it was renamed, nor that it exists at all.
        BoardEvent renamedHidden = maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand("Crypt"));
        assertThat(filter.forPlayers(renamedHidden)).isNull();
        BoardEvent hiddenAgain = maps.setRevealed(gm, sessionId, dungeon, new RevealMapCommand(false));
        assertThat(filter.forPlayers(hiddenAgain)).isNull();
        BoardEvent added = maps.addMap(gm, sessionId, new AddMapCommand("Secret"));
        assertThat(filter.forPlayers(added)).isNull();
    }

    @Test
    void theGmPutsTheMapTabsInAnotherOrder() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        reveal(cave, true);

        List<BoardEvent> events = maps.reorderMaps(gm, sessionId, new ReorderMapsCommand(List.of(cave, town, dungeon)));

        assertThat(mapsSeenBy(gm)).containsExactly(cave, town, dungeon);
        assertThat(mapsSeenBy(player)).containsExactly(cave, town);
        assertThat(events).extracting(e -> e.map().id()).containsExactlyInAnyOrder(cave, town, dungeon);
        assertThat(events).extracting(e -> e.map().sortOrder()).containsExactlyInAnyOrder(0, 1, 2);
        // The hidden map's new place does not tell the players it exists.
        BoardEvent dungeonMoved = events.stream().filter(e -> e.mapId().equals(dungeon)).findFirst().orElseThrow();
        assertThat(filter.forPlayers(dungeonMoved)).isNull();

        assertThat(maps.reorderMaps(gm, sessionId, new ReorderMapsCommand(List.of(cave, town, dungeon)))).isEmpty();
        assertThat(maps.reorderMaps(gm, sessionId, new ReorderMapsCommand(List.of(cave, dungeon, town))))
                .extracting(BoardEvent::mapId).containsExactlyInAnyOrder(dungeon, town);
    }

    @Test
    void theMapOrderMustListEveryMapAndOnlyTheGmChangesIt() {
        assertThatThrownBy(() -> maps.reorderMaps(player, sessionId, new ReorderMapsCommand(List.of(dungeon, town))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.reorderMaps(gm, sessionId, new ReorderMapsCommand(List.of(dungeon))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("out of date");
        assertThatThrownBy(() -> maps.reorderMaps(gm, sessionId,
                new ReorderMapsCommand(List.of(dungeon, town, UUID.randomUUID()))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("out of date");
        assertThatThrownBy(() -> maps.reorderMaps(gm, sessionId, new ReorderMapsCommand(List.of(dungeon, dungeon))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("out of date");
        assertThat(mapsSeenBy(gm)).containsExactly(town, dungeon);
    }

    @Test
    void imagesOfHiddenMapsAreNotServedToPlayers() {
        UUID image = TestImages.storeBackground(images, gm, sessionId);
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
        // Unicode's spaces too, as a campaign's name is
        assertThat(maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand("\u2003Crypt\u3000")).map().name())
                .isEqualTo("Crypt");
        assertThatThrownBy(() -> maps.renameMap(gm, sessionId, dungeon, new RenameMapCommand(" ")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400")
                .hasMessageContaining("Map name must be 1-50 characters");

        tokenCommands.addToken(gm, sessionId, dungeon, new AddTokenCommand(TokenType.NPC, "Rat", null, 10, 10, "#00ff00", null, null));
        BoardEvent removed = maps.removeMap(gm, sessionId, dungeon);
        assertThat(removed.type()).isEqualTo(EventType.MAP_REMOVED);
        // The dungeon was hidden: the players do not learn that it was there
        assertThat(filter.forPlayers(removed)).isNull();
        assertThat(mapsSeenBy(gm)).containsExactly(town);
        assertThatThrownBy(() -> tokenCommands.moveToken(gm, sessionId, dungeon, new MoveTokenCommand(UUID.randomUUID(), 1, 1, true)))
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
        assertThatThrownBy(() -> tokenCommands.addToken(mallory, other.sessionId(), town,
                new AddTokenCommand(TokenType.NPC, "X", null, 1, 1, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
    }

    @Test
    void playersLoseARevealedMapThatIsDeleted() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        reveal(cave, true);

        BoardEvent removed = maps.removeMap(gm, sessionId, cave);

        assertThat(filter.forPlayers(removed)).isEqualTo(removed);
    }

    /** Whether the players knew a map steers the filter only; it never goes out with the event. */
    @Test
    void whetherThePlayersKnewAMapIsNeverSent() throws Exception {
        BoardEvent hidden = BoardEvent.mapRemoved(dungeon, true);

        String sent = new tools.jackson.databind.ObjectMapper().writeValueAsString(hidden);

        assertThat(sent).doesNotContain("playersKnew").contains("MAP_REMOVED");
    }
}
