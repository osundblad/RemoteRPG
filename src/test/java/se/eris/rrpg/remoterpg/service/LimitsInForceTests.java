package se.eris.rrpg.remoterpg.service;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;
import se.eris.rrpg.remoterpg.dto.UpdateClockCommand;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import javax.imageio.ImageIO;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What a lowered limit does: it refuses what is new and past it, wherever people make or write it, and leaves what was
 * there before, which can still be edited, deleted and put back.
 */
@ApplicationTest
class LimitsInForceTests {

    private static final String LONG = "x".repeat(30);
    private static final String LONGER = "x".repeat(31);

    @Autowired
    Limits limits;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    TravelMaps travelMaps;
    @Autowired
    TravelParties travelParties;
    @Autowired
    TokenCommands tokens;
    @Autowired
    ObjectCommands objects;
    @Autowired
    NoteCommands notes;
    @Autowired
    WallCommands walls;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    ClockCommands clocks;
    @Autowired
    UndoService undo;
    @Autowired
    CampaignCreatures creatures;
    @Autowired
    DiceRolls dice;
    @Autowired
    GeneratorService generator;
    @Autowired
    ImageService images;
    @Autowired
    LibraryService library;
    @Autowired
    FloorCommands floors;
    @Autowired
    Users users;
    @Autowired
    GeneratorTableRepository tables;
    @Autowired
    PlayState state;

