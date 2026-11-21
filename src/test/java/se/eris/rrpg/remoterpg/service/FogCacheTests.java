package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/** What the players know of a map is cached; a change that commits while it is being loaded must not be lost. */
class FogCacheTests {

    private final GameMapRepository maps = mock(GameMapRepository.class);
    private final FogStateRepository states = mock(FogStateRepository.class);
    private final FogService fog = new FogService(maps, states, mock(WallRepository.class),
            mock(TokenRepository.class), mock(StrokeRepository.class), mock(MapObjectRepository.class),
            mock(ApplicationEventPublisher.class), mock(PlatformTransactionManager.class), Runnable::run,
            new BoardCaches(mock(TokenCache.class), mock(WallCache.class), mock(ObjectCache.class),
                    mock(StrokeCache.class), mock(NoteCache.class)), mock(JdbcTemplate.class));
    private final GameMap map = new GameMap(UUID.randomUUID(), "Town", 0, true);

    private void committed() {
        fog.invalidate(new FogChanged(map.getSessionId(), map.getId(), null, null));
    }

    @Test
    void whatWasLoadedWhileAChangeCommittedIsNotKept() {
        // The map is read as revealed; before the reader stores it, the GM's hiding commits.
        when(maps.findById(map.getId())).thenAnswer(_ -> {
            GameMap read = new GameMap(map.getSessionId(), "Town", 0, true);
            map.setRevealed(false);
            committed();
            return Optional.of(read);
        }).thenAnswer(_ -> Optional.of(map));

        assertThat(fog.isRevealed(map.getId())).isTrue(); // the reader's own answer is what it read
        assertThat(fog.isRevealed(map.getId())).isFalse(); // but the next one loads the change
    }

    @Test
    void whatWasLoadedWithNoChangeMeanwhileIsKept() {
        when(maps.findById(map.getId())).thenReturn(Optional.of(map));

        assertThat(fog.isRevealed(map.getId())).isTrue();
        map.setRevealed(false); // not committed: the cache still answers
        assertThat(fog.isRevealed(map.getId())).isTrue();

        committed();
        assertThat(fog.isRevealed(map.getId())).isFalse();
    }

    /** A map id that is no map is not kept: clients send map ids, and made-up ones would fill the cache. */
    @Test
    void aMapThatDoesNotExistIsNotKept() {
        UUID madeUp = UUID.randomUUID();
        when(maps.findById(madeUp)).thenReturn(Optional.empty());

        assertThat(fog.isRevealed(madeUp)).isFalse();
        assertThat(fog.isRevealed(madeUp)).isFalse();

        verify(maps, times(2)).findById(madeUp);
    }

    /** What a recalculation computed, for the cache: hidden map, as the cache would then know it. */
    private FogChanged recalculated(long changesBefore) {
        return new FogChanged(map.getSessionId(), map.getId(), null, null,
                new FogService.Fresh(FogContext.disabled(), false, true, changesBefore, 7));
    }

    @Test
    void whatARecalculationComputedIsKept_notReadBack() {
        fog.invalidate(recalculated(0));

        assertThat(fog.isRevealed(map.getId())).isFalse();
        assertThat(fog.stateTurnsHidden(map.getId())).isTrue();
        verify(maps, never()).findById(map.getId());
    }

    @Test
    void whatARecalculationComputedIsNotKept_whenAnotherChangeCommittedSinceItBegan() {
        when(maps.findById(map.getId())).thenReturn(Optional.of(map));
        // The recalculation began with no change counted; the GM's hiding committed before it did.
        map.setRevealed(false);
        committed();

        fog.invalidate(new FogChanged(map.getSessionId(), map.getId(), null, null,
                new FogService.Fresh(FogContext.disabled(), true, true, 0, 7)));

        // Read again, with the hiding in it, rather than the recalculation's "revealed".
        assertThat(fog.isRevealed(map.getId())).isFalse();
        verify(maps).findById(map.getId());
    }

