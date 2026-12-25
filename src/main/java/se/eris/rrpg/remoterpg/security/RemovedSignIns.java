package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.RemovedSignIn;

import java.time.Clock;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The browsers signed out because the way they were signed in with was removed from the account, by the id of the HTTP
 * session that ended: a browser that still names it is told why it is signed out. Remembered for
 * {@link SessionLogin#KEPT_LOGGED_IN}, in this server's memory, and empty after a restart: such a browser is then
 * merely signed out.
 */
@Component
public class RemovedSignIns {

    private record Remembered(RemovedSignIn removed, long at) {
    }

    /** How many are remembered at most, so that nobody fills the memory by signing in and removing over and over. */
    static final int MOST = 10_000;

    private final Clock clock;
    private final Map<String, Remembered> bySession = new ConcurrentHashMap<>();

    @Autowired
    public RemovedSignIns() {
        this(Clock.systemUTC());
    }

    RemovedSignIns(Clock clock) {
        this.clock = clock;
    }

    /**
     * The HTTP session has ended, as its way to sign in was removed. Not remembered while {@link #MOST} are: its
     * browser is then signed out without being told why.
     */
    public void ended(String httpSessionId, RemovedSignIn removed) {
        if (bySession.size() < MOST) {
            bySession.put(httpSessionId, new Remembered(removed, clock.millis()));
        }
    }

    /** Why the browser that names the HTTP session is signed out, when it is for this. */
    public @NonNull Optional<RemovedSignIn> of(@Nullable String httpSessionId) {
        return Optional.ofNullable(httpSessionId).map(bySession::get).map(Remembered::removed);
    }

    /** Forgets those from longer ago than a signed-in session is kept unused. */
    @Scheduled(fixedRate = 600_000)
    public void sweep() {
        long old = clock.millis() - SessionLogin.KEPT_LOGGED_IN.toMillis();
        bySession.values().removeIf(remembered -> remembered.at() < old);
    }
}
