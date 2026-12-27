package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorSearchTextsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.entry;

/** Changing and deleting the generator's projects, tables and forms, and what an upload refuses or replaces. */
@ApplicationTest
class GeneratorEditingTests {

    private static final String TOWNS = """
            {"table": {"name": "towns", "entries": [{"result": "Hamlet"}, {"result": "Port"}]}}
            """;

    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    SessionService sessions;
    @Autowired
    GeneratorTableRepository tableRows;
    @Autowired
    GeneratorFormRepository formRows;

    ParticipantPrincipal aliceGm;
    ParticipantPrincipal bobGm;
    String alice;
    String bob;
    UUID project;

    @BeforeEach
    void setUp() {
        SessionInfo a = sessions.create(new CreateSessionRequest("Alice campaign", "Alice"), null);
        aliceGm = new ParticipantPrincipal(a.participantId(), a.sessionId(), Role.GM);
        SessionInfo b = sessions.create(new CreateSessionRequest("Bob campaign", "Bob"), null);
        bobGm = new ParticipantPrincipal(b.participantId(), b.sessionId(), Role.GM);
        String unique = UUID.randomUUID().toString();
        alice = "alice-" + unique + "@example.com";
        bob = "bob-" + unique + "@example.com";
        project = generator.create(aliceGm, alice, new GeneratorProjectRequest("Coast", "Towns by the sea", true)).id();
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    private static Map<String, byte[]> files(String... nameAndContent) {
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (int i = 0; i < nameAndContent.length; i += 2) {
            files.put(nameAndContent[i], nameAndContent[i + 1].getBytes(StandardCharsets.UTF_8));
        }
        return files;
    }

    private static byte[] zip(Map<String, byte[]> entries) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (Map.Entry<String, byte[]> entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    @Nested
    class Projects {

        @Test
        void areRenamedAndDescribedAndMadePrivateByTheirOwner() {
            GeneratorProjectDto changed = generator.update(aliceGm, alice, project,
                    new GeneratorProjectRequest("  North coast ", null, false));

            assertThat(changed.name()).isEqualTo("North coast");
            assertThat(changed.description()).isEmpty();
            assertThat(changed.isPublic()).isFalse();
            assertThat(generator.project(aliceGm, alice, project).name()).isEqualTo("North coast");
            assertThatThrownBy(() -> generator.project(bobGm, bob, project))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void keepTheirNameApartFromTheOwnersOtherProjects_butMayChangeItsCase() {
            generator.create(aliceGm, alice, new GeneratorProjectRequest("Mountains", "", false));

            assertThatThrownBy(() -> generator.update(aliceGm, alice, project,
                    new GeneratorProjectRequest("MOUNTAINS", "", true)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("You already have a project called MOUNTAINS");
            assertThat(generator.update(aliceGm, alice, project, new GeneratorProjectRequest("COAST", "", true)).name())
                    .isEqualTo("COAST");
        }

        @Test
        void areChangedOnlyByTheirOwner_evenWhenPublic() {
            assertThatThrownBy(() -> generator.update(bobGm, bob, project, new GeneratorProjectRequest("Mine", "", true)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThatThrownBy(() -> generator.delete(bobGm, bob, project))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThat(generator.projectName(bobGm, bob, project)).isEqualTo("Coast");
        }

        @Test
        void areDeletedWithTheirTables_alsoByTheServersHousekeeping() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);
            UUID other = generator.create(aliceGm, alice, new GeneratorProjectRequest("Other", "", false)).id();

            generator.delete(aliceGm, alice, project);
            generator.deleteProject(other);

            assertThat(generator.myProjects(aliceGm, alice).projects()).isEmpty();
            assertThat(rolls.tableNamesOf(project)).isEmpty();
        }
    }

    @Nested
    class Tables {

        @Test
        void areDeletedByName() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);

            generator.deleteTable(aliceGm, alice, project, "towns");

            assertThat(generator.tables(aliceGm, alice, project)).isEmpty();
            assertThatThrownBy(() -> generator.deleteTable(aliceGm, alice, project, "towns"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND))
                    .hasMessageContaining("No table called towns");
        }

        @Test
        void areNotMadeTwice_norSavedEmpty() {
            generator.createTable(aliceGm, alice, project, "villages");

            assertThatThrownBy(() -> generator.createTable(aliceGm, alice, project, "villages"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("There is already a table called villages");
            assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, project, "villages", null))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("No table");
        }

        @Test
        void areNotRenamedOntoAnother() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);
            generator.createTable(aliceGm, alice, project, "villages");
            TableJson renamed = new TableJson("towns",
                    List.of(new EntryJson(1, null, "Farm", null, null, null, null, null, null)), List.of());

            assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, project, "villages", renamed))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("There is already a table called towns");
        }

