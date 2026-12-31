package se.eris.rrpg.remoterpg.ws;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpUpgradeHandler;
import org.apache.tomcat.websocket.server.WsHttpUpgradeHandler;
import org.jspecify.annotations.Nullable;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.standard.StandardWebSocketUpgradeStrategy;
import se.eris.rrpg.remoterpg.security.Principals;

import java.io.IOException;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Turns a request into a WebSocket connection as Spring does, but one whose frames are read at a pace
 * ({@link PacedUpgradeHandler}): Tomcat asks the request for its own handler by class, and is given that one.
 */
public class PacedUpgradeStrategy extends StandardWebSocketUpgradeStrategy {

    /** Whose share the connections without a campaign login have together, which are closed as they open. */
    private static final UUID NOBODY = new UUID(0, 0);

    private final ReadingWork work;

    public PacedUpgradeStrategy(ReadingWork work) {
        this.work = work;
    }

    @Override
    public void upgrade(ServerHttpRequest request, ServerHttpResponse response, @Nullable String protocol,
                        List<WebSocketExtension> extensions, @Nullable Principal user, WebSocketHandler handler,
                        Map<String, Object> attributes) {
        ReadingWork.Share share = Principals.find(user)
                .map(login -> work.share(login.sessionId(), login.participantId()))
                .orElseGet(() -> work.share(NOBODY, NOBODY));
        ReadingPace pace = new ReadingPace(share);
        attributes.put(ReadingPace.ATTRIBUTE, pace); // for who closes the connection
        super.upgrade(new ServletServerHttpRequest(new Paced(getHttpServletRequest(request), pace)),
                response, protocol, extensions, user, handler, attributes);
    }

    private static final class Paced extends HttpServletRequestWrapper {

        private final ReadingPace pace;

        Paced(HttpServletRequest request, ReadingPace pace) {
            super(request);
            this.pace = pace;
        }

        @Override
        public <T extends HttpUpgradeHandler> T upgrade(Class<T> type) throws IOException, ServletException {
            if (type != WsHttpUpgradeHandler.class) {
                throw new ServletException("Not the handler whose reading is paced: " + type.getName());
            }
            PacedUpgradeHandler handler = super.upgrade(PacedUpgradeHandler.class);
            handler.readsAt(pace);
            return type.cast(handler);
        }
    }
}
