package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.service.TravelSuggestions;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;

/**
 * Lets go of the routes suggested on travel maps too long ago, and takes them off the boards that are open. It is done
 * in the campaign's turn (see {@link CampaignOrder}), as a command is, so that a route suggested meanwhile stays. The
 * sweep runs on the one thread every {@code @Scheduled} task shares, and telling the boards may read a campaign nobody
 * has open from the database: so that is done on a thread of its own, which does not wait for a turn another holds but
 * leaves that campaign's routes for the next round.
 */
@Slf4j
@Component
public class OldSuggestions {

    private final TravelSuggestions suggestions;
    private final BoardEventPublisher publisher;
    private final CampaignOrder order;
    private final Executor telling;

    @Autowired
    public OldSuggestions(TravelSuggestions suggestions, BoardEventPublisher publisher, CampaignOrder order) {
        this(suggestions, publisher, order, command -> Thread.ofVirtual().name("old-suggestions").start(command));
    }

    /** With what runs the work in the campaigns' turns, for tests. */
    OldSuggestions(TravelSuggestions suggestions, BoardEventPublisher publisher, CampaignOrder order,
                   Executor telling) {
        this.telling = telling;
        this.suggestions = suggestions;
        this.publisher = publisher;
        this.order = order;
    }

    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        List<TravelSuggestions.OnMap> withOld = suggestions.withOld();
        if (!withOld.isEmpty()) {
            telling.execute(() -> letGo(withOld));
        }
    }

    private void letGo(List<TravelSuggestions.OnMap> withOld) {
        withOld.forEach(old -> {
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
