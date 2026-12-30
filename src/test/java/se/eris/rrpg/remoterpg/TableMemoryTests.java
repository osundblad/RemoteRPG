package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.IntFunction;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** What tables count as ({@link GeneratorTable#getSizeOnceRead}), beside the memory they take once read. */
@ApplicationTest
class TableMemoryTests {

    /** How many times what they count as tables may take in memory. */
    private static final int TIMES = 12;

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorTableRepository tables;
    @Autowired
    JsonMapper json;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactionManager;

    private ParticipantPrincipal gm;
    private String owner;
    private UUID project;

    @BeforeEach
    void setUp() {
        gm = TestCampaign.create(sessions, snapshots, "Memory").gm();
        owner = "memory-" + UUID.randomUUID() + "@example.com";
        project = generator.create(gm, owner, new GeneratorProjectRequest("Memory", "", false)).id();
    }

    private static String many(int count, IntFunction<String> one) {
        return IntStream.range(0, count).mapToObj(one).collect(Collectors.joining(","));
    }

    private static String rows(int count, IntFunction<String> row) {
        return "\"entries\":[" + many(count, row) + "]";
    }

    /** The kinds of rows that take the most memory for what they count as, and some usual ones. */
    private static Map<String, String> kinds() {
        Map<String, String> kinds = new LinkedHashMap<>();
        kinds.put("empty rows", rows(2_000, _ -> "{}"));
        kinds.put("short results", rows(2_000, _ -> "{\"result\":\"a\"}"));
        kinds.put("rows with a limit", rows(2_000, _ -> "{\"limit\":1}"));
        kinds.put("many parameters", rows(20, _ -> "{\"parameters\":["
                + many(1_000, i -> "\"" + Integer.toString(i, 36) + "\"") + "]}"));
        kinds.put("many shared limits", rows(20, _ -> "{\"limits\":{"
                + many(1_000, i -> "\"" + Integer.toString(i, 36) + "\":1") + "}}"));
        kinds.put("shared limits with a name of other letters", rows(20, _ -> "{\"limits\":{"
                + many(1_000, i -> "\"\u0141" + Integer.toString(i, 36) + "\":1") + "}}"));
        kinds.put("many sub-tables", rows(1, _ -> "{}") + ",\"subTables\":["
                + many(1_000, i -> "{\"name\":\"" + i + "\",\"entries\":[{}]}") + "]");
        kinds.put("references", rows(20, _ -> "{\"result\":\"" + "$1a".repeat(2_000) + "\"}"));
        kinds.put("inline expressions", rows(20, _ -> "{\"result\":\"" + "${a}b".repeat(2_000) + "\"}"));
        kinds.put("rolled tables", rows(20, _ -> "{\"attributes\":{\"a\":[\"" + "$[a]b".repeat(2_000)
                + "\"]}}"));
        kinds.put("usual rows", rows(2_000, i -> "{\"weight\":2,\"result\":\"A sword of renown " + i
                + "\",\"attributes\":{\"Material\":[\"Metal: Steel\"]}}"));
        kinds.put("long texts", rows(200, _ -> "{\"result\":\"" + "abcdefghij".repeat(200) + "\"}"));
        return kinds;
    }

    private void save(String content) {
        assertThat(generator.upload(gm, owner, project, Map.of("t.json", ("{\"name\":\"t\"," + content + "}")
                .getBytes(StandardCharsets.UTF_8)), true).errors()).isEmpty();
    }

    /**
     * Measured in a JVM of its own ({@link TableMemory}): in this one a full collection goes through all that the
     * servers of the other tests hold, and what those take and let go of meanwhile would count too.
     */
    @Test
    void tablesTakeNoMoreMemoryThanTwelveTimesWhatTheyCountAs(@TempDir Path folder) throws Exception {
        List<String> kinds = new ArrayList<>();
        List<Long> sizes = new ArrayList<>();
        List<Path> files = new ArrayList<>();
        for (Map.Entry<String, String> kind : kinds().entrySet()) {
            save(kind.getValue());
            String stored = tables.findStoredByProjectId(project).getFirst().content();
            kinds.add(kind.getKey());
            sizes.add(tables.sizeOnceRead(project));
            files.add(Files.writeString(folder.resolve(files.size() + ".json"), stored));
        }

        List<Long> taken = TableMemory.measured(folder, files);

        assertThat(taken).hasSameSizeAs(kinds);
        assertThat(IntStream.range(0, kinds.size())).allSatisfy(i -> assertThat(taken.get(i)).as(kinds.get(i))
                .isBetween(Files.size(files.get(i)) / 2, sizes.get(i) * TIMES * 11 / 10));
    }

    /** So that nobody with usual tables meets the limit before their text is about that large. */
    @Test
    void usualRowsCountAsAboutTheirText_andLongTextsAsThat() {
        save(rows(1_000, i -> "{\"weight\":2,\"result\":\"A sword of renown " + i
                + ", say {name} and \\\"others\\\"\",\"attributes\":{\"Material\":[\"Metal: Steel\"]}}"));
        assertThat((double) tables.sizeOnceRead(project) / tables.bytesIn(project)).isBetween(1.0, 1.3);

        save(rows(100, _ -> "{\"result\":\"" + "abcdefghij".repeat(200) + "\"}"));
        assertThat(tables.sizeOnceRead(project)).isEqualTo(tables.bytesIn(project));
    }

    /** It is not read when a table is rolled. */
    @Test
    void aTableStillToBeFixedCountsAsItsText() {
        save(rows(1_000, _ -> "{}"));
        assertThat(tables.sizeOnceRead(project)).isGreaterThan(3 * tables.bytesIn(project));

        new TransactionTemplate(transactionManager).executeWithoutResult(_ -> jdbc.update(
                "update generator_table set problem = 'to be fixed' where project_id = ?", project));

        assertThat(tables.sizeOnceRead(project)).isEqualTo(tables.bytesIn(project));
    }
}
