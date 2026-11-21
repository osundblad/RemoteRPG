package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The fog of the campaigns' maps, by map id (see {@link PlayRepository}). */
@Repository
public class FogStateRepository extends PlayRepository<FogState> {

    public FogStateRepository(PlayState state) {
        super(state, Kinds.FOG_STATE);
    }
}
