package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.Nullable;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Whether a browser is still logged in to a campaign, by its HTTP session as it is saved now: for a WebSocket
 * connection as it opens, whose handshake read the session a moment before.
 */
@Component
public class BrowserLogins {

    private final FindByIndexNameSessionRepository<? extends Session> sessions;

    public BrowserLogins(FindByIndexNameSessionRepository<? extends Session> sessions) {
        this.sessions = sessions;
    }

    /**
     * Whether the HTTP session holds a campaign login of the participant, whether or not it works. One without a
     * session ({@code httpSessionId} null) is no browser's, which none can have ended.
     */
    public boolean holds(@Nullable String httpSessionId, UUID participantId) {
        if (httpSessionId == null) {
            return true;
        }
        Session session = sessions.findById(httpSessionId);
        return session != null && session.getAttributeNames().contains(SessionLogin.PREFIX + participantId);
    }
}
