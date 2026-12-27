package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.yaml.snakeyaml.Yaml;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorMadeDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.GeneratorVariableDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.RollVariablesException;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.stream.Stream;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.InstanceOfAssertFactories.STRING;

@ApplicationTest
class GeneratorTests {

    /** Copies of the bundled system data in systems/, kept with the tests. */
    private static final Path DATA = Path.of("src", "test", "resources", "data");

    private static final String PATHS = """
            {"table": {"name": "paths", "entries": [
              {"weight": 1, "result": "turns $[direction] $1m", "expressions": ["d(9)*100"],
               "attributes": {"kind": ["path"]}}
            ], "subTables": [
              {"name": "direction", "entries": [{"result": "left"}, {"result": "right"}]}
            ]}}
            """;

    @Autowired
    GeneratorService generator;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    ParticipantPrincipal aliceGm;
    ParticipantPrincipal bobGm;
    ParticipantPrincipal player;
    String alice;
    String bob;

    @BeforeEach
    void setUp() {
        SessionInfo a = sessions.create(new CreateSessionRequest("Alice campaign", "Alice"), null);
        aliceGm = new ParticipantPrincipal(a.participantId(), a.sessionId(), Role.GM);
        SessionInfo b = sessions.create(new CreateSessionRequest("Bob campaign", "Bob"), null);
        bobGm = new ParticipantPrincipal(b.participantId(), b.sessionId(), Role.GM);
        SessionInfo p = members.join(new JoinSessionRequest(a.joinCode(), "Pat", null), null).info();
        player = new ParticipantPrincipal(p.participantId(), a.sessionId(), Role.PLAYER);
        String unique = UUID.randomUUID().toString();
        alice = "alice-" + unique + "@example.com";
        bob = "bob-" + unique + "@example.com";
    }

    private GeneratorProjectDto project(String name, boolean isPublic) {
        return generator.create(aliceGm, alice, new GeneratorProjectRequest(name, "Woods and paths", isPublic));
    }

