package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.security.BrowserLogins;

import java.util.HashSet;
import java.util.Set;

/**
 * Closes the board connections whose campaign login is gone from its HTTP session without anybody ending it, as when
 * the session ran out under an open board: whoever uses the browser next would otherwise leave it hearing the campaign.
 * A login that somebody ends closes its connections at once, not here.
 */
@Slf4j
@Component
class LoginsEnded {

    private final ParticipantSockets sockets;
    private final BrowserLogins logins;
    /**
     * The logins found gone the last time. Only one gone twice in a row closes: a browser being moved to a new session
     * opens its connections again by itself, with its new cookie.
     */
    private Set<ParticipantSockets.OpenLogin> gone = Set.of();

    LoginsEnded(ParticipantSockets sockets, BrowserLogins logins) {
        this.sockets = sockets;
        this.logins = logins;
    }

    /** Looks for them; a database that fails is asked again the next time, as nothing is known of any login then. */
    @Scheduled(fixedDelay = 60_000)
    synchronized void sweep() {
        Set<ParticipantSockets.OpenLogin> now = new HashSet<>();
        try {
            for (ParticipantSockets.OpenLogin login : sockets.openLogins()) {
                if (!logins.holds(login.httpSessionId(), login.participantId())) {
                    now.add(login);
                }
            }
        } catch (RuntimeException e) {
            log.debug("Whether the boards' logins still stand could not be asked", e);
            return;
        }
        now.stream().filter(gone::contains)
                .forEach(login -> sockets.closeLogin(login.httpSessionId(), login.participantId()));
        gone = now;
    }
}
