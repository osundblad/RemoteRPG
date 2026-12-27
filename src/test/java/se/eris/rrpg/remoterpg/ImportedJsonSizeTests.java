package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.VttCampaigns;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A small file whose lists hold a great many things, which would take many times its size in memory, is refused before
 * they are made, whatever kind of import it is.
 */
@ApplicationTest
class ImportedJsonSizeTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ObjectImportService objects;
    @Autowired
    MapFileService maps;
    @Autowired
    ArchiveService archives;
    @Autowired
    VttCampaigns vtt;

    private TestCampaign campaign;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, snapshots, "Lists");
    }

    /** A list of so many empty objects, between the rest of the JSON. */
    private static byte[] many(String before, int count, String after) {
        return (before + "[" + "{},".repeat(count - 1) + "{}]" + after).getBytes(StandardCharsets.UTF_8);
    }

    /** An archive of the one file, a few kilobytes small. */
    private static InputStream zipped(String name, byte[] data) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(new ZipEntry(name));
            zip.write(data);
            zip.closeEntry();
        }
        assertThat(bytes.size()).isLessThan(50_000);
        return new ByteArrayInputStream(bytes.toByteArray());
    }

    @Test
    void objects() throws IOException {
        InputStream archive = zipped("objects.json",
                many("{\"format\":\"rrpg-objects\",\"version\":1,\"objects\":", 100_001, "}"));
        refused(() -> objects.importObjects(campaign.gm(), campaign.sessionId(), campaign.mapId(), "a.zip", archive, 0,
                0, false), HttpStatus.BAD_REQUEST, "objects.json holds too much");
    }

    @Test
    void aMap() throws IOException {
        InputStream archive = zipped("map.json", many("{\"images\":", 1_000_001, "}"));
        refused(() -> maps.importMap(campaign.gm(), campaign.sessionId(), archive), HttpStatus.BAD_REQUEST,
                "map.json holds too much");
    }

    @Test
    void aCampaign() throws IOException {
        InputStream archive = zipped("campaign.json", many("{\"sheets\":", 1_000_001, "}"));
        refused(() -> archives.importArchive(archive, "Ann", null), HttpStatus.BAD_REQUEST,
                "campaign.json holds too much");
    }

    @Test
    void aMapOfAnotherProgram() {
        InputStream file = new ByteArrayInputStream(many("{\"format\":0.3,\"lights\":", 500_001, "}"));
        refused(() -> vtt.create("a.dd2vtt", file, "Ann", null), HttpStatus.BAD_REQUEST, "The file holds too much");
    }
}
