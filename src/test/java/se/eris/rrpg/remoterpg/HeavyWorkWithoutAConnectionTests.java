package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.GeneratorUploads;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.dto.Dtos;

import javax.sql.DataSource;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Work that may take seconds, reading tables and rolling on them, holds no connection to the database while it is
 * done: there are few of those, and everybody needs one now and then.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class HeavyWorkWithoutAConnectionTests {

    private static final int TABLES = 60;
    private static final int ROWS = 400;

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokens;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    CampaignStats stats;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    CampaignTables campaignTables;
    @Autowired
    AppUserRepository users;
    @Autowired
    DataSource dataSource;

    private String owner;
    private ParticipantPrincipal gm;
    private UUID project;

    @BeforeEach
    void setUp() {
        AppUser made = new AppUser(null, null, "Olle " + UniqueIds.next());
        made.setStatus(UserStatus.APPROVED);
        UUID user = users.save(made).getId();
        owner = GeneratorOwner.ofUser(user);
        SessionInfo info = sessions.create(new CreateSessionRequest("The River", null), user);
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        project = generator.create(gm, owner, new GeneratorProjectRequest("Rules " + UniqueIds.next(), "", false))
                .id();
    }

    /** Many tables with many rows, a table that rolls another many times, and a form that rolls that one. */
    private static Map<String, byte[]> files() {
        Map<String, byte[]> files = new LinkedHashMap<>();
        String rows = IntStream.range(0, ROWS).mapToObj(i -> "{weight: 1, result: 'thing " + i + "'}")
                .collect(Collectors.joining(","));
        for (int i = 0; i < TABLES; i++) {
            files.put("things" + i + ".json5", bytes("{table: {name: 'things" + i + "', entries: [" + rows + "]}}"));
        }
        files.put("many.json5", bytes("{table: {name: 'many', entries: [{weight: 1, result: '"
                + "$[things0] ".repeat(300) + "'}]}}"));
        files.put("one.json5", bytes("{table: {name: 'one', entries: [{weight: 1, result: '1'}]}}"));
        files.put("band.txt", bytes("$[many] $[many] $[many]"));
        return files;
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] zip(Map<String, byte[]> files) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    private void upload() {
        assertThat(generator.upload(gm, owner, project, files(), true).errors()).isEmpty();
    }

    /**
     * Does the work, and looks at the connections in use whenever it is in the code of {@code heavy}: work that held
     * one all that time would never be seen without.
     */
    private void holdsNoConnectionIn(Class<?> heavy, Runnable work) throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = Thread.ofPlatform().uncaughtExceptionHandler((_, thrown) -> failure.set(thrown)).start(work);
        int seen = 0;
        int fewest = Integer.MAX_VALUE;
        while (worker.isAlive()) {
            if (isIn(worker, heavy)) {
                int inUse = pool.getHikariPoolMXBean().getActiveConnections();
                if (isIn(worker, heavy)) {
                    seen++;
                    fewest = Math.min(fewest, inUse);
                }
            }
        }
        worker.join();
        assertThat(failure.get()).isNull();
        assertThat(seen).as("times seen in %s", heavy.getSimpleName()).isPositive();
        assertThat(fewest).as("connections in use in %s", heavy.getSimpleName()).isZero();
    }

    private static boolean isIn(Thread worker, Class<?> heavy) {
        return Arrays.stream(worker.getStackTrace()).anyMatch(frame -> frame.getClassName().equals(heavy.getName()));
    }

    @Test
    void readingAnUploadedZip() throws Exception {
        byte[] zip = zip(files());
        holdsNoConnectionIn(GeneratorUploads.class,
                () -> generator.upload(gm, owner, project, Map.of("all.zip", zip), true));
    }

    @Test
    void checkingUploadedTables() throws Exception {
        holdsNoConnectionIn(TableValidator.class, this::upload);
    }

    @Test
    void theTextsToSearchAndADownload() throws Exception {
        upload();
        holdsNoConnectionIn(TableJson.class, () -> generator.texts(gm, owner, project));
        holdsNoConnectionIn(ZipOutputStream.class, () -> {
            try {
                generator.download(gm, owner, project, new ByteArrayOutputStream());
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        });
    }

    @Test
    void rollingATable() throws Exception {
        upload();
        holdsNoConnectionIn(TableEvaluation.class, () -> rolls.roll(gm, owner, project,
                new GeneratorRollRequest("many", 5, null, null)));
    }

    /** Its tables are read first, as the upload changed them. */
    @Test
    void readingTheTablesAndFillingInAForm() throws Exception {
        upload();
        holdsNoConnectionIn(TableJson.class, () -> rolls.rollForm(gm, owner, project, "band.txt",
                new GeneratorFormRollRequest(1)));
        holdsNoConnectionIn(FormFiller.class, () -> rolls.rollForm(gm, owner, project, "band.txt",
                new GeneratorFormRollRequest(3)));
    }

    @Test
    void fillingInFormsOfACampaign() throws Exception {
        upload();
        link("$[one]");
        holdsNoConnectionIn(FormFiller.class, () -> campaignTables.rollForm(gm, gm.sessionId(), project, "band.txt",
                new GeneratorFormRollRequest(3)));
        holdsNoConnectionIn(FormFiller.class, () -> campaignTables.rollForms(gm, gm.sessionId(),
                new CreatureRollRequest(List.of("name: $[many]"), 5)));
    }

    /** A character's sheet, whose derived values roll on tables that are not kept read. */
    @Test
    void theTablesOfACharactersDerivedValues() throws Exception {
        upload();
        UUID mapId = board(snapshots, gm, gm.sessionId()).maps().getFirst().id();
        UUID hero = tokens.addToken(gm, gm.sessionId(), mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", null, null)).token().id();
        link("$[one]");
        sheets.replace(gm, gm.sessionId(), hero, Dtos.sheetInput(Map.of(), null, null, null, null, null, null, null));
        upload();

        holdsNoConnectionIn(TableJson.class,
                () -> assertThat(sheets.get(gm, gm.sessionId(), hero).values()).singleElement()
                        .satisfies(value -> assertThat(value.error()).isNull()));
    }

    private void link(String formula) {
        stats.update(gm, gm.sessionId(), Dtos.updateCampaignStats(board(snapshots, gm, gm.sessionId()).stats(), null,
                List.of(new DerivedValue("Bonus", "stats", formula)), List.of(project)), owner);
    }
}
