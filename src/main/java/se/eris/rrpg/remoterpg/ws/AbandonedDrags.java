package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.service.StoredPositions;

/**
 * Puts right the drags that ended without their final move: the others were shown the item where the drag took it, but
 * only the final move stores a position, so they would keep showing it where the server never put it (until they
 * reload). Such a drag is ended, and everybody sent where the item is stored, as a finished move is sent, when the
 * connection that dragged closes, and when the drag has sent nothing for {@link #IDLE_MS} (far longer than anybody
 * holds a drag still). It is done in the campaign's turn (see {@link CampaignOrder}), as a command is.
 */
@Slf4j
@Component
public class AbandonedDrags {

    /** How long a drag may send nothing before it counts as abandoned. */
    static final long IDLE_MS = 30_000;

    private final UnfinishedDrags drags;
    private final StoredPositions positions;
    private final BoardEventPublisher publisher;
    private final CampaignOrder order;

    public AbandonedDrags(UnfinishedDrags drags, StoredPositions positions, BoardEventPublisher publisher,
                          CampaignOrder order) {
        this.drags = drags;
        this.positions = positions;
        this.publisher = publisher;
        this.order = order;
    }

    /** The connection's drags under way end where the items are stored. */
    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        drags.from(event.getSessionId()).forEach(this::putRight);
    }

    /** Drags that have sent nothing for long end where the items are stored. */
    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        drags.idleFor(IDLE_MS).forEach(this::putRight);
    }

    private void putRight(UnfinishedDrags.Drag drag) {
        order.lock(drag.sessionId());
        try {
            // In the campaign's turn: a position or the final move that came meanwhile keeps the drag going
            if (!drags.end(drag)) {
                return;
            }
            BoardEvent stored = positions.settled(drag.sessionId(), drag.mapId(), drag.kind(), drag.itemId());
            if (stored != null) {
                publisher.publish(drag.sessionId(), stored);
            }
        } catch (RuntimeException e) {
            log.warn("Could not put right an abandoned drag of {} {}", drag.kind(), drag.itemId(), e);
        } finally {
            order.unlock(drag.sessionId());
        }
    }
}
