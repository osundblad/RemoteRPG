package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.service.BackgroundDesignService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A map keeps the design its background was generated from, for its GM to open again: kept in the database as the page
 * sent it, and gone with the map or its campaign once their deletion is committed.
 */
@ApplicationTest
class BackgroundDesignTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    BackgroundDesignService designs;
    @Autowired
    BackgroundDesignRepository store;
    @Autowired
    PlatformTransactionManager transactions;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;
    UUID dungeon;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Designed", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        town = campaign.mapId();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private static JsonNode json(String text) {
        return JSON.readTree(text);
    }

    private static BackgroundDesignDto design(UUID imageId) {
        return new BackgroundDesignDto(imageId, json("""
                {"version": 1, "base": {"material": "grass", "seed": 7},
                 "features": [{"kind": "lake", "points": [[1, 2], [3, 4]], "later": true}], "unknown": "kept"}
                """));
    }

    @Test
    void aMapHasNoDesignUntilTheGmSavesOne() {
        assertThat(designs.design(gm, sessionId, town)).isEmpty();
    }

    @Test
    void theGmSavesAMapsDesignAndReadsItBack_asItCame_forThatMapOnly() {
        UUID picture = images.store(gm, sessionId, TestImages.png("grass-7.png"), ImageType.BACKGROUND);
        BackgroundDesignDto sent = design(picture);

        designs.save(gm, sessionId, town, sent);

        BackgroundDesignDto kept = designs.design(gm, sessionId, town).orElseThrow();
        assertThat(kept.imageId()).isEqualTo(picture);
        assertThat(kept.design()).isEqualTo(sent.design());
        assertThat(kept.design().path("unknown").asString()).isEqualTo("kept");
        assertThat(designs.design(gm, sessionId, dungeon)).isEmpty();
    }

    @Test
    void aSavedDesignIsACopy_andANewOneTakesItsPlace() {
        ObjectNode sent = (ObjectNode) design(null).design();
        designs.save(gm, sessionId, town, new BackgroundDesignDto(null, sent));
        sent.put("version", 99);
        assertThat(designs.design(gm, sessionId, town).orElseThrow().design().path("version").asInt()).isEqualTo(1);

        designs.save(gm, sessionId, town, new BackgroundDesignDto(null, json("{\"version\": 2}")));
        assertThat(designs.design(gm, sessionId, town).orElseThrow().design()).isEqualTo(json("{\"version\": 2}"));
    }

    @Test
    void onlyTheGmMayReadOrSaveADesign_ofAMapOfTheCampaign() {
        refused(() -> designs.design(player, sessionId, town), HttpStatus.FORBIDDEN, "game master");
        refused(() -> designs.save(player, sessionId, town, design(null)), HttpStatus.FORBIDDEN, "game master");
        refused(() -> designs.save(gm, sessionId, UUID.randomUUID(), design(null)), HttpStatus.NOT_FOUND,
                "Map not found");
        assertThat(store.findById(town)).isEmpty();
    }

    @Test
    void whatIsNoDesign_aTooLargeOne_orAnotherCampaignsPicture_isRefused() {
        refused(() -> designs.save(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "a version");
        refused(() -> designs.save(gm, sessionId, town, new BackgroundDesignDto(null, null)),
                HttpStatus.BAD_REQUEST, "a version");
        refused(() -> designs.save(gm, sessionId, town, new BackgroundDesignDto(null, json("[1, 2]"))),
                HttpStatus.BAD_REQUEST, "a version");
        refused(() -> designs.save(gm, sessionId, town, new BackgroundDesignDto(null, json("{\"version\": \"1\"}"))),
                HttpStatus.BAD_REQUEST, "a version");

        ObjectNode huge = (ObjectNode) json("{\"version\": 1}");
        huge.put("filler", "x".repeat(256 * 1024));
        refused(() -> designs.save(gm, sessionId, town, new BackgroundDesignDto(null, huge)),
                HttpStatus.BAD_REQUEST, "too large");

        TestCampaign other = TestCampaign.create(sessions, members, snapshots, "Other", "Bo");
        UUID theirs = images.store(other.gm(), other.sessionId(), TestImages.png("theirs.png"), ImageType.BACKGROUND);
        refused(() -> designs.save(gm, sessionId, town, design(theirs)), HttpStatus.BAD_REQUEST, "Unknown image");
        assertThat(store.findById(town)).isEmpty();
    }

    @Test
    void aDeletedMapsDesignIsForgotten_unlessTheDeletionFails() {
        designs.save(gm, sessionId, dungeon, design(null));

        assertThatThrownBy(() -> new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            maps.removeMap(gm, sessionId, dungeon);
            throw new IllegalStateException("The commit fails");
        })).hasMessage("The commit fails");
        assertThat(store.findById(dungeon)).isPresent();

        maps.removeMap(gm, sessionId, dungeon);
        assertThat(store.findById(dungeon)).isEmpty();
    }

    @Test
    void aDeletedCampaignsDesignsAreForgotten() {
        designs.save(gm, sessionId, town, design(null));
        designs.save(gm, sessionId, dungeon, design(null));

        sessions.deleteCampaign(sessionId);

        assertThat(store.findById(town)).isEmpty();
        assertThat(store.findById(dungeon)).isEmpty();
    }
}
