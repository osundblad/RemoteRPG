package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.RemoveClockCommand;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.RemoveHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The id of what was deleted is nobody else's for as long as an undo may bring the thing back with it. What is changed
 * here waits until the test has it written.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class UndoKeepsIdsTests {

    /** The things that come with an id. */
    enum Thing {
        NOTE(Kinds.NOTE), OBJECT(Kinds.MAP_OBJECT), WALL(Kinds.WALL), DRAWING(Kinds.STROKE), FLOOR(Kinds.MAP_FLOOR),
        HANDOUT(Kinds.HANDOUT), CLOCK(Kinds.CLOCK);

        final Kind<?> kind;

        Thing(Kind<?> kind) {
            this.kind = kind;
        }
    }

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    NoteCommands notes;
    @Autowired
    ObjectCommands objects;
    @Autowired
    WallCommands walls;
    @Autowired
    DrawingCommands drawings;
    @Autowired
    FloorCommands floors;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    ClockCommands clocks;
    @Autowired
    ImageService images;
    @Autowired
    UndoService undo;
    @Autowired
    PlayState state;
    @Autowired
    PlatformTransactionManager transactions;

    TestCampaign ours;
    TestCampaign theirs;

    @BeforeEach
    void twoCampaigns() {
        StoreProbe.awaitIds(state); // else the database is asked about each
        ours = TestCampaign.create(sessions, snapshots, "Ours");
        theirs = TestCampaign.create(sessions, snapshots, "Theirs");
    }

    private void add(TestCampaign to, Thing thing, UUID id) {
        switch (thing) {
            case NOTE -> notes.addNote(to.gm(), to.sessionId(), to.mapId(), new AddNoteCommand(id, "A note", 70, 70));
            case OBJECT -> {
                UUID table = objects.addObject(to.gm(), to.sessionId(), to.mapId(), new AddObjectCommand("Table", null,
                        140, 175, 2, 1, false, null, null)).object().id();
                objects.duplicateObject(to.gm(), to.sessionId(), to.mapId(),
                        new DuplicateObjectCommand(table, id, null, null, null));
                remove(to, thing, table, null);
            }
            case WALL -> walls.addWall(to.gm(), to.sessionId(), to.mapId(),
                    new AddWallCommand(0, 0, 70, 0, WallKind.WALL, null, id));
            case DRAWING -> drawings.addStroke(to.gm(), to.sessionId(), to.mapId(),
                    new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 10.0, 10.0), null, id));
            case FLOOR -> floors.addFloor(to.gm(), to.sessionId(), to.mapId(), new FloorCommand(id, "Planks",
                    List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0),
                    images.store(to.gm(), to.sessionId(), TestImages.png("Planks.png"), ImageType.FLOOR), 1, 0, 0, 0, 0,
                    1));
            case HANDOUT -> handouts.add(to.gm(), to.sessionId(), new AddHandoutCommand(id, "Letter"));
            case CLOCK -> clocks.add(to.gm(), to.sessionId(), new AddClockCommand(id, "Alarm", 4, null, true));
        }
    }

    private void remove(TestCampaign from, Thing thing, UUID id, UUID undoId) {
        switch (thing) {
            case NOTE -> notes.removeNote(from.gm(), from.sessionId(), from.mapId(), new RemoveNoteCommand(id, undoId));
            case OBJECT -> objects.removeObject(from.gm(), from.sessionId(), from.mapId(),
                    new RemoveObjectCommand(id, undoId));
            case WALL -> walls.removeWall(from.gm(), from.sessionId(), from.mapId(), new WallIdCommand(id, undoId));
            case DRAWING -> drawings.eraseStroke(from.gm(), from.sessionId(), from.mapId(),
                    new EraseStrokeCommand(id, undoId));
            case FLOOR -> floors.removeFloor(from.gm(), from.sessionId(), from.mapId(),
                    new RemoveFloorCommand(id, undoId));
            case HANDOUT -> handouts.remove(from.gm(), from.sessionId(), new RemoveHandoutCommand(id, undoId));
            case CLOCK -> clocks.remove(from.gm(), from.sessionId(), new RemoveClockCommand(id, undoId));
        }
    }

    private List<BoardEvent> restore(UUID undoId) {
        return undo.restore(ours.gm(), ours.sessionId(), new RestoreCommand(undoId));
    }

    /** The ids of the campaign's things of the kind, as the database has them. */
    private List<UUID> written(TestCampaign campaign, Thing thing) {
        StoreProbe.forget(state, campaign.sessionId());
        CampaignRows rows = state.committed(campaign.sessionId());
        return List.copyOf(rows.ids(thing.kind));
    }

    private boolean isTaken(TestCampaign by, Thing thing, UUID id) {
        try {
            add(by, thing, id);
            return false;
        } catch (ResponseStatusException e) {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(e.getReason()).contains("exists");
            return true;
        }
    }

    @ParameterizedTest
    @EnumSource
    void theIdOfWhatWasDeletedStaysTaken_andItComesBackWithIt(Thing thing) {
        UUID id = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();
        add(ours, thing, id);
        remove(ours, thing, id, undoId);

        assertThat(isTaken(theirs, thing, id)).as("by another campaign").isTrue();
        assertThat(isTaken(ours, thing, id)).as("by its own").isTrue();

        assertThat(restore(undoId)).hasSize(1);
        assertThat(written(ours, thing)).contains(id);
        assertThat(isTaken(theirs, thing, id)).as("once it is back").isTrue();
        assertThat(written(theirs, thing)).doesNotContain(id);
    }

    @ParameterizedTest
    @EnumSource
    void whatIsDeletedForGoodLeavesItsId(Thing thing) {
        UUID id = UUID.randomUUID();
        add(ours, thing, id);
        remove(ours, thing, id, null);
        assertThat(written(ours, thing)).doesNotContain(id);

        assertThat(isTaken(theirs, thing, id)).isFalse();

        assertThat(written(theirs, thing)).contains(id);
    }

    /** Drawings are the only things a player may add with an id of their own. */
    @Test
    void anErasedDrawingsIdStaysTakenForPlayersToo() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Ours", "Alice");
        UUID id = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();
        add(campaign, Thing.DRAWING, id);
        drawings.clearStrokes(campaign.gm(), campaign.sessionId(), campaign.mapId(), undoId);

        refused(() -> drawings.addStroke(campaign.player(), campaign.sessionId(), campaign.mapId(),
                new AddStrokeCommand("#ff0000", 2, List.of(0.0, 0.0, 1.0, 1.0), null, id)), HttpStatus.BAD_REQUEST,
                "exists");

        assertThat(undo.restore(campaign.gm(), campaign.sessionId(), new RestoreCommand(undoId))).hasSize(1);
    }

    /** A transaction sees another campaign as it was when it first looked, which was before the undo here. */
    @Test
    void anIdBackWhileATransactionIsUnderWayIsTakenInItToo() {
        UUID id = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();
        add(ours, Thing.NOTE, id);
        StoreProbe.writeNow(state, ours.sessionId());
        remove(ours, Thing.NOTE, id, undoId);

        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            status.setRollbackOnly();
            state.current(theirs.sessionId());
            assertThat(state.find(Kinds.NOTE, id)).isEmpty();
            CompletableFuture.runAsync(() -> restore(undoId)).join();

            assertThat(isTaken(theirs, Thing.NOTE, id)).isTrue();
        });
    }

    /** Somebody tries all the time, while it is deleted and brought back again and again. */
    @Test
    @Timeout(60)
    void theIdIsNeverFree_whileItIsDeletedAndBroughtBack() throws InterruptedException {
        UUID id = UUID.randomUUID();
        add(ours, Thing.NOTE, id);
        AtomicBoolean over = new AtomicBoolean();
        AtomicInteger tried = new AtomicInteger();
        AtomicInteger got = new AtomicInteger();
        Thread other = Thread.ofPlatform().start(() -> {
            while (!over.get()) {
                got.addAndGet(isTaken(theirs, Thing.NOTE, id) ? 0 : 1);
                tried.incrementAndGet();
            }
        });
        try {
            for (int i = 0; i < 300 || tried.get() < 300; i++) {
                UUID undoId = UUID.randomUUID();
                remove(ours, Thing.NOTE, id, undoId);
                assertThat(restore(undoId)).hasSize(1);
            }
        } finally {
            over.set(true);
            other.join();
        }

        assertThat(got).hasValue(0);
        assertThat(written(ours, Thing.NOTE)).containsExactly(id);
    }

    /** What is left of a drawing erased in part is taken away by the undo; another campaign's is not. */
    @Test
    void aDrawingErasedInPartComesBack_whenAnotherCampaignHasTheIdOfAPieceOfIt() {
        UUID id = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();
        drawings.addStroke(ours.gm(), ours.sessionId(), ours.mapId(),
                new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 100.0, 0.0), null, id));
        drawings.eraseAlong(ours.gm(), ours.sessionId(), ours.mapId(),
                new EraseAlongCommand(List.of(50.0, -20.0, 50.0, 20.0), 5, null, undoId));
        List<UUID> pieces = written(ours, Thing.DRAWING);
        assertThat(pieces).hasSize(2).doesNotContain(id);
        remove(ours, Thing.DRAWING, pieces.getFirst(), null);
        add(theirs, Thing.DRAWING, pieces.getFirst());

        restore(undoId);

        assertThat(written(ours, Thing.DRAWING)).containsExactly(id);
        assertThat(written(theirs, Thing.DRAWING)).containsExactly(pieces.getFirst());
    }
}
