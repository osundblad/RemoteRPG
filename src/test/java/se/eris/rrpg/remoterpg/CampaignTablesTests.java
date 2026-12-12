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
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The table projects a campaign links to, as its GMs use them: linking a project gives every GM of the campaign its
 * tables and forms, whoever owns it and though it is not public, and the forms are filled in as the generator fills
 * them in. Players are refused.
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
        members.setRole(morgan, sessionId, campaign.player().participantId(), Role.GM);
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

            assertThat(listed).containsExactly(new CampaignTablesProjectDto(extras, "Extras", List.of(), List.of()),
                    new CampaignTablesProjectDto(monsters, "Monsters", List.of("colour"),
                            List.of(new Form("notes.txt", "Squeak"), new Form("rat.yaml", RAT))));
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

    /** Alice, a GM of the campaign, fills in Monsters' form as many times. */
    private List<String> roll(String form, int times) {
        return tables.rollForm(alice, sessionId, monsters, form, new GeneratorFormRollRequest(times));
    }
}
