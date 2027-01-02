package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelTimes;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.GeneratorServiceProbe;
import se.eris.rrpg.remoterpg.service.GeneratorUploads;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.KnownPictures;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.service.TravelEncounters;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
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
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.awaitility.Awaitility.await;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Work that may take seconds, reading tables and rolling on them, holds no connection to the database while it is
 * done: there are few of those, and everybody needs one now and then.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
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
    MapService maps;
    @Autowired
    TravelMaps travelMaps;
    @Autowired
    TravelEncounters encounters;
    @Autowired
    AppUserRepository users;
    @Autowired
    GeneratorTableRepository tables;
    @Autowired
    PlayState state;
    @Autowired
    ImageService images;
    @Autowired
    KnownPictures pictures;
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
     * Does the work, and looks at the connections in use whenever it is in the code of {@code heavy}: there are none
     * but for a moment now and then, as something else the server does may need one.
     */
    private void holdsNoConnectionIn(Class<?> heavy, Runnable work) throws Exception {
        assertThat(timesSeenIn(heavy, work)).as("times seen in %s", heavy.getSimpleName()).isPositive();
    }

    /** As {@link #holdsNoConnectionIn}, for work that may be done before it is looked at: how many times it was seen. */
    private int timesSeenIn(Class<?> heavy, Runnable work) throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = Thread.ofPlatform().uncaughtExceptionHandler((_, thrown) -> failure.set(thrown)).start(work);
        int seen = 0;
        int without = 0;
        while (worker.isAlive()) {
            if (isIn(worker, heavy)) {
                int inUse = pool.getHikariPoolMXBean().getActiveConnections();
                if (isIn(worker, heavy)) {
                    seen++;
                    without += inUse == 0 ? 1 : 0;
                }
            }
        }
        worker.join();
        assertThat(failure.get()).isNull();
        // Work that holds one has it each time it is looked at, so a few times of many are something else's.
        int others = seen > 1 ? Math.max(1, seen / 4) : 0;
        assertThat(without).as("times without a connection in %s, of %d", heavy.getSimpleName(), seen)
                .isGreaterThanOrEqualTo(seen - others);
        return seen;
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

    @Test
    void whatThePartyMeetsOnItsWay() throws Exception {
        upload();
        link("$[one]");
        UUID mapId = maps.addMap(gm, gm.sessionId(), new AddMapCommand("The North",
                new NewTravelMap(10, 10, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
        maps.setRevealed(gm, gm.sessionId(), mapId, new RevealMapCommand(true));
        travelMaps.placeParty(gm, gm.sessionId(), mapId, new PlacePartyCommand(0, null, null));
        travelMaps.setRules(gm, gm.sessionId(), mapId, new TravelRules(1, TravelTimes.DEFAULT,
                List.of(new TravelEncounter(null, null, 100, project, "many"))));

        holdsNoConnectionIn(TableEvaluation.class, () -> assertThat(encounters.roll(gm, gm.sessionId(), mapId,
                new TravelCommand(List.of(1), TravelWay.FOOT, null))).singleElement()
                .satisfies(met -> assertThat(met.problem()).isNull()));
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

    /** The campaigns whose derived values roll on a project that changed, read from the database again. */
    @Test
    void theTablesOfACampaignThatIsNotInMemory() throws Exception {
        upload();
        UUID mapId = board(snapshots, gm, gm.sessionId()).maps().getFirst().id();
        UUID hero = tokens.addToken(gm, gm.sessionId(), mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", null, null)).token().id();
        link("$[one]");
        sheets.replace(gm, gm.sessionId(), hero, Dtos.sheetInput(Map.of(), null, null, null, null, null, null, null));
        upload();
        StoreProbe.forget(state, gm.sessionId());

        holdsNoConnectionIn(TableJson.class, () -> assertThat(sheets.refreshForTables(project, _ -> {
        }, _ -> {
        })).hasSize(1));
    }

    @Test
    void renamingAForm() throws Exception {
        upload();
        assertThat(generator.upload(gm, owner, project, Map.of("camp.json5", bytes("{table: {name: 'camp', entries: ["
                + "{weight: 1, result: 'a band', forms: {'band.txt': '1'}}]}}")), true).errors()).isEmpty();

        String name = "band.txt";
        int seen = 0;
        for (int i = 0; i < 20 && seen == 0; i++) { // it may be quicker than the first look at it
            String from = name;
            String to = "gang" + i + ".txt";
            seen = timesSeenIn(TableJson.class, () -> generator.saveForm(gm, owner, project, from,
                    new GeneratorFormRequest(to, "$[many]")));
            name = to;
        }

        assertThat(seen).as("times seen in TableJson").isPositive();
        assertThat(generator.table(gm, owner, project, "camp").table().rollsForm(name)).isTrue();
    }

    /** A change waits for another of the same project before it takes a connection. */
    @Test
    void waitingToChangeAProjectThatIsBeingChanged() throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);

        GeneratorServiceProbe.whileItWaits(generator, project, () -> generator.createTable(gm, owner, project, "loot"),
                () -> await().untilAsserted(() -> assertThat(pool.getHikariPoolMXBean().getActiveConnections())
                        .isZero()));

        assertThat(generator.tables(gm, owner, project)).hasSize(1);
    }

    /** What was saved between the reading of the tables and the saving of the form's new name is not lost. */
    @Test
    void aTableChangedWhileAFormIsRenamedKeepsItsChange() throws Exception {
        Map<String, byte[]> files = new LinkedHashMap<>(Map.of("band.txt", bytes("a band")));
        files.put("camp.json5", camp("old"));
        files.put("cave.json5", camp("cave"));
        generator.upload(gm, owner, project, files, true);

        GeneratorServiceProbe.whileItWaits(generator, project, () -> generator.saveForm(gm, owner, project, "band.txt",
                new GeneratorFormRequest("gang.txt", "a gang")), () -> state.inNewTransaction(() -> {
                    GeneratorTable camp = tables.findByProjectIdAndName(project, "camp").orElseThrow();
                    camp.setContent(camp.getContent().replace("old", "new"));
                    camp.setUpdatedAt(Instant.now().plusSeconds(1));
                }));

        for (String name : List.of("camp", "cave")) {
            assertThat(generator.table(gm, owner, project, name).table().rollsForm("gang.txt")).as(name).isTrue();
        }
        assertThat(generator.table(gm, owner, project, "camp").table().entries().getFirst().result()).isEqualTo("new");
    }

    private static byte[] camp(String result) {
        return bytes("{table: {name: '" + (result.equals("cave") ? "cave" : "camp")
                + "', entries: [{weight: 1, result: '" + result + "', forms: {'band.txt': '1'}}]}}");
    }

    /** Its picture is not known to be the campaign's yet, so the database is asked, before the tables are read. */
    @Test
    void theTablesForAWeaponOfATokenAddedWithAPicture() throws Exception {
        upload();
        link("$[one]");
        UUID mapId = board(snapshots, gm, gm.sessionId()).maps().getFirst().id();
        UUID picture = images.store(gm, gm.sessionId(), TestImages.png("Orc.png"), ImageType.TOKEN);
        SheetInput sheet = Dtos.sheetInput(Map.of(), null, null, null, null, null,
                List.of(new SheetInput.Gear("Club {Bonus}", true, null, null, null, null, "D6", null, null,
                        null)), null);

        int seen = 0;
        for (int i = 0; i < 20 && seen == 0; i++) { // it may be quicker than the first look at it
            pictures.deleted(gm.sessionId());
            upload();
            seen = timesSeenIn(TableJson.class, () -> tokens.addToken(gm, gm.sessionId(), mapId,
                    new AddTokenCommand(TokenType.NPC, "Orc", null, 35, 35, "#ff0000", null, picture, sheet, null)));
        }
        assertThat(seen).as("times seen in TableJson").isPositive();
    }

    @Test
    void theProjectsAreListedWithWhatTheyHave() {
        generator.createTable(gm, owner, project, "loot");
        generator.createTable(gm, owner, project, "names");
        generator.createForm(gm, owner, project, new GeneratorFormRequest("orc.txt", "An orc"));
        UUID empty = generator.create(gm, owner, new GeneratorProjectRequest("Zebra " + UniqueIds.next(), "", false))
                .id();

        assertThat(generator.myProjects(gm, owner).projects())
                .extracting(GeneratorProjectDto::id, GeneratorProjectDto::tableCount, GeneratorProjectDto::formCount)
                .containsExactly(tuple(project, 2L, 1L), tuple(empty, 0L, 0L));
    }

    /** Who may not change a project does not stand in line with those who may. */
    @Test
    void whoMayNotChangeTheProjectIsRefusedWithoutWaiting() throws Exception {
        generator.createForm(gm, owner, project, new GeneratorFormRequest("orc.txt", "An orc"));
        generator.update(gm, owner, project, new GeneratorProjectRequest("Mine", "", true));
        GeneratorProjectRequest renamed = new GeneratorProjectRequest("Theirs", "", true);
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), gm.sessionId(), Role.PLAYER);
        String other = GeneratorOwner.ofUser(UUID.randomUUID());

        GeneratorServiceProbe.whileItWaits(generator, project, () -> generator.createTable(gm, owner, project, "loot"),
                () -> {
                    assertForbidden(() -> generator.update(gm, other, project, renamed));
                    assertForbidden(() -> generator.delete(gm, other, project));
                    assertForbidden(() -> generator.createTable(gm, other, project, "mine"));
                    assertForbidden(() -> generator.deleteTable(player, owner, project, "loot"));
                    assertForbidden(() -> generator.deleteForm(player, owner, project, "orc.txt"));
                });
    }

    private static void assertForbidden(ThrowingCallable ask) {
        assertThatThrownBy(ask).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    private void link(String formula) {
        stats.update(gm, gm.sessionId(), Dtos.updateCampaignStats(board(snapshots, gm, gm.sessionId()).stats(), null,
                List.of(new DerivedValue("Bonus", "stats", formula)), List.of(project)), owner);
    }
}
