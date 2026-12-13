package se.eris.rrpg.remoterpg.ws;

import org.springframework.boot.actuate.endpoint.annotation.Endpoint;
import org.springframework.boot.actuate.endpoint.annotation.ReadOperation;
import org.springframework.stereotype.Component;

/**
 * The management endpoint "connections": who has the board open now (see {@link ParticipantSockets#connected()}).
 * deploy.sh asks it, through connected.sh, before restarting the server, which would cut those people off for some
 * seconds and lose what the server keeps only in memory, such as Undo. Exposed only where docker-compose.yaml puts the
 * management endpoints on a port of their own that listens on the container's loopback, so never through Caddy.
 */
@Component
@Endpoint(id = "connections")
public class ConnectionsEndpoint {

    private final ParticipantSockets sockets;

    public ConnectionsEndpoint(ParticipantSockets sockets) {
        this.sockets = sockets;
    }

    /** Who has the board open now. */
    @ReadOperation
    public ParticipantSockets.Connected connections() {
        return sockets.connected();
    }
}
