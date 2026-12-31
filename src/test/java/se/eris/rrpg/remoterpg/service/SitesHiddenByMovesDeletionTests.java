package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What is known of the sites a move hid goes with their map. */
@ApplicationTest
class SitesHiddenByMovesDeletionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    SitesHiddenByMoves hidden;

    private final UUID siteId = UUID.randomUUID();
    private TestCampaign campaign;
    private UUID mapId;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Hidden by moves", "Alice");
        mapId = maps.addMap(campaign.gm(), campaign.sessionId(), new AddMapCommand("The March",
                new NewTravelMap(8, 6, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
        hidden.add(mapId, siteId);
    }

    @Test
    void withTheMapAlone() {
        maps.removeMap(campaign.gm(), campaign.sessionId(), mapId);

        assertThat(hidden.contains(mapId, siteId)).isFalse();
    }

    @Test
    void withTheWholeCampaign() {
        sessions.deleteCampaign(campaign.sessionId());

        assertThat(hidden.contains(mapId, siteId)).isFalse();
    }
}
