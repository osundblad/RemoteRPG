package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CreatureSource;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageReferences;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The creature library: NPCs the GM keeps, each a form text (filled in anew for each NPC added, see CampaignTablesTests)
 * and the look of its tokens. Only the GM reads and changes it; a save changes only the creatures it names, so a
 * creature saved from the board meanwhile stays.
 */
@ApplicationTest
class CreatureLibraryTests {

    private static final String ORC_FORM = """
            type: NPC
            name: Orc
            stats:
              STY: ${3T6}
            skills:
              Lyssna: 4
            hp:
              total: ${fys=3T6}
            gear:
              - name: $[vapen]
            """;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    CampaignCreatures creatures;
    @Autowired
    ImageService images;
    @Autowired
    ImageReferences references;
    @Autowired
    PlayState state;

    TestCampaign campaign;
    UUID sessionId;
    ParticipantPrincipal gm;
    ParticipantPrincipal alice;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Creatures", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        alice = campaign.player();
    }

    @Nested
    class Saving {

        @Test
        void savedCreaturesComeBackByName_withTheirFormsAndLooks() {
            List<CreatureDto> library = save(creature("orc"), creature("Cultist"),
                    new CreatureDto(null, "  Ogre ", ORC_FORM, "A grunting brute", 2.0, "#556b2f80", null, null));

            assertThat(library).extracting(CreatureDto::name, CreatureDto::size, CreatureDto::color)
                    .containsExactly(tuple("Cultist", 1.0, "#123456"), tuple("Ogre", 2.0, "#556b2f80"),
                            tuple("orc", 1.0, "#123456"));
            assertThat(library).allSatisfy(c -> assertThat(c.id()).isNotNull());
            assertThat(creatures.list(gm, sessionId)).isEqualTo(library);
            assertThat(library.get(1).form()).isEqualTo(ORC_FORM);
            assertThat(library.get(1).description()).isEqualTo("A grunting brute");
            assertThat(library.get(1).source()).isNull();
        }

        @Test
        void theFormDescriptionAndSource_areReadBackFromTheDatabase_asTheyWereSaved() {
            UUID project = UUID.randomUUID();
            List<CreatureDto> library = save(new CreatureDto(null, "Orch", ORC_FORM, "  Green and grim\n", null,
                    "#556b2f", null, new CreatureSource(project, " orch normal.yaml ")));

            CreatureDto orch = library.getFirst();
            assertThat(orch.form()).isEqualTo(ORC_FORM);
            assertThat(orch.description()).isEqualTo("Green and grim");
            assertThat(orch.source()).isEqualTo(new CreatureSource(project, "orch normal.yaml"));
            StoreProbe.forget(state, sessionId); // read back from the database
            assertThat(creatures.list(gm, sessionId)).isEqualTo(library);
        }

        @Test
        void aCreatureWithoutASize_isOneSquare_andOneWithoutADescription_hasTheOneItsFormGives() {
            CreatureDto shadow = save(new CreatureDto(null, "Shadow", "", null, null, "#000000", null, null))
                    .getFirst();
            CreatureDto blank = save(new CreatureDto(null, "Wisp", "", "  \n ", null, "#000000", null, null))
                    .getLast();

            assertThat(shadow.size()).isEqualTo(1.0);
            assertThat(shadow.form()).isEmpty();
            assertThat(shadow.description()).isNull();
            assertThat(blank.description()).isNull();
        }

        /** The form is not filled in on save: rolling it says what is wrong (see CampaignTablesTests). */
        @Test
        void aFormThatCannotBeFilledIn_isSavedAllTheSame() {
            String broken = "name: Imp $[no_such_table]\nhp: ${nd(3,}\nopen: $[never closed";

            assertThat(save(new CreatureDto(null, "Imp", broken, null, null, "#123456", null, null)))
                    .extracting(CreatureDto::form).containsExactly(broken);
        }

        @Test
        void aChangeByIdChangesThatOne_andLeavesTheOthersAsTheyAre() {
            List<CreatureDto> library = save(creature("Orc"), creature("Cultist"));
            CreatureDto orc = library.getLast();

            List<CreatureDto> changed = save(new CreatureDto(orc.id(), "Orc chief", ORC_FORM, "Big", 3.0, "#ff0000",
                    null, new CreatureSource(UUID.randomUUID(), "orch ledare.yaml")));
            List<CreatureDto> back = save(new CreatureDto(orc.id(), "Orc chief", "name: Orc", null, null, "#ff0000",
                    null, null));

            assertThat(changed).extracting(CreatureDto::id, CreatureDto::name, CreatureDto::size)
                    .containsExactly(tuple(library.getFirst().id(), "Cultist", 1.0), tuple(orc.id(), "Orc chief", 3.0));
            // A change without a size keeps the size; one without a description or source has none.
            assertThat(back.getLast()).isEqualTo(new CreatureDto(orc.id(), "Orc chief", "name: Orc", null, 3.0,
                    "#ff0000", null, null));
        }

        @Test
        void aCreatureSavedElsewhereMeanwhileStays_whenTheLibraryPageSavesItsOwnChanges() {
            CreatureDto orc = save(creature("Orc")).getFirst();
            save(creature("Cultist")); // Save to library on the board, while the Campaign page had the library open.

            List<CreatureDto> library = creatures.update(gm, sessionId,
                    new UpdateCreaturesRequest(List.of(creature("Goblin")), List.of(orc.id())));

            assertThat(library).extracting(CreatureDto::name).containsExactly("Cultist", "Goblin");
        }

        @Test
        void removingOneThatIsGoneAlready_isLeftAtThat() {
            assertThat(creatures.update(gm, sessionId, new UpdateCreaturesRequest(null, List.of(UUID.randomUUID()))))
                    .isEmpty();
        }

        @Test
        void changingOneThatIsNotInTheLibrary_isRefused() {
            refused(() -> save(new CreatureDto(UUID.randomUUID(), "Orc", "", null, null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "Unknown creature");
            refused(() -> creatures.update(gm, sessionId, null), HttpStatus.BAD_REQUEST, "The changes are required");
        }

        @Test
        void playersNeitherReadNorChangeTheLibrary() {
            save(creature("Orc"));

            refused(() -> creatures.list(alice, sessionId), HttpStatus.FORBIDDEN, "");
            refused(() -> creatures.update(alice, sessionId, new UpdateCreaturesRequest(List.of(creature("Imp")),
                    null)), HttpStatus.FORBIDDEN, "");
            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::name).containsExactly("Orc");
        }
    }

    @Nested
    class Names {

        @ParameterizedTest
        @ValueSource(strings = {"Orc 2", "Orc  12", "Guard 0"})
        void aNameEndingInANumberIsRefused_asTheTokensMadeFromItAreNumbered(String name) {
            refused(() -> save(creature(name)), HttpStatus.BAD_REQUEST, "can't end in a number");
        }

        @ParameterizedTest
        @ValueSource(strings = {"R2D2", "Orc2", "2 Orcs"})
        void numbersElsewhereAreFine(String name) {
            assertThat(save(creature(name))).extracting(CreatureDto::name).containsExactly(name);
        }

        @Test
        void everyCreatureNeedsAName_ofAtMost40Characters() {
            refused(() -> save(creature("  ")), HttpStatus.BAD_REQUEST, "Every creature needs a name");
            refused(() -> save((CreatureDto) null), HttpStatus.BAD_REQUEST, "Every creature needs a name");
            refused(() -> save(creature("x".repeat(41))), HttpStatus.BAD_REQUEST,
                    "Creature names can be at most 40 characters");
            assertThat(save(creature("x".repeat(40)))).hasSize(1);
        }

        @Test
        void twoCreaturesCannotShareAName_ignoringCase() {
            save(creature("Orc"));

            refused(() -> save(creature("ORC")), HttpStatus.BAD_REQUEST, "There are two creatures called");
            refused(() -> save(creature("Imp"), creature("imp")), HttpStatus.BAD_REQUEST,
                    "There are two creatures called");
        }

        @Test
        void aNameFreedByARenameInTheSameSave_canBeTaken() {
            CreatureDto orc = save(creature("Orc")).getFirst();

            List<CreatureDto> library = save(new CreatureDto(orc.id(), "Old orc", "", null, null, "#123456", null,
                    null), creature("Orc"));

            assertThat(library).extracting(CreatureDto::name).containsExactly("Old orc", "Orc");
        }
    }

    @Nested
    class Limits {

        @Test
        void theLibraryHoldsAtMost200() {
            save(IntStream.range(0, CampaignCreatures.MAX_CREATURES).mapToObj(i -> creature("Imp " + (char) ('a' + i / 26)
                    + (char) ('a' + i % 26))).toArray(CreatureDto[]::new));

            refused(() -> save(creature("One too many")), HttpStatus.BAD_REQUEST, "at most 200 creatures");
        }

        @Test
        void theSizeColorAndPictureAreThoseATokenMayHave() {
            refused(() -> save(new CreatureDto(null, "Orc", "", null, 5.0, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "Size must be");
            refused(() -> save(new CreatureDto(null, "Orc", "", null, null, "green", null, null)),
                    HttpStatus.BAD_REQUEST, "Color must be a hex value");
            refused(() -> save(new CreatureDto(null, "Orc", "", null, null, null, null, null)),
                    HttpStatus.BAD_REQUEST, "Color must be a hex value");
            refused(() -> save(new CreatureDto(null, "Orc", "", null, null, "#123456", UUID.randomUUID(), null)),
                    HttpStatus.BAD_REQUEST, "Unknown image");
        }

        @Test
        void everyCreatureHasAForm_ofAtMost20000Characters() {
            String longest = "x".repeat(CampaignCreatures.MAX_FORM_LENGTH);

            refused(() -> save(new CreatureDto(null, "Orc", null, null, null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "The form of Orc is missing");
            refused(() -> save(new CreatureDto(null, "Orc", longest + "x", null, null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "The form of Orc is longer than 20000 characters");
            assertThat(save(new CreatureDto(null, "Orc", longest, null, null, "#123456", null, null)))
                    .extracting(CreatureDto::form).containsExactly(longest);
        }

        @Test
        void aDescriptionHasAtMostTheCharactersATokensDescriptionKeeps() {
            String longest = "d".repeat(2000);

            refused(() -> save(new CreatureDto(null, "Orc", "", longest + "d", null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "The description of Orc is longer than 2000 characters");
            assertThat(save(new CreatureDto(null, "Orc", "", " " + longest + " ", null, "#123456", null, null)))
                    .extracting(CreatureDto::description).containsExactly(longest);
        }

        @Test
        void whereACreatureWasCopiedFrom_needsTheProjectAndAFormName_ofAtMost100Characters() {
            UUID project = UUID.randomUUID();

            refused(() -> save(copied(new CreatureSource(null, "orch.yaml"))), HttpStatus.BAD_REQUEST,
                    "Where Orch was copied from needs both the table project and the form");
            refused(() -> save(copied(new CreatureSource(project, null))), HttpStatus.BAD_REQUEST,
                    "Where Orch was copied from needs both the table project and the form");
            refused(() -> save(copied(new CreatureSource(project, "  "))), HttpStatus.BAD_REQUEST,
                    "Where Orch was copied from needs both the table project and the form");
            refused(() -> save(copied(new CreatureSource(project, "x".repeat(96) + ".yaml"))),
                    HttpStatus.BAD_REQUEST, "A form name has at most 100 characters");
            assertThat(save(copied(new CreatureSource(project, "x".repeat(95) + ".yaml"))))
                    .extracting(c -> c.source().name()).containsExactly("x".repeat(95) + ".yaml");
        }

        private static CreatureDto copied(CreatureSource source) {
            return new CreatureDto(null, "Orch", ORC_FORM, null, null, "#556b2f", null, source);
        }
    }

    @Nested
    class Pictures {

        @Test
        void aPictureOfTheCampaignIsKept_andCannotBeDeletedWhileACreatureShowsIt() {
            UUID portrait = TestImages.store(images, sessionId, gm.participantId(), "Orc", ImageType.TOKEN);
            save(new CreatureDto(null, "Orc", "", null, null, "#123456", portrait, null));

            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::imageId).containsExactly(portrait);
            refused(() -> images.delete(sessionId, portrait), HttpStatus.CONFLICT,
                    "Used by 1 library creature: change or delete it first");
        }

        @Test
        void aMergedDuplicatePicture_isReplacedInTheLibraryToo() {
            UUID first = TestImages.store(images, sessionId, gm.participantId(), "Orc", ImageType.TOKEN);
            UUID second = TestImages.store(images, sessionId, gm.participantId(), "Orc again", ImageType.TOKEN);
            save(new CreatureDto(null, "Orc", "", null, null, "#123456", second, null), creature("Imp"));

            references.replace(sessionId, Map.of(second, first));

            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::name, CreatureDto::imageId)
                    .containsExactly(tuple("Imp", null), tuple("Orc", first));
        }
    }

    private List<CreatureDto> save(CreatureDto... saved) {
        return creatures.update(gm, sessionId, new UpdateCreaturesRequest(Arrays.asList(saved), null));
    }

    private static CreatureDto creature(String name) {
        return new CreatureDto(null, name, "name: " + name, null, null, "#123456", null, null);
    }
}
