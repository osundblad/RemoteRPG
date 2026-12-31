package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Rows;
import se.eris.rrpg.remoterpg.store.Stored;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * The people in the campaigns (see {@link PlayRepository}). Their rows are written when a change commits, so a user's
 * campaigns are asked of the database.
 */
@Repository
public class ParticipantRepository extends PlayRepository<Participant> {

    /** SQL on a participant {@code t}: that their campaign is in the trash. */
    private static final String TRASHED =
            "exists (select 1 from game_session g where g.id = t.session_id and g.trashed_at is not null)";
    private static final Comparator<Participant> JOINED = made(Participant::getCreatedAt, Participant::getId);

    public ParticipantRepository(PlayState state) {
        super(state, Kinds.PARTICIPANT);
    }

    /** The participant with this id; none when their campaign is in the trash, so that no login of it works. */
    @Override
    public Optional<Participant> findById(@Nullable UUID id) {
        return super.findById(id).filter(participant -> !inTrash(participant.getSessionId()));
    }

    private boolean inTrash(UUID sessionId) {
        CampaignRows rows = state.current(sessionId, Set.of(Kinds.GAME_SESSION));
        Stored campaign = rows == null ? null : rows.get(Kinds.GAME_SESSION, sessionId);
        return campaign != null && ((Rows.GameSessionRow) campaign.row()).trashedAt() != null;
    }

    public long countBySessionId(UUID sessionId) {
        return countInCampaign(sessionId);
    }

    public List<Participant> findBySessionIdOrderByCreatedAt(UUID sessionId) {
        return inCampaign(sessionId, JOINED);
    }

    /**
     * The participant with this id, as {@link #findById} gives them (none when their campaign is in the trash), whose
     * campaign the database is asked for aside when it is not in memory: reading the campaign may wait for somebody
     * else who reads it, and who waits keeps no connection. The caller's transaction has asked the database nothing yet
     * (see {@link PlayState#aside(Supplier)}).
     */
    public Optional<Participant> findByIdAside(UUID id) {
        return findIn(state.aside(() -> state.campaignOf(kind, id)), id)
                .filter(participant -> !inTrash(participant.getSessionId()));
    }

    /**
     * The participant with this id in the campaign, as {@link #findById} gives them (none when it is in the trash):
     * the database is not asked which campaign they are in, so who waits for the campaign to be read keeps no
     * connection.
     */
    public Optional<Participant> findOutOfTrash(UUID id, UUID sessionId) {
        return findIn(sessionId, id).filter(_ -> !inTrash(sessionId));
    }

    public Optional<Participant> findByIdAndSessionId(UUID id, UUID sessionId) {
        return findIn(sessionId, id);
    }

    public Optional<Participant> findBySessionIdAndRejoinKeyHash(UUID sessionId, String rejoinKeyHash) {
        return sortedWhere(allInCampaign(sessionId), p -> rejoinKeyHash.equals(p.getRejoinKeyHash()), JOINED).stream()
                .findFirst();
    }

    public Optional<Participant> findBySessionIdAndUserId(UUID sessionId, UUID userId) {
        return sortedWhere(allInCampaign(sessionId), p -> userId.equals(p.getUserId()), JOINED).stream().findFirst();
    }

    /**
     * Every campaign's participants, as committed, the first to join first: for the admin's list of campaigns, without
     * reading the campaigns into memory.
     */
    public List<Participant> findAllCommitted() {
        return state.fromDatabase(Kinds.PARTICIPANT, "true order by t.created_at, t.id");
    }

    /** The user's places in campaigns but those in the trash, the newest first, as committed. */
    public List<Participant> findByUserIdOrderByCreatedAtDesc(UUID userId) {
        return placesOf(userId, " and not " + TRASHED);
    }

    /** The user's places in campaigns in the trash, as {@link #findByUserIdOrderByCreatedAtDesc} gives the others. */
    public List<Participant> findInTrashByUserId(UUID userId) {
        return placesOf(userId, " and " + TRASHED);
    }

    /** The user's places in every campaign, in the trash or not: for what holds for all, such as their name. */
    public List<Participant> findAlsoInTrashByUserId(UUID userId) {
        return placesOf(userId, "");
    }

    private List<Participant> placesOf(UUID userId, String which) {
        return state.fromDatabase(Kinds.PARTICIPANT, "t.user_id = ?" + which + " order by t.created_at desc, t.id",
                userId);
    }

    /**
     * The game masters of these campaigns, as committed, the first to join first: for naming them in a list of
     * campaigns, without reading the campaigns into memory.
     */
    public List<Participant> findCommittedGms(Collection<UUID> sessionIds) {
        if (sessionIds.isEmpty()) {
            return List.of();
        }
        return state.fromDatabase(Kinds.PARTICIPANT, "t.session_id in (" + marks(sessionIds) + ") and t.role = 'GM'"
                + " order by t.created_at, t.id", sessionIds.toArray());
    }

    /**
     * The participants with these ids but those of campaigns in the trash, as committed, by id: without reading their
     * campaigns into memory.
     */
    public Map<UUID, Participant> findCommitted(Collection<UUID> ids) {
        return byId(ids, " and not " + TRASHED);
    }

    /** The participants with these ids whose campaigns are in the trash, as {@link #findCommitted} gives the others. */
    public Map<UUID, Participant> findCommittedInTrash(Collection<UUID> ids) {
        return byId(ids, " and " + TRASHED);
    }

    private Map<UUID, Participant> byId(Collection<UUID> ids, String which) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        return state.fromDatabase(Kinds.PARTICIPANT, "t.id in (" + marks(ids) + ")" + which, ids.toArray()).stream()
                .collect(Collectors.toMap(Participant::getId, Function.identity()));
    }

    /** Everybody in these campaigns, the first to join first, as committed, by campaign. */
    public Map<UUID, List<Participant>> findCommittedIn(Collection<UUID> sessionIds) {
        if (sessionIds.isEmpty()) {
            return Map.of();
        }
        return state.fromDatabase(Kinds.PARTICIPANT, "t.session_id in (" + marks(sessionIds)
                + ") order by t.created_at, t.id", sessionIds.toArray()).stream()
                .collect(Collectors.groupingBy(Participant::getSessionId));
    }

    private static String marks(Collection<UUID> ids) {
        return ids.stream().map(_ -> "?").collect(Collectors.joining(", "));
    }
}
