package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.SheetRollCommand;
import se.eris.rrpg.remoterpg.dto.WeaponDto;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * How large the tables of a campaign's projects may be together: more are not linked, and those that have grown past it
 * are not rolled on, which the sheets, a weapon's damage and the creatures say, while all else goes on.
 */
@ApplicationTest
class CampaignTableSizeTests {

    private static final long MEGABYTE = 1024 * 1024;
    private static final String NOT_WORKED_OUT = "Not worked out: the tables of the campaign's projects are 1.2 MB"
            + " together and can be at most 1 MB. The GM can remove a project";
    private static final DerivedValue BONUS = new DerivedValue("Bonus", "weapons", "$[bonus]");
    private static final DerivedValue DOUBLE = new DerivedValue("Double", "stats", "$STR * 2");

    @Autowired
    PartyNames names;
    @Autowired
    Limits limits;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    CampaignTables campaignTables;
    @Autowired
    CharacterSheets characterSheets;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    SheetProjection projection;
    @Autowired
    SheetCampaigns campaigns;
    @Autowired
    CharacterSheetRepository sheets;
    @Autowired
    TokenRepository tokens;
    @Autowired
    GeneratorTableRepository tables;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlatformTransactionManager transactionManager;

    private final String owner = UUID.randomUUID() + "@example.com";
    private ParticipantPrincipal gm;
    private UUID sessionId;
    private UUID hero;
    private UUID rules;
    private UUID large;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Sizes", "Alice");
        gm = made.gm();
        sessionId = made.sessionId();
        hero = tokenCommands.addToken(gm, sessionId, made.mapId(), Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", made.player().participantId(), null)).token().id();
        rules = project("Rules");
        upload(rules, "bonus", 1, "+T4");
        large = project("Large");
        upload(large, "words", 1_200, "x".repeat(1_000));
    }

    @AfterEach
    void setThemBack() {
        limits.change(Map.of());
    }

    private UUID project(String name) {
        return generator.create(gm, owner, new GeneratorProjectRequest(name, "", false)).id();
    }

    private void upload(UUID project, String table, int rows, String result) {
        String entries = IntStream.range(0, rows).mapToObj(_ -> "{\"result\": \"" + result + "\"}")
                .collect(Collectors.joining(","));
        generator.upload(gm, owner, project, Map.of(table + ".json", ("{\"name\": \"" + table
                + "\", \"entries\": [" + entries + "]}").getBytes(StandardCharsets.UTF_8)), true);
    }

    private void link(UUID... projects) {
        link(board(snapshots, gm, sessionId).stats(), projects);
    }

