package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The people in the campaigns (see {@link PlayRepository}). Their rows are written when a change commits, so a user's
 * campaigns are asked of the database.
 */
@Repository
public class ParticipantRepository extends PlayRepository<Participant> {

    private static final Comparator<Participant> JOINED = made(Participant::getCreatedAt, Participant::getId);

    public ParticipantRepository(PlayState state) {
        super(state, Kinds.PARTICIPANT);
    }

    public long countBySessionId(UUID sessionId) {
        return countInCampaign(sessionId);
    }

    public List<Participant> findBySessionIdOrderByCreatedAt(UUID sessionId) {
        return inCampaign(sessionId, JOINED);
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

    /** The user's places in campaigns, the newest first, as committed. */
    public List<Participant> findByUserIdOrderByCreatedAtDesc(UUID userId) {
        return state.fromDatabase(Kinds.PARTICIPANT, "t.user_id = ? order by t.created_at desc, t.id", userId);
    }

    /**
     * The game masters of these campaigns, as committed, the first to join first: for naming them in a list of
     * campaigns, without reading the campaigns into memory.
     */
    public List<Participant> findCommittedGms(Collection<UUID> sessionIds) {
        if (sessionIds.isEmpty()) {
            return List.of();
        }
        String marks = sessionIds.stream().map(_ -> "?").collect(Collectors.joining(", "));
        return state.fromDatabase(Kinds.PARTICIPANT, "t.session_id in (" + marks + ") and t.role = 'GM'"
                + " order by t.created_at, t.id", sessionIds.toArray());
    }

    /** The participants with these ids, as committed, by id: without reading their campaigns into memory. */
    public Map<UUID, Participant> findCommitted(Collection<UUID> ids) {
        return committedById(ids);
    }
}
