package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** What the players hear of an NPC on a map with fog of war: of one they see what they see, of another nothing. */
@ApplicationTest
class UnseenTokensTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    MapService maps;
    @Autowired
    FogService fog;
    @Autowired
    StoredPositions positions;
    @Autowired
    PlayerFilter filter;
    @Autowired
    BoardEventPublisher publisher;
    @Autowired
    BrokerMessageRecorder broker;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    /** Revealed, far from the hero. */
    UUID ogre;
    /** Revealed, beside the hero. */
    UUID goblin;
    /** Beside the hero, not revealed. */
    UUID lurker;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Unseen", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        UUID hero = add(TokenType.PC, "Hero", 35, 35);
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(hero, 6));
        ogre = add(TokenType.NPC, "Ogre", 1800, 1200);
        goblin = add(TokenType.NPC, "Goblin", 105, 35);
        lurker = add(TokenType.NPC, "Lurker", 35, 105);
        reveal(ogre, true);
        reveal(goblin, true);
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        fog.recalculateNow(mapId);
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        assertThat(playersTokens()).containsExactlyInAnyOrder(hero, goblin);
    }

    private UUID add(TokenType type, String label, double x, double y) {
        return tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(type, label, null, x, y, "#ff0000", null, null)).token().id();
    }

    private BoardEvent reveal(UUID token, boolean revealed) {
        return tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(token, revealed));
    }

    private BoardEvent move(UUID token, double x, double y, boolean done) {
        return tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(token, x, y, done));
    }

    private BoardEvent edit(UUID token, double size) {
        return tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(token, "Renamed", "#00ff00", null, size));
    }

    private Set<UUID> playersTokens() {
        return board(snapshots, player, sessionId).maps().getFirst().tokens().stream().map(TokenDto::id)
                .collect(Collectors.toSet());
    }

    private void publish(BoardEvent event) {
        publisher.publish(sessionId, event);
    }

    @Test
    void ofAnNpcTheyDoNotSeeThePlayersHearNothing_whateverIsDoneToIt() {
        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(move(ogre, 1800, 1100, true));
            publish(move(lurker, 105, 105, true));
            for (UUID npc : List.of(ogre, lurker)) {
                publish(edit(npc, 2));
                publish(turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(npc, true)));
            }
            publish(reveal(ogre, false));
            publish(reveal(ogre, true));
            for (UUID npc : List.of(ogre, lurker)) {
                publish(tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(npc)));
            }
            assertThat(watch.payloads()).isEmpty();
        }
    }

    @Test
    void anNpcTheySeeGoesForThem_putDownOutOfSight_hiddenOrDeleted() {
        BoardEvent gone = BoardEvent.tokenRemoved(mapId, goblin);

        assertThat(filter.forPlayers(move(goblin, 1800, 1100, true))).isEqualTo(gone);
        assertThat(filter.forPlayers(move(goblin, 105, 35, true)).type()).isEqualTo(EventType.TOKEN_MOVED);
        assertThat(filter.forPlayers(reveal(goblin, false))).isEqualTo(gone);
        assertThat(filter.forPlayers(reveal(goblin, true)).type()).isEqualTo(EventType.TOKEN_UPDATED);
        assertThat(filter.forPlayers(tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(goblin))))
                .isEqualTo(gone);
    }

    @Test
    void anNpcDraggedThroughTheirSightGoesForThem_wherePutDownOrLeft() {
        try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
            publish(move(ogre, 105, 105, false));
            publish(move(ogre, 1700, 1100, false));
            assertThat(watch.payloads()).singleElement().satisfies(p -> assertThat(p).contains("TOKEN_MOVED"));
            publish(move(ogre, 1700, 1100, true));
            assertThat(watch.payloads()).hasSize(2).last().satisfies(p -> assertThat(p).contains("TOKEN_REMOVED"));
            publish(move(ogre, 1800, 1100, true));
            assertThat(watch.payloads()).hasSize(2);

            publish(move(ogre, 105, 105, false));
            publish(positions.settled(sessionId, mapId, StoredPositions.Kind.TOKEN, ogre)); // the drag was left
            assertThat(watch.payloads()).hasSize(4).last().satisfies(p -> assertThat(p).contains("TOKEN_REMOVED"));
        }
    }

    /** Big NPCs all round the edge of the hero's sight: some are seen on squares and not on hexes, or the other way. */
    @ParameterizedTest
    @EnumSource(value = GridShape.class, names = "SQUARES", mode = EnumSource.Mode.EXCLUDE)
    void anotherGridShowsAndHidesThoseItsShapeDoes_alsoWhenTheyStayWhereTheyAre(GridShape shape) {
        for (int i = 0; i < 60; i++) {
            double angle = i * Math.PI / 120;
            double far = 380 + i % 6 * 20;
            UUID troll = add(TokenType.NPC, "Troll " + i, 35 + far * Math.cos(angle), 35 + far * Math.sin(angle));
            edit(troll, 3);
            reveal(troll, true);
        }
        Set<UUID> before = playersTokens();
        Set<UUID> known = new HashSet<>(before);
        for (BoardEvent event : tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(shape, null))) {
            BoardEvent forPlayers = filter.forPlayers(event);
            if (forPlayers != null && forPlayers.type() == EventType.TOKEN_UPDATED) {
                known.add(forPlayers.token().id());
            } else if (forPlayers != null && forPlayers.type() == EventType.TOKEN_REMOVED) {
                assertThat(known.remove(forPlayers.tokenId())).isTrue();
            }
        }
        assertThat(playersTokens()).isNotEqualTo(before).isEqualTo(known);
    }
}
