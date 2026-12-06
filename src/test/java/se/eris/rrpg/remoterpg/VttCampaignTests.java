package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.VttCampaigns;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A new campaign made from a Universal VTT file (the home page's Create from file): named after the file, with the
 * caller as its game master and the file's map, walls and all, as its first map.
 */
@ApplicationTest
class VttCampaignTests {

    @Autowired
    VttCampaigns vttCampaigns;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallRepository walls;
    @Autowired
    GameSessionRepository campaigns;

    /** A map 10 by 6 squares of 100 pixels, with a wall along its top and a closed door in it. */
    static byte[] cellar() {
        String picture = Base64.getEncoder().encodeToString(TestImages.pngOfSize(1000, 600));
        return """
                {"format":0.3,"resolution":{"map_origin":{"x":0,"y":0},"map_size":{"x":10,"y":6},"pixels_per_grid":100},
                 "line_of_sight":[[{"x":1,"y":1},{"x":9,"y":1}]],
                 "portals":[{"position":{"x":4.5,"y":1},"bounds":[{"x":4,"y":1},{"x":5,"y":1}],"closed":true}],
                 "environment":{"baked_lighting":true},"image":"%s"}"""
                .formatted(picture).getBytes(StandardCharsets.UTF_8);
    }

    private SessionInfo create(String filename, byte[] file) {
        return vttCampaigns.create(filename, new ByteArrayInputStream(file), "Morgan", null);
    }

    private MapBoardDto firstMap(SessionInfo info) {
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        BoardSnapshot board = board(snapshots, gm, info.sessionId());
        assertThat(board.maps()).hasSize(1);
        return board.maps().getFirst();
    }

    @Test
    void isNamedAfterTheFile_withTheCallerAsItsGameMaster_andTheFilesMapAsItsFirst() {
        SessionInfo info = create("Cellar.dd2vtt", cellar());

        assertThat(info.sessionName()).isEqualTo("Cellar");
        assertThat(info.role()).isEqualTo(Role.GM);
        assertThat(info.displayName()).isEqualTo("Morgan");
        assertThat(info.joinCode()).isNotBlank();
        assertThat(info.rejoinKey()).isNotBlank();
        MapBoardDto map = firstMap(info);
        assertThat(map.name()).isEqualTo("Map 1");
        assertThat(map.mapImageId()).isNotNull();
        assertThat(walls.findByMapIdOrderByCreatedAt(map.id())).isNotEmpty();
    }

    @Test
    void takesTheMapInAZipArchive() throws IOException {
        SessionInfo info = create("Tower.zip", zip("maps/tower.dd2vtt", cellar()));

        assertThat(info.sessionName()).isEqualTo("Tower");
        assertThat(firstMap(info).mapImageId()).isNotNull();
    }

    @Test
    void leavesNoCampaignBehind_whenTheFileIsNoMap() {
        String name = "Broken " + UUID.randomUUID();

        Refusals.refused(() -> create(name + ".dd2vtt", "not a map".getBytes(StandardCharsets.UTF_8)),
                HttpStatus.BAD_REQUEST, "neither a campaign file");
        assertThat(campaigns.findAll()).extracting(GameSession::getName).doesNotContain(name);
    }

    @Test
    void saysWhatIsWrongWithAMap_otherThanItsBeingNone() {
        byte[] withoutPicture = """
                {"format":0.3,"resolution":{"map_origin":{"x":0,"y":0},"map_size":{"x":10,"y":6},"pixels_per_grid":100}}"""
                .getBytes(StandardCharsets.UTF_8);

        Refusals.refused(() -> create("Empty.dd2vtt", withoutPicture), HttpStatus.BAD_REQUEST,
                "The file holds no picture");
    }

    private static byte[] zip(String name, byte[] data) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(new ZipEntry(name));
            zip.write(data);
            zip.closeEntry();
        }
        return bytes.toByteArray();
    }
}
