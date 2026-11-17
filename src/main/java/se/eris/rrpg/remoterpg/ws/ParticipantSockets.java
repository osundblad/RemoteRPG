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
 * The open WebSocket connections of each participant, so that a removed player can be cut off: their subscriptions
 * end with the connection, and a new one is refused because their login no longer authenticates (see
 * {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter}).
 */
@Slf4j
@Component
public class ParticipantSockets implements WebSocketHandlerDecoratorFactory {

    /** Sent to a removed participant's connections; the app treats it like any lost connection. */
    static final CloseStatus REMOVED = CloseStatus.POLICY_VIOLATION.withReason("Removed from the game");

    private final ConcurrentMap<UUID, Set<WebSocketSession>> open = new ConcurrentHashMap<>();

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
        Set<WebSocketSession> sessions = open.remove(participantId);
        if (sessions == null) {
            return;
        }
        for (WebSocketSession session : sessions) {
            try {
                session.close(REMOVED);
            } catch (IOException e) {
                log.debug("Could not close the connection of removed participant {}", participantId, e);
            }
        }
    }

    private static UUID participantOf(WebSocketSession session) {
        try {
            ParticipantPrincipal principal = Principals.from(session.getPrincipal());
            return principal.participantId();
        } catch (RuntimeException notLoggedIn) {
            return null;
        }
    }
}
