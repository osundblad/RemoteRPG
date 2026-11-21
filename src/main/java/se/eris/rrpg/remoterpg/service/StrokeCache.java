package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;

/**
 * A campaign's drawings, by map in the order they were drawn, their points read once: for the board's snapshot and for
 * what the fog shows or hides of them. The points arrays are shared by every reader and never written to.
 */
@Service
public class StrokeCache extends MapItemsCache<Stroke, StrokeDto> {

    public StrokeCache(PlayState state) {
        super(state, Kinds.STROKE, Comparator.comparing(Stroke::getCreatedAt).thenComparing(Stroke::getId),
                StrokeDto::from);
    }
}