    private static Map<String, byte[]> files(String... nameAndContent) {
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (int i = 0; i < nameAndContent.length; i += 2) {
            files.put(nameAndContent[i], nameAndContent[i + 1].getBytes(StandardCharsets.UTF_8));
        }
        return files;
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @Test
    void aGameMasterHasProjectsOfTheirOwn() {
        GeneratorProjectDto created = project("Enchanted wood", false);

        assertThat(created.mine()).isTrue();
        assertThat(created.ownerName()).isEqualTo("Alice");
        assertThat(generator.myProjects(aliceGm, alice).projects()).extracting(GeneratorProjectDto::name)
                .containsExactly("Enchanted wood");
        assertThat(generator.myProjects(bobGm, bob).projects()).isEmpty();
        assertThatThrownBy(() -> project("enchanted WOOD", false))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void withoutASignInAGameMasterOwnsNothing() {
        assertThat(generator.myProjects(aliceGm, null).canOwn()).isFalse();
        assertThatThrownBy(() -> generator.create(aliceGm, null, new GeneratorProjectRequest("X", "", false)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN))
                .hasMessageContaining("Sign in to have table projects of your own");
    }

    @Test
    void playersCannotUseTheGenerator() {
        assertThatThrownBy(() -> generator.myProjects(player, alice))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void publicProjectsAreReadOnlyForOtherGameMasters() {
        GeneratorProjectDto open = project("Open wood " + alice, true);
        GeneratorProjectDto closed = project("Closed wood " + alice, false);
        generator.upload(aliceGm, alice, open.id(), files("paths.json", PATHS), false);

        assertThat(generator.searchPublic(bobGm, bob, "wood " + alice)).extracting(GeneratorProjectDto::id)
                .containsExactly(open.id());
        assertThat(generator.searchPublic(aliceGm, alice, "wood " + alice)).isEmpty();
        assertThat(generator.project(bobGm, bob, open.id()).mine()).isFalse();
        assertThat(generator.table(bobGm, bob, open.id(), "paths").table().entries()).hasSize(1);
        assertThat(rolls.roll(bobGm, bob, open.id(), Dtos.generatorRoll("paths", 2, List.of())))
                .hasSize(2);

        assertThatThrownBy(() -> generator.createTable(bobGm, bob, open.id(), "mine"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> generator.update(bobGm, bob, open.id(),
                new GeneratorProjectRequest("Taken", "", true)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> generator.tables(bobGm, bob, closed.id()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void searchingPublicProjects_findsPercentUnderscoreAndBackslashAsThemselves() {
        GeneratorProjectDto half = project("Loot 50% off " + alice, true);
        project("Loot 50 gold off " + alice, true);
        GeneratorProjectDto underscored = project("Name_x " + alice, true);
        project("Name-x " + alice, true);
        GeneratorProjectDto path = project("C:\\loot " + alice, true);
        project("C:loot " + alice, true);

        assertThat(generator.searchPublic(bobGm, bob, "50% off " + alice)).extracting(GeneratorProjectDto::id)
                .containsExactly(half.id());
        assertThat(generator.searchPublic(bobGm, bob, "name_x " + alice)).extracting(GeneratorProjectDto::id)
                .containsExactly(underscored.id());
        assertThat(generator.searchPublic(bobGm, bob, "c:\\loot " + alice)).extracting(GeneratorProjectDto::id)
                .containsExactly(path.id());
    }

    @Test
    void uploadedMagicItemTablesRoll() {
        GeneratorProjectDto p = project("Upload", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                files("paths.json", PATHS, "broken.json", "{nope"), false);

        // The broken file is added too, to be fixed in the Raw tab; the other tables roll meanwhile.
        assertThat(result.added()).containsExactly("paths", "broken");
        assertThat(result.toFix()).singleElement(as(STRING)).startsWith("broken: not valid JSON (line 1, column ");
        assertThat(result.errors()).isEmpty();
        assertThat(result.undecided()).isEmpty();
        List<GeneratorRollResultDto> rolled = rolls.roll(aliceGm, alice, p.id(),
                Dtos.generatorRoll("paths", 20, List.of()));
        assertThat(rolled).hasSize(20).allSatisfy(roll -> {
            assertThat(roll.result()).matches("turns (left|right) [1-9]00m");
            assertThat(roll.attributes()).containsEntry("kind", List.of("path"));
        });
    }

    @Nested
    class JsonFilesThatAreNotClearlyTables {

        private final String noEntries = "{\"tables\": [\"a\"]}";
        /** A table with a missing bracket, or a form with a tag: it does not parse, and it has a $[...] tag. */
        private final String brokenWithTags = "{table: {name: 'loot', entries: [{result: '$[paths]'}}}";

        @Test
        void areAskedAbout_andNothingIsSavedMeanwhile() {
            GeneratorProjectDto p = project("Undecided", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                    files("paths.json", PATHS, "list.json", noEntries, "loot.json5", brokenWithTags), false);

            assertThat(result.undecided()).extracting(GeneratorUploadResult.Undecided::file)
                    .containsExactly("list.json", "loot.json5");
            assertThat(result.undecided().get(0).reason()).isEqualTo("valid JSON, but it has no table entries");
            assertThat(result.undecided().get(1).reason()).startsWith("not valid JSON5 (line 1, column ");
            assertThat(result.added()).isEmpty();
            assertThat(generator.tables(aliceGm, alice, p.id())).isEmpty();
            assertThat(generator.forms(aliceGm, alice, p.id())).isEmpty();
        }

        @Test
        void areSavedAsTheUploaderSays() {
            GeneratorProjectDto p = project("Decided", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                    files("paths.json", PATHS, "list.json", noEntries, "loot.json5", brokenWithTags), false,
                    Map.of("list.json", GeneratorService.FileKind.FORM, "loot.json5", GeneratorService.FileKind.TABLE));

            assertThat(result.undecided()).isEmpty();
            assertThat(result.added()).containsExactlyInAnyOrder("paths", "list.json", "loot");
            assertThat(generator.forms(aliceGm, alice, p.id())).extracting(GeneratorFormSummaryDto::name)
                    .containsExactly("list.json");
            // Read as a table, the broken file is kept to be fixed, saying where it is broken.
            assertThat(result.toFix()).singleElement(as(STRING)).startsWith("loot: not valid JSON5 (line 1, column ");
            assertThat(result.errors()).isEmpty();
        }

        @Test
        void aFileSaidToBeATableWithNoEntriesIsKeptToBeFixed() {
            GeneratorProjectDto p = project("No entries", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), files("list.json", noEntries),
                    false, Map.of("list.json", GeneratorService.FileKind.TABLE));

            assertThat(result.toFix()).containsExactly("list: it has no entries");
            assertThat(generator.forms(aliceGm, alice, p.id())).isEmpty();
        }

        @Test
        void aSkippedFileIsLeftOut_andTheRestIsUploaded() {
            GeneratorProjectDto p = project("Skip", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                    files("paths.json", PATHS, "list.json", noEntries), false,
                    Map.of("list.json", GeneratorService.FileKind.SKIP));

            assertThat(result.undecided()).isEmpty();
            assertThat(result.added()).containsExactly("paths");
            assertThat(generator.forms(aliceGm, alice, p.id())).isEmpty();
        }

        @Test
        void aWellFormedTableIsNeverAskedAbout() {
            GeneratorProjectDto p = project("Clear", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                    files("loot.json5", "{table: {name: 'loot', entries: [{result: '$[paths]'}]}}", "paths.json", PATHS),
                    false);

            assertThat(result.undecided()).isEmpty();
            assertThat(result.added()).containsExactlyInAnyOrder("loot", "paths");
        }
    }

    @Nested
    class Variables {

        private static final String MOVES = """
                {table: {name: 'moves', type: 'range', entries: [
                  {range: '*', result: '${$value + $[race]}'},
                ], subTables: [{name: 'race', entries: [
                  {result: '1', weight: 0, weightMods: {"${$ras == 'Alv'}": '=1'}},
                  {result: '0', fallback: true},
                ]}]}}
                """;

        private GeneratorProjectDto uploadMoves(String name, boolean isPublic) {
            GeneratorProjectDto p = project(name, isPublic);
            generator.upload(aliceGm, alice, p.id(), files("moves.json5", MOVES, "paths.json", PATHS,
                    "journey.json", "{\"table\": {\"name\": \"journey\", \"entries\": ["
                            + "{\"result\": \"$[moves] by $[paths] $[broken]\"}]}}",
                    "broken.json5", "{table: {name: 'broken', entries: [{weight: -1, result: '${$x}'}]}}", "kind.json",
                    "{\"table\": {\"name\": \"kind\", \"entries\": ["
                            + "{\"result\": \"${$ras == 'Alv' ? 1 : 2}\"}]}}"), false);
            return p;
        }

        @Test
        void areListedWithWhetherARollNeedsThem() {
            UUID id = uploadMoves("Listed variables", false).id();

            assertThat(rolls.tableVariables(aliceGm, alice, id, "moves")).containsExactly(
                    new GeneratorVariableDto("value", true, false), new GeneratorVariableDto("ras", false, true));
            assertThat(rolls.tableVariables(aliceGm, alice, id, "paths")).isEmpty();
        }

        @Test
        void ofTheTablesRolledAreListedToo_butNotOfOnesToFix() {
            UUID id = uploadMoves("Rolled variables", false).id();

            assertThat(rolls.tableVariables(aliceGm, alice, id, "journey")).containsExactly(
                    new GeneratorVariableDto("ras", false, true), new GeneratorVariableDto("value", false, false));
            assertThat(rolls.tableVariables(aliceGm, alice, id, "broken")).isEmpty();
        }

        @Test
        void areListedToThoseWhoMayReadTheProject() {
            UUID hidden = uploadMoves("Hidden variables", false).id();
            UUID shared = uploadMoves("Shared variables", true).id();

            assertThat(rolls.tableVariables(bobGm, bob, shared, "moves")).hasSize(2);
            assertThatThrownBy(() -> rolls.tableVariables(bobGm, bob, hidden, "moves"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
            assertThatThrownBy(() -> rolls.tableVariables(player, alice, shared, "moves"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThatThrownBy(() -> rolls.tableVariables(aliceGm, alice, hidden, "nope"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @ParameterizedTest
        @ValueSource(strings = {"", "ras='Alv'", "31", "value=$nope", "value=(", "value=1/"})
        void thatAreMissingOrCannotBeReadAreTheFieldAtFault(String variables) {
            UUID id = uploadMoves("Faulty variables " + variables, false).id();

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, id,
                    new GeneratorRollRequest("moves", 1, null, variables)))
                    .isInstanceOf(RollVariablesException.class)
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }

        @Test
        void areNotAtFaultForOtherErrors() {
            UUID id = uploadMoves("Other errors", false).id();

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, id, Dtos.generatorRoll("broken", 1, null)))
                    .isNotInstanceOf(RollVariablesException.class);
            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, id, new GeneratorRollRequest("journey", 1, null,
                    "value=1"))).isNotInstanceOf(RollVariablesException.class);
        }

        @Test
        void aMissingTextIsExemplifiedInQuotes() {
            UUID id = uploadMoves("Text variables", false).id();

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, id, Dtos.generatorRoll("kind", 1, null)))
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getReason()).isEqualTo(
                            "The table kind needs the variable ras. Enter it under Variables, e.g. ras='...'"));
            assertThat(rolls.roll(aliceGm, alice, id, new GeneratorRollRequest("kind", 1, null, "ras='Alv'")))
                    .extracting(GeneratorRollResultDto::result).containsExactly("1");
        }
    }

    @Nested
    class FormsOfRows {

        private static final String BAND = """
                {table: {name: 'band', entries: [
                  {result: '$1 orcs$[more]', expressions: ['1 + 1'], forms: {'orc.yaml': '$1', 'note.txt': '1'}},
                ], subTables: [{name: 'more', entries: [{result: ' and a wolf', forms: {'wolf.yaml': '1'}}]}]}}
                """;

        private UUID uploadBand(String name) {
            UUID id = project(name, true).id();
            generator.upload(aliceGm, alice, id, files("band.json5", BAND, "paths.json", PATHS,
                    "orc.yaml", "type: NPC\nname: Orc ${d(1)} $[direction_of]\n",
                    "wolf.yaml", "type: NPC\nname: Wolf $[band]\n", "note.txt", "Beware",
                    "direction_of.json", "{\"table\": {\"name\": \"direction_of\", \"entries\": [{\"result\": \"north\"}]}}"),
                    false);
            return id;
        }

        private List<GeneratorRollResultDto> roll(UUID id, String table, int times, String variables) {
            return rolls.roll(aliceGm, alice, id, new GeneratorRollRequest(table, times, null, variables));
        }

        private void count(UUID id, String count) {
            generator.saveTable(aliceGm, alice, id, "band", new TableJson("band", List.of(new EntryJson(1, null, "x",
                    null, null, null, null, null, null, null, Map.of("orc.yaml", count))), List.of()));
        }

        @Test
        void areFilledIn_eachTimeAnew_withoutFormsOfTheirOwn() {
            UUID id = uploadBand("Band");

            assertThat(generator.table(aliceGm, alice, id, "band").warnings()).isEmpty();
            GeneratorRollResultDto rolled = roll(id, "band", 1, "").getFirst();
            assertThat(rolled.result()).isEqualTo("2 orcs and a wolf");
            // The wolf's form rolls the band too, whose forms are left alone
            assertThat(rolled.made()).containsExactly(
                    new GeneratorMadeDto("orc.yaml", "type: NPC\nname: Orc 1 north\n"),
                    new GeneratorMadeDto("orc.yaml", "type: NPC\nname: Orc 1 north\n"),
                    new GeneratorMadeDto("note.txt", "Beware"),
                    new GeneratorMadeDto("wolf.yaml", "type: NPC\nname: Wolf 2 orcs and a wolf\n"));
            assertThat(rolls.rollForm(aliceGm, alice, id, "wolf.yaml", null)).hasSize(1);
            assertThat(roll(id, "paths", 1, "").getFirst().made()).isEmpty();
        }

        @Test
        void belongToTheirRoll_andAreLimitedOverAllOfThem() {
            UUID id = uploadBand("Bands");

            assertThat(roll(id, "band", 25, "")).hasSize(25).allSatisfy(r -> assertThat(r.made()).hasSize(4));
            assertThatThrownBy(() -> roll(id, "band", 26, ""))
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getReason())
                            .isEqualTo("The rolls fill in more than 100 forms; roll fewer times"));
        }

        @Test
        void readTheRollsVariables_whichAreHintedAtAndAskedFor() {
            UUID id = uploadBand("Counted");
            count(id, "$n");

            assertThat(roll(id, "band", 1, "n=3").getFirst().made()).hasSize(3);
            assertThat(roll(id, "band", 1, "n=0").getFirst().made()).isEmpty();
            assertThat(rolls.tableVariables(aliceGm, alice, id, "band"))
                    .containsExactly(new GeneratorVariableDto("n", false, false));
            assertThatThrownBy(() -> roll(id, "band", 1, "")).isInstanceOf(RollVariablesException.class);
        }

        @Test
        void thatCannotBeFilledInSayWhy() {
            UUID id = uploadBand("Wrong");
            count(id, "101");
            assertThatThrownBy(() -> roll(id, "band", 1, "")).satisfies(e -> {
                assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                assertThat(e.getMessage()).contains("one roll fills in at most 100 forms");
            });
            count(id, "1.5");
            assertThatThrownBy(() -> roll(id, "band", 1, "")).hasMessageContaining("not a whole number");
            count(id, "1");
            generator.deleteForm(aliceGm, alice, id, "orc.yaml");
            assertThat(generator.table(aliceGm, alice, id, "band").warnings())
                    .containsExactly("band, row 1: no form called orc.yaml");
            assertThatThrownBy(() -> roll(id, "band", 1, "")).satisfies(e -> {
                assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                assertThat(e.getMessage()).contains("Table band rolls the form orc.yaml, which the project does not have");
            });
        }

        @Test
        void keepTheirFormWhenItIsRenamed_alsoNextToATableToFix() {
            UUID id = uploadBand("Renamed");
            generator.upload(aliceGm, alice, id, files("broken.json5", "{table: {name: 'broken', entries: [}"), false);

            generator.saveForm(aliceGm, alice, id, "wolf.yaml", new GeneratorFormRequest("warg.yaml", "type: NPC\nname: Warg\n"));

            assertThat(generator.table(aliceGm, alice, id, "band").warnings()).isEmpty();
            assertThat(roll(id, "band", 1, "").getFirst().made()).extracting(GeneratorMadeDto::form)
                    .containsExactly("orc.yaml", "orc.yaml", "note.txt", "warg.yaml");
        }

        @Test
        void comeWithTheProjectsDownload() throws Exception {
            UUID id = uploadBand("Down");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            generator.download(aliceGm, alice, id, out);
            UUID copy = project("Up", false).id();
            generator.upload(aliceGm, alice, copy, Map.of("all.zip", out.toByteArray()), false);

            assertThat(generator.table(aliceGm, alice, copy, "band").warnings()).isEmpty();
            assertThat(roll(copy, "band", 1, "").getFirst().made()).hasSize(4);
        }
    }

    @Nested
    class TablesToFix {

        private final String broken = "{table: {name: 'loot', entries: [{result: 'gold'}}  // missing ]";

        private GeneratorProjectDto uploadBroken(String name) {
            GeneratorProjectDto p = project(name, false);
            generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS, "loot.json5", broken), false);
            return p;
        }

        @Test
        void areListedAndOpenedAsUploaded_withWhy() {
            GeneratorProjectDto p = uploadBroken("Listed");

            assertThat(generator.tables(aliceGm, alice, p.id()))
                    .extracting(GeneratorTableSummaryDto::name, t -> t.problem() != null)
                    .containsExactly(tuple("loot", true), tuple("paths", false));
            GeneratorTableDto loot = generator.table(aliceGm, alice, p.id(), "loot");
            assertThat(loot.table()).isNull();
            assertThat(loot.raw()).isEqualTo(broken);
            assertThat(loot.problem()).startsWith("not valid JSON5 (line 1, column ");
        }

        @Test
        void cannotBeRolled_butTheOtherTablesCan() {
            GeneratorProjectDto p = uploadBroken("Rolled");

            assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("loot", 1, List.of())))
                    .satisfies(e -> {
                        assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(e.getMessage()).contains("needs fixing in the Raw tab");
                    });
            assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("paths", 1, List.of())))
                    .hasSize(1);
        }

        @Test
        void areUsableOnceSavedFixed() {
            GeneratorProjectDto p = uploadBroken("Fixed");

            GeneratorTableDto saved = generator.saveTable(aliceGm, alice, p.id(), "loot", new TableJson("loot",
                    List.of(new EntryJson(1, null, "gold", null, null, null, null, null, null)), List.of()));

            assertThat(saved.problem()).isNull();
            assertThat(generator.table(aliceGm, alice, p.id(), "loot").raw()).isNull();
            assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("loot", 1, List.of())))
                    .extracting(GeneratorRollResultDto::result).containsExactly("gold");
        }

        @Test
        void downloadAsUploaded() throws Exception {
            GeneratorProjectDto p = uploadBroken("Downloaded");
            ByteArrayOutputStream out = new ByteArrayOutputStream();

            generator.download(aliceGm, alice, p.id(), out);

            Map<String, String> entries = new LinkedHashMap<>();
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(out.toByteArray()))) {
                for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                    entries.put(entry.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
                }
            }
            assertThat(entries).containsEntry("loot.json5", broken).containsKey("paths.json");
        }

        @Test
        void aTableBreakingTheFormatsRulesIsKeptToBeFixedToo() {
            GeneratorProjectDto p = project("Rules", false);

            GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(),
                    files("odd.json", "{\"table\": {\"name\": \"odd\", \"entries\": [{\"weight\": -1, \"result\": \"x\"}]}}"),
                    false);

            assertThat(result.added()).containsExactly("odd");
            assertThat(result.toFix()).singleElement(as(STRING)).startsWith("odd: ").contains("negative");
            assertThat(generator.table(aliceGm, alice, p.id(), "odd").raw()).contains("\"weight\" : -1");
        }
    }

    @Test
    void tablesUploadAsJson5() throws Exception {
        GeneratorProjectDto p = project("Json5", false);
        String coins = """
                // a hand written table
                {table: {name: 'coins', entries: [
                  {weight: +1, result: "$1 gp", expressions: ['d(6)*10'],},  /* trailing commas */
                ],},}
                """;
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            out.putNextEntry(new ZipEntry("tables/gems.json5"));
            out.write("{table: {name: 'gems', entries: [{result: 'ruby'},]}}".getBytes(StandardCharsets.UTF_8));
            out.closeEntry();
        }
        Map<String, byte[]> upload = files("coins.json5", coins, "broken.json5", "{nope: ");
        upload.put("more.zip", zip.toByteArray());

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), upload, false);

        assertThat(result.added()).containsExactlyInAnyOrder("coins", "broken", "gems");
        assertThat(result.toFix()).singleElement(as(STRING)).startsWith("broken: not valid JSON5 (line 1");
        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("coins", 5, List.of())))
                .allSatisfy(roll -> assertThat(roll.result()).matches("[1-6]0 gp"));
    }

    /** An upload is refused before its files are read: not the owner's project, or a file larger than it may be. */
    @Test
    void anUploadIsCheckedBeforeItsFilesAreRead() {
        GeneratorProjectDto p = project("Upload checks", false);
        long sixMb = 6L * 1024 * 1024;

        assertThatThrownBy(() -> generator.requireUpload(bobGm, bob, p.id(), Map.of("t.json", 10L)))
                .satisfies(e -> assertThat(status(e)).isIn(HttpStatus.FORBIDDEN, HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> generator.requireUpload(aliceGm, alice, p.id(), Map.of("t.json", sixMb)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining("at most 5 MB");
        generator.requireUpload(aliceGm, alice, p.id(), Map.of("tables.zip", sixMb));
        assertThatThrownBy(() -> generator.requireUpload(aliceGm, alice, p.id(), Map.of("tables.zip", 60L << 20)))
                .hasMessageContaining("at most 50 MB");
    }

    /** The tables read for rolling are kept until the project changes: a changed table is rolled at once. */
    @Test
    void aChangedTableIsRolledAtOnce() {
        GeneratorProjectDto p = project("Kept tables", false);
        generator.createTable(aliceGm, alice, p.id(), "color");
        generator.saveTable(aliceGm, alice, p.id(), "color", new TableJson("color",
                List.of(new EntryJson(1, null, "red", null, null, null, null, null, null)), List.of()));
        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("color", 3, List.of())))
                .extracting(GeneratorRollResultDto::result).containsOnly("red");

        generator.saveTable(aliceGm, alice, p.id(), "color", new TableJson("color",
                List.of(new EntryJson(1, null, "blue", null, null, null, null, null, null)), List.of()));

        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("color", 3, List.of())))
                .extracting(GeneratorRollResultDto::result).containsOnly("blue");
    }

    /** All the times a request rolls share what it may make, so asking for more times cannot multiply it. */
    @Test
    void theTimesOfARollShareWhatItMayMake() {
        GeneratorProjectDto p = project("Long", false);
        String longText = "x".repeat(RollBudget.MAX_RESULT_LENGTH - 1);
        generator.upload(aliceGm, alice, p.id(), files("long.json5",
                "{table: {name: 'long', entries: [{result: '" + longText + "'}]}}"), false);
        // each roll makes its result and counts one for the table
        int fits = (int) (RollBudget.MAX_OUTPUT / (longText.length() + 1));

        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("long", fits, List.of())))
                .hasSize(fits);
        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(),
                Dtos.generatorRoll("long", fits + 1, List.of())))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("made more than");
                });
    }

    /**
     * A form's tags, each with a label of its own, share what the request may make. They write an attribute the row
     * does not have, so the form itself stays short while each roll makes a long result and note.
     */
    @Test
    void theTagsOfAFormShareWhatItMayMake() {
        GeneratorProjectDto p = project("Long form", false);
        String longText = "x".repeat(RollBudget.MAX_RESULT_LENGTH / 2);
        generator.upload(aliceGm, alice, p.id(), files("long.json5",
                "{table: {name: 'long', entries: [{result: '" + longText + "', attributes: {note: ['" + longText
                        + "']}}]}}"), false);
        StringBuilder form = new StringBuilder();
        for (int i = 1; i <= 100; i++) {
            form.append("$[long#").append(i).append(".other]");
        }
        String name = generator.createForm(aliceGm, alice, p.id(), new GeneratorFormRequest("many", form.toString()))
                .name();

        assertThatThrownBy(() -> rolls.rollForm(aliceGm, alice, p.id(), name, new GeneratorFormRollRequest(1)))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("made more than");
                });
    }

    /** Variables that keep doubling themselves would build a text of gigabytes; the roll is refused instead. */
    @Test
    void refusesVariablesThatGrowPastTheLongestText() {
        GeneratorProjectDto p = project("Doubling", false);
        generator.upload(aliceGm, alice, p.id(), files("plain.json5", """
                {table: {name: 'plain', entries: [{result: 'ok'}]}}
                """), false);
        String doubling = "a='xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'" + ", a=$a+$a".repeat(26);

        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(),
                new GeneratorRollRequest("plain", 1, null, doubling)))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("longer than");
                });
    }

    @Test
    void rangeTablesKeepTheirTypeAndRollTheRowHoldingTheValue() {
        GeneratorProjectDto p = project("Ranges", false);
        generator.upload(aliceGm, alice, p.id(), files("bonus.json5", """
                {table: {name: 'bonus', type: 'range', entries: [
                  {range: '*-10', result: 'none'},
                  {range: '11-20', result: 'd4'},
                  {range: '*', result: 'd6'},
                ]}}
                """), false);

        assertThat(generator.table(aliceGm, alice, p.id(), "bonus").table().type()).isEqualTo("range");
        assertThat(rolls.roll(aliceGm, alice, p.id(), new GeneratorRollRequest("bonus", 1, null, "value=15")))
                .extracting(GeneratorRollResultDto::result).containsExactly("d4");
        assertThat(rolls.roll(aliceGm, alice, p.id(), new GeneratorRollRequest("bonus", 1, null, "value=99")))
                .extracting(GeneratorRollResultDto::result).containsExactly("d6");
        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("bonus", 1, null)))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(((ResponseStatusException) e).getReason()).isEqualTo(
                            "The table bonus needs the variable value. Enter it under Variables, e.g. value=10");
                });

        assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, p.id(), "bonus", new TableJson("bonus", "range",
                null, null, List.of(new EntryJson(null, "1-5", "a", null, null, null, null, null, null),
                new EntryJson(null, "5-9", "b", null, null, null, null, null, null),
                new EntryJson(null, "4", "c", null, null, null, null, null, null)), List.of(), null)))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("row 2: the range 5-9 overlaps another row")
                            .contains("row 3: the range 4 is not like 1-4");
                });
    }

    @Test
    void aTableHasParametersAndAttributesOfItsOwn() {
        GeneratorProjectDto p = project("Own", false);
        generator.upload(aliceGm, alice, p.id(), files("weapon.json", """
                {"table": {"name": "weapon", "parameters": ["race:elf"], "attributes": {"type": ["weapon"]},
                  "entries": [
                    {"weight": 1000000, "result": "iron sword", "weightMods": {"race:elf": "=0"}},
                    {"weight": 1, "result": "elvish sword", "attributes": {"type": ["$1"]}}
                  ]}}
                """), false);

        GeneratorTableDto table = generator.table(aliceGm, alice, p.id(), "weapon");

        assertThat(table.table().parameters()).containsExactly("race:elf");
        assertThat(table.table().attributes()).containsEntry("type", List.of("weapon"));
        assertThat(table.warnings()).containsExactly("weapon, row 2: there is no expression 1 for $1");
        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("weapon", 3, List.of())))
                .allSatisfy(roll -> {
                    assertThat(roll.result()).isEqualTo("elvish sword");
                    assertThat(roll.attributes()).containsEntry("type", List.of("weapon", "$1"));
                });

        GeneratorTableDto saved = generator.saveTable(aliceGm, alice, p.id(), "weapon", new TableJson("weapon",
                null, List.of(), Map.of("note", List.of("costs $1")),
                List.of(new EntryJson(1, null, "x", null, null, null, null, null, null)), List.of(), null));
        assertThat(saved.warnings()).containsExactly("weapon: there is no expression 1 for $1");
    }

    @Test
    void uploadingATableThatExistsAsksFirst() {
        GeneratorProjectDto p = project("Again", false);
        generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS), false);

        GeneratorUploadResult again = generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS), false);
        assertThat(again.conflicts()).containsExactly("paths");
        assertThat(again.added()).isEmpty();

        assertThat(generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS), true).replaced())
                .containsExactly("paths");
    }

    @Test
    void savingChecksTheTable() {
        GeneratorProjectDto p = project("Save", false);
        generator.createTable(aliceGm, alice, p.id(), "loot");

        GeneratorTableDto saved = generator.saveTable(aliceGm, alice, p.id(), "loot", new TableJson("loot",
                List.of(new EntryJson(3, null, "$[coins] and $[gem]", null, null, null, null, null, null)),
                List.of(new TableJson("coins",
                        List.of(new EntryJson(1, null, "$1 gp", null, null, null, List.of("d(6)*10"), null, null)),
                        List.of()))));
        assertThat(saved.warnings()).containsExactly("loot, row 1: no table called gem");

        assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, p.id(), "loot", new TableJson("loot",
                List.of(new EntryJson(-1, null, "$[bad name]", null, Map.of("x", "%2"), null, null, null, null)),
                List.of())))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("negative").contains("must hold a table name").contains("weight modifier");
                });
    }

    @Test
    void savingUnderAnotherNameRenamesTheTable() {
        GeneratorProjectDto p = project("Rename", false);
        generator.createTable(aliceGm, alice, p.id(), "old");
        generator.createTable(aliceGm, alice, p.id(), "taken");

        generator.saveTable(aliceGm, alice, p.id(), "old", new TableJson("new",
                List.of(new EntryJson(1, null, "x", null, null, null, null, null, null)), List.of()));

        assertThat(generator.tables(aliceGm, alice, p.id())).extracting(GeneratorTableSummaryDto::name)
                .containsExactly("new", "taken");
        assertThatThrownBy(() -> generator.saveTable(aliceGm, alice, p.id(), "new", new TableJson("taken",
                List.of(), List.of())))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void tableNamesAreTrimmedWithSpacesAsUnderscores() {
        GeneratorProjectDto p = project("Spaces", false);
        assertThat(generator.createTable(aliceGm, alice, p.id(), " magic items ").name()).isEqualTo("magic_items");

        GeneratorTableDto saved = generator.saveTable(aliceGm, alice, p.id(), "magic_items", new TableJson(
                "  magic weapons ",
                List.of(new EntryJson(1, null, "$[sharp_blades]", null, null, null, null, null, null)),
                List.of(new TableJson(" sharp blades", List.of(), List.of()))));
        assertThat(saved.name()).isEqualTo("magic_weapons");
        assertThat(saved.table().subTables()).extracting(TableJson::name).containsExactly("sharp_blades");
        assertThat(generator.tables(aliceGm, alice, p.id())).extracting(GeneratorTableSummaryDto::name)
                .containsExactly("magic_weapons");

        GeneratorUploadResult uploaded = generator.upload(aliceGm, alice, p.id(),
                files("armour.json", "{\"table\": {\"name\": \" magic armour \", \"entries\": [{\"result\": \"x\"}]}}"),
                false);
        assertThat(uploaded.added()).containsExactly("magic_armour");
    }

    /** The entries of a project's download. */
    private List<String> downloadedNames(UUID projectId) throws Exception {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, projectId, zip);
        List<String> names = new ArrayList<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip.toByteArray()))) {
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                names.add(entry.getName());
            }
        }
        return names;
    }

    /**
     * A form file whose name reaches outside its folder (a crafted upload, or a ZIP with backslashes) keeps only its
     * own name, so the project's download never holds a path that unzips somewhere else.
     */
    @Test
    void formNamesAreFileNamesWhereverTheyCameFrom() throws Exception {
        GeneratorProjectDto p = project("Crafted forms", false);
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            out.putNextEntry(new ZipEntry("forms/a\\..\\..\\escape.txt"));
            out.write("Escaped $[x]".getBytes(StandardCharsets.UTF_8));
            out.closeEntry();
        }
        Map<String, byte[]> upload = new LinkedHashMap<>();
        upload.put("../../climb.txt", "Climbed".getBytes(StandardCharsets.UTF_8));
        upload.put("../../../.bashrc.txt", "Hidden".getBytes(StandardCharsets.UTF_8));
        upload.put("forms.zip", zip.toByteArray());

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), upload, false);

        assertThat(generator.forms(aliceGm, alice, p.id())).extracting(GeneratorFormSummaryDto::name)
                .containsExactlyInAnyOrder("climb.txt", "escape.txt");
        assertThat(result.errors()).singleElement(as(STRING)).startsWith("../../../.bashrc.txt:");
        assertThat(downloadedNames(p.id())).containsExactlyInAnyOrder("forms/climb.txt", "forms/escape.txt")
                .allSatisfy(name -> assertThat(name).doesNotContain("..").doesNotContain("\\"));
    }

    @Test
    void theDownloadedZipUploadsAgain() throws Exception {
        GeneratorProjectDto p = project("Zip", false);
        generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS), false);

        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, p.id(), zip);

        List<String> names = new ArrayList<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip.toByteArray()))) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                names.add(entry.getName());
                assertThat(new String(in.readAllBytes(), StandardCharsets.UTF_8))
                        .contains("\"table\"").contains("\"subTables\"").doesNotContain("null");
            }
        }
        assertThat(names).containsExactly("paths.json");

        GeneratorProjectDto copy = project("Zip copy", false);
        Map<String, byte[]> upload = new LinkedHashMap<>();
        upload.put("tables.zip", zip.toByteArray());
        assertThat(generator.upload(aliceGm, alice, copy.id(), upload, false).added()).containsExactly("paths");
    }

    @Test
    void aTablesLabelsAreKept_whenItIsSavedRenamedDownloadedAndUploadedAgain() throws Exception {
        GeneratorProjectDto p = project("Labeled", false);
        generator.upload(aliceGm, alice, p.id(), files("loot.json",
                "{\"table\": {\"name\": \"loot\", \"labels\": [\"Skatter\"], \"entries\": [{\"result\": \"x\"}]}}"),
                false);
        assertThat(generator.table(aliceGm, alice, p.id(), "loot").table().labels()).containsExactly("Skatter");

        generator.saveTable(aliceGm, alice, p.id(), "loot", new TableJson("treasure", List.of("Skatter", "Fällor"),
                null, null, null, List.of(new EntryJson(1, null, "gold", null, null, null, null, null, null)),
                List.of(), null));
        assertThat(generator.table(aliceGm, alice, p.id(), "treasure").table().labels())
                .containsExactly("Skatter", "Fällor");

        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, p.id(), zip);
        GeneratorProjectDto copy = project("Labeled copy", false);
        generator.upload(aliceGm, alice, copy.id(), Map.of("tables.zip", zip.toByteArray()), false);

        assertThat(generator.table(aliceGm, alice, copy.id(), "treasure").table().labels())
                .containsExactly("Skatter", "Fällor");
    }

    /**
     * A table stored before JSON coming in was refused NUL may hold its escape: it rolls without the NUL, and its
     * project's download leaves it out, so that it uploads again.
     */
    @Test
    void aTableStoredWithTheEscapeOfNulRollsAndDownloadsWithoutIt() throws Exception {
        GeneratorProjectDto p = project("Stored nul", false);
        generator.upload(aliceGm, alice, p.id(), files("gems.json",
                "{\"table\": {\"name\": \"gems\", \"entries\": [{\"result\": \"ruby\"}]}}"), false);
        // As main could store it: the escape of NUL in a text of the table, written (and committed) as it is
        new TransactionTemplate(transactions).executeWithoutResult(_ -> jdbc.update(
                "UPDATE generator_table SET content = replace(content, 'ruby', ?) WHERE project_id = ?",
                "ru" + (char) 92 + "u0000by", p.id()));
        assertThat(jdbc.queryForObject("SELECT content FROM generator_table WHERE project_id = ?", String.class,
                p.id())).contains("ru" + (char) 92 + "u0000by");

        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("gems", 1, List.of())))
                .singleElement().satisfies(roll -> assertThat(roll.result()).isEqualTo("ruby"));
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, p.id(), zip);
        GeneratorProjectDto copy = project("Stored nul copy", false);
        assertThat(generator.upload(aliceGm, alice, copy.id(), Map.of("p.zip", zip.toByteArray()), false).added())
                .containsExactly("gems");
    }

    /** NUL, which the database cannot store, is left out of the names of a ZIP's files, as of an upload's files. */
    @Test
    void aZipsFilesNamedWithNulAreReadWithoutIt() throws Exception {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            out.putNextEntry(new ZipEntry("forms/no\u0000te.md"));
            out.write("# A note".getBytes(StandardCharsets.UTF_8));
            out.closeEntry();
            out.putNextEntry(new ZipEntry("ge\u0000ms.json"));
            out.write("not json".getBytes(StandardCharsets.UTF_8));
            out.closeEntry();
        }
        GeneratorProjectDto p = project("Nul names", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), Map.of("nul.zip", zip.toByteArray()),
                false);

        assertThat(result.added()).contains("note.md");
        assertThat(generator.form(aliceGm, alice, p.id(), "note.md").content()).isEqualTo("# A note");
        assertThat(String.join("", result.errors()) + String.join("", result.toFix())).doesNotContain("\u0000");
    }

    /** A ZIP's file too large to read is named without NUL. */
    @Test
    void aZipsFileTooLargeIsNamedWithoutNul() throws Exception {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            out.putNextEntry(new ZipEntry("big\u0000.json"));
            out.write(new byte[5 * 1024 * 1024 + 1]);
            out.closeEntry();
        }
        GeneratorProjectDto p = project("Nul too large", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), Map.of("big.zip", zip.toByteArray()),
                false);

        assertThat(result.errors()).singleElement().satisfies(error -> assertThat(error).startsWith("big.json"));
    }

    /** A ZIP's files are passed over as their names without NUL say: a Mac's extra files and hidden files. */
    @Test
    void aZipsFilesNamedWithNulArePassedOverAsTheirNamesWithoutItSay() throws Exception {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            for (String name : List.of("__MACOSX\u0000/gems.json", "\u0000.hidden.json", "gems.json")) {
                out.putNextEntry(new ZipEntry(name));
                out.write("{\"table\": {\"name\": \"gems\", \"entries\": [{\"result\": \"ruby\"}]}}"
                        .getBytes(StandardCharsets.UTF_8));
                out.closeEntry();
            }
        }
        GeneratorProjectDto p = project("Nul passed over", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), Map.of("nul.zip", zip.toByteArray()),
                false);

        assertThat(result.added()).containsExactly("gems");
        assertThat(result.errors()).isEmpty();
        assertThat(result.toFix()).isEmpty();
    }

    /**
     * A table kept to be fixed, as it was uploaded, downloads as it is when it is no JSON, though it holds the text of
     * the escape of NUL.
     */
    @Test
    void aTableToFixHoldingTheTextOfTheEscapeOfNulDownloadsAsItIs() throws Exception {
        GeneratorProjectDto p = project("To fix with nul", false);
        String broken = "{ // ru" + (char) 92 + "u0000by\n table: {name: 'gems', entries: [{result: 'ruby'}, }";
        generator.upload(aliceGm, alice, p.id(), files("gems.json5", broken), false);

        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, p.id(), zip);

        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip.toByteArray()))) {
            ZipEntry entry = in.getNextEntry();
            assertThat(entry).isNotNull();
            assertThat(new String(in.readAllBytes(), StandardCharsets.UTF_8)).isEqualTo(broken);
        }
    }

    /**
     * A table or form file whose text holds the character NUL, which the database cannot store, is left out and said
     * so, as text coming in is refused with it elsewhere: a table that would be kept to be fixed, a form, and one in a
     * ZIP. The rest of the upload is added.
     */
    @ParameterizedTest
    @ValueSource(strings = {"gems.json", "gems.json5", "note.md", "forms/note.txt"})
    void aFileHoldingNulIsLeftOutAndTheRestAdded(String name) throws Exception {
        String content = name.contains("note")
                ? "# A note\nwith a \u0000 in it"
                : "{ table: {name: 'gems', entries: [{result: 'ru\u0000by'}]} }";
        Map<String, byte[]> files = files("coins.json",
                "{\"table\": {\"name\": \"coins\", \"entries\": [{\"result\": \"gold\"}]}}");
        if (name.startsWith("forms/")) {
            ByteArrayOutputStream zip = new ByteArrayOutputStream();
            try (ZipOutputStream out = new ZipOutputStream(zip)) {
                out.putNextEntry(new ZipEntry(name));
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.closeEntry();
            }
            files.put("nul.zip", zip.toByteArray());
        } else {
            files.put(name, content.getBytes(StandardCharsets.UTF_8));
        }
        GeneratorProjectDto p = project("Nul in " + name, false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), files, false);

        String file = name.substring(name.lastIndexOf('/') + 1);
        assertThat(result.errors())
                .containsExactly(file + ": it holds the character NUL, which a table or form may not");
        assertThat(result.added()).containsExactly("coins");
        assertThat(result.toFix()).isEmpty();
        assertThat(generator.tables(aliceGm, alice, p.id())).extracting(GeneratorTableSummaryDto::name)
                .containsExactly("coins");
        assertThat(generator.forms(aliceGm, alice, p.id())).isEmpty();
    }

    @Test
    void aZipIsReadUpToTwoThousandFiles() throws Exception {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(zip)) {
            for (int i = 0; i <= 2_000; i++) {
                // As many tables as forms: more of either than a project can have
                out.putNextEntry(new ZipEntry("t" + i + (i % 2 == 0 ? ".json" : ".txt")));
                out.write("not json".getBytes(StandardCharsets.UTF_8));
                out.closeEntry();
            }
        }
        GeneratorProjectDto p = project("Many files", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), Map.of("many.zip", zip.toByteArray()),
                false);

        assertThat(result.errors()).contains("many.zip: only the first 2000 files were read");
        assertThat(result.errors()).noneMatch(error -> error.startsWith("t2000.json"));
    }

    /** The magic-item project's tables (a copy of systems/RuneQuest) upload without errors and roll. */
    @Test
    void theSampleTablesRoll() throws Exception {
        Path folder = DATA.resolve("RuneQuest", "tables");
        Map<String, byte[]> samples = new LinkedHashMap<>();
        try (Stream<Path> files = Files.walk(folder)) {
            for (Path file : files.filter(f -> f.toString().endsWith(".json")).toList()) {
                samples.put(file.getFileName().toString(), Files.readAllBytes(file));
            }
        }
        GeneratorProjectDto p = project("Samples", false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), samples, false);

        assertThat(result.errors()).isEmpty();
        assertThat(result.added()).hasSize(samples.size());
        for (String table : result.added()) {
            assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll(table, 50, List.of())))
                    .as(table)
                    .hasSize(50)
                    .allSatisfy(roll -> assertThat(roll.result()).doesNotContain("$[").doesNotContain("${"));
        }
        assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("vapen", 20, List.of())))
                .allSatisfy(roll -> assertThat(roll.attributes()).containsEntry("typ", List.of("vapen")));
    }

    @Test
    void aFormsLabelsAreNoPartOfWhatItMakes_whetherItIsYamlOrText() {
        GeneratorProjectDto p = project("Labeled forms", false);
        generator.upload(aliceGm, alice, p.id(), files(
                "rat.yaml", "type: NPC\nname: Rat\nlabels: [Djurfolk]\nhp: ${1T1}\n",
                "trap.txt", "---\nlabels: [Fällor]\n---\nEn fälla: ${1T1}.\n"), false);

        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "rat.yaml", new GeneratorFormRollRequest(1)))
                .containsExactly("type: NPC\nname: Rat\nhp: 1\n");
        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "trap.txt", new GeneratorFormRollRequest(1)))
                .containsExactly("En fälla: 1.\n");
    }

    /** Every system's tables and forms (json, json5, yaml) upload cleanly, and every form rolls in full. */
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"Drakar & Demoner", "RuneQuest"})
    void theBundledSystemsRoll(String system) throws Exception {
        Map<String, byte[]> files = bundledTables(system);
        GeneratorProjectDto p = project(system, false);

        GeneratorUploadResult result = generator.upload(aliceGm, alice, p.id(), files, false);

        assertThat(result.errors()).isEmpty();
        assertThat(result.added()).hasSize(files.size());
        for (GeneratorFormSummaryDto summary : generator.forms(aliceGm, alice, p.id())) {
            assertThat(generator.form(aliceGm, alice, p.id(), summary.name()).warnings()).as(summary.name()).isEmpty();
            assertThat(rolls.rollForm(aliceGm, alice, p.id(), summary.name(), new GeneratorFormRollRequest(10)))
                    .as(summary.name())
                    .hasSize(10)
                    .allSatisfy(text -> assertThat(text).doesNotContain("$[").doesNotContain("${")
                            .doesNotContainPattern("(?m)^labels:"));
        }
    }

    /**
     * Drakar & Demoner's humanoids (the forms with the seven humanoid hit locations: the creatures of Monsterbok II but
     * the Kentaur and the Serpent, which have tables of their own, and the apes of Monster bok I) roll their hit points
     * from FYS and STO as the Orch
     * does: the total is (FYS + STO) / 2 rounded up, and each location the smaller of a quarter of it (rounded down)
     * and a fifth (rounded up), plus 3 for the chest, 1 for an arm and 2 for the others.
     */
    @Test
    void theBundledHumanoidsRollTheirHitPointsFromFysAndSto() throws Exception {
        GeneratorProjectDto p = project("Humanoids", false);
        assertThat(generator.upload(aliceGm, alice, p.id(), bundledTables("Drakar & Demoner"), false).errors()).isEmpty();
        Map<String, Integer> plus = Map.of("Höger ben", 2, "Vänster ben", 2, "Mage", 2, "Bröstkorg", 3,
                "Höger arm", 1, "Vänster arm", 1, "Huvud", 2);
        Set<String> humanoids = new TreeSet<>();

        for (GeneratorFormSummaryDto summary : generator.forms(aliceGm, alice, p.id())) {
            for (String sheet : rolls.rollForm(aliceGm, alice, p.id(), summary.name(), new GeneratorFormRollRequest(20))) {
                Map<String, Integer> locations = new TreeMap<>();
                HIT_LOCATION.matcher(sheet).results()
                        .forEach(m -> locations.put(m.group(1), Integer.parseInt(m.group(2))));
                if (!locations.keySet().equals(plus.keySet())) {
                    continue;
                }
                humanoids.add(summary.name());
                int fys = sheetNumber(sheet, "FYS");
                int sto = sheetNumber(sheet, "STO");
                int total = sheetNumber(sheet, "total");
                int each = Math.min(total / 4, (total + 4) / 5);

                assertThat(total).as("%s: the total of FYS %d and STO %d", summary.name(), fys, sto)
                        .isEqualTo((fys + sto + 1) / 2);
                assertThat(locations).as("%s: the locations of %d hit points", summary.name(), total)
                        .isEqualTo(plus.entrySet().stream()
                                .collect(Collectors.toMap(Map.Entry::getKey, e -> each + e.getValue())));
            }
        }

        assertThat(humanoids).hasSize(57).contains("orch.yaml", "dvärg.yaml", "titan.yaml", "liten apa.yaml",
                "medelstor apa.yaml", "stor apa.yaml").doesNotContain("kentaur.yaml", "serpent.yaml", "varg.yaml");
    }

    /**
     * The forms of Drakar & Demoner hit on a table of their own, not the humanoid one: the form, its table (a form of
     * its own beside it, see {@link #bundledBodies}), and each of its locations, in order, with its share of the total
     * hit points.
     */
    static Stream<Arguments> creaturesWithTablesOfTheirOwn() {
        return Stream.of(
                Arguments.of("kentaur.yaml", "Kentaurer", List.of("Höger bakben 1/4", "Vänster bakben 1/4",
                        "Bakkropp (häst) 1/2", "Framkropp (häst) 1/2", "Höger framben 1/4", "Vänster framben 1/4",
                        "Bröstkorg (människa) 1/3", "Höger arm 1/5", "Vänster arm 1/5", "Huvud 1/4")),
                Arguments.of("serpent.yaml", "Serpent", List.of("Svans 1/3", "Kropp 1/2", "Bröstkorg (människa) 1/3",
                        "Höger arm 1/5", "Vänster arm 1/5", "Huvud 1/4")));
    }

    /**
     * A creature with a table of its own names it and rolls the total as a humanoid does, (FYS + STO) / 2 rounded up,
     * and each location its share of the total, rounded up.
     */
    @ParameterizedTest
    @MethodSource("creaturesWithTablesOfTheirOwn")
    void theBundledCreaturesWithTablesOfTheirOwnRollTheirShares(String form, String table, List<String> shares)
            throws Exception {
        GeneratorProjectDto p = project("Own table " + form, false);
        assertThat(generator.upload(aliceGm, alice, p.id(), bundledTables("Drakar & Demoner"), false).errors()).isEmpty();
        assertThat(bundledBodies().get(table)).as("the locations of the form of %s", table)
                .containsExactlyElementsOf(shares.stream().map(share -> share.substring(0, share.lastIndexOf(" 1/")))
                        .toList());

        for (String sheet : rolls.rollForm(aliceGm, alice, p.id(), form, new GeneratorFormRollRequest(20))) {
            Map<String, Integer> locations = new LinkedHashMap<>();
            HIT_LOCATION.matcher(sheet).results().forEach(m -> locations.put(m.group(1), Integer.parseInt(m.group(2))));
            int fys = sheetNumber(sheet, "FYS");
            int sto = sheetNumber(sheet, "STO");
            int total = sheetNumber(sheet, "total");
            Map<String, Integer> expected = new LinkedHashMap<>();
            for (String share : shares) {
                int at = share.lastIndexOf(" 1/");
                int part = Integer.parseInt(share.substring(at + 3));
                expected.put(share.substring(0, at), (total + part - 1) / part);
            }

            assertThat(sheet).contains("\n  table: " + table + "\n");
            assertThat(total).as("the total of FYS %d and STO %d", fys, sto).isEqualTo((fys + sto + 1) / 2);
            assertThat(locations).as("the locations of %d hit points", total).containsExactlyEntriesOf(expected);
        }
    }

    /**
     * The tables Drakar & Demoner's animals (its forms/djur folder: the chapter Djur of Monster bok I) hit on, each
     * with its animals: the apes on the humanoid table, the others on the table of their body, a form of its own
     * beside them.
     */
    static Stream<Arguments> animalsByTable() {
        return Stream.of(
                Arguments.of("Fyrbenta djur", List.of("åsna", "mula", "ponny", "liten häst", "stor häst",
                        "bock och bagge", "get och får", "tamsvin", "litet klövdjur", "medelstort klövdjur",
                        "stort klövdjur", "flodhäst", "noshörning", "liten björn", "medelstor björn", "stor björn",
                        "liten hund", "medelstor hund", "stor hund", "varg", "ulv", "medelstor gnagare", "stor gnagare",
                        "litet mårddjur", "medelstort mårddjur", "stort mårddjur", "mindre elefant", "större elefant",
                        "skogselefant", "mammut", "mastodont")),
                Arguments.of("Fyrbenta djur med lång svans", List.of("liten katt", "stor katt", "tamkatt",
                        "liten gnagare", "liten reptil", "medelstor reptil", "stor reptil")),
                Arguments.of("Bevingade varelser", List.of("liten rovfågel", "medelstor rovfågel", "stor rovfågel",
                        "kondor")),
                Arguments.of("Ormar och maskar", List.of("liten orm", "medelstor orm", "stor orm")),
                Arguments.of("Spindlar", List.of("spindel", "skorpion")),
                Arguments.of("Fiskar och valar", List.of("liten haj", "medelstor haj", "stor haj", "liten val",
                        "medelstor val", "stor val", "liten säl", "medelstor säl", "stor säl")),
                Arguments.of("Bläckfiskar", List.of("jättebläckfisk")),
                Arguments.of("Humanoid", List.of("liten apa", "medelstor apa", "stor apa")));
    }

    /** Every animal of Drakar & Demoner's forms/djur folder hits on one table. */
    @Test
    void theBundledAnimalsEachHitOnOneTable() throws Exception {
        List<String> animals;
        try (Stream<Path> files = Files.list(DATA.resolve("Drakar & Demoner", "tables", "forms", "djur"))) {
            animals = files.map(f -> f.getFileName().toString()).sorted().toList();
        }

        assertThat(animalsByTable().flatMap(a -> ((List<?>) a.get()[1]).stream().map(animal -> animal + ".yaml")))
                .hasSize(60).containsExactlyInAnyOrderElementsOf(animals);
    }

    /**
     * An animal rolls its total as a humanoid does, (FYS + STO) / 2 rounded up, and has the book's natural armor on
     * every location. On a table of its own it names the table, and each location rolls the share of the total that
     * the table's comment gives it (rounded up); on the humanoid table it names none and rolls as the Orch.
     */
    @ParameterizedTest
    @MethodSource("animalsByTable")
    void theBundledAnimalsRollTheShareOfTheirTable(String table, List<String> animals) throws Exception {
        boolean humanoid = table.equals("Humanoid");
        Map<String, Integer> parts = humanoid ? HUMANOID_PLUS : tableShares(table);
        GeneratorProjectDto p = project("Animals on " + table, false);
        assertThat(generator.upload(aliceGm, alice, p.id(), bundledTables("Drakar & Demoner"), false).errors()).isEmpty();
        if (!humanoid) {
            assertThat(bundledBodies().get(table)).as("the locations of the form of %s", table)
                    .containsExactlyElementsOf(parts.keySet());
        }

        for (String animal : animals) {
            for (String sheet : rolls.rollForm(aliceGm, alice, p.id(), animal + ".yaml",
                    new GeneratorFormRollRequest(10))) {
                Matcher armor = NATURAL_ARMOR.matcher(sheet);
                assertThat(armor.find()).as("the natural armor of %s", animal).isTrue();
                String ap = armor.group(1).equals("Inget") ? "" : " " + armor.group(1);
                int total = sheetNumber(sheet, "total");
                Map<String, Integer> expected = new LinkedHashMap<>();
                parts.forEach((location, part) -> expected.put(location, humanoid
                        ? Math.min(total / 4, (total + 4) / 5) + part
                        : (total + part - 1) / part));
                Map<String, Integer> locations = new LinkedHashMap<>();
                List<String> aps = new ArrayList<>();
                LOCATION_WITH_AP.matcher(sheet).results().forEach(m -> {
                    locations.put(m.group(1), Integer.parseInt(m.group(2)));
                    aps.add(m.group(3));
                });

                assertThat(sheet.contains("\n  table: " + table + "\n")).as("%s names %s", animal, table)
                        .isEqualTo(!humanoid);
                assertThat(total).as("%s: the total of FYS and STO", animal)
                        .isEqualTo((sheetNumber(sheet, "FYS") + sheetNumber(sheet, "STO") + 1) / 2);
                assertThat(locations).as("%s: the locations of %d hit points", animal, total)
                        .containsExactlyEntriesOf(expected);
                assertThat(aps).as("%s: the natural armor on every location", animal).hasSize(expected.size())
                        .containsOnly(ap);
            }
        }
    }

    /** The humanoid hit locations, in order, with what each adds to the Orch's share of the total. */
    private static final Map<String, Integer> HUMANOID_PLUS = orderedMap("Höger ben", 2, "Vänster ben", 2, "Mage", 2,
            "Bröstkorg", 3, "Höger arm", 1, "Vänster arm", 1, "Huvud", 2);

    /** An animal's natural armor as its description gives it from the book: a number or {@code Inget}. */
    private static final Pattern NATURAL_ARMOR = Pattern.compile("Naturligt skydd: (\\d+|Inget)\n");

    /** A hit location of a filled-in sheet: its name (group 1), hit points (group 2) and armor, if any (group 3). */
    private static final Pattern LOCATION_WITH_AP = Pattern.compile(
            "^ {6}name: (.+)\\n {6}hp: (\\d+)\\n {6}ap:(.*)$", Pattern.MULTILINE);

    /** The share of the total hit points a location comment gives: {@code name: Huvud # 1/3 av KP}. */
    private static final Pattern SHARE = Pattern.compile("^ {6}name: (.+?) # 1/(\\d+) av KP$", Pattern.MULTILINE);

    /** A bundled hit location table's locations, in order, each with the share of the total its comment gives. */
    private static Map<String, Integer> tableShares(String table) throws Exception {
        Map<String, Integer> shares = new LinkedHashMap<>();
        SHARE.matcher(Files.readString(DATA.resolve("Drakar & Demoner", "tables", "forms", table + ".yaml")))
                .results().forEach(m -> shares.put(m.group(1), Integer.parseInt(m.group(2))));
        assertThat(shares).as("the shares of %s", table).isNotEmpty();
        return shares;
    }

    /** A map of its pairs in their order: key, value, key, value... */
    private static Map<String, Integer> orderedMap(Object... pairs) {
        Map<String, Integer> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], (Integer) pairs[i + 1]);
        }
        return map;
    }

    /**
     * Drakar & Demoner's campaign settings keep the humanoid table alone; the bodies of other creatures are forms of
     * their own among its tables, for a campaign to copy when it needs one. Every table a bundled form, monster or
     * character hits on is one or the other.
     */
    @Test
    @SuppressWarnings("unchecked")
    void theBundledBodiesAreFormsOfTheirOwn_andEveryTableASheetHitsOnIsOne() throws Exception {
        Map<String, Object> settings = new Yaml().load(Files.readString(DATA.resolve("Drakar & Demoner",
                "campaign settings.yaml")));
        Map<String, Object> tables = (Map<String, Object>) ((Map<String, Object>) settings.get("hit points"))
                .get("tables");
        Map<String, List<String>> bodies = bundledBodies();
        Set<String> hitOn = new TreeSet<>();
        for (String folder : List.of("tables", "monsters", "characters")) {
            try (Stream<Path> walk = Files.walk(DATA.resolve("Drakar & Demoner", folder))) {
                for (Path file : walk.filter(f -> f.getFileName().toString().endsWith(".yaml")).toList()) {
                    SHEET_TABLE.matcher(Files.readString(file)).results().forEach(m -> hitOn.add(m.group(1)));
                }
            }
        }

        assertThat(tables.keySet()).containsExactly("Humanoid");
        assertThat(bodies.keySet()).containsExactlyInAnyOrder("Fyrbenta kräldjur", "Fyrbenta djur",
                "Fyrbenta djur med lång svans", "Bevingade varelser", "Ormar och maskar", "Spindlar", "Insekter",
                "Kentaurer", "Serpent", "Fiskar och valar", "Bläckfiskar");
        assertThat(hitOn).contains("Fyrbenta kräldjur", "Kentaurer", "Serpent", "Fyrbenta djur", "Fiskar och valar",
                "Bläckfiskar").allSatisfy(table ->
                assertThat(tables.containsKey(table) || bodies.containsKey(table))
                        .as("the table %s in the settings or a form of its own", table).isTrue());
    }

    /** The table a sheet hits on: {@code table: Kentaurer} under its hit points. */
    private static final Pattern SHEET_TABLE = Pattern.compile("^ {2}table: (.+)$", Pattern.MULTILINE);

    /**
     * Drakar & Demoner's hit location tables kept as forms of their own (their first line {@code type: Hit
     * locations}), for campaigns to copy: each table's name, with the names of its locations in the file's order.
     */
    @SuppressWarnings("unchecked")
    private static Map<String, List<String>> bundledBodies() throws Exception {
        Map<String, List<String>> bodies = new TreeMap<>();
        for (Map.Entry<String, byte[]> file : bundledTables("Drakar & Demoner").entrySet()) {
            String text = new String(file.getValue(), StandardCharsets.UTF_8);
            if (!text.startsWith("type: Hit locations\n")) {
                continue;
            }
            Map<String, Object> yaml = new Yaml().load(text);
            yaml.remove("type");
            assertThat(yaml).as("the one table of %s", file.getKey()).hasSize(1);
            yaml.forEach((name, table) -> bodies.put(name,
                    ((Map<Object, Map<String, Object>>) ((Map<String, Object>) table).get("locations")).values()
                            .stream().map(location -> (String) location.get("name")).toList()));
        }
        return bodies;
    }

    /** A hit location of a filled-in sheet: its name (group 1) and hit points (group 2). */
    private static final Pattern HIT_LOCATION = Pattern.compile("^ {6}name: (.+)\\n {6}hp: (\\d+)$", Pattern.MULTILINE);

    /** The number a filled-in sheet gives {@code key} at the second level, as {@code FYS} under stats. */
    private static int sheetNumber(String sheet, String key) {
        Matcher matcher = Pattern.compile("^ {2}" + key + ": (\\d+)$", Pattern.MULTILINE).matcher(sheet);
        assertThat(matcher.find()).as("%s in %s", key, sheet).isTrue();
        return Integer.parseInt(matcher.group(1));
    }

    /** The files of a system's tables folder in the test copies (its forms folder too), by their names. */
    private static Map<String, byte[]> bundledTables(String system) throws Exception {
        Map<String, byte[]> files = new LinkedHashMap<>();
        try (Stream<Path> walk = Files.walk(DATA.resolve(system, "tables"))) {
            for (Path file : walk.filter(Files::isRegularFile).filter(f -> !f.getFileName().toString().startsWith("."))
                    .toList()) {
                files.put(file.getFileName().toString(), Files.readAllBytes(file));
            }
        }
        return files;
    }

    @Test
    void theBundledWeaponTablesHaveGearForEveryRow() {
        GeneratorProjectDto p = project("Weapons", false);
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (String table : List.of("närstridsvapen", "avståndsvapen", "kastvapen")) {
            files.put(table + ".json", readBytes(DATA.resolve("Drakar & Demoner", "tables", table + ".json")));
        }
        generator.upload(aliceGm, alice, p.id(), files, false);

        Map<String, String> types = Map.of("närstridsvapen", "melee", "avståndsvapen", "ranged", "kastvapen", "thrown");
        for (String table : List.of("närstridsvapen", "avståndsvapen", "kastvapen")) {
            assertThat(generator.table(aliceGm, alice, p.id(), table).warnings()).as(table).isEmpty();
            assertThat(rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll(table, 30, List.of())))
                    .as(table)
                    .allSatisfy(roll -> {
                        assertThat(roll.attributes()).containsKeys("skada", "sty_krav", "räckvidd", "vikt", "pris");
                        assertThat(roll.attributes().get("gear")).singleElement().asString()
                                .startsWith(roll.result() + ": { damage: ")
                                .endsWith("skill: " + roll.result() + ", type: " + types.get(table) + " }");
                        // the damage bonus, worked out on the sheet, is only for melee and thrown weapons
                        assertThat(roll.attributes().get("gear").getFirst().contains("{skadebonus}\","))
                                .isEqualTo(!table.equals("avståndsvapen"));
                    });
        }
    }

    /** Weapons the wielder is too weak for never come up: STY, or twice it for a two-handed weapon. */
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints = {1, 6, 10, 15, 20})
    void theMeleeWeaponsFitTheWieldersStrength(int sty) {
        GeneratorProjectDto p = project("Strength " + sty, false);
        generator.upload(aliceGm, alice, p.id(), Map.of("närstridsvapen.json",
                readBytes(DATA.resolve("Drakar & Demoner", "tables", "närstridsvapen.json"))), false);

        assertThat(generator.table(aliceGm, alice, p.id(), "närstridsvapen").warnings()).isEmpty();
        assertThat(rolls.roll(aliceGm, alice, p.id(),
                new GeneratorRollRequest("närstridsvapen", 100, List.of(), "sty=" + sty)))
                .allSatisfy(roll -> {
                    int krav = Integer.parseInt(roll.attributes().get("sty_krav").getFirst());
                    int strength = roll.attributes().containsKey("tvåhand") ? sty * 2 : sty;
                    assertThat(krav).as(roll.result()).isLessThanOrEqualTo(strength);
                });
    }

    /**
     * Without a strength no weapon is left out: the heavy ones (STY 13 or more) come up too, as they would not if a
     * missing strength counted as 0. They are about an eighth of the table's weight, so 200 rolls without one would
     * happen about once in 10^11 runs; the common weapons weigh far more than the rare ones, so not every weapon comes
     * up in a few hundred rolls.
     */
    @Test
    void withoutStrengthEveryMeleeWeaponCanComeUp() {
        GeneratorProjectDto p = project("Any strength", false);
        generator.upload(aliceGm, alice, p.id(), Map.of("närstridsvapen.json",
                readBytes(DATA.resolve("Drakar & Demoner", "tables", "närstridsvapen.json"))), false);

        List<GeneratorRollResultDto> rolled = new ArrayList<>(); // 100 at a time, the most one request rolls
        for (int i = 0; i < 2; i++) {
            rolled.addAll(rolls.roll(aliceGm, alice, p.id(),
                    Dtos.generatorRoll("närstridsvapen", 100, List.of())));
        }

        assertThat(rolled).anySatisfy(roll ->
                assertThat(Integer.parseInt(roll.attributes().get("sty_krav").getFirst())).isGreaterThanOrEqualTo(13));
        assertThat(rolled.stream().map(GeneratorRollResultDto::result).distinct().count()).isGreaterThan(1);
    }

    /**
     * The movement of the bundled förflyttning table, by its value (as a sum such as STO+SMI) and the race in {@code ras}:
     * an elf moves 1 more, a duck, dwarf or halfling 2 less, a human or a race not given as the table says. Every race has
     * one row of its sub-table, so the result is the same every time.
     */
    @org.junit.jupiter.params.ParameterizedTest(name = "value {0}, {1}: {2}")
    @org.junit.jupiter.params.provider.CsvSource(delimiter = '|', textBlock = """
            25 | ''                 | 9
            25 | ras='Människa'     | 9
            25 | ras='Alv'          | 10
            25 | ras='Anka'         | 7
            25 | ras='Dvärg'        | 7
            25 | ras='Halvlängdsman' | 7
            25 | ras='Orch'         | 9
            5  | ras='Dvärg'        | 5
            95 | ''                 | 17
            95 | ras='Alv'          | 18
            """)
    void theMovementTableTakesTheRaceIntoAccount(int value, String race, String movement) {
        GeneratorProjectDto p = project("Movement " + value + race, false);
        generator.upload(aliceGm, alice, p.id(), Map.of("förflyttning.json",
                readBytes(DATA.resolve("Drakar & Demoner", "tables", "förflyttning.json"))), false);
        assertThat(generator.table(aliceGm, alice, p.id(), "förflyttning").warnings()).isEmpty();

        String variables = "value=" + value + (race.isEmpty() ? "" : ", " + race);
        assertThat(rolls.roll(aliceGm, alice, p.id(), new GeneratorRollRequest("förflyttning", 20, List.of(),
                variables))).extracting(GeneratorRollResultDto::result).containsOnly(movement);
    }

    /**
     * A form gives the movement table its value and the race, as a campaign's formula would; each label is a roll of
     * its own (the tags of one table share a roll).
     */
    @Test
    void aFormGivesTheMovementTableTheRace() {
        GeneratorProjectDto p = project("Movement from a form", false);
        Map<String, byte[]> files = files("rörlig.yaml", "Alv: $[förflyttning#1 value=25, ras='Alv'], "
                + "dvärg: $[förflyttning#2 value=25, ras='Dvärg'], människa: $[förflyttning#3 value=25]");
        files.put("förflyttning.json", readBytes(DATA.resolve("Drakar & Demoner", "tables", "förflyttning.json")));
        generator.upload(aliceGm, alice, p.id(), files, false);

        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "rörlig.yaml", new GeneratorFormRollRequest(1)))
                .containsExactly("Alv: 10, dvärg: 7, människa: 9");
    }

    private static byte[] readBytes(Path path) {
        try {
            return Files.readAllBytes(path);
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    @Test
    void formsPassTheirVariablesToTheTables() {
        GeneratorProjectDto p = project("Variables", false);
        generator.upload(aliceGm, alice, p.id(), files("skadebonus.json5", """
                {table: {type: 'range', name: 'skadebonus', value: '$value', entries: [
                  {range: '*-25', result: 'd4'},
                  {range: '26-*', result: '${floor($value/10)}d6'},
                ]}}
                """, "orc.yaml", """
                STO: ${STO=10+d(1)}
                STY: ${STY=19+d(1)}
                damage: 1T8+$[skadebonus value=$STO+$STY]
                """), false);

        assertThat(generator.table(aliceGm, alice, p.id(), "skadebonus").table().value()).isEqualTo("$value");
        assertThat(generator.form(aliceGm, alice, p.id(), "orc.yaml").warnings()).isEmpty();
        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "orc.yaml", new GeneratorFormRollRequest(1)))
                .containsExactly("""
                        STO: 11
                        STY: 20
                        damage: 1T8+3d6
                        """);
        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("skadebonus", 1, null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(rolls.roll(aliceGm, alice, p.id(),
                new GeneratorRollRequest("skadebonus", 2, null, "a=max(10, 20), value = $a + 11")))
                .extracting(GeneratorRollResultDto::result).containsExactly("3d6", "3d6");
        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(),
                new GeneratorRollRequest("skadebonus", 1, null, "31")))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("31 is not name=expression");
                });
    }

    @Test
    void everyRollGetsTheSameVariablesAndKeepsWhatItSetsToItself() {
        GeneratorProjectDto p = project("Same values", false);
        generator.upload(aliceGm, alice, p.id(), files("same.json5", """
                {table: {name: 'same', entries: [{result: '${$big}'}]}}
                """, "count.json5", """
                {table: {name: 'count', entries: [{result: '$1', expressions: ['n=$n+1']}]}}
                """, "twice.yaml", """
                ${n=1}
                $[count] $[count#2] ${$n}
                """), false);

        List<String> same = rolls.roll(aliceGm, alice, p.id(),
                        new GeneratorRollRequest("same", 5, null, "big=d(1000000)")).stream()
                .map(GeneratorRollResultDto::result).toList();
        assertThat(same).hasSize(5).containsOnly(same.getFirst());
        assertThat(rolls.roll(aliceGm, alice, p.id(), new GeneratorRollRequest("count", 5, null, "n=1")))
                .extracting(GeneratorRollResultDto::result).containsOnly("2");

        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "twice.yaml", new GeneratorFormRollRequest(1)))
                .containsExactly("1\n2 2 1\n");
    }

    @Test
    void everyFormRollHasVariablesOfItsOwn() {
        GeneratorProjectDto p = project("Own sheets", false);
        generator.upload(aliceGm, alice, p.id(), files("big.json5", """
                {table: {name: 'big', entries: [{result: '${$sto}'}]}}
                """, "npc.yaml", """
                STO: ${sto=d(1000000)}
                FYS: ${d(1000000)}
                table: $[big]
                """), false);

        List<String> sheets = rolls.rollForm(aliceGm, alice, p.id(), "npc.yaml", new GeneratorFormRollRequest(5));
        assertThat(sheets).hasSize(5).doesNotHaveDuplicates()
                .allSatisfy(sheet -> {
                    String sto = sheet.lines().findFirst().orElseThrow().substring("STO: ".length());
                    assertThat(sheet).endsWith("table: " + sto + "\n");
                });
    }

    @Test
    void formsRollOnTheTables() {
        GeneratorProjectDto p = project("Forms", false);
        generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS, "orc.yaml", """
                type: NPC
                name: Orc ${d(1)}
                path: $[paths] ($[paths.kind]) $[paths#2.kind]
                cost: $${not rolled}
                """), false);

        GeneratorFormDto form = generator.form(aliceGm, alice, p.id(), "orc.yaml");
        assertThat(form.warnings()).isEmpty();
        assertThat(generator.project(aliceGm, alice, p.id()).formCount()).isEqualTo(1);

        assertThat(rolls.rollForm(aliceGm, alice, p.id(), "orc.yaml", new GeneratorFormRollRequest(3)))
                .hasSize(3)
                .allSatisfy(text -> assertThat(text).matches("""
                        type: NPC
                        name: Orc 1
                        path: turns (left|right) [1-9]00m \\(path\\) path
                        cost: \\$\\{not rolled}
                        """));
    }

    @Test
    void formsAreEditedAsText() {
        GeneratorProjectDto p = project("Form edit", false);

        GeneratorFormDto created = generator.createForm(aliceGm, alice, p.id(), new GeneratorFormRequest("notes", null));
        assertThat(created.name()).isEqualTo("notes.txt");
        assertThat(created.content()).isEmpty();

        GeneratorFormDto saved = generator.saveForm(aliceGm, alice, p.id(), "notes.txt",
                new GeneratorFormRequest("npc.yaml", "name: $[namn]"));
        assertThat(saved.name()).isEqualTo("npc.yaml");
        assertThat(saved.warnings()).containsExactly("There is no table called namn");
        assertThat(generator.forms(aliceGm, alice, p.id())).extracting(GeneratorFormSummaryDto::name).containsExactly("npc.yaml");
        assertThatThrownBy(() -> rolls.rollForm(aliceGm, alice, p.id(), "npc.yaml", null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> generator.createForm(aliceGm, alice, p.id(), new GeneratorFormRequest("a/b", "")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> generator.createForm(bobGm, bob, p.id(), new GeneratorFormRequest("x.txt", "")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));

        generator.deleteForm(aliceGm, alice, p.id(), "npc.yaml");
        assertThat(generator.forms(aliceGm, alice, p.id())).isEmpty();
    }

    @Test
    void formsTravelInTheZipsFormsFolder() throws Exception {
        GeneratorProjectDto p = project("Form zip", false);
        generator.upload(aliceGm, alice, p.id(), files("paths.json", PATHS, "note.md", "# $[paths]"), false);

        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        generator.download(aliceGm, alice, p.id(), zip);
        List<String> names = new ArrayList<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip.toByteArray()))) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                names.add(entry.getName());
            }
        }
        assertThat(names).containsExactly("paths.json", "forms/note.md");

        GeneratorProjectDto copy = project("Form zip copy", false);
        assertThat(generator.upload(aliceGm, alice, copy.id(), Map.of("p.zip", zip.toByteArray()), false).added())
                .containsExactly("paths", "note.md");
        assertThat(generator.form(aliceGm, alice, copy.id(), "note.md").content()).isEqualTo("# $[paths]");
        assertThat(generator.upload(aliceGm, alice, copy.id(), Map.of("p.zip", zip.toByteArray()), false).conflicts())
                .containsExactly("paths", "note.md");
    }

    @Test
    void rollingReportsBrokenTables() {
        GeneratorProjectDto p = project("Broken", false);
        generator.upload(aliceGm, alice, p.id(), files("a.json",
                "{\"table\": {\"name\": \"a\", \"entries\": [{\"result\": \"$[missing]\"}]}}"), false);

        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("a", 1, null)))
                .satisfies(e -> {
                    assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("missing");
                });
        assertThatThrownBy(() -> rolls.roll(aliceGm, alice, p.id(), Dtos.generatorRoll("a", 101, null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }
}
