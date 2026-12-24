package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The lines of a map's walls, which a token put down is checked against: all of them and those that stop tokens, in
 * the order the walls were drawn, worked out once and again only when a wall of the map changes, and read without a
 * copy of each wall for the transaction to look after.
 */
class WallCacheTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final GameMap other = new GameMap(campaign, "Other", 1, true);
    private final Wall wall = wall(map, 1, WallKind.WALL, false, false);
    private final Wall door = wall(map, 2, WallKind.DOOR, false, false);
    private final Wall openDoor = wall(map, 3, WallKind.DOOR, true, false);
    private final Wall window = wall(map, 4, WallKind.WINDOW, false, false);
    private final Wall openWindow = wall(map, 5, WallKind.WINDOW, true, false);
    private final Wall secretDoor = wall(map, 6, WallKind.SECRET_DOOR, true, false);
    private final Wall foundOpenSecretDoor = wall(map, 7, WallKind.SECRET_DOOR, true, true);
    private final Wall elsewhere = wall(other, 8, WallKind.WALL, false, false);
    private final Token token = new Token(campaign, map.getId(), TokenType.NPC, "Orc", 0, 0, "#ffffff", null, null);
    // Given in another order than they were drawn in.
    private final TestPlayState play = new TestPlayState().campaign(campaign, session, map, other, token, elsewhere,
            foundOpenSecretDoor, secretDoor, openWindow, window, openDoor, door, wall);
    private final WallCache cache = new WallCache(play.state());
    private final WallRepository walls = new WallRepository(play.state());
    private final TokenRepository tokens = new TokenRepository(play.state());

    /** A wall drawn {@code made} seconds in, whose line starts at x = {@code made}, so each is told by its line. */
    private static Wall wall(GameMap map, int made, WallKind kind, boolean open, boolean found) {
        Wall wall = new Wall(map.getSessionId(), map.getId(), made, 0, made, 10, kind);
        wall.setDoorOpen(open);
        wall.setRevealed(found);
        wall.setCreatedAt(Instant.ofEpochSecond(made));
        return wall;
    }

    private static Segment line(int made) {
        return new Segment(made, 0, made, 10);
    }

    @Test
    void theLinesAreThoseOfEveryWallOfTheMap_openOnesToo_inTheOrderTheyWereDrawn() {
        play.readOnly(() -> {
            assertThat(cache.lines(campaign, map.getId()))
                    .containsExactly(line(1), line(2), line(3), line(4), line(5), line(6), line(7));
            assertThat(cache.lines(campaign, other.getId())).containsExactly(line(8));
        });
    }

    /** As {@link Wall#blocksTokens}: only an open door, and a found secret door that is open, let a token by. */
    @Test
    void theStoppingLinesAreThoseOfWallsClosedDoorsWindowsAndSecretDoorsNotOpen() {
        play.readOnly(() -> {
            assertThat(cache.stopping(campaign, map.getId()))
                    .containsExactly(line(1), line(2), line(4), line(5), line(6));
            assertThat(cache.stopping(campaign, other.getId())).containsExactly(line(8));
        });
    }

    @Test
    void aMapOrCampaignThereIsNoneOfHasNoLines() {
        play.readOnly(() -> {
            assertThat(cache.lines(campaign, UUID.randomUUID())).isEmpty();
            assertThat(cache.stopping(campaign, UUID.randomUUID())).isEmpty();
            assertThat(cache.lines(UUID.randomUUID(), map.getId())).isEmpty();
            assertThat(cache.stopping(UUID.randomUUID(), map.getId())).isEmpty();
            assertThat(cache.lines(campaign, null)).isEmpty();
        });
    }

    @Test
    void theLinesAreWorkedOutOnce_alsoAsATokenMoves_andTheTransactionGetsNoCopyOfTheWalls() {
        AtomicReference<List<Segment>> lines = new AtomicReference<>();
        AtomicReference<List<Segment>> stopping = new AtomicReference<>();
        play.readOnly(() -> {
            lines.set(cache.lines(campaign, map.getId()));
            stopping.set(cache.stopping(campaign, map.getId()));
        });

        play.inTransaction(() -> {
            assertThat(cache.lines(campaign, map.getId())).isSameAs(lines.get());
            assertThat(cache.stopping(campaign, map.getId())).isSameAs(stopping.get());
            assertThat(play.copies()).as("no wall is the transaction's to look after").isZero();

            Token moved = tokens.findById(token.getId()).orElseThrow();
            moved.setX(50);
            tokens.save(moved);
            assertThat(cache.lines(campaign, map.getId())).isSameAs(lines.get());
            assertThat(cache.stopping(campaign, map.getId())).isSameAs(stopping.get());
        });
        play.readOnly(() -> {
            assertThat(cache.lines(campaign, map.getId())).as("after the token's move").isSameAs(lines.get());
            assertThat(cache.stopping(campaign, map.getId())).isSameAs(stopping.get());
        });
    }

    @Test
    void aWallAddedOpenedOrRemovedChangesTheLinesAtOnce_inItsTransactionToo_andNotAnotherMaps() {
        AtomicReference<List<Segment>> elsewhereBefore = new AtomicReference<>();
        play.readOnly(() -> elsewhereBefore.set(cache.stopping(campaign, other.getId())));

        play.inTransaction(() -> {
            walls.save(wall(map, 9, WallKind.WALL, false, false));
            assertThat(cache.lines(campaign, map.getId())).contains(line(9)).hasSize(8);
            assertThat(cache.stopping(campaign, map.getId())).contains(line(9)).hasSize(6);

            // Not saved: it is written as the transaction commits, so it counts already.
            walls.findById(door.getId()).orElseThrow().setDoorOpen(true);
            assertThat(cache.stopping(campaign, map.getId())).doesNotContain(line(2)).hasSize(5);
            assertThat(cache.lines(campaign, map.getId())).contains(line(2)).hasSize(8);

            walls.deleteById(wall.getId());
            assertThat(cache.lines(campaign, map.getId())).doesNotContain(line(1)).hasSize(7);
            assertThat(cache.stopping(campaign, map.getId()))
                    .containsExactly(line(4), line(5), line(6), line(9));
            assertThat(cache.stopping(campaign, other.getId())).isSameAs(elsewhereBefore.get());
        });
        play.readOnly(() -> {
            assertThat(cache.lines(campaign, map.getId()))
                    .containsExactly(line(2), line(3), line(4), line(5), line(6), line(7), line(9));
            assertThat(cache.stopping(campaign, map.getId()))
                    .containsExactly(line(4), line(5), line(6), line(9));
            assertThat(cache.stopping(campaign, other.getId())).isSameAs(elsewhereBefore.get());
        });
    }

    /**
     * What the fog keeps of a map's walls lives as long as those walls: a token's move keeps it, a wall's change makes
     * a new one, of that map only, and the one of the walls as committed is not the one of a change not yet committed.
     */
    @Test
    void whatTheFogKeepsOfTheWallsIsKeptUntilAWallOfTheMapChanges() {
        AtomicReference<FogCalculator.Memo> first = new AtomicReference<>();
        AtomicReference<FogCalculator.Memo> elsewhereFirst = new AtomicReference<>();
        play.readOnly(() -> {
            first.set(cache.fogMemo(campaign, map.getId()));
            elsewhereFirst.set(cache.fogMemo(campaign, other.getId()));
            assertThat(cache.fogMemo(campaign, map.getId())).isSameAs(first.get());
            assertThat(cache.committedFogMemo(campaign, map.getId())).isSameAs(first.get());
            assertThat(elsewhereFirst.get()).isNotSameAs(first.get());
        });

        play.inTransaction(() -> {
            Token moved = tokens.findById(token.getId()).orElseThrow();
            moved.setX(50);
            tokens.save(moved);
            assertThat(cache.fogMemo(campaign, map.getId())).isSameAs(first.get());
        });
        play.readOnly(() -> assertThat(cache.committedFogMemo(campaign, map.getId())).isSameAs(first.get()));

        play.inTransaction(() -> {
            walls.save(wall(map, 9, WallKind.WALL, false, false));
            assertThat(cache.fogMemo(campaign, map.getId())).as("of the walls with the new one")
                    .isNotSameAs(first.get());
            assertThat(cache.committedFogMemo(campaign, map.getId())).as("of the walls as committed")
                    .isSameAs(first.get());
            assertThat(cache.fogMemo(campaign, other.getId())).isSameAs(elsewhereFirst.get());
        });
        play.readOnly(() -> {
            assertThat(cache.committedFogMemo(campaign, map.getId())).isNotSameAs(first.get())
                    .isSameAs(cache.fogMemo(campaign, map.getId()));
            assertThat(cache.committedFogMemo(campaign, other.getId())).isSameAs(elsewhereFirst.get());
        });
    }

    @Test
    void aMapThereIsNoneOfHasAMemoOfItsOwnEveryTime() {
        play.readOnly(() -> {
            assertThat(cache.fogMemo(campaign, UUID.randomUUID())).isNotNull()
                    .isNotSameAs(cache.fogMemo(campaign, UUID.randomUUID()));
            assertThat(cache.committedFogMemo(UUID.randomUUID(), map.getId())).isNotNull();
        });
    }

    @Test
    void aTransactionThatFailsLeavesTheLinesAsTheyWere() {
        try {
            play.inTransaction(() -> {
                walls.deleteById(wall.getId());
                assertThat(cache.stopping(campaign, map.getId())).doesNotContain(line(1));
                throw new IllegalStateException("fails");
            });
        } catch (IllegalStateException _) {
            // as meant
        }

        play.readOnly(() -> assertThat(cache.stopping(campaign, map.getId())).contains(line(1)).hasSize(5));
    }

}