    /** A map with fog whose recalculation, write {@code version} of its fog state, the cache keeps. */
    private FogContext recalculatedWithFog(long version) {
        map.setFogEnabled(true);
        when(maps.findById(map.getId())).thenReturn(Optional.of(map));
        FogContext computed = new FogContext(true, FogGrid.empty(0, 0, 700, 700), FogGrid.empty(0, 0, 700, 700),
                SeenWalls.none(), "");
        fog.invalidate(new FogChanged(map.getSessionId(), map.getId(), null, null,
                new FogService.Fresh(computed, true, false, 0, version)));
        return computed;
    }

    @Test
    void theFogTurnTakesTheCachedFog_whenItIsTheWriteThatIsStored() {
        FogContext computed = recalculatedWithFog(7);
        when(states.versionOf(map.getId())).thenReturn(Optional.of(7L));

        assertThat(fog.lockedContext(map.getId())).isSameAs(computed);
        verify(maps).lockForFog(map.getId());
        verify(states, never()).findById(map.getId());
    }

    /**
     * The turn is free once the last change commits, a moment before the cache learns of it: a newer write is
     * stored, and read.
     */
    @Test
    void theFogTurnReadsWhatIsStored_whenTheCacheIsAWriteBehind() {
        FogContext computed = recalculatedWithFog(7);
        when(states.versionOf(map.getId())).thenReturn(Optional.of(8L));

        assertThat(fog.lockedContext(map.getId())).isNotSameAs(computed);
        verify(states).findById(map.getId());
    }

    @Test
    void theFogTurnReadsWhatIsStored_whenNothingIs() {
        FogContext computed = recalculatedWithFog(7);
        when(states.versionOf(map.getId())).thenReturn(Optional.empty());

        assertThat(fog.lockedContext(map.getId())).isNotSameAs(computed);
        verify(states).findById(map.getId());
    }

    @Test
    void theFogTurnIgnoresTheCache_whenTheMapHasNoFogNow() {
        recalculatedWithFog(7);
        map.setFogEnabled(false);

        assertThat(fog.lockedContext(map.getId()).enabled()).isFalse();
        verify(states, never()).versionOf(map.getId());
    }

    /** Runs {@code work} as in a transaction, and commits it: what was to happen after the commit happens. */
    private static void inTransaction(Runnable work) {
        TransactionSynchronizationManager.initSynchronization();
        try {
            work.run();
            TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void aMapReadWhileItsDeletionWasUnderWayIsForgottenOnceTheDeletionCommits() {
        when(maps.findById(map.getId())).thenReturn(Optional.of(map));

        inTransaction(() -> {
            fog.removeMaps(List.of(map.getId()));
            // Not deleted yet for anybody else, who reads it and keeps it
            assertThat(fog.isRevealed(map.getId())).isTrue();
            when(maps.findById(map.getId())).thenReturn(Optional.empty());
        });

        assertThat(fog.isRevealed(map.getId())).isFalse();
    }

    @Test
    void aMapDeletedWhileItWasBeingLoadedIsNotKept() {
        // Read before the deletion commits, kept after it has
        when(maps.findById(map.getId())).thenAnswer(_ -> {
            fog.removeMaps(List.of(map.getId()));
            return Optional.of(map);
        }).thenReturn(Optional.empty());

        assertThat(fog.isRevealed(map.getId())).isTrue(); // the reader's own answer is what it read
        assertThat(fog.isRevealed(map.getId())).isFalse();
    }

    @Test
    void aDeletedMapLeavesNoCountBehind() {
        committed();
        committed();
        assertThat(fog.counted()).isEqualTo(1);

        fog.removeMaps(List.of(map.getId()));

        assertThat(fog.counted()).isZero();
    }

    /** Its count is dropped but it never comes back to a value it had, which a load under way compares with. */
    @Test
    void aMapThatChangedBeforeItWasDeletedIsNotKeptWhenLoadedAcrossTheDeletion() {
        committed(); // the map's own count is 1
        when(maps.findById(map.getId())).thenAnswer(_ -> {
            fog.removeMaps(List.of(map.getId()));
            committed(); // a late change of it, counted again from nothing
            return Optional.of(map);
        }).thenReturn(Optional.empty());

        assertThat(fog.isRevealed(map.getId())).isTrue();
        assertThat(fog.isRevealed(map.getId())).isFalse();
    }
}
