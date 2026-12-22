package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** What was last sent about the light of a map is forgotten once the map is gone, deleted or with its campaign. */
@ApplicationTest
class LightMemoryTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    ObjectCommands objects;
    @Autowired
    LightService lights;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID firstMap;
    UUID cellar;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Lit");
        gm = campaign.gm();
        sessionId = campaign.sessionId();
        firstMap = campaign.mapId();
        cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        lit(firstMap);
        lit(cellar);
    }

    /** Makes the map dark with a lamp on it, and waits until its light was sent. */
    private void lit(UUID mapId) {
        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#000000", false));
        UUID lamp = objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Lamp", null, 140, 140, 1, 1, false, "#ffffff00", null)).object().id();
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(lamp, "Lamp", null, 1, 1, false, false,
                false, false, null, null, null, null, null, null, new Light(3, "#ffcc88", 0.8, true, true)));
        await().atMost(Duration.ofSeconds(10)).until(() -> lights.updatesDone() && lights.remembers(mapId));
    }

    @Test
    void aDeletedMapIsForgotten() {
        maps.removeMap(gm, sessionId, cellar);

        assertThat(lights.remembers(cellar)).isFalse();
        assertThat(lights.remembers(firstMap)).isTrue();
    }

    @Test
    void theMapsOfADeletedCampaignAreForgotten() {
        sessions.deleteCampaign(sessionId);

        assertThat(lights.remembers(firstMap)).isFalse();
        assertThat(lights.remembers(cellar)).isFalse();
    }
}