        @Test
        void areNotRenamedToATooLongName() {
            generator.createTable(aliceGm, alice, project, "villages");
            TableJson renamed = new TableJson("x".repeat(101),
                    List.of(new EntryJson(1, null, "Farm", null, null, null, null, null, null)), List.of());

            assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, project, "villages", renamed))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("at most 100 characters");
        }

        @Test
        void andFormsAreKnownByName_withoutReadingThem() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS, "town.txt", "A $[towns]."), false);
            generator.createTable(aliceGm, alice, project, "villages");

            assertThat(tableRows.findNamesByProjectId(project)).containsExactlyInAnyOrder("towns", "villages");
            assertThat(tableRows.existsByProjectIdAndName(project, "towns")).isTrue();
            assertThat(tableRows.existsByProjectIdAndName(project, "town")).isFalse();
            assertThat(formRows.findNamesByProjectId(project)).containsExactly("town.txt");
            assertThat(formRows.existsByProjectIdAndName(project, "town.txt")).isTrue();
            assertThat(formRows.existsByProjectIdAndName(project, "towns")).isFalse();
            assertThat(tableRows.findNamesByProjectId(UUID.randomUUID())).isEmpty();
        }

        @Test
        void areNotSavedWithANullWhereAValueBelongs() {
            generator.createTable(aliceGm, alice, project, "villages");
            TableJson nullParameter = new TableJson("villages", List.of(
                    new EntryJson(null, null, "Hamlet", null, null, Arrays.asList("small", null), null, null, null)),
                    List.of());

            assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, project, "villages", nullParameter))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("villages, row 1: parameter 2 is null");
        }

        @Test
        void withANullAreUploadedToBeFixed_ratherThanBreakingTheProject() {
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project, files(
                    "towns.json", TOWNS,
                    "ports.json", "{\"table\": {\"name\": \"ports\", \"entries\": [{\"result\": \"x\", \"attributes\": {\"a\": null}}]}}"),
                    false);

            assertThat(result.toFix()).containsExactly("ports: ports, row 1: attribute a is null");
            assertThat(rolls.roll(aliceGm, alice, project, new GeneratorRollRequest("towns", 1, null, null)))
                    .singleElement().satisfies(r -> assertThat(r.result()).isIn("Hamlet", "Port"));
        }

        @Test
        void storedWithANullBeforeItWasRefused_giveABadRequestNamingTheTable() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);
            tableRows.save(new GeneratorTable(project, "ports",
                    "{\"name\": \"ports\", \"entries\": [{\"result\": \"x\", \"attributes\": {\"a\": [null]}}]}"));

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, project,
                    new GeneratorRollRequest("towns", 1, null, null)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("Table ports cannot be read");
            // A campaign rolling on the project is told the same, which its derived values report rather than fail on
            assertThatThrownBy(() -> rolls.tablesOf(List.of(project), alice))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("Table ports cannot be read");
        }

        @Test
        void rollWithANullParameterInTheRequest() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);

            assertThat(rolls.roll(aliceGm, alice, project,
                    new GeneratorRollRequest("towns", 1, Arrays.asList("big", null), null))).hasSize(1);
        }

        @Test
        void rollOnlyWhenThereIsOneByThatName() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, project,
                    new GeneratorRollRequest("cities", 1, null, null)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND))
                    .hasMessageContaining("No table called cities");
        }
    }

    @Nested
    class Forms {

        @Test
        void areNotMadeTwice_norRenamedOntoAnother() {
            generator.createForm(aliceGm, alice, project, new GeneratorFormRequest("Town", "A $[towns]."));
            generator.createForm(aliceGm, alice, project, new GeneratorFormRequest("Harbour", "Ships."));

            assertThatThrownBy(() -> generator.createForm(aliceGm, alice, project,
                    new GeneratorFormRequest("Town", "")))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("There is already a form called Town.txt");
            assertThatThrownBy(() -> generator.saveForm(aliceGm, alice, project, "Harbour.txt",
                    new GeneratorFormRequest("Town", "Ships.")))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessageContaining("There is already a form called Town.txt");
        }

        @Test
        void areReplacedByAnUploadOnlyWhenAsked() {
            generator.createForm(aliceGm, alice, project, new GeneratorFormRequest("town.txt", "Old."));

            GeneratorUploadResult kept = generator.upload(aliceGm, alice, project, files("town.txt", "New."), false);
            assertThat(kept.conflicts()).containsExactly("town.txt");
            assertThat(generator.form(aliceGm, alice, project, "town.txt").content()).isEqualTo("Old.");

            GeneratorUploadResult replaced = generator.upload(aliceGm, alice, project, files("town.txt", "New."), true);
            assertThat(replaced.replaced()).containsExactly("town.txt");
            assertThat(generator.form(aliceGm, alice, project, "town.txt").content()).isEqualTo("New.");
        }

        @Test
        void areRefusedWhenLongerThanAFormMayBe() {
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    files("huge.txt", "x".repeat(200_001)), false);

            assertThat(result.added()).isEmpty();
            assertThat(result.errors()).containsExactly("huge.txt: a form has at most 200000 characters");
        }
    }

    @Nested
    class SearchTexts {

        @Test
        void giveWhatEachTableGivesAndEachFormsText() {
            String orc = "type: NPC\nname: Orc\ndescription: Svartfolk\n";
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS, "orc.yaml", orc), false);
            generator.createTable(aliceGm, alice, project, "villages");

            GeneratorSearchTextsDto texts = generator.texts(aliceGm, alice, project);

            assertThat(texts.tables()).containsExactly(entry("towns", "Hamlet\nPort"), entry("villages", ""));
            assertThat(texts.forms()).containsExactly(entry("orc.yaml", orc));
        }

        @Test
        void giveTheLabelsOfTheTablesThatHaveSome() {
            String loot = "{\"table\": {\"name\": \"loot\", \"labels\": [\"Skatter\", \"Fällor\"], "
                    + "\"entries\": [{\"result\": \"gold\"}]}}";
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS, "loot.json", loot), false);

            assertThat(generator.texts(aliceGm, alice, project).tableLabels())
                    .containsExactly(entry("loot", List.of("Skatter", "Fällor")));
        }

        @Test
        void giveATableKeptToBeFixedAsItWasUploaded() {
            String ports = "{\"table\": {\"name\": \"ports\", \"entries\": [{\"result\": \"x\", "
                    + "\"attributes\": {\"a\": null}}]}}";
            generator.upload(aliceGm, alice, project, files("ports.json", ports), false);

            GeneratorSearchTextsDto texts = generator.texts(aliceGm, alice, project);

            assertThat(texts.tables().get("ports")).contains("\"result\"", "\"a\"", "null");
            assertThat(texts.tableLabels()).isEmpty();
        }

        @Test
        void areReadAsTheProjectIs_byItsOwnerOrAnyGmWhenPublic() {
            generator.upload(aliceGm, alice, project, files("towns.json", TOWNS), false);
            UUID secret = generator.create(aliceGm, alice, new GeneratorProjectRequest("Secret", "", false)).id();

            assertThat(generator.texts(bobGm, bob, project).tables()).containsOnlyKeys("towns");
            assertThat(generator.texts(aliceGm, alice, secret).tables()).isEmpty();
            assertThatThrownBy(() -> generator.texts(bobGm, bob, secret))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }
    }

    @Nested
    class Uploads {

        @Test
        void keepATableThatFailsItsChecksToBeFixed_onlyWhenItIsNotTooLarge() {
            String large = "x".repeat(210_000);
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project, files(
                    "towns.json", TOWNS,
                    "ports.json", "{\"table\": {\"name\": \"ports\", \"entries\": [{\"result\": \"" + large
                            + "\", \"attributes\": {\"a\": null}}]}}"),
                    false);

            assertThat(result.added()).containsExactly("towns");
            assertThat(result.toFix()).isEmpty();
            assertThat(result.errors())
                    .containsExactly("ports: ports, row 1: attribute a is null; too large to keep");
            assertThat(tableRows.existsByProjectIdAndName(project, "ports")).isFalse();
        }

        @Test
        void sayWhichFilesAreNeitherTablesNorForms() {
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    files("map.png", "png", "towns.json", TOWNS), false);

            assertThat(result.added()).containsExactly("towns");
            assertThat(result.errors()).containsExactly("map.png: not a table or form file");
        }

        @Test
        void keepTheFirstOfTwoFilesWithTheSameTableOrForm() throws IOException {
            Map<String, byte[]> entries = new LinkedHashMap<>(files(
                    "towns.json", TOWNS,
                    "more/towns.json", TOWNS,
                    "forms/town.txt", "A.",
                    "other/forms/town.txt", "B."));

            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    Map.of("coast.zip", zip(entries)), false);

            assertThat(result.added()).containsExactlyInAnyOrder("towns", "town.txt");
            assertThat(result.errors()).containsExactlyInAnyOrder(
                    "towns.json: another file also has table towns",
                    "town.txt: another file is also called town.txt");
            assertThat(generator.form(aliceGm, alice, project, "town.txt").content()).isEqualTo("A.");
        }

        @Test
        void skipFoldersHiddenFilesAndOtherFilesInAZip_andRefuseOneTooLarge() throws IOException {
            Map<String, byte[]> entries = new LinkedHashMap<>(files(
                    "__MACOSX/towns.json", TOWNS,
                    ".hidden.json", TOWNS,
                    "readme.pdf", "pdf",
                    "towns.json", TOWNS));
            entries.put("big.json", new byte[5 * 1024 * 1024 + 1]);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    Map.of("coast.zip", zip(entries)), false);

            assertThat(result.added()).containsExactly("towns");
            assertThat(result.errors()).containsExactly("big.json: larger than 5 MB");
        }

        @Test
        void sayWhenAZipIsDamaged() throws IOException {
            byte[] whole = zip(files("towns.json", TOWNS.repeat(50)));
            byte[] cut = java.util.Arrays.copyOf(whole, whole.length / 2);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, project, Map.of("coast.zip", cut), false);

            assertThat(result.added()).isEmpty();
            assertThat(result.errors()).containsExactly("coast.zip: not a ZIP file");
        }

        @Test
        void sayWhenAFileNamedLikeAZipIsNone() {
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    files("coast.zip", "not a zip at all", "towns.json", TOWNS), false);

            assertThat(result.added()).containsExactly("towns");
            assertThat(result.errors()).containsExactly("coast.zip: not a ZIP file");
        }

        @Test
        void keepTheFirstFileOfATable_evenABrokenOneKeptToBeFixed() {
            GeneratorUploadResult result = generator.upload(aliceGm, alice, project,
                    files("towns.json", "{\"table\": {\"name\": \"towns\", \"entries\": [{\"result\": }]}}",
                            "towns.json5", TOWNS),
                    false, Map.of("towns.json", GeneratorService.FileKind.TABLE));

            assertThat(result.errors()).containsExactly("towns.json5: another file also has table towns");
            assertThat(result.toFix()).singleElement().asString().startsWith("towns: not valid JSON (line 1");
            assertThat(generator.tables(aliceGm, alice, project)).extracting(GeneratorTableSummaryDto::problem)
                    .singleElement().asString().startsWith("not valid JSON");
        }
    }
}
