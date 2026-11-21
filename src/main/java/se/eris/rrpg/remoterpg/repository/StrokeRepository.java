package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The drawings on the campaigns' maps (see {@link PlayRepository}). */
@Repository
public class StrokeRepository extends PlayRepository<Stroke> {

    private static final Comparator<Stroke> MADE = Comparator.comparing(Stroke::getCreatedAt)
            .thenComparing(Stroke::getId);

    public StrokeRepository(PlayState state) {
        super(state, Kinds.STROKE);
    }

    public List<Stroke> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    public List<Stroke> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }

    public List<Stroke> findByMapIdAndAuthorParticipantId(UUID mapId, UUID authorParticipantId) {
        return where(onMap(mapId, MADE), s -> authorParticipantId.equals(s.getAuthorParticipantId()));
    }

    public long countByMapId(UUID mapId) {
        return countOnMap(mapId);
    }

    public long countByMapIdAndPlayerDrawnTrue(UUID mapId) {
        return onMap(mapId, MADE).stream().filter(Stroke::isPlayerDrawn).count();
    }
}