    private void link(List<CampaignStatDto> stats, UUID... projects) {
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(BONUS, DOUBLE),
                List.of(projects)), owner);
    }

    private List<UUID> linked() {
        return board(snapshots, gm, sessionId).tablesProjectIds();
    }

    private void lower() {
        limits.change(Map.of(Limit.CAMPAIGN_TABLE_BYTES, MEGABYTE));
    }

    private List<CharacterSheetDto.Value> values() {
        return characterSheets.get(gm, sessionId, hero).values();
    }

    private void giveSheet(String damage) {
        characterSheets.replace(gm, sessionId, hero, Dtos.sheetInput(Map.of("STR", 13), null, null, null, null, null,
                List.of(Dtos.sheetInputGear("Axe", null, null, null, null, null, damage, 10, null)), null));
    }

    private List<String> damageOnTheToken() {
        return board(snapshots, gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(hero)).findFirst().orElseThrow()
                .weapons().stream().map(WeaponDto::damage).toList();
    }

    @Test
    void projectsWhoseTablesAreTooLargeTogetherAreNotLinked() {
        lower();
        link(rules);

        refused(() -> link(rules, large), HttpStatus.BAD_REQUEST, "The tables of a campaign's projects can be at most"
                + " 1 MB together, and these are 1.2 MB. Remove a project, or use smaller ones");
        assertThat(linked()).containsExactly(rules);
    }

    /** Read, they take as much memory as usual rows with more than three times their text. */
    @Test
    void veryShortRowsCountForMoreThanTheirText() {
        lower();
        UUID brief = project("Short");
        generator.upload(gm, owner, brief, IntStream.range(0, 45).boxed().collect(Collectors.toMap(
                i -> "t" + i + ".json", i -> ("{\"name\": \"t" + i + "\", \"entries\": ["
                        + String.join(",", Collections.nCopies(2_000, "{}")) + "]}")
                        .getBytes(StandardCharsets.UTF_8))), false);
        assertThat(generator.size(gm, owner, brief)).as("as text").isLessThan(MEGABYTE / 3);

        refused(() -> link(brief), HttpStatus.BAD_REQUEST, "and these are 1.1 MB. Remove a project");
        assertThat(linked()).isEmpty();
    }

    /** Read to be rolled on by itself, a project takes as much memory as through a campaign. */
    @Test
    void aProjectTooLargeByItselfIsNotRolledOn_butCanBeChangedUntilItIs() {
        generator.upload(gm, owner, large, Map.of("note.txt", "$[words]".getBytes(StandardCharsets.UTF_8)), false);
        link(rules, large);
        GeneratorRollRequest words = new GeneratorRollRequest("words", 1, null, null);
        GeneratorFormRollRequest once = new GeneratorFormRollRequest(1);
        assertThat(rolls.roll(gm, owner, large, words)).hasSize(1);
        assertThat(rolls.rollForm(gm, owner, large, "note.txt", once)).hasSize(1);
        lower();

        String said = "This project's tables are 1.2 MB and can be at most 1 MB to be rolled on. Delete some, or put"
                + " some in another project";
        refused(() -> rolls.roll(gm, owner, large, words), HttpStatus.BAD_REQUEST, said);
        refused(() -> rolls.rollForm(gm, owner, large, "note.txt", once), HttpStatus.BAD_REQUEST, said);
        refused(() -> rolls.tableVariables(gm, owner, large, "words"), HttpStatus.BAD_REQUEST, said);
        refused(() -> campaignTables.rollForm(gm, sessionId, large, "note.txt", once), HttpStatus.BAD_REQUEST, said);
        assertThat(generator.table(gm, owner, large, "words").table().entries()).hasSize(1_200);

        upload(large, "words", 10, "x");
        assertThat(rolls.roll(gm, owner, large, words)).hasSize(1);
    }

    /** What the Table projects section adds up is what the limit counts. */
    @Test
    void theProjectsListedSayWhatTheirTablesCountAs() {
        link(rules, large);

        assertThat(campaignTables.projects(gm, sessionId)).extracting(CampaignTablesProjectDto::tableBytes)
                .containsExactly(tables.sizeOnceRead(rules), tables.sizeOnceRead(large));
        assertThat(tables.sizeOnceRead(large)).isGreaterThan(MEGABYTE);
    }

    /** Forms are not read for the sheets, so they do not count. */
    @Test
    void theirFormsDoNotCount() {
        lower();
        generator.upload(gm, owner, rules, IntStream.range(0, 7).boxed().collect(Collectors.toMap(i -> "f" + i + ".txt",
                _ -> "x".repeat(200_000).getBytes(StandardCharsets.UTF_8))), false);

        assertThatCode(() -> link(rules)).doesNotThrowAnyException();
    }

    @Test
    void aCampaignAboveTheLimitSavesAllThatMakesItsTablesNoLarger() {
        UUID more = project("More");
        upload(more, "words2", 1_200, "x".repeat(1_000));
        link(rules, large, more);
        lower();
        List<CampaignStatDto> stats = new ArrayList<>(board(snapshots, gm, sessionId).stats());
        CampaignStatDto first = stats.getFirst();
        stats.set(0, new CampaignStatDto(first.id(), "Might", first.abbreviation()));

        link(stats, more, large, rules);
        assertThat(board(snapshots, gm, sessionId).stats().getFirst().name()).isEqualTo("Might");
        link(rules, large);
        assertThat(linked()).as("still above the limit").containsExactly(rules, large);
        refused(() -> link(rules, large, more), HttpStatus.BAD_REQUEST, "and these are 2.4 MB. Remove a project");
        link(rules);
        assertThat(linked()).containsExactly(rules);
    }

    @Test
    void sheetsSayWhyAValueThatRollsATableIsNotThere_untilTheTablesFit() {
        link(rules);
        giveSheet("1D8{bonus}");
        assertThat(values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4", "26");
        lower();

        upload(rules, "words", 1_200, "x".repeat(1_000));

        assertThat(values()).containsExactly(new CharacterSheetDto.Value("Bonus", "weapons", null, NOT_WORKED_OUT),
                new CharacterSheetDto.Value("Double", "stats", "26", null));
        characterSheets.refreshForTables(rules, _ -> {
        }, _ -> {
        });
        assertThat(damageOnTheToken()).as("kept as it was").containsExactly("1D8+T4");

        limits.change(Map.of());
        assertThat(values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4", "26");
    }

    /** Also the values kept from before: a sheet does not depend on who had it worked out when. */
    @Test
    void aLowerLimitCountsAtOnce() {
        link(rules, large);
        giveSheet("1D8");
        assertThat(values().getFirst().value()).isEqualTo("+T4");

        lower();

        assertThat(values().getFirst().error()).isEqualTo(NOT_WORKED_OUT);
    }

    private void rollDamage() {
        SheetRolls rolls = new SheetRolls(tokens, sheets, campaigns, projection, dice, names, _ -> 3);
        String axe = characterSheets.get(gm, sessionId, hero).gear().getFirst().id().toString();
        new TransactionTemplate(transactionManager).executeWithoutResult(_ -> rolls.roll(gm, sessionId,
                new SheetRollCommand(hero, SheetRollCommand.Kind.DAMAGE, axe)));
    }

    @Test
    void damageThatNeedsSuchAValueIsRefused_andOtherDamageIsRolled() {
        link(rules, large);
        giveSheet("1D8{bonus}");
        assertThatCode(this::rollDamage).doesNotThrowAnyException();
        lower();

        refused(this::rollDamage, HttpStatus.BAD_REQUEST, NOT_WORKED_OUT);
        giveSheet("1D8");
        assertThatCode(this::rollDamage).doesNotThrowAnyException();
    }

    /** As the initiative and the tests read them; a fallback is for what a sheet lacks. */
    @Test
    void aFormulaThatReadsSuchAValueFailsWithTheReason_alsoWithAFallback() {
        link(rules, large);
        giveSheet("1D8");
        lower();
        VariableContext variables = SheetFormulas.variables(projection, campaigns.load(sessionId),
                sheets.findIn(sessionId, tokens.findById(hero).orElseThrow().getCharacterId()).orElseThrow());

        assertThatThrownBy(() -> variables.get("Bonus")).hasMessage(NOT_WORKED_OUT);
        assertThatThrownBy(() -> variables.find("Bonus")).hasMessage(NOT_WORKED_OUT);
        assertThat(variables.get("Double")).contains(26.0);
        assertThat(variables.find("Other")).isEmpty();
    }

    @Test
    void creaturesThatRollALinkedTableSayWhatToDo_andOthersAreRolled() {
        link(rules, large);
        lower();

        assertThat(campaignTables.rollForms(gm, sessionId, new CreatureRollRequest(List.of(
                "name: Orc $[bonus]", "name: Rat"), 1))).containsExactly(
                CreatureRollDto.failed("Line 1: The tables of the campaign's projects are 1.2 MB together and can be"
                        + " at most 1 MB. Remove a project to roll this"),
                CreatureRollDto.rolled(List.of("name: Rat")));
    }

    /** One journey may roll on every project, so they count together though this one is small. */
    @Test
    void whatAJourneyMeetsIsNotRolledOnTablesTooLargeTogether() {
        link(rules, large);
        assertThat(met()).isEqualTo("+T4");
        lower();

        assertThatThrownBy(this::met).hasMessage("The tables of the campaign's projects are 1.2 MB together and can be"
                + " at most 1 MB. Remove a project to roll this");
    }

    private String met() {
        return campaignTables.rollTable(gm, sessionId, rules, "bonus", new RollBudget.Output(), new HashMap<>());
    }
}
