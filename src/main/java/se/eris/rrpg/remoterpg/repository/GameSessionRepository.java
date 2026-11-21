package se.eris.rrpg.remoterpg.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The campaigns (see {@link PlayRepository}). Their rows are written when a change commits, so the questions about all
 * campaigns (a join code, the admin's list, the rules naming a table project) go to the database.
 */
@Repository
public class GameSessionRepository extends PlayRepository<GameSession> {

    private final JdbcTemplate jdbc;

    public GameSessionRepository(PlayState state, JdbcTemplate jdbc) {
        super(state, Kinds.GAME_SESSION);
        this.jdbc = jdbc;
    }

    public Optional<GameSession> findByJoinCode(String joinCode) {
        List<UUID> ids = jdbc.queryForList("select id from game_session where join_code = ?", UUID.class, joinCode);
        return ids.isEmpty() ? Optional.empty() : findById(ids.getFirst());
    }

    /** The campaign, to change: a change holds the campaign's turn, so nothing else changes it meanwhile. */
    public Optional<GameSession> findForUpdate(UUID id) {
        return findById(id);
    }

    public boolean existsByJoinCode(String joinCode) {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from game_session where join_code = ?)",
                Boolean.class, joinCode));
    }

    /** Every campaign, the newest first, as committed. */
    public List<GameSession> findAllByOrderByCreatedAtDesc() {
        return state.fromDatabase(Kinds.GAME_SESSION, "true order by t.created_at desc, t.id");
    }

    /** Every campaign, as committed. */
    public List<GameSession> findAll() {
        return state.fromDatabase(Kinds.GAME_SESSION, "true order by t.created_at, t.id");
    }

    public long count() {
        Long count = jdbc.queryForObject("select count(*) from game_session", Long.class);
        return count == null ? 0 : count;
    }

    /**
     * Makes the user the owner of every campaign without one, once the transaction under way commits (it may make the
     * user): each in a transaction of its own, as a change changes one campaign. Gives how many there were.
     */
    public int assignOwnerless(UUID userId) {
        List<UUID> ownerless = jdbc.queryForList("select id from game_session where owner_user_id is null",
                UUID.class);
        if (!ownerless.isEmpty()) {
            state.afterCommit(() -> ownerless.forEach(id -> state.inNewTransaction(() -> findById(id)
                    .filter(campaign -> campaign.getOwnerUserId() == null)
                    .ifPresent(campaign -> campaign.setOwnerUserId(userId)))));
        }
        return ownerless.size();
    }

    /** The campaigns with these ids, as committed, by id: without reading their play state into memory. */
    public Map<UUID, GameSession> findCommitted(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        String marks = ids.stream().map(_ -> "?").collect(Collectors.joining(", "));
        return state.fromDatabase(Kinds.GAME_SESSION, "t.id in (" + marks + ")", ids.toArray()).stream()
                .collect(Collectors.toMap(GameSession::getId, campaign -> campaign));
    }

    /** The campaigns whose rules hold the text (a table project's id), as committed. */
    public List<GameSession> findByRulesContaining(String text) {
        return state.fromDatabase(Kinds.GAME_SESSION, "t.rules like '%' || ? || '%'", text);
    }
}
