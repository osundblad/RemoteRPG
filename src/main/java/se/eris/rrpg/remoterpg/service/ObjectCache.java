package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;

/**
 * A campaign's objects, by map from the bottom of the stack up (the oldest first where they share a place in it), for
 * the board's snapshot and the fog.
 */
@Service
public class ObjectCache extends MapItemsCache<MapObject, MapObjectDto> {

    public ObjectCache(PlayState state) {
        super(state, Kinds.MAP_OBJECT, Comparator.comparingInt(MapObject::getStackOrder)
                .thenComparing(MapObject::getCreatedAt).thenComparing(MapObject::getId), MapObjectDto::from);
    }
}
