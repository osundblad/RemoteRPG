package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.PlacementAreasCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Each map has an area for new PCs, one for new NPCs and one for new objects, which the GM can move and resize. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class PlacementAreaTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
    }

    private MapBoardDto map(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().getFirst();
    }

    @Test
    void aNewMapUsesTheDefaultAreas() {
        MapBoardDto map = map(gm);
        assertThat(map.pcArea()).isNull();
        assertThat(map.npcArea()).isNull();
        assertThat(map.objectArea()).isNull();
    }

    @Test
    void theGmSetsTheAreas_andThePlayersGetThemToo_forTheirOwnPcs() {
        AreaDto pcs = new AreaDto(140, 70, 420, 140);
        AreaDto objects = new AreaDto(700, 1260, 700, 140);

        BoardEvent event = maps.setPlacementAreas(gm, sessionId, mapId, new PlacementAreasCommand(pcs, null, objects));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().pcArea()).isEqualTo(pcs);
        assertThat(event.map().npcArea()).isNull();
        assertThat(map(gm).objectArea()).isEqualTo(objects);
        // A player adding their own PC puts it in the PCs' area, so players know it.
        assertThat(map(player).pcArea()).isEqualTo(pcs);
    }

    @Test
    void anAreaSetToNullGoesBackToTheDefault() {
        AreaDto pcs = new AreaDto(140, 70, 420, 140);
        maps.setPlacementAreas(gm, sessionId, mapId, new PlacementAreasCommand(pcs, pcs, pcs));

        maps.setPlacementAreas(gm, sessionId, mapId, new PlacementAreasCommand(null, pcs, null));

        assertThat(map(gm).pcArea()).isNull();
        assertThat(map(gm).npcArea()).isEqualTo(pcs);
        assertThat(map(gm).objectArea()).isNull();
    }

    @Nested
    class Refused {

        @Test
        void forAPlayer() {
            assertThatThrownBy(() -> maps.setPlacementAreas(player, sessionId, mapId,
                    new PlacementAreasCommand(new AreaDto(0, 0, 140, 140), null, null)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        }

        @ParameterizedTest(name = "{0},{1} {2}x{3}")
        @CsvSource({
                "0, 0, 69, 140", // narrower than a square
                "0, 0, 140, 0", // no height
                "0, 0, 20001, 140", // wider than a board can be
                "200000, 0, 140, 140", // off every board
        })
        void forAnAreaThatCannotBe(int x, int y, int width, int height) {
            assertThatThrownBy(() -> maps.setPlacementAreas(gm, sessionId, mapId,
                    new PlacementAreasCommand(null, new AreaDto(x, y, width, height), null)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        }
    }
}
