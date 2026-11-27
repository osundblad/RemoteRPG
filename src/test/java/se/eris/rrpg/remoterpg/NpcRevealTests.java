package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** New NPCs are the GM's secret until revealed; PCs are always known to the players. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class NpcRevealTests {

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
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pc;
    BoardEvent npcAdded;
    UUID npc;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Reveal", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
        npcAdded = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 20, 20, "#00ff00", null, null));
        npc = npcAdded.token().id();
    }

    private List<UUID> tokenIdsSeenBy(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().getFirst().tokens().stream().map(TokenDto::id).toList();
    }

    @Test
    void newNpcsAreHiddenFromThePlayersUntilRevealed() {
        assertThat(npcAdded.token().revealed()).isFalse();
        assertThat(filter.forPlayers(npcAdded)).isNull();
        assertThat(tokenIdsSeenBy(player)).containsExactly(pc);
        assertThat(tokenIdsSeenBy(gm)).containsExactly(pc, npc);

        BoardEvent revealed = tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc, true));
        assertThat(filter.forPlayers(revealed)).isEqualTo(BoardEvent.tokenUpdated(mapId, revealed.token().redacted(true)));
        assertThat(tokenIdsSeenBy(player)).containsExactly(pc, npc);

        BoardEvent hidden = tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc, false));
        assertThat(filter.forPlayers(hidden).type()).isEqualTo(EventType.TOKEN_REMOVED);
        assertThat(tokenIdsSeenBy(player)).containsExactly(pc);
    }

    @Test
    void onlyTheGmRevealsAndOnlyNpcs() {
        boardSettings.updateSettings(gm, sessionId, new se.eris.rrpg.remoterpg.dto.SessionSettings(true, true, true));
        assertThatThrownBy(() -> tokenCommands.setTokenRevealed(player, sessionId, mapId, new RevealTokenCommand(npc, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(pc, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThat(tokenIdsSeenBy(player)).containsExactly(pc);
    }
}
