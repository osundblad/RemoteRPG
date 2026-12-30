package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.json.JsonMapper;

import java.lang.management.ManagementFactory;
import java.lang.ref.Reference;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.IntFunction;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** What tables count as ({@link GeneratorTable#getSizeOnceRead}), beside the memory they take once read. */
@ApplicationTest
class TableMemoryTests {

    /** How many times what they count as tables may take in memory. */
    private static final int TIMES = 12;
    /** So much is read that what else the server does meanwhile does not matter. */
    private static final long HELD = 30_000_000;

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
    static Stream<Arguments> kinds() {
        return Stream.of(
                Arguments.of("empty rows", rows(2_000, _ -> "{}")),
                Arguments.of("short results", rows(2_000, _ -> "{\"result\":\"a\"}")),
                Arguments.of("rows with a limit", rows(2_000, _ -> "{\"limit\":1}")),
                Arguments.of("many parameters", rows(20, _ -> "{\"parameters\":["
                        + many(1_000, i -> "\"" + Integer.toString(i, 36) + "\"") + "]}")),
                Arguments.of("many shared limits", rows(20, _ -> "{\"limits\":{"
                        + many(1_000, i -> "\"" + Integer.toString(i, 36) + "\":1") + "}}")),
                Arguments.of("shared limits with a name of other letters", rows(20, _ -> "{\"limits\":{"
                        + many(1_000, i -> "\"\u0141" + Integer.toString(i, 36) + "\":1") + "}}")),
                Arguments.of("many sub-tables", rows(1, _ -> "{}") + ",\"subTables\":["
                        + many(1_000, i -> "{\"name\":\"" + i + "\",\"entries\":[{}]}") + "]"),
                Arguments.of("references", rows(20, _ -> "{\"result\":\"" + "$1a".repeat(2_000) + "\"}")),
                Arguments.of("inline expressions", rows(20, _ -> "{\"result\":\"" + "${a}b".repeat(2_000) + "\"}")),
                Arguments.of("rolled tables", rows(20, _ -> "{\"attributes\":{\"a\":[\"" + "$[a]b".repeat(2_000)
                        + "\"]}}")),
                Arguments.of("usual rows", rows(2_000, i -> "{\"weight\":2,\"result\":\"A sword of renown " + i
                        + "\",\"attributes\":{\"Material\":[\"Metal: Steel\"]}}")),
                Arguments.of("long texts", rows(200, _ -> "{\"result\":\"" + "abcdefghij".repeat(200) + "\"}")));
    }

    private void save(String content) {
        assertThat(generator.upload(gm, owner, project, Map.of("t.json", ("{\"name\":\"t\"," + content + "}")
                .getBytes(StandardCharsets.UTF_8)), true).errors()).isEmpty();
    }

    /**
     * The memory in use after one full collection, as each goes through all the test JVM keeps, every server too, and
     * takes long in the CI: what one more would let go of is evened out by taking the middle of three measurements.
     */
    private static long used() {
        System.gc();
        return ManagementFactory.getMemoryMXBean().getHeapMemoryUsage().getUsed();
    }

    @LocalOnly("slow there, and what it measures varies with the memory of the servers the test JVM keeps")
    @Tag(TestTags.SLOW)
    @ParameterizedTest(name = "{0}")
    @MethodSource("kinds")
    void tablesTakeNoMoreMemoryThanTwelveTimesWhatTheyCountAs(String kind, String content) {
        save(content);
        long size = tables.sizeOnceRead(project);
        String stored = tables.findStoredByProjectId(project).getFirst().content();
        int copies = (int) Math.ceilDiv(HELD, size * TIMES);

        // The middle of three, as the rest of the server takes and lets go of memory meanwhile
        long each = IntStream.range(0, 3).mapToLong(_ -> held(stored, copies)).sorted().toArray()[1] / copies;

        assertThat(each).as(kind).isBetween(stored.length() / 2L, size * TIMES * 11 / 10);
    }

    /** The memory that so many copies of the table take once read. */
    private long held(String stored, int copies) {
        long before = used();
        List<Table> held = new ArrayList<>();
        for (int i = 0; i < copies; i++) {
            held.add(json.readValue(stored, TableJson.class).toModel());
        }
        long taken = used() - before;
        Reference.reachabilityFence(held);
        return taken;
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
