package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.security.Principal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Whether a WebSocket connection's login still holds. A connection is logged in once, when it opens, so a removal, a
 * block or a change of role made since does not reach it by itself: the connections are closed when that happens, but
 * one opened at the same moment can slip through. Every message a client sends is checked against the participant as
 * it is now (see {@link InboundGuard}), as {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter} does for
 * each HTTP request.
 * <p>
 * Subscribing, which decides what a connection hears from then on, is always checked against the participant as
 * the play state has them now, and the user's block in the database. Commands
 * are many (a drag sends several a second), so what was found is kept for {@link #KEEP}; closing a participant's
 * connections forgets it (see {@link ParticipantSockets}), and so does the {@link #sweep} once it is older than that,
 * so everybody who ever sent a command is not remembered until a restart.
 */
@Component
public class ConnectionCheck {

    /** How long a commands' check is kept. */
    static final Duration KEEP = Duration.ofSeconds(3);

    /** What a login is now. */
    public enum Verdict {
        /** As it was: the participant is there, with at least the rights the login has. */
        HOLDS,
        /** The login is a game master's, but the participant is a player now. */
        DEMOTED,
        /** The participant was removed or the campaign deleted, or their user is blocked. */
        GONE,
        /**
         * The login is from before its user was last blocked, or from before the place became somebody else's (a
         * guest's taken over by a user), and works no more, though the participant's other logins may (see
         * {@link se.eris.rrpg.remoterpg.security.UserAccess}).
         */
        ENDED
    }

    /**
     * What was found of a participant: their role, whether they are gone, their user (or null) and that user's times
     * blocked (or null).
     */
    private record Known(Role role, boolean gone, UUID userId, Integer timesBlocked, Instant at) {
    }

    private final UserAccess users;
    private final Clock clock;
    private final ConcurrentMap<UUID, Known> known = new ConcurrentHashMap<>();

    @Autowired
    public ConnectionCheck(UserAccess users) {
        this(users, Clock.systemUTC());
    }

    ConnectionCheck(UserAccess users, Clock clock) {
        this.users = users;
        this.clock = clock;
    }

    /**
     * The campaign login of a connection's user (its authentication from the handshake, which keeps what the login was
     * kept with: see {@link Principals#keptWithOf}) checked for a command: against what was
     * found within {@link #KEEP}, or the participant as it is now. A connection without a login holds.
     */
    public Verdict forCommand(Principal user) {
        ParticipantPrincipal login = Principals.find(user).orElse(null);
        if (login == null) {
            return Verdict.HOLDS;
        }
        Known found = known.get(login.participantId());
        if (found == null || found.at().isBefore(clock.instant().minus(KEEP))) {
            found = load(login.participantId());
        }
        return verdict(login, Principals.keptWithOf(user), found);
    }

    /**
     * The campaign login of a connection's user checked against the participant as it is now, for a subscription and
     * a connection just opened. A connection without a login holds.
     */
    public Verdict now(Principal user) {
        return Principals.find(user)
                .map(login -> verdict(login, Principals.keptWithOf(user), load(login.participantId())))
                .orElse(Verdict.HOLDS);
    }

    /**
     * The verdict on a connection as it opens, found now and not remembered: what its first command finds is looked up
     * for it, as for any connection, not taken from this.
     */
    public Verdict opening(Principal user) {
        return Principals.find(user)
                .map(login -> verdict(login, Principals.keptWithOf(user), lookUp(login.participantId())))
                .orElse(Verdict.HOLDS);
    }

    /**
     * Forgets what was found longer ago than {@link #KEEP}, which a command would look up again anyway: so only those
     * who sent a command lately are remembered. One found again meanwhile stays, as it is no longer the old finding.
     */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        Instant old = clock.instant().minus(KEEP);
        known.values().removeIf(found -> found.at().isBefore(old));
    }

    /** Forgets what was found about the participant: their connections were closed, as something about them changed. */
    public void forget(UUID participantId) {
        known.remove(participantId);
    }

    private Known load(UUID participantId) {
        Known found = lookUp(participantId);
        known.put(participantId, found);
        return found;
    }

    private Known lookUp(UUID participantId) {
        return users.participantNow(participantId)
                .map(now -> new Known(now.participant().getRole(), now.blocked(), now.participant().getUserId(),
                        now.timesBlocked(), clock.instant()))
                .orElseGet(() -> new Known(null, true, null, null, clock.instant()));
    }

    private static Verdict verdict(ParticipantPrincipal login, UserAccess.KeptWith kept, Known found) {
        if (found.gone()) {
            return Verdict.GONE;
        }
        if (!Objects.equals(found.userId(), kept.userId())
                || found.timesBlocked() != null && found.timesBlocked() != kept.timesBlocked()) {
            return Verdict.ENDED;
        }
        return login.isGm() && found.role() != Role.GM ? Verdict.DEMOTED : Verdict.HOLDS;
    }

    /** How many participants are remembered, for tests. */
    int remembered() {
        return known.size();
    }
}
