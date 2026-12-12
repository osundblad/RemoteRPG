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
import se.eris.rrpg.remoterpg.dto.CreatureForm;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.ImageReferences;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The creature library: NPCs the GM keeps, each a sheet (or a form of a table project the campaign links to) and the
 * look of its tokens. Only the GM reads and changes it; a save changes only the creatures it names, so a creature saved
 * from the board meanwhile stays.
 */
@ApplicationTest
class CreatureLibraryTests {

    private static final SheetInput ORC_SHEET = new SheetInput(Map.of("STY", 14), Map.of("Lyssna", 4),
            new SheetInput.Hp(12, Map.of("1", 5)), null, null, null, null, "A grunting brute", null);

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
    GeneratorService generator;
    @Autowired
    CampaignStats campaignStats;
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
        void savedCreaturesComeBackByName_withTheirSheetsAndLooks() {
            List<CreatureDto> library = save(creature("orc"), creature("Cultist"),
                    new CreatureDto(null, "  Ogre ", ORC_SHEET, 2.0, "#556b2f80", null, null));

            assertThat(library).extracting(CreatureDto::name, CreatureDto::size, CreatureDto::color)
                    .containsExactly(tuple("Cultist", 1.0, "#123456"), tuple("Ogre", 2.0, "#556b2f80"),
                            tuple("orc", 1.0, "#123456"));
            assertThat(library).allSatisfy(c -> assertThat(c.id()).isNotNull());
            assertThat(creatures.list(gm, sessionId)).isEqualTo(library);
            assertThat(library.get(1).sheet()).isEqualTo(ORC_SHEET);
        }

        @Test
        void aCreatureWithoutASheetHasAnEmptyOne_andOneWithoutASizeIsOneSquare() {
            CreatureDto saved = save(new CreatureDto(null, "Shadow", null, null, "#000000", null, null)).getFirst();

            assertThat(saved.size()).isEqualTo(1.0);
            assertThat(saved.sheet()).isEqualTo(new SheetInput(null, null, null, null, null, null, null, null, null));
        }

