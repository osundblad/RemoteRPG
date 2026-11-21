package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.CampaignOrder;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign goes from memory when nobody uses it, and is read back as it was when it is needed; lists of all
 * campaigns (the admin's) are read from the database without bringing every campaign into memory.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class StoreMemoryTests {

    @Autowired
    SessionService sessions;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignStore store;
    @Autowired
    CampaignOrder order;

    /** Forgets the campaign, as the writer does once nobody used it for a while. */
    private void forget(UUID campaignId) {
        order.lock(campaignId);
        try {
            assertThat(store.forget(campaignId, 0)).isTrue();
        } finally {
            order.unlock(campaignId);
        }
    }

    @Test
    void aForgottenCampaignStaysOutOfMemoryForTheAdminsList_andIsReadBackAsItWasWhenOpened() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Idle", "GM"));
        UUID id = info.sessionId();
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), id, Role.GM);
        UUID mapId = sessions.snapshot(gm, id).maps().getFirst().id();
        tokenCommands.addToken(gm, id, mapId, new AddTokenCommand(TokenType.NPC, "Orc", "Smelly", 35, 35, "#00ff00",
                null, null));
        List<TokenDto> before = sessions.snapshot(gm, id).maps().getFirst().tokens();
        long loads = store.loads();

        forget(id);
        assertThat(store.isLoaded(id)).isFalse();

        AdminSessionDto listed = sessions.listAll().stream().filter(s -> s.id().equals(id)).findFirst().orElseThrow();
        assertThat(listed.participantCount()).isEqualTo(1);
        assertThat(listed.mapCount()).isEqualTo(1);
        assertThat(store.isLoaded(id)).isFalse();

        assertThat(sessions.snapshot(gm, id).maps().getFirst().tokens()).isEqualTo(before);
        assertThat(store.isLoaded(id)).isTrue();
        assertThat(store.loads()).isEqualTo(loads + 1);
    }
}
