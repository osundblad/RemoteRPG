package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Tables that take far more as text than they do in their file, uploaded and downloaded within a set memory. */
@ApplicationTest
class GeneratorMemoryTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    GeneratorService generator;
    @Autowired
    JdbcTemplate jdbc;

    private ParticipantPrincipal gm;
    private String owner;
    private UUID project;

    @BeforeEach
    void setUp() {
        gm = TestCampaign.create(sessions, snapshots, "Memory").gm();
        owner = "memory-" + UUID.randomUUID() + "@example.com";
        project = generator.create(gm, owner, new GeneratorProjectRequest("Memory", "", false)).id();
    }

    /** A table within so many others, with so many empty sub-tables. */
    private static byte[] nest(int levels, int subTables, String subTable) {
        return ("{\"entries\":[],\"subTables\":[".repeat(levels)
                + (subTable + ",").repeat(subTables - 1) + subTable + "]}".repeat(levels))
                .getBytes(StandardCharsets.UTF_8);
    }

    private static long allocated() {
        return ((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getCurrentThreadAllocatedBytes();
    }

    @Test
    void aBrokenTableIsNotWrittenLongerThanItMayBeKept() {
        byte[] file = nest(240, 190_000, "{}");
        assertThat(generator.upload(gm, owner, project, Map.of("Deep.json", file), false).errors())
                .singleElement().asString().endsWith("too large to keep");
    }

    @Test
    void brokenTablesThatAreMoreThanAProjectMayHoldAreRefusedAsTheyAreRead() {
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (int i = 0; i < 1_000; i++) {
            files.put("Table" + i + ".json", nest(200, 40, "{}"));
        }
        long before = allocated();

        assertThatThrownBy(() -> generator.upload(gm, owner, project, files, false))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Nothing was added")
                .hasMessageContaining("20 MB together");

        assertThat(jdbc.queryForObject("select count(*) from generator_table where project_id = ?", Integer.class,
                project)).isZero();
        assertThat(allocated() - before).isLessThan(1_200_000_000);
    }

    /** What is wrong with a table may be many times as long as the table. */
    @Test
    void whatIsWrongWithTheTablesCountsToo() {
        byte[] file = ("{\"entries\":[],\"attributes\":{\"" + "a".repeat(460) + "\":[" + "null,".repeat(49) + "null]}}")
                .getBytes(StandardCharsets.UTF_8);
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (int i = 0; i < 9_000; i++) {
            files.put("Table" + i + ".json", file);
        }

        assertThatThrownBy(() -> generator.upload(gm, owner, project, files, false))
                .hasMessageContaining("20 MB together");
    }

    @Test
    void aTableIsDownloadedWithoutBeingWrittenInMemoryFirst() throws IOException {
        String subTables = IntStream.range(0, 60_000).mapToObj(i -> "{\"name\":\"n" + i + "\"}")
                .collect(Collectors.joining(","));
        String wide = "{\"name\":\"a\",\"entries\":[],\"subTables\":[".repeat(19) + subTables + "]}".repeat(19);
        assertThat(generator.upload(gm, owner, project,
                Map.of("a.json", wide.getBytes(StandardCharsets.UTF_8)), false).added()).containsExactly("a");
        long before = allocated();

        generator.download(gm, owner, project, OutputStream.nullOutputStream());

        // Reading it takes about 35 MB, and writing it in memory first another 20
        assertThat(allocated() - before).isLessThan(45_000_000);
    }

    /** A refusal as the archive is written, such as one for its size, answers as what it is. */
    @Test
    void aRefusalInTheMiddleOfADownloadComesAsItIs() {
        String subTables = IntStream.range(0, 60_000).mapToObj(i -> "{\"name\":\"n" + i + "\"}")
                .collect(Collectors.joining(","));
        generator.upload(gm, owner, project, Map.of("a.json",
                ("{\"name\":\"a\",\"entries\":[],\"subTables\":[" + subTables + "]}").getBytes(StandardCharsets.UTF_8)),
                false);
        ResponseStatusException full = new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE);

        assertThatThrownBy(() -> generator.download(gm, owner, project, new OutputStream() {
            private int written;

            @Override
            public void write(int b) {
                if (++written > 10_000) {
                    throw full;
                }
            }
        })).isSameAs(full);
    }
}
