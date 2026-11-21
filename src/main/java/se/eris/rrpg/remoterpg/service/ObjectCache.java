package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;

import java.util.Comparator;

/**
 * A campaign's objects as last saved, by map from the bottom of the stack up (the oldest first where they share a place
 * in it), for the board's snapshot and the fog.
 */
@Service
public class ObjectCache extends MapItemsCache<MapObject, MapObjectDto> {

    public ObjectCache(MapObjectRepository objects, GameSessionRepository sessions,
                       PlatformTransactionManager transactions) {
        super(sessions, transactions, objects::findBySessionId,
                Comparator.comparingInt(MapObject::getStackOrder).thenComparing(MapObject::getCreatedAt)
                        .thenComparing(MapObject::getId),
                MapObject::getMapId, MapObjectDto::from);
    }
}
