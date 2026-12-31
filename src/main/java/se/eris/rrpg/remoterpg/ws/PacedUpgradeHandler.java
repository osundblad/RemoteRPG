package se.eris.rrpg.remoterpg.ws;

import jakarta.websocket.Extension;
import jakarta.websocket.server.ServerEndpointConfig;
import org.apache.tomcat.util.net.AbstractEndpoint.Handler.SocketState;
import org.apache.tomcat.util.net.SocketEvent;
import org.apache.tomcat.websocket.MessagePart;
import org.apache.tomcat.websocket.Transformation;
import org.apache.tomcat.websocket.TransformationResult;
import org.apache.tomcat.websocket.server.WsHandshakeRequest;
import org.apache.tomcat.websocket.server.WsHttpUpgradeHandler;
import org.apache.tomcat.websocket.server.WsServerContainer;
import org.jspecify.annotations.Nullable;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.Map;

/**
 * Tomcat's handler of a WebSocket connection, which reads what the client sends no faster than {@link ReadingPace}
 * says. It counts where Tomcat takes the data of each frame, so that all frames count, also those the app is not handed
 * (such as pings). Made by Tomcat, one for each connection (see {@link PacedUpgradeStrategy}).
 */
public class PacedUpgradeHandler extends WsHttpUpgradeHandler {

    private ReadingPace pace;

    /** Set before Tomcat prepares the connection. */
    void readsAt(ReadingPace pace) {
        this.pace = pace;
    }

    @Override
    public void preInit(ServerEndpointConfig endpoint, WsServerContainer container, WsHandshakeRequest request,
                        List<Extension> extensions, String subProtocol, @Nullable Transformation transformation,
                        Map<String, String> pathParameters, boolean secure) {
        super.preInit(endpoint, container, request, extensions, subProtocol,
                new Paced(transformation, pace), pathParameters, secure);
    }

    /** Something has come from the client, which is read until there is no more, on this thread. */
    @Override
    public SocketState upgradeDispatch(SocketEvent status) {
        if (status != SocketEvent.OPEN_READ) {
            return super.upgradeDispatch(status);
        }
        pace.reads();
        try {
            return super.upgradeDispatch(status);
        } finally {
            pace.ends();
        }
    }

    /**
     * The first of a connection's transformations, which hands everything on to the next: that of compression when the
     * client asked for it, and Tomcat's own last one, which it sets as the next of the first.
     */
    static final class Paced implements Transformation {

        private @Nullable Transformation next;
        private final ReadingPace pace;

        Paced(@Nullable Transformation next, ReadingPace pace) {
            this.next = next;
            this.pace = pace;
        }

        @Override
        public void setNext(Transformation last) {
            if (next == null) {
                next = last;
            } else {
                next.setNext(last);
            }
        }

        @Override
        public TransformationResult getMoreData(byte opCode, boolean fin, int rsv, ByteBuffer dest) throws IOException {
            int before = dest.position();
            TransformationResult result = next.getMoreData(opCode, fin, rsv, dest);
            pace.take(dest.position() - before);
            return result;
        }

        @Override
        public boolean validateRsvBits(int i) {
            return next.validateRsvBits(i);
        }

        @Override
        public @Nullable Extension getExtensionResponse() {
            return next.getExtensionResponse();
        }

        @Override
        public boolean validateRsv(int rsv, byte opCode) {
            return next.validateRsv(rsv, opCode);
        }

        @Override
        public List<MessagePart> sendMessagePart(List<MessagePart> parts) throws IOException {
            return next.sendMessagePart(parts);
        }

        @Override
        public void close() {
            pace.end();
            next.close();
        }
    }
}