        @Test
        void aChangeByIdChangesThatOne_andLeavesTheOthersAsTheyAre() {
            List<CreatureDto> library = save(creature("Orc"), creature("Cultist"));
            CreatureDto orc = library.getLast();

            List<CreatureDto> changed = save(new CreatureDto(orc.id(), "Orc chief", ORC_SHEET, 3.0, "#ff0000",
                    null, null));

            assertThat(changed).extracting(CreatureDto::id, CreatureDto::name, CreatureDto::size)
                    .containsExactly(tuple(library.getFirst().id(), "Cultist", 1.0), tuple(orc.id(), "Orc chief", 3.0));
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
            refused(() -> save(new CreatureDto(UUID.randomUUID(), "Orc", null, null, "#123456", null, null)),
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

            List<CreatureDto> library = save(new CreatureDto(orc.id(), "Old orc", null, null, "#123456", null, null),
                    creature("Orc"));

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
            refused(() -> save(new CreatureDto(null, "Orc", null, 5.0, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "Size must be");
            refused(() -> save(new CreatureDto(null, "Orc", null, null, "green", null, null)),
                    HttpStatus.BAD_REQUEST, "Color must be a hex value");
            refused(() -> save(new CreatureDto(null, "Orc", null, null, null, null, null)),
                    HttpStatus.BAD_REQUEST, "Color must be a hex value");
            refused(() -> save(new CreatureDto(null, "Orc", null, null, "#123456", UUID.randomUUID(), null)),
                    HttpStatus.BAD_REQUEST, "Unknown image");
        }

        @Test
        void theSheetIsHeldToASheetFilesLimits() {
            SheetInput tooLong = new SheetInput(null, null, null, null, null, null, null, "x".repeat(4001), null);

            refused(() -> save(new CreatureDto(null, "Orc", tooLong, null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "A description has at most");
        }

        @Test
        void aSheetTooLargeForTheLibrary_isRefused() {
            Map<String, Integer> skills = new LinkedHashMap<>();
            List<SheetInput.Gear> gear = new ArrayList<>();
            for (int i = 0; i < 300; i++) {
                skills.put(i + "x".repeat(90), 1);
                gear.add(new SheetInput.Gear(i + "g".repeat(90), true, null, null, null, null, "1T6".repeat(30), null,
                        null, null));
            }
            SheetInput huge = new SheetInput(null, skills, null, null, null, gear, null, null, null);

            refused(() -> save(new CreatureDto(null, "Titan", huge, null, "#123456", null, null)),
                    HttpStatus.BAD_REQUEST, "too large for the creature library");
        }
    }

    @Nested
    class Pictures {

        @Test
        void aPictureOfTheCampaignIsKept_andCannotBeDeletedWhileACreatureShowsIt() {
            UUID portrait = TestImages.store(images, sessionId, gm.participantId(), "Orc", ImageType.TOKEN);
            save(new CreatureDto(null, "Orc", null, null, "#123456", portrait, null));

            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::imageId).containsExactly(portrait);
            refused(() -> images.delete(sessionId, portrait), HttpStatus.CONFLICT,
                    "Used by 1 library creature: change or delete it first");
        }

        @Test
        void aMergedDuplicatePicture_isReplacedInTheLibraryToo() {
            UUID first = TestImages.store(images, sessionId, gm.participantId(), "Orc", ImageType.TOKEN);
            UUID second = TestImages.store(images, sessionId, gm.participantId(), "Orc again", ImageType.TOKEN);
            save(new CreatureDto(null, "Orc", null, null, "#123456", second, null), creature("Imp"));

            references.replace(sessionId, Map.of(second, first));

            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::name, CreatureDto::imageId)
                    .containsExactly(tuple("Imp", null), tuple("Orc", first));
        }
    }

    /**
     * A creature may roll a form of a table project instead of having a fixed sheet: the project must be one the
     * campaign links to; the form itself is not looked for, as the project may change any time.
     */
    @Nested
    class Forms {

        private final String owner = "creatures-" + UUID.randomUUID() + "@example.com";
        private UUID linked;
        private UUID unlinked;

        @BeforeEach
        void aLinkedProject() {
            linked = generator.create(gm, owner, new GeneratorProjectRequest("Monsters", "", false)).id();
            unlinked = generator.create(gm, owner, new GeneratorProjectRequest("Others", "", false)).id();
            campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(),
                    null, List.of(), List.of(linked)), owner);
        }

        @Test
        void aCreatureRollingAFormOfALinkedProject_isSavedWithItsLink_andAnEmptySheet() {
            List<CreatureDto> library = save(rolling("Orch", new CreatureForm(linked, " orch normal.yaml ")));

            CreatureForm form = new CreatureForm(linked, "orch normal.yaml");
            assertThat(library).extracting(CreatureDto::name, CreatureDto::form).containsExactly(tuple("Orch", form));
            assertThat(library.getFirst().sheet())
                    .isEqualTo(new SheetInput(null, null, null, null, null, null, null, null, null));
            StoreProbe.forget(state, sessionId); // read back from the database
            assertThat(creatures.list(gm, sessionId)).isEqualTo(library);
        }

        @Test
        void aFormOfAProjectTheCampaignDoesNotLinkTo_isRefused() {
            refused(() -> save(rolling("Orch", new CreatureForm(unlinked, "orch normal.yaml"))),
                    HttpStatus.BAD_REQUEST, "Link the table project of the form of Orch to the campaign first");
            refused(() -> save(rolling("Orch", new CreatureForm(UUID.randomUUID(), "orch normal.yaml"))),
                    HttpStatus.BAD_REQUEST, "Link the table project of the form of Orch to the campaign first");
            assertThat(creatures.list(gm, sessionId)).isEmpty();
        }

        @Test
        void aFormNeedsItsProjectAndAName_ofAtMost100Characters() {
            refused(() -> save(rolling("Orch", new CreatureForm(null, "orch.yaml"))), HttpStatus.BAD_REQUEST,
                    "The form of Orch needs its table project");
            refused(() -> save(rolling("Orch", new CreatureForm(linked, null))), HttpStatus.BAD_REQUEST,
                    "The form of Orch needs a name");
            refused(() -> save(rolling("Orch", new CreatureForm(linked, "  "))), HttpStatus.BAD_REQUEST,
                    "The form of Orch needs a name");
            refused(() -> save(rolling("Orch", new CreatureForm(linked, "x".repeat(96) + ".yaml"))),
                    HttpStatus.BAD_REQUEST, "A form name has at most 100 characters");
            assertThat(save(rolling("Orch", new CreatureForm(linked, "x".repeat(95) + ".yaml"))))
                    .extracting(c -> c.form().name()).containsExactly("x".repeat(95) + ".yaml");
        }

        @Test
        void aCreatureSwitchesFromAFormToAFixedSheet_andBack() {
            CreatureDto orch = save(rolling("Orch", new CreatureForm(linked, "orch normal.yaml"))).getFirst();

            CreatureDto fixed = save(new CreatureDto(orch.id(), "Orch", ORC_SHEET, null, "#556b2f", null, null))
                    .getFirst();
            assertThat(fixed.form()).isNull();
            assertThat(fixed.sheet()).isEqualTo(ORC_SHEET);

            CreatureDto rolling = save(rolling("Orch", new CreatureForm(linked, "orch ledare.yaml"), orch.id()))
                    .getFirst();
            assertThat(rolling.id()).isEqualTo(orch.id());
            assertThat(rolling.form()).isEqualTo(new CreatureForm(linked, "orch ledare.yaml"));
            assertThat(rolling.sheet()).isEqualTo(new SheetInput(null, null, null, null, null, null, null, null, null));
        }

        @Test
        void aCreatureKeepsItsForm_whenTheProjectIsUnlinkedOrGone() {
            save(rolling("Orch", new CreatureForm(linked, "orch normal.yaml")));

            campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(),
                    null, List.of(), List.of()), owner);
            generator.delete(gm, owner, linked);

            assertThat(creatures.list(gm, sessionId)).extracting(CreatureDto::form)
                    .containsExactly(new CreatureForm(linked, "orch normal.yaml"));
            // Saving another creature leaves it as it is, though its project could no longer be picked.
            assertThat(save(creature("Imp"))).extracting(CreatureDto::name).containsExactly("Imp", "Orch");
        }

        private static CreatureDto rolling(String name, CreatureForm form) {
            return rolling(name, form, null);
        }

        private static CreatureDto rolling(String name, CreatureForm form, UUID id) {
            return new CreatureDto(id, name, null, null, "#556b2f", null, form);
        }
    }

    private List<CreatureDto> save(CreatureDto... saved) {
        return creatures.update(gm, sessionId, new UpdateCreaturesRequest(Arrays.asList(saved), null));
    }

    private static CreatureDto creature(String name) {
        return new CreatureDto(null, name, null, null, "#123456", null, null);
    }
}
