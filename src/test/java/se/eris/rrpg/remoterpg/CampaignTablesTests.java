package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto.Form;
import se.eris.rrpg.remoterpg.dto.CreatureRollDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The table projects a campaign links to, as its GMs use them: linking a project gives every GM of the campaign its
 * tables and forms, whoever owns it and though it is not public, and the forms are filled in as the generator fills
 * them in. The creature library's form texts are filled in on the tables of all the linked projects together. Players
 * are refused.
 */
@ApplicationTest
class CampaignTablesTests {

    private static final String RAT = "type: NPC\nname: Rat $[colour]\nstats:\n  STR: ${nd(1,6)}\n";

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    CampaignTables tables;

    private final String morganOwns = "morgan-" + UUID.randomUUID() + "@example.com";
    private final String aliceOwns = "alice-" + UUID.randomUUID() + "@example.com";
    private UUID sessionId;
    /** The campaign's first GM, who owns the private project Monsters. */
    private ParticipantPrincipal morgan;
    /** A GM made so later, who cannot open Monsters in the generator. */
    private ParticipantPrincipal alice;
    private ParticipantPrincipal bob;
    private UUID monsters;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Linked tables", "Alice");
        sessionId = campaign.sessionId();
        morgan = campaign.gm();
        members.setRole(morgan, null, sessionId, campaign.player().participantId(), Role.GM);
        alice = new ParticipantPrincipal(campaign.player().participantId(), sessionId, Role.GM);
        bob = campaign.join(members, "Bob");
        monsters = generator.create(morgan, morganOwns, new GeneratorProjectRequest("Monsters", "", false)).id();
        generator.upload(morgan, morganOwns, monsters, Map.of(
                "colour.json5", "{table: {name: 'colour', entries: [{result: 'brown'}]}}".getBytes(
                        StandardCharsets.UTF_8),
                "rat.yaml", RAT.getBytes(StandardCharsets.UTF_8),
                "notes.txt", "Squeak".getBytes(StandardCharsets.UTF_8)), false);
    }

    /** Links the projects to the campaign, in this order, as a GM who may read each project newly linked. */
    private void link(String owner, UUID... projects) {
        campaignStats.update(morgan, sessionId, Dtos.updateCampaignStats(board(snapshots, morgan, sessionId).stats(),
                null, List.of(), List.of(projects)), owner);
    }

    @Nested
    class Listing {

        @Test
        void everyGmListsTheLinkedProjects_inTheCampaignsOrder_whoeverOwnsThem() {
            UUID extras = generator.create(alice, aliceOwns, new GeneratorProjectRequest("Extras", "", true)).id();
            link(morganOwns, monsters);
            link(aliceOwns, extras, monsters); // Monsters is linked already, which Alice may keep

            List<CampaignTablesProjectDto> listed = tables.projects(alice, sessionId);

            assertThat(listed).containsExactly(new CampaignTablesProjectDto(extras, "Extras", List.of(), List.of(), 0),
                    new CampaignTablesProjectDto(monsters, "Monsters", List.of("colour"),
                            List.of(new Form("notes.txt", "Squeak"), new Form("rat.yaml", RAT)),
                            listed.getLast().tableBytes()));
            assertThat(listed.getLast().tableBytes()).as("the table, not the forms").isBetween(40L, 200L);
            assertThat(tables.projects(morgan, sessionId)).isEqualTo(listed);
            // The generator itself does not show Alice Morgan's private project.
            refused(() -> generator.forms(alice, aliceOwns, monsters), HttpStatus.NOT_FOUND, "No such project");
        }

        @Test
        void aCampaignLinkingNone_listsNone() {
            assertThat(tables.projects(morgan, sessionId)).isEmpty();
        }

        @Test
        void aLinkedProjectThatIsGone_isListedWithoutANameTablesOrForms() {
            link(morganOwns, monsters);

            generator.delete(morgan, morganOwns, monsters);

            assertThat(tables.projects(alice, sessionId)).containsExactly(CampaignTablesProjectDto.gone(monsters));
            refused(() -> roll("rat.yaml", 1), HttpStatus.NOT_FOUND, "No such project");
        }

        @Test
        void playersAndOtherCampaignsAreRefused() {
            link(morganOwns, monsters);
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other");

            refused(() -> tables.projects(bob, sessionId), HttpStatus.FORBIDDEN, "Only the game master can do that");
            refused(() -> tables.projects(other.gm(), sessionId), HttpStatus.FORBIDDEN, "");
        }
    }

    @Nested
    class Rolling {

        @BeforeEach
        void linkMonsters() {
            link(morganOwns, monsters);
        }

        @Test
        void aFormIsFilledInAsManyTimesAsAsked_onItsProjectsTables() {
            List<String> rats = roll("rat.yaml", 5);

            assertThat(rats).hasSize(5).allSatisfy(rat ->
                    assertThat(rat).matches("type: NPC\nname: Rat brown\nstats:\n {2}STR: [1-6]\n"));
            assertThat(tables.rollForm(morgan, sessionId, monsters, "notes.txt", null)).containsExactly("Squeak");
        }

        @ParameterizedTest
        @ValueSource(ints = {0, 101})
        void aNumberOfTimesOutside1To100_isRefused(int times) {
            refused(() -> roll("rat.yaml", times), HttpStatus.BAD_REQUEST, "Roll 1 to 100 times");
        }

        @Test
        void aFormTheProjectDoesNotHave_isNotFound() {
            refused(() -> roll("wolf.yaml", 1), HttpStatus.NOT_FOUND, "No form called wolf.yaml");
        }

        @Test
        void aProjectTheCampaignDoesNotLinkTo_isNotFound_thoughTheGmOwnsIt() {
            UUID mine = generator.create(alice, aliceOwns, new GeneratorProjectRequest("Mine", "", false)).id();
            generator.createForm(alice, aliceOwns, mine, new GeneratorFormRequest("rat.yaml", RAT));

            refused(() -> tables.rollForm(alice, sessionId, mine, "rat.yaml", null), HttpStatus.NOT_FOUND,
                    "The campaign does not link to that table project");
            refused(() -> tables.rollForm(alice, sessionId, UUID.randomUUID(), "rat.yaml", null),
                    HttpStatus.NOT_FOUND, "The campaign does not link to that table project");
        }

        @Test
        void aFormThatCannotBeFilledIn_isRefusedAsTheGeneratorRefusesIt() {
            generator.createForm(morgan, morganOwns, monsters, new GeneratorFormRequest("wolf.yaml",
                    "name: Wolf $[howl]"));

            ResponseStatusException generators = catchThrowableOfType(ResponseStatusException.class,
                    () -> rolls.rollForm(morgan, morganOwns, monsters, "wolf.yaml", null));
            assertThat(generators.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(generators.getReason()).contains("howl");
            refused(() -> roll("wolf.yaml", 1), HttpStatus.BAD_REQUEST, generators.getReason());
        }

        @Test
        void playersAreRefused() {
            refused(() -> tables.rollForm(bob, sessionId, monsters, "rat.yaml", null), HttpStatus.FORBIDDEN,
                    "Only the game master can do that");
        }
    }

    /**
     * The creature library's form texts, filled in on the tables of every project the campaign links to: a text without
     * tags comes back as it is, and one that cannot be filled in says what is wrong while the others are filled in.
     */
    @Nested
    class RollingTexts {

        @Test
        void aTextWithoutTags_comesBackAsItIs_asManyTimesAsAsked() {
            link(morganOwns, monsters);

            List<CreatureRollDto> rolled = rollTexts(3, "type: NPC\nname: Rat\nhp: 3\n", "");

            assertThat(rolled).containsExactly(
                    CreatureRollDto.rolled(Collections.nCopies(3, "type: NPC\nname: Rat\nhp: 3\n")),
                    CreatureRollDto.rolled(List.of("", "", "")));
        }

        @Test
        void aCreaturesLabels_areNoPartOfWhatItMakes_andAFailureSaysItsLineAsWritten() {
            link(morganOwns, monsters);

            List<CreatureRollDto> rolled = rollTexts(1, "type: NPC\nname: Rat\nlabels: [Djurfolk]\nhp: 3\n",
                    "type: NPC\nlabels:\n  - Djurfolk\nhp: ${nd(3,}\n");

            assertThat(rolled.getFirst()).isEqualTo(CreatureRollDto.rolled(List.of("type: NPC\nname: Rat\nhp: 3\n")));
            assertThat(rolled.get(1).problem()).startsWith("Line 4: ").contains("nd(3,");
        }

        @Test
        void diceAreRolledAnewEachTime_withinTheirBounds() {
            List<String> rolls = rollTexts(100, "a: ${1T1}\nb: ${1T6}\nc: ${sty=2T6} ${$sty * 5}").getFirst().rolls();

            assertThat(rolls).hasSize(100).allSatisfy(text -> {
                assertThat(text).matches("a: 1\nb: [1-6]\nc: \\d+ \\d+");
                String[] c = text.substring(text.indexOf("c: ") + 3).split(" ");
                assertThat(Integer.parseInt(c[0])).isBetween(2, 12);
                assertThat(Integer.parseInt(c[1])).isEqualTo(Integer.parseInt(c[0]) * 5);
            });
            assertThat(rolls.stream().map(text -> text.charAt(8)).collect(Collectors.toSet())).hasSizeGreaterThan(1);
        }

        @Test
        void aTableTagRollsOnALinkedProject_whoeverOwnsIt() {
            link(morganOwns, monsters);

            assertThat(tables.rollForms(alice, sessionId, new CreatureRollRequest(List.of(RAT), null)))
                    .singleElement().satisfies(rat -> {
                        assertThat(rat.problem()).isNull();
                        assertThat(rat.rolls()).singleElement().asString()
                                .matches("type: NPC\nname: Rat brown\nstats:\n {2}STR: [1-6]\n");
                    });
        }

        @Test
        void ofTwoLinkedProjectsWithATableOfTheSameName_theOneHigherUpInTheCampaignsListIsRolled() {
            UUID grays = generator.create(morgan, morganOwns, new GeneratorProjectRequest("Greys", "", false)).id();
            generator.upload(morgan, morganOwns, grays, Map.of("colour.json5",
                    "{table: {name: 'colour', entries: [{result: 'grey'}]}}".getBytes(StandardCharsets.UTF_8),
                    "size.json5", "{table: {name: 'size', entries: [{result: 'small'}]}}".getBytes(
                            StandardCharsets.UTF_8)), false);

            link(morganOwns, grays, monsters);
            assertThat(rollTexts(1, "$[colour] $[size]").getFirst().rolls()).containsExactly("grey small");

            link(morganOwns, monsters, grays);
            assertThat(rollTexts(1, "$[colour] $[size]").getFirst().rolls()).containsExactly("brown small");
        }

        @Test
        void aTextThatCannotBeFilledIn_saysWhatIsWrongOnWhichLine_whileTheOthersAreFilledIn() {
            link(morganOwns, monsters);

            List<CreatureRollDto> rolled = rollTexts(2, "plain", "name: Wolf\nhowl: $[howl]\n", "${1T1}",
                    "a\nb\nhp: ${nd(3,}");

            assertThat(rolled.get(0)).isEqualTo(CreatureRollDto.rolled(List.of("plain", "plain")));
            assertThat(rolled.get(1)).isEqualTo(
                    CreatureRollDto.failed("Line 2: No table howl in the campaign's table projects"));
            assertThat(rolled.get(2)).isEqualTo(CreatureRollDto.rolled(List.of("1", "1")));
            assertThat(rolled.get(3).rolls()).isNull();
            assertThat(rolled.get(3).problem()).startsWith("Line 3: ").contains("nd(3,");
        }

        @Test
        void aTableThatRollsAMissingTable_saysSo_onTheLineOfTheTagThatRollsIt() {
            generator.upload(morgan, morganOwns, monsters, Map.of("pack.json5",
                    "{table: {name: 'pack', entries: [{result: '$[wolves]'}]}}".getBytes(StandardCharsets.UTF_8)),
                    false);
            link(morganOwns, monsters);

            assertThat(rollTexts(1, "name: Pack\nsize: $[pack]")).containsExactly(
                    CreatureRollDto.failed("Line 2: Missing referred table [wolves] in table [pack]"));
        }

        @Test
        void aCampaignWithoutLinks_fillsInTextsWithoutTables_andSaysWhyATableCannotBeRolled() {
            assertThat(rollTexts(1, "hp: ${1T1}", "colour: $[colour]")).containsExactly(
                    CreatureRollDto.rolled(List.of("hp: 1")),
                    CreatureRollDto.failed("Line 1: No table colour: the campaign links to no table project"));
        }

        @Test
        void aLinkedProjectThatIsGone_failsOnlyTheTextsThatRollATable() {
            link(morganOwns, monsters);
            generator.delete(morgan, morganOwns, monsters);

            assertThat(rollTexts(1, "hp: ${1T1}", "colour: $[colour]")).containsExactly(
                    CreatureRollDto.rolled(List.of("hp: 1")),
                    CreatureRollDto.failed("Line 1: No table colour: the campaign's table projects can't be rolled on "
                            + "(The tables project is gone)"));
        }

        @Test
        void theRequestsOwnLimit_onWhatItMakesInAll_refusesItWhole() {
            String longest = "x".repeat(CampaignCreatures.MAX_FORM_LENGTH);
            List<String> library = Collections.nCopies(CampaignTables.MAX_ROLLED_FORMS, longest);

            refused(() -> tables.rollForms(alice, sessionId, new CreatureRollRequest(library, 20)),
                    HttpStatus.BAD_REQUEST, "The roll made more than");
        }

        @Test
        void oneToTwoHundredTexts_eachOneToAHundredTimes_atMost4000InAll_ofAtMost20000Characters() {
            List<String> most = Collections.nCopies(CampaignTables.MAX_ROLLED_FORMS, "x");

            refused(() -> tables.rollForms(alice, sessionId, null), HttpStatus.BAD_REQUEST, "Roll 1 to 200 forms");
            refused(() -> tables.rollForms(alice, sessionId, new CreatureRollRequest(null, 1)),
                    HttpStatus.BAD_REQUEST, "Roll 1 to 200 forms");
            refused(() -> rollTexts(1), HttpStatus.BAD_REQUEST, "Roll 1 to 200 forms");
            refused(() -> tables.rollForms(alice, sessionId, new CreatureRollRequest(
                    Collections.nCopies(CampaignTables.MAX_ROLLED_FORMS + 1, "x"), 1)), HttpStatus.BAD_REQUEST,
                    "Roll 1 to 200 forms");
            refused(() -> rollTexts(0, "x"), HttpStatus.BAD_REQUEST, "Roll 1 to 100 times");
            refused(() -> rollTexts(101, "x"), HttpStatus.BAD_REQUEST, "Roll 1 to 100 times");
            refused(() -> tables.rollForms(alice, sessionId, new CreatureRollRequest(most, 21)),
                    HttpStatus.BAD_REQUEST, "Roll at most 4000 forms in all");
            refused(() -> rollTexts(1, "x".repeat(CampaignCreatures.MAX_FORM_LENGTH + 1)), HttpStatus.BAD_REQUEST,
                    "A form has at most 20000 characters");
            refused(() -> tables.rollForms(alice, sessionId, new CreatureRollRequest(
                    Arrays.asList("x", null), 1)), HttpStatus.BAD_REQUEST, "Every form needs its text");

            assertThat(tables.rollForms(alice, sessionId, new CreatureRollRequest(most, 20)))
                    .hasSize(200).allSatisfy(x -> assertThat(x.rolls()).hasSize(20));
            assertThat(rollTexts(100, "x".repeat(CampaignCreatures.MAX_FORM_LENGTH)).getFirst().rolls()).hasSize(100);
        }

        @Test
        void playersAndOtherCampaignsAreRefused() {
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other");
            CreatureRollRequest rat = new CreatureRollRequest(List.of("name: Rat"), 1);

            refused(() -> tables.rollForms(bob, sessionId, rat), HttpStatus.FORBIDDEN,
                    "Only the game master can do that");
            refused(() -> tables.rollForms(other.gm(), sessionId, rat), HttpStatus.FORBIDDEN, "");
            assertThat(tables.rollForms(morgan, sessionId, rat)).containsExactly(
                    CreatureRollDto.rolled(List.of("name: Rat")));
        }

        /** Alice, a GM of the campaign, fills in the texts as many times. */
        private List<CreatureRollDto> rollTexts(int times, String... texts) {
            return tables.rollForms(alice, sessionId, new CreatureRollRequest(List.of(texts), times));
        }
    }

    /** Alice, a GM of the campaign, fills in Monsters' form as many times. */
    private List<String> roll(String form, int times) {
        return tables.rollForm(alice, sessionId, monsters, form, new GeneratorFormRollRequest(times));
    }
}
