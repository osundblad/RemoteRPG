package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.util.Comparator;

/** A campaign's walls as last saved, by map in the order they were drawn, for the board's snapshot and the fog. */
@Service
public class WallCache extends MapItemsCache<Wall, WallDto> {

    public WallCache(WallRepository walls, GameSessionRepository sessions, PlatformTransactionManager transactions) {
        super(sessions, transactions, walls::findBySessionId,
                Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId), Wall::getMapId, WallDto::from);
    }
}
