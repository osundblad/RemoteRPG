package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The campaigns (see {@link PlayRepository}). Their rows are written when a change commits, so the questions about all
 * campaigns (a join code, the admin's list, the rules naming a table project) go to the database.
 */
@Repository
public class GameSessionRepository extends PlayRepository<GameSession> {

    /** The campaign in the trash that is being read on this thread, see {@link #readingFromTrash}. */
    private static final ScopedValue<UUID> READ_FROM_TRASH = ScopedValue.newInstance();
    /** SQL on a campaign {@code t}: that it is not in the trash. */
    private static final String LIVE = "t.trashed_at is null";

    private final JdbcTemplate jdbc;

    public GameSessionRepository(PlayState state, JdbcTemplate jdbc) {
        super(state, Kinds.GAME_SESSION);
        this.jdbc = jdbc;
    }

    /** The campaign with this id; none when it is in the trash, where nothing reaches it but what asks for the trash. */
    @Override
    public Optional<GameSession> findById(@Nullable UUID id) {
        return findAlsoInTrash(id).filter(campaign -> campaign.getTrashedAt() == null
                || READ_FROM_TRASH.isBound() && READ_FROM_TRASH.get().equals(id));
    }

    /**
     * Reads the campaign as if it were not in the trash, for the one download of it from there: while {@code read}
     * runs, on its thread, {@link #findById} finds this campaign, and no other in the trash.
     */
    public <X extends Throwable> void readingFromTrash(UUID id, ScopedValue.CallableOp<Void, X> read) throws X {
        ScopedValue.where(READ_FROM_TRASH, id).call(read);
    }

    /** The deleted campaign with this id, while it is in the trash. */
    public Optional<GameSession> findInTrash(UUID id) {
        return findAlsoInTrash(id).filter(campaign -> campaign.getTrashedAt() != null);
    }

    /** The campaign with this id, in the trash or not: for what takes a campaign away for good. */
    public Optional<GameSession> findAlsoInTrash(@Nullable UUID id) {
        return super.findById(id);
    }

    /** The campaign with this id, which a request names; 404 "Session not found" when there is none. */
    public @NonNull GameSession require(UUID id) {
        return findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found"));
    }

    /**
     * The campaign with this join code, as committed. Its id is asked for aside: reading the campaign may wait for
     * somebody else who reads it into memory, and who waits keeps no connection to the database, which that one needs.
     * So the caller's transaction has asked the database nothing yet (see {@link PlayState#aside(Supplier)}).
     */
    public Optional<GameSession> findByJoinCode(String joinCode) {
        List<UUID> ids = state.aside(() -> jdbc.queryForList("select id from game_session where join_code = ?",
                UUID.class, joinCode));
        // Not findById, which would ask the database which campaign the id is of, and keep a connection from then on
        return ids.isEmpty() ? Optional.empty()
                : findIn(ids.getFirst(), ids.getFirst()).filter(campaign -> campaign.getTrashedAt() == null);
    }

    /** Whether a campaign has the join code, one in the trash too: restored, it has the code it had. */
    public boolean existsByJoinCode(String joinCode) {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from game_session where join_code = ?)",
                Boolean.class, joinCode));
    }

    /** Every campaign but those in the trash, the newest first, as committed. */
    public List<GameSession> findAllByOrderByCreatedAtDesc() {
        return state.fromDatabase(Kinds.GAME_SESSION, LIVE + " order by t.created_at desc, t.id");
    }

    /** Every campaign, those in the trash too, as committed. */
    public List<GameSession> findAll() {
        return state.fromDatabase(Kinds.GAME_SESSION, "true order by t.created_at, t.id");
    }

    public long count() {
        Long count = jdbc.queryForObject("select count(*) from game_session", Long.class);
        return count == null ? 0 : count;
    }

    /** How many campaigns nobody owns, but those in the trash, as committed: an owner is written at once. */
    public long countOwnerless() {
        Long count = jdbc.queryForObject(
                "select count(*) from game_session where owner_user_id is null and trashed_at is null", Long.class);
        return count == null ? 0 : count;
    }

    /**
     * The campaigns with these ids but those in the trash, as committed, by id: without reading their play state into
     * memory.
     */
    public Map<UUID, GameSession> findCommitted(Collection<UUID> ids) {
        Map<UUID, GameSession> found = new HashMap<>(committedById(ids));
        found.values().removeIf(campaign -> campaign.getTrashedAt() != null);
        return found;
    }

    /** Those of the campaigns with these ids that are in the trash, as {@link #findCommitted} gives the others. */
    public Map<UUID, GameSession> findCommittedInTrash(Collection<UUID> ids) {
        Map<UUID, GameSession> found = new HashMap<>(committedById(ids));
        found.values().removeIf(campaign -> campaign.getTrashedAt() == null);
        return found;
    }

    /** The campaigns in the trash, the latest deleted first, as committed. */
    public List<GameSession> findAllInTrash() {
        return state.fromDatabase(Kinds.GAME_SESSION, "t.trashed_at is not null order by t.trashed_at desc, t.id");
    }

    /** The ids of the campaigns deleted before the time, which have been in the trash since. */
    public List<UUID> findIdsTrashedBefore(Instant before) {
        return jdbc.queryForList("select id from game_session where trashed_at < ? order by trashed_at, id", UUID.class,
                Timestamp.from(before));
    }

    /** The campaigns the user owns, those in the trash too, the oldest first, as committed. */
    public List<GameSession> findByOwnerUserId(UUID userId) {
        return state.fromDatabase(Kinds.GAME_SESSION, "t.owner_user_id = ? order by t.created_at, t.id", userId);
    }

    /** The campaigns whose rules hold the text (a table project's id) but those in the trash, as committed. */
    public List<GameSession> findByRulesContaining(String text) {
        return state.fromDatabase(Kinds.GAME_SESSION, LIVE + " and t.rules like '%' || ? || '%'", text);
    }
}
