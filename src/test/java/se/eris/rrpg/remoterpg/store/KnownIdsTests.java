package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.RowCallbackHandler;

import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The ids of a kind's things, in memory and in the database: an id that is nobody's is told without the database,
 * once the kind's ids were read (once); one that is somebody's "may be".
 */
class KnownIdsTests {

    private static final String SET = "wall";
    private static final String COUNT = "select count(*) from wall";
    private static final String IDS = "select id from wall";

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final KnownIds ids = new KnownIds(jdbc);
    private final List<UUID> inDatabase = new ArrayList<>();
    private final List<UUID> inMemory = new ArrayList<>();

    KnownIdsTests() {
        when(jdbc.queryForObject(COUNT, Long.class)).thenAnswer(_ -> (long) inDatabase.size());
        doAnswer(invocation -> {
            RowCallbackHandler handler = invocation.getArgument(1);
            for (UUID id : new ArrayList<>(inDatabase)) {
                ResultSet row = mock(ResultSet.class);
                when(row.getObject(1, UUID.class)).thenReturn(id);
                handler.processRow(row);
            }
            return null;
        }).when(jdbc).query(any(PreparedStatementCreator.class), any(RowCallbackHandler.class));
    }

    private boolean mayExist(UUID id) {
        return ids.mayExist(SET, id, COUNT, IDS, () -> inMemory);
    }

    @Test
    void anIdInTheDatabaseOrInMemoryMayBeSomebodys_anyOtherIsNobodys_andTheTableIsReadOnce() {
        UUID written = UUID.randomUUID();
        UUID unwritten = UUID.randomUUID();
        inDatabase.add(written);
        inDatabase.add(null); // a row without one says nothing
        inMemory.add(unwritten);

        assertThat(mayExist(written)).isTrue();
        assertThat(mayExist(unwritten)).isTrue();
        for (int i = 0; i < 1_000; i++) {
            assertThat(mayExist(UUID.randomUUID())).isFalse();
        }

        verify(jdbc, times(1)).queryForObject(COUNT, Long.class);
        verify(jdbc, times(1)).query(any(PreparedStatementCreator.class), any(RowCallbackHandler.class));
    }

    @Test
    void anIdMadeLaterMayBeSomebodys_alsoOneMadeBeforeTheSetWasEverAskedAbout() {
        UUID early = UUID.randomUUID();
        ids.added(SET, early); // no set yet: it is in memory, where the set finds it when it is filled
        inMemory.add(early);
        UUID later = UUID.randomUUID();
        assertThat(mayExist(later)).isFalse();

        ids.added(SET, later);

        assertThat(mayExist(later)).isTrue();
        assertThat(mayExist(early)).isTrue();
    }

    @Test
    void aDeletedThingsIdIsNobodys_untilAThingIsMadeWithItAgain() {
        UUID id = UUID.randomUUID();
        ids.removed(SET, id); // no set yet: nothing to remember
        inDatabase.add(id);
        assertThat(mayExist(id)).isTrue();

        ids.removed(SET, id);
        assertThat(mayExist(id)).isFalse();
        assertThat(ids.gone(SET)).containsExactly(id);

        ids.added(SET, id);
        assertThat(mayExist(id)).isTrue();
        assertThat(ids.gone(SET)).isEmpty();
        assertThat(ids.gone("another")).isEmpty();
    }

    @Test
    void onlySoManyDeletedIdsAreRemembered_theOthersMayBeSomebodysAgain() {
        UUID first = UUID.randomUUID();
        inDatabase.add(first);
        assertThat(mayExist(first)).isTrue();
        ids.removed(SET, first);

        Stream.generate(UUID::randomUUID).limit(KnownIds.MAX_GONE).forEach(id -> ids.removed(SET, id));

        assertThat(ids.gone(SET)).hasSizeLessThanOrEqualTo(KnownIds.MAX_GONE);
        assertThat(mayExist(first)).as("forgotten: the database is asked, as before").isTrue();
    }

    @Test
    void whenTheIdsCannotBeRead_nothingIsKept_andTheNextTimeReadsThemAgain() {
        UUID written = UUID.randomUUID();
        inDatabase.add(written);
        doThrow(new DataAccessResourceFailureException("no connection")).when(jdbc)
                .query(any(PreparedStatementCreator.class), any(RowCallbackHandler.class));

        assertThatThrownBy(() -> mayExist(UUID.randomUUID())).isInstanceOf(DataAccessResourceFailureException.class);

        doAnswer(invocation -> {
            RowCallbackHandler handler = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getObject(1, UUID.class)).thenReturn(written);
            handler.processRow(row);
            return null;
        }).when(jdbc).query(any(PreparedStatementCreator.class), any(RowCallbackHandler.class));
        assertThat(mayExist(written)).isTrue();
        assertThat(mayExist(UUID.randomUUID())).isFalse();
    }

    @Test
    void ofManyIdsThatAreNobodysHardlyAnyIsTakenForOneThatMayBe() {
        Stream.generate(UUID::randomUUID).limit(50_000).forEach(inDatabase::add);
        assertThat(mayExist(inDatabase.getFirst())).isTrue();
        // As many again made since: the set was sized for those in the database.
        Stream.generate(UUID::randomUUID).limit(50_000).forEach(id -> ids.added(SET, id));

        long taken = Stream.generate(UUID::randomUUID).limit(100_000).filter(this::mayExist).count();

        assertThat(inDatabase).allMatch(this::mayExist);
        assertThat(taken).isLessThan(100);
    }

    /** Ids a client chose to share most of their bits are spread as random ones are. */
    @Test
    void idsThatDifferInOneBitOnlyAreToldApart() {
        for (long i = 0; i < 20_000; i++) {
            inDatabase.add(new UUID(0, i * 2));
        }
        assertThat(mayExist(new UUID(0, 0))).isTrue();

        long taken = Stream.iterate(1L, i -> i + 2).limit(20_000).filter(i -> mayExist(new UUID(0, i))).count();

        assertThat(taken).isLessThan(20);
    }
}
