package se.eris.rrpg.remoterpg.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** The maps of the campaigns (see {@link PlayRepository}). */
@Repository
public class GameMapRepository extends PlayRepository<GameMap> {

    /** In the game master's order, then in the order they were made in. */
    private static final Comparator<GameMap> SORTED = stacked(GameMap::getSortOrder, GameMap::getCreatedAt,
            GameMap::getId);

    private final JdbcTemplate jdbc;

    public GameMapRepository(PlayState state, JdbcTemplate jdbc) {
        super(state, Kinds.GAME_MAP);
        this.jdbc = jdbc;
    }

    public List<GameMap> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }

    public Optional<GameMap> findByIdAndSessionId(UUID id, UUID sessionId) {
        return findIn(sessionId, id);
    }

    public List<GameMap> findBySessionIdAndMapImageId(UUID sessionId, UUID mapImageId) {
        return sortedWhere(allInCampaign(sessionId), m -> mapImageId.equals(m.getMapImageId()), SORTED);
    }

    public long countBySessionId(UUID sessionId) {
        return countInCampaign(sessionId);
    }

    /** How many maps each campaign has, as committed: without reading the campaigns into memory. */
    public Map<UUID, Long> countCommittedBySession() {
        Map<UUID, Long> counts = new HashMap<>();
        jdbc.query("select session_id, count(*) from game_map group by session_id",
                rs -> {
                    counts.put(rs.getObject(1, UUID.class), rs.getLong(2));
                });
        return counts;
    }
}
