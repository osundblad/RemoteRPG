package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The end of a connection as {@link ParticipantSockets} hands it on: once it has begun, none of the connection's
 * messages is handed on, and when it begins while a message is handled, it runs again once that message is done, and
 * no more often than that.
 */
class ParticipantSocketsEndTests {

    private static final TextMessage FRAME = new TextMessage("SEND\ndestination:/app/x\n\n\0");

    private final ConnectionCheck check = mock(ConnectionCheck.class);
    private final WebSocketHandler inner = mock(WebSocketHandler.class);
    private WebSocketHandler handler;
    private WebSocketSession session;

    @BeforeEach
    void openAConnection() throws Exception {
        when(check.opening(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        handler = new ParticipantSockets(check, new WaitingFrames()).decorate(inner);
        session = mock(WebSocketSession.class);
        when(session.getPrincipal()).thenReturn(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
                Role.PLAYER, false));
        when(session.getAttributes()).thenReturn(new ConcurrentHashMap<>());
        when(session.getId()).thenReturn("tab-1");
        when(session.isOpen()).thenReturn(true);
        handler.afterConnectionEstablished(session);
    }

    @Test
    void theMessagesOfAnOpenConnectionAreHandedOn_andEndNothing() throws Exception {
        handler.handleMessage(session, FRAME);
        handler.handleMessage(session, FRAME);

        verify(inner, times(2)).handleMessage(session, FRAME);
        verify(inner, never()).afterConnectionClosed(any(), any());
    }

    /** What the message held after the end may have been handled after it: the end runs again, once. */
    @Test
    void anEndBegunWhileAMessageIsHandledRunsAgainOnceTheMessageIsDone() throws Exception {
        doAnswer(_ -> {
            handler.afterConnectionClosed(session, CloseStatus.PROTOCOL_ERROR);
            return null;
        }).when(inner).handleMessage(session, FRAME);

        handler.handleMessage(session, FRAME);

        verify(inner).afterConnectionClosed(session, CloseStatus.PROTOCOL_ERROR);
        verify(inner).afterConnectionClosed(session, ParticipantSockets.CLOSED_WHILE_HANDLED);
    }

    /**
     * The socket may deliver messages until the client answers its close, however long that takes: none is handed
     * on, and the end runs no more, whether the connection is still reported as open or not.
     */
    @Test
    void noMessageIsHandedOnOnceTheEndHasBegun_andTheEndRunsNoMore() throws Exception {
        handler.afterConnectionClosed(session, CloseStatus.NORMAL);

        for (int i = 0; i < 100; i++) {
            handler.handleMessage(session, FRAME);
        }
        when(session.isOpen()).thenReturn(false);
        for (int i = 0; i < 100; i++) {
            handler.handleMessage(session, FRAME);
        }

        verify(inner, never()).handleMessage(any(), any());
        verify(inner, times(1)).afterConnectionClosed(any(), any());
    }

    /** Messages after one during which the end began are not handed on, and the end runs again only that once. */
    @Test
    void theEndRunsAgainOnceAtMost() throws Exception {
        doAnswer(_ -> {
            handler.afterConnectionClosed(session, CloseStatus.PROTOCOL_ERROR);
            return null;
        }).when(inner).handleMessage(session, FRAME);
        handler.handleMessage(session, FRAME);

        for (int i = 0; i < 100; i++) {
            handler.handleMessage(session, FRAME);
        }

        verify(inner, times(1)).handleMessage(any(), any());
        verify(inner, times(2)).afterConnectionClosed(any(), any());
    }
}
