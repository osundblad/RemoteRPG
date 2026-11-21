package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The caches of a campaign's walls and objects: by map, in the order the board draws them, read once. */
class WallAndObjectCacheTests {

    private final WallRepository walls = mock(WallRepository.class);
    private final MapObjectRepository objects = mock(MapObjectRepository.class);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final WallCache wallCache = new WallCache(walls, sessions, transactions);
    private final ObjectCache objectCache = new ObjectCache(objects, sessions, transactions);

    private final UUID campaign = UUID.randomUUID();
    private final UUID cellar = UUID.randomUUID();
    private final UUID hall = UUID.randomUUID();

    {
        when(sessions.existsById(campaign)).thenReturn(true);
    }

    private Wall wall(UUID map, int second) {
        Wall wall = new Wall(campaign, map, second, 0, second, 100, WallKind.WALL);
        wall.setCreatedAt(Instant.parse("2026-01-01T10:00:00Z").plusSeconds(second));
        return wall;
    }

    private MapObject object(UUID map, String name, int stackOrder, int second) {
        MapObject object = new MapObject(campaign, map, name, UUID.randomUUID(), 0, 0, 1, 1, stackOrder);
        object.setCreatedAt(Instant.parse("2026-01-01T10:00:00Z").plusSeconds(second));
        return object;
    }

    @Test
    void wallsAreKeptByMapInTheOrderDrawn_readOnce() {
        Wall second = wall(cellar, 2);
        Wall first = wall(cellar, 1);
        Wall elsewhere = wall(hall, 3);
        when(walls.findBySessionId(campaign)).thenReturn(List.of(second, elsewhere, first));

        assertThat(wallCache.onMap(campaign, cellar)).extracting(WallDto::id)
                .containsExactly(first.getId(), second.getId());
        assertThat(wallCache.committedOnMap(campaign, hall)).extracting(WallDto::id).containsExactly(elsewhere.getId());
        assertThat(wallCache.onMap(campaign, UUID.randomUUID())).isEmpty();
        assertThat(wallCache.loads()).isOne();
    }

    @Test
    void objectsAreKeptByMapFromTheBottomOfTheStackUp_theOldestFirstWhereTheyShareAPlace() {
        when(objects.findBySessionId(campaign)).thenReturn(List.of(object(cellar, "Lamp", 2, 0),
                object(cellar, "Chest", 1, 5), object(cellar, "Rug", 1, 1), object(hall, "Cart", 0, 0)));

        assertThat(objectCache.onMap(campaign, cellar)).extracting(MapObjectDto::name)
                .containsExactly("Rug", "Chest", "Lamp");
        assertThat(objectCache.committedOnMap(campaign, hall)).extracting(MapObjectDto::name).containsExactly("Cart");
        assertThat(objectCache.loads()).isOne();
    }

    @Test
    void aCampaignThereIsNoneOfHasNothing() {
        UUID none = UUID.randomUUID();
        assertThat(wallCache.onMap(none, cellar)).isEmpty();
        assertThat(objectCache.onMap(none, cellar)).isEmpty();
        assertThat(wallCache.loads()).isZero();
        assertThat(objectCache.loads()).isZero();
    }
}
