package se.eris.rrpg.remoterpg.ws;

import org.springframework.core.annotation.Order;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.UUID;

/**
 * Sends board events on two topics: the game master's topic gets everything, the players' topic only what
 * {@link PlayerFilter} lets through.
 */
@Component
public class BoardEventPublisher {

    private final SimpMessagingTemplate template;
    private final PlayerFilter filter;
    private final FogService fog;

    public BoardEventPublisher(SimpMessagingTemplate template, PlayerFilter filter, FogService fog) {
        this.template = template;
        this.filter = filter;
        this.fog = fog;
    }

    public static String gmTopic(UUID sessionId) {
        return "/topic/session/" + sessionId + "/board/gm";
    }

    public static String playersTopic(UUID sessionId) {
        return "/topic/session/" + sessionId + "/board/players";
    }

    public void publish(UUID sessionId, BoardEvent event) {
        template.convertAndSend(gmTopic(sessionId), event);
        BoardEvent forPlayers = filter.forPlayers(event);
        if (forPlayers != null) {
            template.convertAndSend(playersTopic(sessionId), forPlayers);
        }
    }

    /** Fog changes come with a ready-made event per audience. Sent after the change has been committed. */
    @Order(2)
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onFogChanged(FogChanged changed) {
        if (changed.gm() != null) {
            template.convertAndSend(gmTopic(changed.sessionId()), changed.gm());
        }
        if (changed.players() != null && fog.isRevealed(changed.mapId())) {
            template.convertAndSend(playersTopic(changed.sessionId()), changed.players());
        }
    }
}
