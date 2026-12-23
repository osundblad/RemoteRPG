package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * When the logins of a superadmin's switches to campaigns ended on a browser, by the id its HTTP session had then:
 * somebody signed in there ({@link SignIns#record}). The sign-in takes them out of its own copy of the session, which
 * is written only once it is done, and closes their connections; a request or a WebSocket handshake that read the
 * session just before still holds them. Such a login, kept ({@link SessionLogin.Kept#at}) before its browser's switches
 * ended, counts no more: not for a request ({@link CampaignLoginFilter#current}, and so {@link LetIn} once its body has
 * arrived), nor for a connection (checked as it opens and on its messages, see
 * {@link se.eris.rrpg.remoterpg.ws.ConnectionCheck}).
 * <p>
 * Only a browser where switches ended is remembered, which is a superadmin's, for {@link SessionLogin#KEPT_LOGGED_IN},
 * as long as such a session is kept unused; kept in this server's memory, and empty after a restart, as the requests
 * and connections are (see "One instance" in CLAUDE.md).
 */
@Component
public class VisitsEnded {

    private final Clock clock;
    /** When the switches of each HTTP session ended, in the milliseconds of {@link SessionLogin.Kept#at}. */
    private final Map<String, Long> endedAt = new ConcurrentHashMap<>();

    @Autowired
    public VisitsEnded() {
        this(Clock.systemUTC());
    }

    VisitsEnded(Clock clock) {
        this.clock = clock;
    }

    /** The switches of the HTTP session {@code httpSessionId} have ended now. */
    public void ended(String httpSessionId) {
        endedAt.put(httpSessionId, clock.millis());
    }

    /**
     * Whether the login of a switch, kept at {@code keptAt} in the HTTP session {@code httpSessionId} (null for none),
     * has ended since: the browser's switches ended at that time or later.
     */
    public boolean endedSince(@Nullable String httpSessionId, long keptAt) {
        Long ended = httpSessionId == null ? null : endedAt.get(httpSessionId);
        return ended != null && ended >= keptAt;
    }

    /** Forgets the sessions whose switches ended longer ago than such a session is kept unused. */
    @Scheduled(fixedRate = 600_000)
    public void sweep() {
        long old = clock.millis() - SessionLogin.KEPT_LOGGED_IN.toMillis();
        endedAt.values().removeIf(at -> at < old);
    }

    /** How many sessions are remembered, for the tests. */
    int remembered() {
        return endedAt.size();
    }
}
