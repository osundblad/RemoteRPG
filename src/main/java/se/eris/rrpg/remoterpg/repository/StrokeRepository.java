package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Rows.StrokeRow;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The drawings on the campaigns' maps (see {@link MapPlayRepository}). */
@Repository
public class StrokeRepository extends MapPlayRepository<Stroke> {

    private static final Comparator<Stroke> MADE = made(Stroke::getCreatedAt, Stroke::getId);

    public StrokeRepository(PlayState state) {
        super(state, Kinds.STROKE);
    }

    public List<Stroke> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    public List<Stroke> findByMapIdAndAuthorParticipantId(UUID mapId, UUID authorParticipantId) {
        return sortedWhere(allOnMap(mapId), s -> authorParticipantId.equals(s.getAuthorParticipantId()), MADE);
    }

    /** How many of the map's drawings players made, as the transaction under way sees it. */
    public long countByMapIdAndPlayerDrawnTrue(UUID mapId) {
        return countOnMap(mapId, StrokeRow.class, StrokeRow::playerDrawn);
    }
}