    private TestCampaign campaign;
    private ParticipantPrincipal gm;
    private UUID sessionId;
    private UUID mapId;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Lowered limits", "Alice");
        gm = campaign.gm();
        sessionId = campaign.sessionId();
        mapId = campaign.mapId();
    }

    @AfterEach
    void setThemBack() {
        limits.change(Map.of());
    }

    /** Every limit as low as it can be set. */
    private void lowerAll() {
        Map<Limit, Long> least = new EnumMap<>(Limit.class);
        limits.all().forEach((limit, values) -> least.put(limit, values.min()));
        limits.change(least);
    }

    private static void tooLong(ThrowingCallable call) {
        refused(call, HttpStatus.BAD_REQUEST, "at most 20 characters");
    }

    private UUID note(String title) {
        UUID id = UUID.randomUUID();
        notes.addNote(gm, sessionId, mapId, new AddNoteCommand(id, title, 0, 0));
        return id;
    }

    private UUID token(String label) {
        return tokens.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, label, null, 70, 70, "#00ff00", null, null)).token().id();
    }

    private UUID object(String name) {
        return objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand(name, null, 700, 700, 1, 1, false, null, null)).object().id();
    }

    @Nested
    class Names {

        @Test
        void newOnesPastTheLimitAreRefused() {
            limits.change(Map.of(Limit.CAMPAIGN_NAME_LENGTH, 20L, Limit.DISPLAY_NAME_LENGTH, 20L,
                    Limit.MAP_NAME_LENGTH, 20L, Limit.TOKEN_NAME_LENGTH, 20L, Limit.OBJECT_NAME_LENGTH, 20L,
                    Limit.FLOOR_NAME_LENGTH, 20L, Limit.TITLE_LENGTH, 20L, Limit.LABEL_LENGTH, 20L));

            tooLong(() -> sessions.create(new CreateSessionRequest(LONG, "GM"), null));
            tooLong(() -> sessions.create(new CreateSessionRequest("Coast", LONG), null));
            tooLong(() -> members.join(new JoinSessionRequest(campaign.joinCode(), LONG, null), null));
            tooLong(() -> maps.addMap(gm, sessionId, new AddMapCommand(LONG)));
            tooLong(() -> token(LONG));
            tooLong(() -> object(LONG));
            tooLong(() -> note(LONG));
            tooLong(() -> handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), LONG)));
            tooLong(() -> clocks.add(gm, sessionId,
                    new AddClockCommand(UUID.randomUUID(), LONG, 6, ClockKind.DANGER, false)));
            tooLong(() -> library.createLabel(LONG));
            tooLong(() -> floors.addFloor(gm, sessionId, mapId, floor(UUID.randomUUID(), LONG)));
        }

        @Test
        void oldOnesStay_butGrowNoLonger() {
            sessions.rename(sessionId, LONG);
            maps.renameMap(gm, sessionId, mapId, new RenameMapCommand(LONG));
            UUID token = token(LONG);
            UUID object = object(LONG);
            UUID note = note(LONG);
            UUID handout = UUID.randomUUID();
            handouts.add(gm, sessionId, new AddHandoutCommand(handout, LONG));
            UUID clock = UUID.randomUUID();
            clocks.add(gm, sessionId, new AddClockCommand(clock, LONG, 6, ClockKind.DANGER, false));
            lowerAll();

            for (String name : List.of(LONG, LONGER)) {
                List<ThrowingCallable> changes = List.of(
                        () -> sessions.rename(sessionId, name),
                        () -> maps.renameMap(gm, sessionId, mapId, new RenameMapCommand(name)),
                        () -> tokens.updateToken(gm, sessionId, mapId,
                                new UpdateTokenCommand(token, name, "#ff0000", null, null)),
                        () -> objects.updateObject(gm, sessionId, mapId, Dtos.updateObject(object, name, null, 2, 2,
                                false, false, false, false, null, null, null, null, null, null)),
                        () -> notes.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(note, name, "", "", true)),
                        () -> handouts.update(gm, sessionId, new UpdateHandoutCommand(handout, name, "", "", null,
                                false, true, List.of())),
                        () -> clocks.update(gm, sessionId, new UpdateClockCommand(clock, name, 8, null, null, null,
                                null)));
                assertThat(changes).allSatisfy(change -> {
                    if (name.equals(LONG)) {
                        assertThatCode(change).doesNotThrowAnyException();
                    } else {
                        tooLong(change);
                    }
                });
            }
        }

        @Test
        void aFloorsAndAUsersToo() {
            UUID floor = UUID.randomUUID();
            floors.addFloor(gm, sessionId, mapId, floor(floor, LONG));
            Account account = new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), null, false,
                    "Samwise " + UUID.randomUUID());
            users.signedIn(account, null);
            AppUser user = users.userOf(account).orElseThrow();
            Users.Actor self = new Users.Actor(Users.ServerRole.USER, user.getId());
            String before = user.getDisplayName();
            assertThat(before).hasSizeGreaterThan(20);
            lowerAll();

            assertThatCode(() -> floors.updateFloor(gm, sessionId, mapId, floor(floor, LONG)))
                    .doesNotThrowAnyException();
            tooLong(() -> floors.updateFloor(gm, sessionId, mapId, floor(floor, LONGER)));
            assertThatCode(() -> users.setDisplayName(self, user.getId(), before)).doesNotThrowAnyException();
            tooLong(() -> users.setDisplayName(self, user.getId(), "z".repeat(before.length() + 1)));
            Account another = new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), null, false,
                    "Meriadoc " + UUID.randomUUID());
            users.signedIn(another, null);
            assertThat(users.userOf(another).orElseThrow().getDisplayName())
                    .as("a new user's name from their account is cut").hasSizeLessThanOrEqualTo(20);
        }

        private FloorCommand floor(UUID id, String name) {
            if (texture == null) {
                texture = images.store(gm, sessionId,
                        new MockMultipartFile("file", "planks.png", "image/png", png()),
                        ImageType.FLOOR);
            }
            return new FloorCommand(id, name, List.of(0.0, 0.0, 140.0, 0.0, 140.0, 140.0, 0.0, 140.0), texture, 16, 0,
                    0, 0, 0, 1);
        }

        private UUID texture;

        @Test
        void aGuestWithALongerNameComesBack() {
            String key = members.join(new JoinSessionRequest(campaign.joinCode(), LONG, null), null).info().rejoinKey();
            lowerAll();

            assertThatCode(() -> members.join(new JoinSessionRequest(campaign.joinCode(), LONG, key), null))
                    .doesNotThrowAnyException();
        }

        @Test
        void aPictureNamedAfterItsFileIsCutToTheLimit() {
            lowerAll();
            MockMultipartFile file = new MockMultipartFile("file", LONG + ".png", "image/png", png());

            UUID stored = images.store(gm, sessionId, file, ImageType.TOKEN);

            assertThat(images.list(sessionId)).filteredOn(image -> image.id().equals(stored)).singleElement()
                    .satisfies(image -> assertThat(image.name()).isEqualTo("x".repeat(20)));
            tooLong(() -> images.rename(sessionId, stored, LONG));
        }
    }

    @Nested
    class Texts {

        @Test
        void longerOnesAreRefused_andOldOnesStay() {
            String text = "y".repeat(200);
            UUID note = note("Crypt");
            notes.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(note, "Crypt", text, text, false));
            UUID empty = note("Empty");
            limits.change(Map.of(Limit.NOTE_TEXT_LENGTH, 100L, Limit.DESCRIPTION_LENGTH, 100L));

            assertThatCode(() -> notes.updateNote(gm, sessionId, mapId,
                    new UpdateNoteCommand(note, "The crypt", text, text, true))).doesNotThrowAnyException();
            refused(() -> notes.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(empty, "Empty", text, "", true)),
                    HttpStatus.BAD_REQUEST, "Note text can be at most 100");
            refused(() -> objects.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Chest", null, 700, 700, 1, 1, false, null, text)),
                    HttpStatus.BAD_REQUEST, "Description can be at most 100");
            refused(() -> tokens.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Orc", text, 70, 70, "#00ff00", null, null)),
                    HttpStatus.BAD_REQUEST, "Description can be at most 100");
        }

        @Test
        void diceAreRefusedPastTheLimit() {
            lowerAll();

            refused(() -> dice.roll(gm, sessionId, new RollCommand("1d6" + "+1d6".repeat(5), false, null, false, null,
                    null, null)), HttpStatus.BAD_REQUEST, "at most 20 characters");
            assertThatCode(() -> dice.roll(gm, sessionId, new RollCommand("1d6+1d6", false, null, false, null, null,
                    null))).doesNotThrowAnyException();
        }

        @Test
        void aTableProjectsNamesAndDescriptionToo() {
            String owner = UUID.randomUUID() + "@example.com";
            UUID project = generator.create(gm, owner, new GeneratorProjectRequest(LONG, "y".repeat(200), false)).id();
            generator.createForm(gm, owner, project, new GeneratorFormRequest(LONG, "Ships."));
            generator.createTable(gm, owner, project, LONG);
            lowerAll();

            assertThatCode(() -> generator.update(gm, owner, project,
                    new GeneratorProjectRequest(LONG, "y".repeat(200), true))).doesNotThrowAnyException();
            assertThatCode(() -> generator.saveForm(gm, owner, project, LONG + ".txt",
                    new GeneratorFormRequest(LONG, "Boats."))).doesNotThrowAnyException();
            tooLong(() -> generator.create(gm, owner, new GeneratorProjectRequest(LONGER, "", false)));
            tooLong(() -> generator.createTable(gm, owner, project, LONGER));
            tooLong(() -> generator.createForm(gm, owner, project, new GeneratorFormRequest(LONGER, "")));
            refused(() -> generator.create(gm, owner, new GeneratorProjectRequest("Coast", "y".repeat(200), false)),
                    HttpStatus.BAD_REQUEST, "at most 100 characters");
        }
    }

    @Nested
    class TableRows {

        private final String owner = UUID.randomUUID() + "@example.com";
        private UUID project;

        @BeforeEach
        void aTableOf150Rows() {
            project = generator.create(gm, owner, new GeneratorProjectRequest("Coast", "", false)).id();
            generator.createTable(gm, owner, project, "ships");
            generator.saveTable(gm, owner, project, "ships", rows("ships", 150));
            lowerAll();
        }

        @Test
        void aTableTakesNoMoreThanTheLimit_itsSubTablesCounted() {
            generator.createTable(gm, owner, project, "towns");

            assertThatCode(() -> generator.saveTable(gm, owner, project, "towns", rows("towns", 100)))
                    .doesNotThrowAnyException();
            TableJson withSub = new TableJson("towns", rows("towns", 100).entries(), List.of(rows("sub", 1)));
            refused(() -> generator.saveTable(gm, owner, project, "towns", withSub), HttpStatus.BAD_REQUEST,
                    "A table can have at most 100 rows, counting its sub-tables'");
        }

        @Test
        void oneThatHasMoreCanBeChanged_butNotGrow() {
            assertThatCode(() -> generator.saveTable(gm, owner, project, "ships", rows("ships", 149)))
                    .doesNotThrowAnyException();
            refused(() -> generator.saveTable(gm, owner, project, "ships", rows("ships", 150)),
                    HttpStatus.BAD_REQUEST, "at most 100 rows");
        }

        @Test
        void anUploadLeavesOutATableWithMore_unlessItReplacesOneAsLarge() {
            GeneratorUploadResult result = generator.upload(gm, owner, project, Map.of(
                    "towns.json", file("towns", 101), "roads.json", file("roads", 100),
                    "ships.json", file("ships", 150)), true);

            assertThat(result.added()).containsExactly("roads");
            assertThat(result.replaced()).containsExactly("ships");
            assertThat(result.errors()).containsExactly(
                    "towns: A table can have at most 100 rows, counting its sub-tables'");
        }

        /** What may stay for the sake of the table it replaces may not once that is another, or gone. */
        @Test
        void oneAsLargeIsLeftOut_whenTheTableItReplacesIsChangedMeanwhile() throws Exception {
            AtomicReference<GeneratorUploadResult> result = new AtomicReference<>();
            GeneratorServiceProbe.whileItWaits(generator, project, () -> result.set(generator.upload(gm, owner, project,
                    Map.of("ships.json", file("ships", 150)), true)), () -> renamed("ships", "boats"));

            assertThat(result.get().errors()).singleElement().asString().startsWith("ships: It has more rows");
            assertThat(generator.tables(gm, owner, project)).extracting(GeneratorTableSummaryDto::name)
                    .containsExactly("boats");

            GeneratorServiceProbe.whileItWaits(generator, project,
                    () -> refused(() -> generator.saveTable(gm, owner, project, "boats", rows("boats", 150)),
                            HttpStatus.BAD_REQUEST, "was changed meanwhile"), () -> renamed("boats", "boats"));
        }

        /** As another request changes it, which has the project's turn. */
        private void renamed(String from, String to) {
            state.inNewTransaction(() -> {
                GeneratorTable table = tables.findByProjectIdAndName(project, from).orElseThrow();
                table.setName(to);
                table.setUpdatedAt(Instant.now().plusSeconds(1));
            });
        }

        @Test
        void anUploadLeavesOutNamesPastTheLimit_unlessTheyAreThereAlready() {
            byte[] form = "name: x".getBytes(StandardCharsets.UTF_8);
            byte[] toFix = ("{\"name\": \"" + LONGER + "\", \"entries\": [{\"weight\": -1, \"result\": \"x\"}]}")
                    .getBytes(StandardCharsets.UTF_8);
            limits.change(Map.of());
            generator.upload(gm, owner, project, Map.of("t.json", file(LONG, 1), LONG + ".yaml", form), false);
            limits.change(Map.of(Limit.TABLE_NAME_LENGTH, 20L));

            GeneratorUploadResult again = generator.upload(gm, owner, project,
                    Map.of("t.json", file(LONG, 1), LONG + ".yaml", form), true);
            assertThat(again.replaced()).containsExactly(LONG, LONG + ".yaml");
            assertThat(again.errors()).isEmpty();

            for (Map<String, byte[]> files : List.of(Map.of("t.json", file(LONGER, 1)), Map.of("t.json", toFix),
                    Map.of(LONGER + ".yaml", form))) {
                GeneratorUploadResult result = generator.upload(gm, owner, project, files, true);
                assertThat(result.errors()).singleElement().asString()
                        .startsWith(LONGER).endsWith(": The name can be at most 20 characters");
                assertThat(result.added()).isEmpty();
                assertThat(result.toFix()).isEmpty();
            }
        }

        private static TableJson rows(String name, int count) {
            return new TableJson(name, IntStream.range(0, count)
                    .mapToObj(i -> new EntryJson(1, null, "Row " + i, null, null, null, null, null, null)).toList(),
                    List.of());
        }

        private static byte[] file(String name, int count) {
            return ("{\"name\": \"" + name + "\", \"entries\": ["
                    + String.join(",", Collections.nCopies(count, "{\"result\": \"x\"}")) + "]}")
                    .getBytes(StandardCharsets.UTF_8);
        }
    }

    @Nested
    class Counts {

        @Test
        void aFullMapTakesNoMore_butWhatIsOnItCanBeChangedDeletedAndPutBack() {
            UUID note = note("First");
            note("Second");
            limits.change(Map.of(Limit.NOTES_PER_MAP, 1L));

            refused(() -> note("Third"), HttpStatus.BAD_REQUEST, "notes");
            UUID deleted = UUID.randomUUID();
            notes.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(note, deleted));
            undo.restore(gm, sessionId, new RestoreCommand(deleted));

            assertThat(board(snapshots, gm, sessionId).maps().getFirst().notes()).hasSize(2);
        }

        @Test
        void aCampaignTakesNoMoreMapsHandoutsClocksOrPeople() {
            lowerAll();
            handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Letter"));
            clocks.add(gm, sessionId, new AddClockCommand(UUID.randomUUID(), "Alarm", 6, ClockKind.DANGER, false));

            refused(() -> maps.addMap(gm, sessionId, null), HttpStatus.BAD_REQUEST,
                    "This campaign has 1 map, the most it can have");
            refused(() -> handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Map")),
                    HttpStatus.BAD_REQUEST, "1 handout, the most");
            refused(() -> clocks.add(gm, sessionId,
                    new AddClockCommand(UUID.randomUUID(), "Tide", 6, ClockKind.DANGER, false)),
                    HttpStatus.BAD_REQUEST, "1 clock, the most");
            refused(() -> campaign.join(members, "Bob"), HttpStatus.BAD_REQUEST, "has 2 participants");
        }

        @Test
        void creaturesArePlacedInTheLibraryUpToTheLimit() {
            CreatureDto orc = new CreatureDto(null, "Orc", "z".repeat(1_500), null, null, "#556b2f", null, null);
            CreatureDto saved = creatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(orc), null))
                    .library().getFirst();
            lowerAll();

            assertThatCode(() -> creatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(saved), null)))
                    .doesNotThrowAnyException();
            refused(() -> creatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(
                    new CreatureDto(null, "Wolf", "", null, null, "#556b2f", null, null)), null)),
                    HttpStatus.BAD_REQUEST, "1 creature, the most");
            refused(() -> creatures.update(gm, sessionId, new UpdateCreaturesRequest(List.of(new CreatureDto(null,
                    "Ogre", "z".repeat(1_001), null, null, "#556b2f", null, null)), List.of(saved.id()))),
                    HttpStatus.BAD_REQUEST, "at most 1000 characters");
        }

        @Test
        void aBoardGrowsNoLargerThanTheLimit_butMayShrink() {
            maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(0, 0, 100, 0));
            limits.change(Map.of(Limit.MAP_SQUARES, 50L));

            refused(() -> maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(0, 0, 1, 0)),
                    HttpStatus.BAD_REQUEST, "at most 50 squares");
            assertThatCode(() -> maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(0, 0, -1, 0)))
                    .doesNotThrowAnyException();
        }

        @Test
        void aWallPastTheLimitIsRefused() {
            IntStream.range(0, 100).forEach(i -> walls.addWall(gm, sessionId, mapId,
                    Dtos.addWall(10 * i, 10, 10 * i, 60, WallKind.WALL)));
            lowerAll();

            refused(() -> walls.addWall(gm, sessionId, mapId, Dtos.addWall(5, 100, 5, 160, WallKind.WALL)),
                    HttpStatus.BAD_REQUEST, "walls");
        }
    }

    @Nested
    class Pictures {

        private final MockMultipartFile large = new MockMultipartFile("file", "large.png", "image/png",
                new byte[1024 * 1024 + 1]);

        @Test
        void aPlayersPictureIsAtMostTheLimit() {
            lowerAll();

            refused(() -> images.store(campaign.player(), sessionId, large, ImageType.TOKEN), HttpStatus.BAD_REQUEST,
                    "A picture can be at most 1 MB");
        }

        @Test
        void theLibraryTakesChangesAndDownloadsUpToTheLimit() {
            lowerAll();
            List<UUID> two = List.of(UUID.randomUUID(), UUID.randomUUID());

            refused(() -> library.download(two, List.of(), false), HttpStatus.BAD_REQUEST, "Download 1 to 1 pictures");
            refused(() -> library.trash(two), HttpStatus.BAD_REQUEST, "Choose 1 to 1 pictures");
        }
    }

    @Nested
    class TravelMapsToo {

        private static final String TEXT = "y".repeat(200);

        private UUID travelId;

        @BeforeEach
        void aLand() {
            travelId = land(30, 10);
        }

        private UUID land(int columns, int rows) {
            return maps.addMap(gm, sessionId, new AddMapCommand("The North",
                    new NewTravelMap(columns, rows, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
        }

        private void party(String name) {
            travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand(name, null, null));
        }

        /** The sites {@link #save} has added. */
        private final Set<UUID> sites = new HashSet<>();

        private TravelSiteDto save(UUID id, int hex, String name, String playerText, String gmText) {
            TravelSiteDto site = new TravelSiteDto(id, hex, TravelSiteType.CAVE, name, playerText, gmText, false, null, 0);
            if (sites.add(id)) {
                travelMaps.addSite(gm, sessionId, travelId, site);
            } else {
                travelMaps.saveSite(gm, sessionId, travelId, site);
            }
            return site;
        }

        @Test
        void aNewOneIsNoLargerThanTheLimit_andOldOnesStay() {
            limits.change(Map.of(Limit.TRAVEL_MAP_HEXES, 20L));

            refused(() -> land(21, 10), HttpStatus.BAD_REQUEST, "at most 20 hexes across and down");
            refused(() -> land(10, 21), HttpStatus.BAD_REQUEST, "at most 20 hexes across and down");
            assertThatCode(() -> land(20, 20)).doesNotThrowAnyException();
            assertThatCode(() -> travelMaps.explore(gm, sessionId, travelId,
                    new ExploreHexesCommand(List.of(299), true))).doesNotThrowAnyException();
            assertThatCode(() -> maps.renameMap(gm, sessionId, travelId, new RenameMapCommand("The far North")))
                    .doesNotThrowAnyException();
        }

        @Test
        void itsNameAndThePartysAreRefusedPastTheLimit_andThePartysOldOneStays() {
            party(LONG);
            lowerAll();

            tooLong(() -> maps.renameMap(gm, sessionId, travelId, new RenameMapCommand(LONG)));
            tooLong(() -> party(LONGER));
            assertThatCode(() -> party(LONG)).doesNotThrowAnyException();
            party("The Few");
            tooLong(() -> party(LONG));
        }

        @Test
        void aSitesNameAndTextsAreRefusedPastTheLimit_andOldOnesStay() {
            UUID old = UUID.randomUUID();
            save(old, 1, LONG, TEXT, TEXT);
            limits.change(Map.of(Limit.TITLE_LENGTH, Limit.TITLE_LENGTH.min(), Limit.NOTE_TEXT_LENGTH,
                    Limit.NOTE_TEXT_LENGTH.min()));

            tooLong(() -> save(UUID.randomUUID(), 2, LONG, "", ""));
            refused(() -> save(UUID.randomUUID(), 2, "Cave", TEXT, ""), HttpStatus.BAD_REQUEST, "at most 100");
            refused(() -> save(UUID.randomUUID(), 2, "Cave", "", TEXT), HttpStatus.BAD_REQUEST, "at most 100");
            tooLong(() -> save(old, 1, LONGER, TEXT, TEXT));
            refused(() -> save(old, 1, LONG, TEXT + "y", TEXT), HttpStatus.BAD_REQUEST, "at most 100");
            refused(() -> save(old, 1, LONG, TEXT, TEXT + "y"), HttpStatus.BAD_REQUEST, "at most 100");
            assertThatCode(() -> save(old, 1, LONG, TEXT, TEXT)).doesNotThrowAnyException();
        }

        @Test
        void aFullMapTakesNoMoreSites_butThoseOnItCanBeChangedAndPutBack() {
            UUID first = UUID.randomUUID();
            save(first, 1, "Cave", "", "");
            save(UUID.randomUUID(), 2, "Den", "", "");
            limits.change(Map.of(Limit.SITES_PER_MAP, 1L));

            refused(() -> save(UUID.randomUUID(), 3, "Lair", "", ""), HttpStatus.BAD_REQUEST,
                    "This map has 2 sites and can have at most 1 now");
            assertThatCode(() -> save(first, 4, "Old cave", "", "")).doesNotThrowAnyException();
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(first));
            assertThatCode(() -> save(first, 4, "Old cave", "", "")).doesNotThrowAnyException();
        }

        @Test
        void aSitePutBackFindsNoRoomPastTheMostThereCanBe() {
            UUID first = UUID.randomUUID();
            save(first, 0, "Cave", "", "");
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(first));
            IntStream.rangeClosed(1, TravelMaps.MAX_SITES).forEach(hex -> save(UUID.randomUUID(), hex, "Den", "", ""));

            refused(() -> save(first, 0, "Cave", "", ""), HttpStatus.BAD_REQUEST, "at most 200 sites");
        }

        @Test
        void aSiteTakenOffIsPutBackAsLongAsItWas_butNoLonger() {
            UUID old = UUID.randomUUID();
            save(old, 1, LONG, TEXT, TEXT);
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(old));
            lowerAll();

            tooLong(() -> save(old, 1, LONGER, TEXT, TEXT));
            assertThatCode(() -> save(old, 1, LONG, TEXT, TEXT)).doesNotThrowAnyException();
        }
    }

    /** A picture the server takes. */
    private static byte[] png() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            ImageIO.write(new BufferedImage(4, 3, BufferedImage.TYPE_INT_RGB), "png", out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    @Nested
    class TableProjects {

        private static final String ROW = "{\"table\": {\"name\": \"%s\", \"entries\": [{\"result\": \"%s\"}]}}";
        private static final int LONGEST_FORM = GeneratorUploads.MAX_FORM_CHARS;

        private final String owner = UUID.randomUUID() + "@example.com";
        private UUID project;

        @BeforeEach
        void aProject() {
            project = generator.create(gm, owner, new GeneratorProjectRequest("Coast", "", false)).id();
        }

        private Map<String, byte[]> files(int from, int to, String extension) {
            return IntStream.range(from, to).boxed().collect(Collectors.toMap(i -> "n" + i + extension,
                    i -> ROW.formatted("n" + i, "x").getBytes(StandardCharsets.UTF_8)));
        }

        /** Forms of {@code chars} characters each. */
        private Map<String, byte[]> forms(int from, int to, int chars) {
            return IntStream.range(from, to).boxed().collect(Collectors.toMap(i -> "f" + i + ".txt",
                    _ -> "x".repeat(chars).getBytes(StandardCharsets.UTF_8)));
        }

        private int inProject() {
            return generator.tables(gm, owner, project).size() + generator.forms(gm, owner, project).size();
        }

        @Test
        void aUserHasNoMoreProjectsThanTheLimit_butMayChangeThoseThereAre() {
            limits.change(Map.of(Limit.PROJECTS_PER_USER, 1L));

            refused(() -> generator.create(gm, owner, new GeneratorProjectRequest("Hills", "", false)),
                    HttpStatus.BAD_REQUEST, "You have 1 table project, the most you can have. Delete one first");
            assertThatCode(() -> generator.update(gm, owner, project, new GeneratorProjectRequest("Sea", "", true)))
                    .doesNotThrowAnyException();
            assertThatCode(() -> generator.create(gm, "another-" + owner,
                    new GeneratorProjectRequest("Hills", "", false))).doesNotThrowAnyException();
            generator.delete(gm, owner, project);
            assertThatCode(() -> generator.create(gm, owner, new GeneratorProjectRequest("Hills", "", false)))
                    .doesNotThrowAnyException();
        }

        @Test
        void projectsMadeAtOnceStayWithinTheLimitTogether() throws Exception {
            limits.change(Map.of(Limit.PROJECTS_PER_USER, 3L));
            CountDownLatch go = new CountDownLatch(1);
            AtomicInteger made = new AtomicInteger();
            try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
                for (int i = 0; i < 10; i++) {
                    String name = "Hills " + i;
                    executor.submit(() -> {
                        go.await();
                        generator.create(gm, owner, new GeneratorProjectRequest(name, "", false));
                        return made.incrementAndGet();
                    });
                }
                go.countDown();
            }

            assertThat(made).hasValue(2);
            assertThat(generator.projectsOf(owner)).hasSize(3);
        }

        @Test
        void aProjectTakesNoMoreTablesThanTheLimit_andAnUploadPastItAddsNothing() {
            limits.change(Map.of(Limit.TABLES_PER_PROJECT, 200L));
            generator.upload(gm, owner, project, files(0, 199, ".json"), false);

            refused(() -> generator.upload(gm, owner, project, files(198, 201, ".json"), false),
                    HttpStatus.BAD_REQUEST, "Nothing was added. This project has 199 tables and can have at most 200,"
                            + " so 2 more are too many");
            assertThat(inProject()).isEqualTo(199);
            generator.createTable(gm, owner, project, "last");
            refused(() -> generator.createTable(gm, owner, project, "more"), HttpStatus.BAD_REQUEST,
                    "This project has 200 tables, the most it can have");
            assertThat(generator.upload(gm, owner, project, files(0, 199, ".json"), true).replaced()).hasSize(199);
            refused(() -> generator.upload(gm, owner, project, files(198, 200, ".json"), true),
                    HttpStatus.BAD_REQUEST, "Nothing was replaced. This project has 200 tables");
            byte[] toFix = "{\"name\": \"broken\", \"entries\": [{\"weight\": -1, \"result\": \"x\"}]}"
                    .getBytes(StandardCharsets.UTF_8);
            refused(() -> generator.upload(gm, owner, project, Map.of("broken.json", toFix), false),
                    HttpStatus.BAD_REQUEST, "Nothing was added. This project has 200 tables");
        }

        @Test
        void aProjectTakesNoMoreFormsThanTheLimit() {
            limits.change(Map.of(Limit.FORMS_PER_PROJECT, 200L));
            generator.upload(gm, owner, project, files(0, 200, ".txt"), false);

            refused(() -> generator.createForm(gm, owner, project, new GeneratorFormRequest("more", "x")),
                    HttpStatus.BAD_REQUEST, "This project has 200 forms and hit location tables, the most it can have");
            refused(() -> generator.upload(gm, owner, project, files(199, 201, ".txt"), false),
                    HttpStatus.BAD_REQUEST, "Nothing was added. This project has 200 forms");
            assertThatCode(() -> generator.createTable(gm, owner, project, "a_table")).doesNotThrowAnyException();
            assertThatCode(() -> generator.saveForm(gm, owner, project, "n1.txt",
                    new GeneratorFormRequest("renamed.txt", "y"))).doesNotThrowAnyException();
        }

        @Test
        void aProjectsTablesAndFormsTakeNoMoreThanTheLimitTogether() {
            limits.change(Map.of(Limit.PROJECT_BYTES, 1024L * 1024));
            generator.upload(gm, owner, project, forms(0, 5, LONGEST_FORM), false);
            String tooMuch = "x".repeat(60_000);
            String would = "This project's tables and forms can be at most 1 MB together, and this would make them 1.1"
                    + " MB. Delete some, or put some in another project";

            refused(() -> generator.createForm(gm, owner, project, new GeneratorFormRequest("more", tooMuch)),
                    HttpStatus.BAD_REQUEST, would);
            refused(() -> generator.createForm(gm, owner, project,
                    new GeneratorFormRequest("more", "\u00e5".repeat(30_000))), HttpStatus.BAD_REQUEST, would);
            generator.createTable(gm, owner, project, "ships");
            TableJson large = new TableJson("ships", IntStream.range(0, 60).mapToObj(_ ->
                    new EntryJson(1, null, "x".repeat(1_000), null, null, null, null, null, null)).toList(),
                    List.of());
            refused(() -> generator.saveTable(gm, owner, project, "ships", large), HttpStatus.BAD_REQUEST, would);
            refused(() -> generator.upload(gm, owner, project, forms(5, 6, 60_000), false), HttpStatus.BAD_REQUEST,
                    "Nothing was added. " + would);
            assertThat(inProject()).isEqualTo(6);

            generator.saveForm(gm, owner, project, "f0.txt", new GeneratorFormRequest("f0.txt", "short"));
            assertThatCode(() -> generator.saveForm(gm, owner, project, "f0.txt",
                    new GeneratorFormRequest("f0.txt", tooMuch))).doesNotThrowAnyException();
        }

        /** What an upload would replace is counted before the user is asked, so nothing of it is saved by then. */
        @Test
        void whatWouldBeReplacedIsCountedBeforeItIsAskedAbout() {
            limits.change(Map.of(Limit.PROJECT_BYTES, 1024L * 1024));
            generator.upload(gm, owner, project, forms(0, 6, 100_000), false);
            Map<String, byte[]> larger = forms(0, 7, LONGEST_FORM);

            refused(() -> generator.upload(gm, owner, project, larger, false), HttpStatus.BAD_REQUEST,
                    "Nothing was added. This project's tables and forms can be at most 1 MB together");
            refused(() -> generator.upload(gm, owner, project, larger, true), HttpStatus.BAD_REQUEST,
                    "Nothing was replaced. This project's tables and forms can be at most 1 MB together");
            assertThat(inProject()).isEqualTo(6);
            assertThat(generator.upload(gm, owner, project, forms(0, 6, 100_000), true).replaced()).hasSize(6);
        }

        /** An upload's tables are counted as they are read, but not against a project that holds as much already. */
        @Test
        void aProjectAboveTheLimitMayHaveItsTablesReplacedWithSmallerOnes() {
            generator.upload(gm, owner, project, Map.of("wide.json", wide(1_500)), false);
            limits.change(Map.of(Limit.PROJECT_BYTES, 1024L * 1024));

            assertThat(generator.upload(gm, owner, project, Map.of("wide.json", wide(1_400)), false).conflicts())
                    .containsExactly("wide");
            assertThat(generator.upload(gm, owner, project, Map.of("wide.json", wide(1_400)), true).replaced())
                    .containsExactly("wide");
            refused(() -> generator.upload(gm, owner, project, Map.of("wide.json", wide(1_600)), true),
                    HttpStatus.BAD_REQUEST, "Nothing was replaced. ");
        }

        /** A table of so many rows of a thousand characters. */
        private static byte[] wide(int rows) {
            String row = "{\"result\":\"" + "x".repeat(1_000) + "\"}";
            return ("{\"entries\":[" + (row + ",").repeat(rows - 1) + row + "]}").getBytes(StandardCharsets.UTF_8);
        }

        @Test
        void aProjectAboveTheLimitStays_butCannotGrow() {
            generator.upload(gm, owner, project, forms(0, 11, LONGEST_FORM), false);
            generator.upload(gm, owner, project, Map.of("camp.json", ("{\"name\": \"camp\", \"entries\":"
                    + " [{\"result\": \"x\", \"forms\": {\"f1.txt\": \"1\"}}]}").getBytes(StandardCharsets.UTF_8)),
                    false);
            lowerAll();

            refused(() -> generator.createForm(gm, owner, project, new GeneratorFormRequest("more", "x")),
                    HttpStatus.BAD_REQUEST, "This project's tables and forms are 2.1 MB together and can be at most 1"
                            + " MB now; they stay, but cannot grow");
            assertThatCode(() -> generator.saveForm(gm, owner, project, "f0.txt",
                    new GeneratorFormRequest("f0.txt", "y".repeat(LONGEST_FORM)))).doesNotThrowAnyException();
            refused(() -> generator.saveForm(gm, owner, project, "f1.txt",
                            new GeneratorFormRequest("longer.txt", "x".repeat(LONGEST_FORM))), HttpStatus.BAD_REQUEST,
                    "cannot grow");
            assertThat(generator.table(gm, owner, project, "camp").table().rollsForm("f1.txt"))
                    .as("the row that fills it in is as it was").isTrue();
            assertThatCode(() -> generator.deleteForm(gm, owner, project, "f2.txt")).doesNotThrowAnyException();
        }

        @Test
        void megabytesAreRoundedUp() {
            assertThat(GeneratorService.megabytes(1024L * 1024)).isEqualTo("1");
            assertThat(GeneratorService.megabytes(1024L * 1024 + 1)).isEqualTo("1.1");
            assertThat(GeneratorService.megabytes(24L * 1024 * 1024)).isEqualTo("24");
        }

        /** What is wrong with a table is cut in the lists, and kept no longer than helps to fix it. */
        @Test
        void aLongProblemIsCut() {
            String entries = IntStream.range(0, 500).mapToObj(_ -> "{\"weight\": -1, \"result\": \"x\"}")
                    .collect(Collectors.joining(","));

            GeneratorUploadResult result = generator.upload(gm, owner, project, Map.of("broken.json",
                    ("{\"name\": \"broken\", \"entries\": [" + entries + "]}").getBytes(StandardCharsets.UTF_8)),
                    false);

            assertThat(result.toFix()).singleElement().asString().hasSizeBetween(200, 220).endsWith("\u2026");
            assertThat(generator.tables(gm, owner, project)).singleElement().satisfies(listed ->
                    assertThat(listed.problem()).hasSize(200).endsWith("\u2026"));
            assertThat(generator.table(gm, owner, project, "broken").problem())
                    .hasSize(GeneratorService.MAX_PROBLEM).endsWith("\u2026");
        }
    }
}
