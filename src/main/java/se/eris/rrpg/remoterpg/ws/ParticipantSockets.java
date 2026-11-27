package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;

import java.io.IOException;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The open WebSocket connections of each participant, so that they can be closed when something about the participant
 * changes: removed from the campaign, the campaign deleted, or their user blocked ({@link #REMOVED}), where their
 * subscriptions end with the connection and a new one is refused because their login no longer authenticates (see
 * {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter}); their role changed, the tab logged out or the browser
 * signed out ({@link #ROLE_CHANGED}), where the app asks who it is now and connects again.
 */
@Slf4j
@Component
public class ParticipantSockets implements WebSocketHandlerDecoratorFactory {

    /** Sent to a removed participant's connections: the app says they are no longer in the campaign. */
    static final CloseStatus REMOVED = CloseStatus.POLICY_VIOLATION.withReason("Removed from the game");
    /** Sent when a participant's role changed: the app asks who it is again and reconnects in the new role. */
    public static final CloseStatus ROLE_CHANGED = new CloseStatus(4001, "Your role changed");

    private final ConcurrentMap<UUID, Set<WebSocketSession>> open = new ConcurrentHashMap<>();
    private final ConnectionCheck check;

    public ParticipantSockets(ConnectionCheck check) {
        this.check = check;
    }

    @Override
    public WebSocketHandler decorate(WebSocketHandler handler) {
        return new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                UUID participantId = participantOf(session);
                if (participantId != null) {
                    open.computeIfAbsent(participantId, _ -> ConcurrentHashMap.newKeySet()).add(session);
                }
                super.afterConnectionEstablished(session);
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
                UUID participantId = participantOf(session);
                if (participantId != null) {
                    open.computeIfPresent(participantId, (_, sessions) -> {
                        sessions.remove(session);
                        return sessions.isEmpty() ? null : sessions;
                    });
                }
                super.afterConnectionClosed(session, status);
            }
        };
    }

    /** Closes every open connection of the participant, e.g. when the GM removes them from the game. */
    public void close(UUID participantId) {
        close(participantId, REMOVED);
    }

    /** Closes every open connection of the participant with the status, e.g. {@link #ROLE_CHANGED}. */
    public void close(UUID participantId, CloseStatus status) {
        // Something about the participant changed: their next message is checked against how they are now
        check.forget(participantId);
        Set<WebSocketSession> sessions = open.remove(participantId);
        if (sessions == null) {
            return;
        }
        for (WebSocketSession session : sessions) {
            try {
                session.close(status);
            } catch (IOException | RuntimeException e) {
                log.debug("Could not close a connection of participant {}", participantId, e);
            }
        }
    }

    private static UUID participantOf(WebSocketSession session) {
        return Principals.find(session.getPrincipal()).map(ParticipantPrincipal::participantId).orElse(null);
    }
}
