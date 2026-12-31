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

import java.io.IOException;
import java.security.Principal;
import java.util.List;
import java.util.Map;

/**
 * Turns a request into a WebSocket connection as Spring does, but one whose frames are read at a pace
 * ({@link PacedUpgradeHandler}): Tomcat asks the request for its own handler by class, and is given that one.
 */
public class PacedUpgradeStrategy extends StandardWebSocketUpgradeStrategy {

    @Override
    public void upgrade(ServerHttpRequest request, ServerHttpResponse response, @Nullable String protocol,
                        List<WebSocketExtension> extensions, @Nullable Principal user, WebSocketHandler handler,
                        Map<String, Object> attributes) {
        super.upgrade(new ServletServerHttpRequest(new Paced(getHttpServletRequest(request))), response, protocol,
                extensions, user, handler, attributes);
    }

    private static final class Paced extends HttpServletRequestWrapper {

        Paced(HttpServletRequest request) {
            super(request);
        }

        @Override
        public <T extends HttpUpgradeHandler> T upgrade(Class<T> type) throws IOException, ServletException {
            if (type != WsHttpUpgradeHandler.class) {
                throw new ServletException("Not the handler whose reading is paced: " + type.getName());
            }
            return type.cast(super.upgrade(PacedUpgradeHandler.class));
        }
    }
}
