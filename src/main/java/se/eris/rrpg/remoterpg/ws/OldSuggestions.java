package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.service.TravelSuggestions;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.List;
import java.util.UUID;

/**
 * Lets go of the routes suggested on travel maps too long ago, and takes them off the boards that are open. It is done
 * in the campaign's turn (see {@link CampaignOrder}), as a command is, so that a route suggested meanwhile stays. The
 * sweep runs on the one thread every {@code @Scheduled} task shares, so it does not wait for a turn another holds but
 * leaves that campaign's routes for its next round.
 */
@Slf4j
@Component
public class OldSuggestions {

    private final TravelSuggestions suggestions;
    private final BoardEventPublisher publisher;
    private final CampaignOrder order;

    public OldSuggestions(TravelSuggestions suggestions, BoardEventPublisher publisher, CampaignOrder order) {
        this.suggestions = suggestions;
        this.publisher = publisher;
        this.order = order;
    }

    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        suggestions.withOld().forEach(old -> {
            if (order.tryLock(old.sessionId())) {
                try {
                    letGo(old.sessionId(), old.mapId());
                } catch (RuntimeException e) {
                    log.warn("Could not tell of the old suggestions let go of on map {}", old.mapId(), e);
                } finally {
                    order.unlock(old.sessionId());
                }
            }
        });
    }

    private void letGo(UUID sessionId, UUID mapId) {
        List<UUID> gone = suggestions.removeOld(mapId);
        if (!gone.isEmpty()) {
            TravelChange change = TravelChange.builder().suggestionsGone(gone).build();
            publisher.publish(sessionId, BoardEvent.travelChanged(mapId, change, change));
        }
    }
}
