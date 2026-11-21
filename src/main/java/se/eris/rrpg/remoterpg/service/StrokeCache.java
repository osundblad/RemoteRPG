package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;

import java.util.Comparator;

/**
 * A campaign's drawings as last saved, by map in the order they were drawn, their points read once: for the board's
 * snapshot and for what the fog shows or hides of them. The points arrays are shared by every reader and never
 * written to.
 */
@Service
public class StrokeCache extends MapItemsCache<Stroke, StrokeDto> {

    public StrokeCache(StrokeRepository strokes, GameSessionRepository sessions,
                       PlatformTransactionManager transactions) {
        super(sessions, transactions, strokes::findBySessionId,
                Comparator.comparing(Stroke::getCreatedAt).thenComparing(Stroke::getId), Stroke::getMapId,
                StrokeDto::from);
    }
}
