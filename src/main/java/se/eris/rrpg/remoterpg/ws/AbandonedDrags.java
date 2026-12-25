package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;

/**
 * Puts right the drags that ended without their final move: the others were shown the item where the drag took it, but
 * only the final move stores a position, so they would keep showing it where the server never put it (until they
 * reload). Such a drag is ended, and everybody sent where the item is stored, as a finished move is sent, when the
 * connection that dragged closes, and when the drag has sent nothing for {@link #IDLE_MS} (far longer than anybody
 * holds a drag still). It is done in the campaign's turn (see {@link CampaignOrder}), as a command is: for a closed
 * connection on a thread of its own, as whoever closes a connection may have more to close; the sweep runs
 * on the one thread every {@code @Scheduled} task shares, so it does not wait for a turn another holds (a long import,
 * say) but leaves that campaign's drags for its next round.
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
    private final Executor waiting;

    @Autowired
    public AbandonedDrags(UnfinishedDrags drags, StoredPositions positions, BoardEventPublisher publisher,
                          CampaignOrder order) {
        this(drags, positions, publisher, order,
                command -> Thread.ofVirtual().name("abandoned-drags").start(command));
    }

    /** With what runs the work that waits for a campaign's turn, for tests. */
    AbandonedDrags(UnfinishedDrags drags, StoredPositions positions, BoardEventPublisher publisher,
                   CampaignOrder order, Executor waiting) {
        this.waiting = waiting;
        this.drags = drags;
        this.positions = positions;
        this.publisher = publisher;
        this.order = order;
    }

    /**
     * The connection's drags under way end where the items are stored. Not waited for: this runs on the thread that
     * closes the connection, and the campaign's turn may be held for long, while the other connections of somebody
     * blocked are still to be closed.
     */
    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        List<UnfinishedDrags.Drag> left = List.copyOf(drags.from(event.getSessionId()));
        if (left.isEmpty()) {
            return;
        }
        waiting.execute(() -> left.forEach(drag -> {
            order.lock(drag.sessionId());
            putRightInTurn(drag);
        }));
    }

    /** Drags that have sent nothing for long end where the items are stored. */
    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        drags.idleFor(IDLE_MS).forEach(drag -> {
            if (order.tryLock(drag.sessionId())) {
                putRightInTurn(drag);
            }
        });
    }

    /**
     * A move of the participant's drag of the item was refused (the GM paused the players, say): the drag, if one is
     * under way, ends now where the item is stored, rather than after {@link #IDLE_MS}. In the campaign's turn, which
     * the caller holds, as a command does.
     */
    public void refused(UUID participantId, UUID itemId) {
        UnfinishedDrags.Drag drag = drags.stop(participantId, itemId);
        if (drag == null) {
            return;
        }
        BoardEvent stored = positions.settled(drag.sessionId(), drag.mapId(), drag.kind(), drag.itemId());
        if (stored != null) {
            publisher.publish(drag.sessionId(), stored);
        }
    }

    /** Puts the drag right, in the campaign's turn, which the caller took and this ends. */
    private void putRightInTurn(UnfinishedDrags.Drag drag) {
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
