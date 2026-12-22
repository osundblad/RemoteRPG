package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.CombatDto;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

/**
 * The fight on each map as the players last got it. They get only the PCs and NPCs they see in it (see
 * {@link CombatDto#forPlayers}), so it is sent to them again when one comes into their sight or goes out of it (the fog
 * changed, or the token did), and only when it is not what they have: an update that shows them nothing new would tell
 * them that something they do not see had changed. Empty after a restart: the first change on a map with a fight sends
 * it once more.
 */
@Component
public class PlayersFights {

    private final CombatTracker combats;
    private final Map<UUID, CombatDto> sent = new ConcurrentHashMap<>();

    public PlayersFights(CombatTracker combats) {
        this.combats = combats;
    }

    /** Gives {@code send} the players' fight on the map, unless it is what they have already. */
    public void send(UUID mapId, CombatDto fight, Consumer<CombatDto> send) {
        sent.compute(mapId, (_, before) -> {
            if (!fight.equals(before)) {
                send.accept(fight);
            }
            return fight;
        });
    }

    /**
     * Gives {@code send} the fight on the map as the players see it now, as committed, when it is not what they have.
     * One at a time for a map, so the last one sent is the latest.
     */
    public void sendIfChanged(UUID mapId, Consumer<CombatDto> send) {
        sent.compute(mapId, (_, before) -> {
            CombatDto fight = combats.playersFight(mapId).orElse(null);
            if (fight != null && !fight.equals(before)) {
                send.accept(fight);
            }
            return fight;
        });
    }

    /** The campaign's maps with a fight. */
    public List<UUID> on(UUID sessionId) {
        return combats.mapsWithAFight(sessionId);
    }

    /** The players have no fight on the maps any more: it is over, or the map is hidden from them or gone. */
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(sent::remove);
    }
}
