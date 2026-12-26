package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.AwaitFog;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCache;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A campaign goes from memory when nobody uses it, and is read back as it was when it is needed; lists of all
 * campaigns (the admin's) are read from the database without bringing every campaign into memory.
 */
@ApplicationTest
class StoreMemoryTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignStore store;
    @Autowired
    CampaignOrder order;
    @Autowired
    MapService maps;
    @Autowired
    DrawingCommands drawings;
    @Autowired
    FogService fog;
    @Autowired
    WallCache walls;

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
    void mapsThatComeAndGoLeaveNothingOfThemKeptWithTheCampaign() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Caves come and go", "GM"), null);
        UUID id = info.sessionId();
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), id, Role.GM);
        UUID stays = board(snapshots, gm, id).maps().getFirst().id();
        // A drawing on the map that stays, so that those below change nothing in how much is kept of it
        drawings.addStroke(gm, id, stays, new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 5.0, 5.0), null, null));
        board(snapshots, gm, id);
        int before = store.committed(id).views();

        for (int i = 0; i < 20; i++) {
            // A map without walls, with fog and a PC that looks about: its records and what the fog keeps of it
            UUID cave = maps.addMap(gm, id, new AddMapCommand("Cave " + i)).map().id();
            maps.updateFogSettings(gm, id, cave, new FogSettings(true, true));
            UUID pc = tokenCommands.addToken(gm, id, cave, Dtos.addToken(TokenType.PC, "Alice", null, 665, 665,
                    "#ff0000", null, null)).token().id();
            tokenCommands.setVision(gm, id, cave, Dtos.setVision(pc, 8));
            AwaitFog.done(fog);
            board(snapshots, gm, id);
            assertThat(store.committed(id).views()).as("with cave %d", i).isGreaterThan(before);

            // Every other cave leaves a drawing on the map that stays with the cave's id as its own, which a client
            // may choose: the drawing has nothing to do with the cave
            if (i % 2 == 1) {
                drawings.addStroke(gm, id, stays, new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 10.0 + i, 10.0),
                        null, cave));
            }
            maps.removeMap(gm, id, cave);
            AwaitFog.done(fog);
        }

        board(snapshots, gm, id);
        assertThat(store.committed(id).views()).as("kept with the campaign once twenty caves came and went")
                .isLessThanOrEqualTo(before);
    }

    /** Asked for as the map is deleted: the campaign's state has the map no more, and keeps nothing for it. */
    @Test
    void aDeletedMapsThingsAskedForAreNone_andAreNotKept() {
        SessionInfo info = sessions.create(new CreateSessionRequest("A cave goes", "GM"), null);
        UUID id = info.sessionId();
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), id, Role.GM);
        UUID cave = maps.addMap(gm, id, new AddMapCommand("Cave")).map().id();
        maps.removeMap(gm, id, cave);
        AwaitFog.done(fog);
        int before = store.committed(id).views();

        assertThat(walls.committedOnMap(id, cave)).isEmpty();
        assertThat(walls.onMap(id, cave)).isEmpty();
        assertThat(store.committed(id).views()).isEqualTo(before);
    }

    @Test
    void aForgottenCampaignStaysOutOfMemoryForTheAdminsList_andIsReadBackAsItWasWhenOpened() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Idle", "GM"), null);
        UUID id = info.sessionId();
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), id, Role.GM);
        UUID mapId = board(snapshots, gm, id).maps().getFirst().id();
        tokenCommands.addToken(gm, id, mapId, Dtos.addToken(TokenType.NPC, "Orc", "Smelly", 35, 35, "#00ff00",
                null, null));
        List<TokenDto> before = board(snapshots, gm, id).maps().getFirst().tokens();
        long loads = store.loads();

        forget(id);
        assertThat(store.isLoaded(id)).isFalse();

        AdminSessionDto listed = sessions.listAll(null, (_, _) -> false, (_, _) -> false).stream().filter(s -> s.id()
                .equals(id)).findFirst()
                .orElseThrow();
        assertThat(listed.participantCount()).isEqualTo(1);
        assertThat(listed.mapCount()).isEqualTo(1);
        assertThat(store.isLoaded(id)).isFalse();

        assertThat(board(snapshots, gm, id).maps().getFirst().tokens()).isEqualTo(before);
        assertThat(store.isLoaded(id)).isTrue();
        assertThat(store.loads()).isEqualTo(loads + 1);
    }
}
