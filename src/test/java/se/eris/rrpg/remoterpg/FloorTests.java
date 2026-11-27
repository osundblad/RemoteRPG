package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.ReorderFloorsCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Floors: laying, changing and deleting them, what the players get of them, their textures, and archives. */
@Import({TestcontainersConfiguration.class, FloorTests.Recorder.class})
@SpringBootTest
class FloorTests {

    /** The fog changes sent, from whichever thread. */
    @TestConfiguration
    static class Recorder {
        final List<FogChanged> changes = new CopyOnWriteArrayList<>();

        @EventListener
        void on(FogChanged changed) {
            changes.add(changed);
        }
    }

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    FloorCommands floors;
    @Autowired
    TokenCommands tokens;
    @Autowired
    WallCommands walls;
    @Autowired
    UndoService undo;
    @Autowired
    ImageService images;
    @Autowired
    FogService fog;
    @Autowired
    PlayerFilter filter;
    @Autowired
    ArchiveService archives;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    Recorder recorder;

    private final ObjectMapper json = new ObjectMapper();

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID texture;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Dungeon", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        texture = images.store(gm, sessionId, TestImages.png("Planks.png"), ImageType.FLOOR);
    }

    /** Places are in squares. */
    private FloorCommand floor(UUID id, double x1, double y1, double x2, double y2) {
        return new FloorCommand(id, "Planks", Stream.of(x1, y1, x2, y1, x2, y2, x1, y2).map(v -> v * 70).toList(),
                texture, 16, 90, 3, -4, 0.5, 0.9);
    }

    private UUID lay(double x1, double y1, double x2, double y2) {
        return floors.addFloor(gm, sessionId, mapId, floor(UUID.randomUUID(), x1, y1, x2, y2)).floor().id();
    }

    private MapBoardDto map(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private List<UUID> floorsOf(ParticipantPrincipal who) {
        return map(who).floors().stream().map(FloorDto::id).toList();
    }

    @Test
    void aFloorIsLaidOnTopOfTheOthers_andEverybodyGetsIt() {
        UUID first = lay(0, 0, 2, 2);
        UUID id = UUID.randomUUID();
        BoardEvent event = floors.addFloor(gm, sessionId, mapId, floor(id, 1, 1, 3, 3));

        assertThat(event.type()).isEqualTo(EventType.FLOOR_ADDED);
        assertThat(event.floor()).isEqualTo(new FloorDto(id, "Planks", new double[]{70, 70, 210, 70, 210, 210, 70, 210},
                texture, 16, 90, 3, -4, 0.5, 0.9, 2));
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(floorsOf(gm)).containsExactly(first, id);
        assertThat(map(player).floors()).isEqualTo(map(gm).floors());
    }

    @Test
    void aFloorIsChanged_butKeepsItsPlace() {
        UUID id = lay(0, 0, 2, 2);
        lay(1, 1, 3, 3);
        UUID stone = images.store(gm, sessionId, TestImages.png("Stone.png"), ImageType.FLOOR);

        BoardEvent event = floors.updateFloor(gm, sessionId, mapId, new FloorCommand(id, "Stone",
                List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0), stone, 2, 0, 0, 0, 0, 1));

        assertThat(event.type()).isEqualTo(EventType.FLOOR_UPDATED);
        assertThat(map(gm).floors().getFirst()).isEqualTo(event.floor()).isEqualTo(new FloorDto(id, "Stone",
                new double[]{0, 0, 70, 0, 70, 70}, stone, 2, 0, 0, 0, 0, 1, 1));
    }

    @Test
    void floorsAreRestacked_oneEventForEachThatMoved() {
        UUID a = lay(0, 0, 2, 2);
        UUID b = lay(1, 1, 3, 3);
        UUID c = lay(2, 2, 4, 4);

        List<BoardEvent> events = floors.reorderFloors(gm, sessionId, mapId, new ReorderFloorsCommand(List.of(c, a, b)));

        assertThat(events).extracting(e -> e.floor().id()).containsExactly(a, b);
        assertThat(floorsOf(gm)).containsExactly(b, a, c);
        for (List<UUID> wrong : List.of(List.of(a, b), List.of(a, b, b), List.of(a, b, UUID.randomUUID()))) {
            assertThatThrownBy(() -> floors.reorderFloors(gm, sessionId, mapId, new ReorderFloorsCommand(wrong)))
                    .hasMessageContaining("out of date");
        }
        assertThatThrownBy(() -> floors.reorderFloors(gm, sessionId, mapId, new ReorderFloorsCommand(null)))
                .hasMessageContaining("out of date");
    }

    @Test
    void aDeletedFloorIsPutBack() {
        UUID under = lay(0, 0, 2, 2);
        UUID id = lay(1, 1, 3, 3);
        lay(2, 2, 4, 4);
        List<FloorDto> before = map(gm).floors();
        UUID undoId = UUID.randomUUID();

        BoardEvent event = floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(id, undoId));
        floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(under, undoId));
        assertThat(event.type()).isEqualTo(EventType.FLOOR_REMOVED);
        assertThat(event.floorId()).isEqualTo(id);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(floorsOf(gm)).hasSize(1);

        assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                .extracting(BoardEvent::type).containsOnly(EventType.FLOOR_ADDED);
        assertThat(map(gm).floors()).isEqualTo(before);
    }

    @Test
    void onlyTheGmLaysAndChangesFloors() {
        UUID id = lay(0, 0, 2, 2);
        FloorCommand cmd = floor(id, 0, 0, 1, 1);
        List<Runnable> attempts = List.of(
                () -> floors.addFloor(player, sessionId, mapId, floor(UUID.randomUUID(), 0, 0, 1, 1)),
                () -> floors.updateFloor(player, sessionId, mapId, cmd),
                () -> floors.reorderFloors(player, sessionId, mapId, new ReorderFloorsCommand(List.of(id))),
                () -> floors.removeFloor(player, sessionId, mapId, new RemoveFloorCommand(id, null)),
                () -> images.storeBuiltin(player, sessionId, TestImages.png("x.png"), "planks@1"));
        for (Runnable attempt : attempts) {
            assertThatThrownBy(attempt::run).isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        }
        assertThat(map(gm).floors()).singleElement().extracting(f -> f.points()[4]).isEqualTo(140.0);
    }

    @Test
    void aFloorThatIsNotThere_orIsThereAlready_isRefused() {
        UUID id = lay(0, 0, 2, 2);
        assertThatThrownBy(() -> floors.addFloor(gm, sessionId, mapId, floor(id, 0, 0, 1, 1)))
                .hasMessageContaining("exists");
        assertThatThrownBy(() -> floors.updateFloor(gm, sessionId, mapId, floor(UUID.randomUUID(), 0, 0, 1, 1)))
                .hasMessageContaining("not found");
        assertThatThrownBy(() -> floors.updateFloor(gm, sessionId, mapId, floor(null, 0, 0, 1, 1)))
                .hasMessageContaining("required");
        assertThatThrownBy(() -> floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(UUID.randomUUID(), null)))
                .hasMessageContaining("not found");
        assertThat(floors.addFloor(gm, sessionId, mapId, floor(null, 0, 0, 1, 1)).floor().id()).isNotNull();
    }

    /** Also not the background of a map, as players may not get that of one they have not been shown. */
    @Test
    void aTextureMustBeAFloorPictureOfTheCampaign() {
        UUID background = TestImages.storeBackground(images, gm, sessionId);
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"));
        UUID foreign = images.store(new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM),
                other.sessionId(), TestImages.png("x.png"), ImageType.FLOOR);
        for (UUID image : new UUID[]{background, foreign, UUID.randomUUID(), null}) {
            assertThatThrownBy(() -> floors.addFloor(gm, sessionId, mapId, new FloorCommand(UUID.randomUUID(), "Planks",
                    List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0), image, 16, 0, 0, 0, 0, 1)))
                    .hasMessageContaining("texture");
        }
    }

    @Test
    void aMapHasALimitOfFloors_andOfTheirCorners_alsoWhenOneIsPutBackOrChanged() {
        List<Double> round = IntStream.range(0, 200).mapToObj(i -> 2 * Math.PI * i / 200)
                .flatMap(a -> Stream.of(700 + Math.cos(a) * 350, 700 + Math.sin(a) * 350)).toList();
        FloorCommand wheel = new FloorCommand(null, "Wheel", round, texture, 16, 0, 0, 0, 0, 1);
        UUID first = floors.addFloor(gm, sessionId, mapId, wheel).floor().id();
        for (int i = 1; i < 100; i++) {
            floors.addFloor(gm, sessionId, mapId, wheel);
        }
        assertThatThrownBy(() -> lay(0, 0, 1, 1)).hasMessageContaining("corners");
        UUID undoId = UUID.randomUUID();
        floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(first, undoId));
        UUID small = lay(0, 0, 1, 1);
        assertThatThrownBy(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId))).hasMessageContaining("corners");
        // 99 wheels and the small one: it may grow to 200 corners, but no more floors fit then.
        floors.updateFloor(gm, sessionId, mapId, new FloorCommand(small, "Wheel", round, texture, 16, 0, 0, 0, 0, 1));
        assertThatThrownBy(() -> lay(0, 0, 1, 1)).hasMessageContaining("corners");
    }

    @Test
    void aMapHasAtMost500Floors() {
        for (int i = 0; i < 500; i++) {
            lay(0, 0, 1, 1);
        }
        assertThatThrownBy(() -> lay(0, 0, 1, 1)).hasMessageContaining("Too many floors");
    }

    @Nested
    class InFog {

        UUID pc;
        UUID near;
        UUID next;

        /** Two rooms with a wall at x = 10.5 between, the PC in the left one. */
        @BeforeEach
        void twoRooms() {
            pc = tokens.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 5 * 70, 5 * 70,
                    "#ff0000", player.participantId(), null)).token().id();
            tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 20));
            walls.addWall(gm, sessionId, mapId, new AddWallCommand(735, -700, 735, 2100, WallKind.WALL));
            near = lay(8, 2, 10.5, 8);
            next = lay(10.5, 2, 14, 8);
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            AwaitFog.done(fog);
            recorder.changes.clear();
        }

        @Test
        void playersGetAFloorOnceAnyPartOfItIsExplored() {
            assertThat(floorsOf(player)).containsExactly(near);
            assertThat(floorsOf(gm)).containsExactly(near, next);

            tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 12 * 70, 5 * 70, true));
            AwaitFog.done(fog);

            assertThat(floorsOf(player)).containsExactly(near, next);
            assertThat(recorder.changes).filteredOn(c -> c.mapId().equals(mapId)).last()
                    .satisfies(c -> assertThat(c.players().fogUpdate().revealedFloors()).extracting(FloorDto::id)
                            .containsExactly(next));
            recorder.changes.clear();

            // Explored stays explored, until the GM starts over.
            tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 5 * 70, 5 * 70, true));
            AwaitFog.done(fog);
            assertThat(floorsOf(player)).containsExactly(near, next);
            walls.resetExploration(gm, sessionId, mapId);
            AwaitFog.done(fog);
            assertThat(floorsOf(player)).containsExactly(near);
            assertThat(recorder.changes).filteredOn(c -> c.mapId().equals(mapId))
                    .flatExtracting(c -> c.players().fogUpdate().hiddenFloorIds()).containsExactly(next);
        }

        @Test
        void aPcPressedAgainstTheWallDoesNotSeeTheFloorBehindIt() {
            tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 734, 5 * 70, true));
            AwaitFog.done(fog);
            assertThat(floorsOf(player)).containsExactly(near);
        }

        @Test
        void whatIsLaidOrMovedInTheUnexploredIsNotSent() {
            assertThat(filter.forPlayers(floors.addFloor(gm, sessionId, mapId, floor(null, 12, 2, 13, 3)))).isNull();
            BoardEvent seen = floors.addFloor(gm, sessionId, mapId, floor(UUID.randomUUID(), 1, 1, 3, 3));
            assertThat(filter.forPlayers(seen)).isEqualTo(seen);

            BoardEvent away = floors.updateFloor(gm, sessionId, mapId, floor(seen.floor().id(), 12, 4, 13, 5));
            assertThat(filter.forPlayers(away)).isEqualTo(BoardEvent.floorRemoved(mapId, seen.floor().id()));
            BoardEvent back = floors.updateFloor(gm, sessionId, mapId, floor(seen.floor().id(), 9, 4, 14, 5));
            assertThat(filter.forPlayers(back)).isEqualTo(back);
        }

        @Test
        void withoutFogPlayersGetAll_andNothingOfAHiddenMap() {
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(false, true));
            assertThat(floorsOf(player)).containsExactly(near, next);
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
            assertThat(filter.forPlayers(floors.addFloor(gm, sessionId, mapId, floor(null, 1, 1, 2, 2)))).isNull();
        }

        @Test
        void thePreviewPcSeesTheFloorWhereItStands() {
            assertThat(snapshots.previewMap(gm, sessionId, mapId, 12 * 70, 5 * 70).floors()).extracting(FloorDto::id)
                    .containsExactly(near, next);
            assertThat(floorsOf(player)).containsExactly(near);
        }
    }

    @Nested
    class Textures {

        @Test
        void aTextureOfTheAppIsStoredOnce() {
            UUID first = images.storeBuiltin(gm, sessionId, TestImages.png("Wooden planks.png"), "planks@1");
            assertThat(images.storeBuiltin(gm, sessionId, TestImages.png("Other.png"), "planks@1")).isEqualTo(first);
            UUID later = images.storeBuiltin(gm, sessionId, TestImages.png("Wooden planks.png"), "planks@2");
            assertThat(later).isNotEqualTo(first);

            List<ImageDto> listed = images.listByType(gm, sessionId, ImageType.FLOOR);
            assertThat(listed).extracting(ImageDto::builtin).containsExactlyInAnyOrder("planks@1", "planks@2", null);
            assertThat(listed).filteredOn(i -> i.id().equals(first)).singleElement().satisfies(image -> {
                assertThat(image.name()).isEqualTo("Wooden planks");
                assertThat(image.folder()).isEqualTo("Floors");
            });
            for (String wrong : new String[]{null, "", "planks", "Planks@1", "planks@x", "a/b@1", "planks@12345"}) {
                assertThatThrownBy(() -> images.storeBuiltin(gm, sessionId, TestImages.png("x.png"), wrong))
                        .hasMessageContaining("Unknown floor texture");
            }
        }

        /** Versions from before floors, which may run on the same database again, know no other type for it. */
        @Test
        void aFloorPictureIsStoredAsABackground_butNotListedAsOne() {
            UUID planks = images.storeBuiltin(gm, sessionId, TestImages.png("x.png"), "planks@1");
            UUID cave = TestImages.storeBackground(images, gm, sessionId);

            assertThat(jdbc.queryForList("select distinct type from image where session_id = ?", String.class, sessionId))
                    .containsExactly("BACKGROUND");
            assertThat(images.listByType(gm, sessionId, ImageType.BACKGROUND)).extracting(ImageDto::id)
                    .containsExactly(cave);
            assertThat(images.listByType(gm, sessionId, ImageType.FLOOR)).extracting(ImageDto::id)
                    .containsExactlyInAnyOrder(planks, texture);
            assertThat(images.list(sessionId)).extracting(ImageDto::type)
                    .containsExactlyInAnyOrder(ImageType.FLOOR, ImageType.FLOOR, ImageType.BACKGROUND);
            assertThat(images.get(gm, sessionId, planks).getType()).isEqualTo(ImageType.FLOOR);
        }

        @Test
        void anOwnTextureIsDeleted_onlyOnceNoFloorOnAnyMapHasIt() {
            UUID here = lay(0, 0, 2, 2);
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            UUID there = floors.addFloor(gm, sessionId, cave, floor(UUID.randomUUID(), 0, 0, 2, 2)).floor().id();

            assertThatThrownBy(() -> floors.deleteTexture(gm, sessionId, texture))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            e -> assertThat(e.getStatusCode().value()).isEqualTo(409))
                    .hasMessageContaining("Used by 2 floors: change or delete them first");
            floors.removeFloor(gm, sessionId, cave, new RemoveFloorCommand(there, null));
            assertThatThrownBy(() -> floors.deleteTexture(gm, sessionId, texture))
                    .hasMessageContaining("Used by 1 floor: change or delete it first");
            floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(here, null));

            floors.deleteTexture(gm, sessionId, texture);
            assertThat(images.listByType(gm, sessionId, ImageType.FLOOR)).extracting(ImageDto::id)
                    .doesNotContain(texture);
            assertThat(jdbc.queryForObject("select count(*) from image where id = ?", Integer.class, texture))
                    .isZero();
        }

        @Test
        void aDeletedFloorWithADeletedTexture_isNotPutBack_butTheRestOfItsDeletionIs() {
            UUID stone = images.store(gm, sessionId, TestImages.png("Stone.png"), ImageType.FLOOR);
            UUID planked = lay(0, 0, 2, 2);
            UUID stoned = floors.addFloor(gm, sessionId, mapId, new FloorCommand(null, "Stone",
                    Stream.of(3, 0, 5, 0, 5, 2, 3, 2).map(v -> v * 70.0).toList(), stone, 16, 0, 0, 0, 0, 1))
                    .floor().id();
            UUID undoId = UUID.randomUUID();
            floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(planked, undoId));
            floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(stoned, undoId));

            floors.deleteTexture(gm, sessionId, texture);

            // Put back, the floor would have had no texture: only the other comes back.
            assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                    .extracting(e -> e.floor().id()).containsExactly(stoned);
            assertThat(floorsOf(gm)).containsExactly(stoned);
        }

        @Test
        void aDeletionLeftWithNothingToPutBack_isTooLateToUndo() {
            UUID planked = lay(0, 0, 2, 2);
            UUID undoId = UUID.randomUUID();
            floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(planked, undoId));

            floors.deleteTexture(gm, sessionId, texture);

            assertThatThrownBy(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                    .hasMessageContaining("Too late to undo that");
        }

        @Test
        void aTextureStillInUse_leavesTheDeletedFloorsWithItToBePutBack() {
            UUID deleted = lay(0, 0, 2, 2);
            lay(3, 0, 5, 2);
            UUID undoId = UUID.randomUUID();
            floors.removeFloor(gm, sessionId, mapId, new RemoveFloorCommand(deleted, undoId));

            assertThatThrownBy(() -> floors.deleteTexture(gm, sessionId, texture)).hasMessageContaining("Used by 1 floor");

            assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                    .extracting(e -> e.floor().id()).containsExactly(deleted);
        }

        @Test
        void onlyTheGmDeletes_andOnlyATextureOfTheCampaignsOwn() {
            assertThatThrownBy(() -> floors.deleteTexture(player, sessionId, texture))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            e -> assertThat(e.getStatusCode().value()).isEqualTo(403));
            UUID planks = images.storeBuiltin(gm, sessionId, TestImages.png("x.png"), "planks@1");
            assertThatThrownBy(() -> floors.deleteTexture(gm, sessionId, planks))
                    .hasMessageContaining("come with the app cannot be deleted");
            UUID background = TestImages.storeBackground(images, gm, sessionId);
            assertThatThrownBy(() -> floors.deleteTexture(gm, sessionId, background))
                    .hasMessageContaining("Texture not found");
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"));
            ParticipantPrincipal otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
            assertThatThrownBy(() -> floors.deleteTexture(otherGm, other.sessionId(), texture))
                    .hasMessageContaining("Texture not found");
            assertThat(images.listByType(gm, sessionId, ImageType.FLOOR)).extracting(ImageDto::id)
                    .contains(texture, planks);
        }

        @Test
        void everyCampaignHasItsOwn() {
            UUID first = images.storeBuiltin(gm, sessionId, TestImages.png("x.png"), "planks@1");
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"));
            assertThat(images.storeBuiltin(new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM),
                    other.sessionId(), TestImages.png("x.png"), "planks@1")).isNotEqualTo(first);
        }
    }

    @Nested
    class InFiles {

        UUID planks;

        @BeforeEach
        void twoFloors() {
            planks = images.storeBuiltin(gm, sessionId, TestImages.png("Wooden planks.png"), "planks@1");
            lay(0, 0, 2, 2);
            floors.addFloor(gm, sessionId, mapId, new FloorCommand(null, "Stage",
                    List.of(0.0, 0.0, 140.0, 0.0, 140.0, 140.0), planks, 8, 45, 1, 2, 0, 0.5));
        }

        private byte[] exported() throws IOException {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            mapFiles.export(gm, sessionId, mapId, false, false, out);
            return out.toByteArray();
        }

        private List<FloorDto> imported(ParticipantPrincipal who, byte[] file) {
            UUID id = mapFiles.importMap(who, who.sessionId(), new ByteArrayInputStream(file)).mapId();
            return snapshots.snapshot(who, who.sessionId()).maps().stream().filter(m -> m.id().equals(id)).findFirst()
                    .orElseThrow().floors();
        }

        private ParticipantPrincipal elsewhere() {
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM"));
            return new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
        }

        private void assertSame(List<FloorDto> copies) {
            List<FloorDto> originals = map(gm).floors();
            assertThat(copies).hasSize(2).doesNotContainAnyElementsOf(originals);
            assertThat(copies).usingRecursiveComparison().ignoringFields("id", "imageId").isEqualTo(originals);
        }

        @Test
        void aMapFileTakesTheFloorsAndTheirTexturesAlong() throws IOException {
            ParticipantPrincipal other = elsewhere();
            List<FloorDto> copies = imported(other, exported());

            assertSame(copies);
            List<ImageDto> textures = images.listByType(other, other.sessionId(), ImageType.FLOOR);
            assertThat(textures).extracting(ImageDto::id).containsExactlyInAnyOrder(copies.get(0).imageId(),
                    copies.get(1).imageId());
            assertThat(textures).extracting(ImageDto::builtin).containsExactlyInAnyOrder("planks@1", null);
            floors.updateFloor(other, other.sessionId(), mapOf(other), new FloorCommand(copies.getFirst().id(), "Mine",
                    copies.getFirst().pointList(), copies.getFirst().imageId(), 4, 0, 0, 0, 0, 1));
        }

        private UUID mapOf(ParticipantPrincipal who) {
            return snapshots.snapshot(who, who.sessionId()).maps().getLast().id();
        }

        @Test
        void aTextureTheCampaignHasIsUsedAgain() throws IOException {
            assertThat(imported(gm, exported())).extracting(FloorDto::imageId).containsExactly(texture, planks);

            ParticipantPrincipal other = elsewhere();
            UUID theirs = images.storeBuiltin(other, other.sessionId(), TestImages.png("x.png"), "planks@1");
            assertThat(imported(other, exported()).getLast().imageId()).isEqualTo(theirs);
        }

        @Test
        void aCampaignArchiveHasThemToo() throws IOException {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            archives.export(sessionId, out);
            SessionInfo copy = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);
            ParticipantPrincipal other = new ParticipantPrincipal(copy.participantId(), copy.sessionId(), Role.GM);

            assertSame(snapshots.snapshot(other, copy.sessionId()).maps().getFirst().floors());
            assertThat(images.listByType(other, copy.sessionId(), ImageType.FLOOR)).extracting(ImageDto::builtin)
                    .containsExactlyInAnyOrder("planks@1", null);
        }

        /** An earlier version knows no pictures of type FLOOR, and leaves out what it does not know of. */
        @Test
        void texturesAreFiledAsBackgrounds() throws IOException {
            JsonNode file = json.readTree(new String(entry(exported()), StandardCharsets.UTF_8));
            assertThat(file.at("/images").findValuesAsString("type")).containsOnly("BACKGROUND");
            assertThat(file.at("/images").findValuesAsString("floor")).containsOnly("true");
        }

        @Test
        void aFileFromBeforeFloorsHasNone_andAWrongFloorIsRefused() throws IOException {
            String map = new String(entry(exported()), StandardCharsets.UTF_8);
            JsonNode file = json.readTree(map);
            ((tools.jackson.databind.node.ObjectNode) file.at("/map")).remove("floors");
            assertThat(imported(gm, with(exported(), json.writeValueAsBytes(file)))).isEmpty();

            for (String[] change : new String[][]{{"\"opacity\" : 0.5", "\"opacity\" : 7"}, {"140.0, 140.0 ]", "0.0, 0.0 ]"},
                    {"\"imageId\" : \"" + planks + "\"", "\"imageId\" : null"},
                    {"\"imageId\" : \"" + planks + "\"", "\"imageId\" : \"" + UUID.randomUUID() + "\""}}) {
                String wrong = map.replace(change[0], change[1]);
                assertThat(wrong).as(change[0]).isNotEqualTo(map);
                byte[] zip = with(exported(), wrong.getBytes(StandardCharsets.UTF_8));
                assertThatThrownBy(() -> imported(gm, zip)).isInstanceOf(ResponseStatusException.class);
            }
        }

        private byte[] entry(byte[] zip) throws IOException {
            try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
                ZipEntry entry;
                while ((entry = in.getNextEntry()) != null) {
                    if (entry.getName().equals("map.json")) {
                        return in.readAllBytes();
                    }
                }
            }
            throw new AssertionError("no map.json");
        }

        private byte[] with(byte[] zip, byte[] map) throws IOException {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip));
                 ZipOutputStream out = new ZipOutputStream(bytes)) {
                ZipEntry entry;
                while ((entry = in.getNextEntry()) != null) {
                    out.putNextEntry(new ZipEntry(entry.getName()));
                    out.write(entry.getName().equals("map.json") ? map : in.readAllBytes());
                    out.closeEntry();
                }
            }
            return bytes.toByteArray();
        }
    }
}
