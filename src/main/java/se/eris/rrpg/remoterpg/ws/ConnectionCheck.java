package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.BrowserLogins;
import se.eris.rrpg.remoterpg.security.LoginDetails;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.security.VisitsEnded;
import se.eris.rrpg.remoterpg.service.Users;

import java.security.Principal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;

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
 * <p>
 * The connection of a superadmin's switch to a campaign ({@link ParticipantPrincipal#visiting}) holds only while the
 * account the superadmin was signed in with as it opened is still a superadmin's, and nobody has signed in on that
 * browser since its login was kept ({@link VisitsEnded}), as a request of it would ({@code CampaignLoginFilter}).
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
         * guest's taken over by a user), or its user no longer exists, and works no more, though the participant's
         * other logins may (see {@link se.eris.rrpg.remoterpg.security.UserAccess}); or it is a superadmin's switch
         * that counts no more.
         */
        ENDED,
        /**
         * The browser has logged out of the campaign, or its HTTP session has ended or been replaced by a sign-in's,
         * since the connection's handshake read it. Found only as a connection opens.
         */
        LOGGED_OUT
    }

    /**
     * What was found of a participant: their role, whether they are gone, their user (or null) and that user's times
     * blocked (null for none, and for a user who no longer exists) and ways to sign in, by their ids.
     */
    private record Known(Role role, boolean gone, UUID userId, Integer timesBlocked, Set<UUID> ways, Instant at) {
    }

    /** Whether an account was a superadmin's, and when that was found. */
    private record Superadmin(boolean is, Instant at) {
    }

    private final UserAccess users;
    private final VisitsEnded visitsEnded;
    private final BrowserLogins logins;
    private final Clock clock;
    private final ConcurrentMap<UUID, Known> known = new ConcurrentHashMap<>();
    /** Counts each time something was forgotten, so that what was looked up before it is not kept after it. */
    private final AtomicLong timesForgotten = new AtomicLong();
    private final ConcurrentMap<Users.Account, Superadmin> superadmins = new ConcurrentHashMap<>();

    @Autowired
    public ConnectionCheck(UserAccess users, VisitsEnded visitsEnded, BrowserLogins logins) {
        this(users, visitsEnded, logins, Clock.systemUTC());
    }

    ConnectionCheck(UserAccess users, VisitsEnded visitsEnded, BrowserLogins logins, Clock clock) {
        this.users = users;
        this.visitsEnded = visitsEnded;
        this.logins = logins;
        this.clock = clock;
    }

    /**
     * The campaign login of a connection's user (its authentication from the handshake, which keeps what the login was
     * kept with: see {@link Principals#keptWithOf}) checked for a command: against what was
     * found within {@link #KEEP}, or the participant as it is now. A connection without a login holds.
     */
    public Verdict forCommand(Principal user) {
        return ofCommand(user, true);
    }

    /**
     * As {@link #forCommand}, for a command that has waited for its campaign's turn: whether a visitor is still a
     * superadmin is asked anew, as not every end of that closes their connections, and so has it forgotten.
     */
    public Verdict inTurn(Principal user) {
        return ofCommand(user, false);
    }

    /** {@code visitKept}: whether what was found of a visitor within {@link #KEEP} will do. */
    private Verdict ofCommand(Principal user, boolean visitKept) {
        ParticipantPrincipal login = Principals.find(user).orElse(null);
        if (login == null) {
            return Verdict.HOLDS;
        }
        Known found = known.get(login.participantId());
        if (found == null || found.at().isBefore(clock.instant().minus(KEEP))) {
            found = load(login.participantId());
        }
        Verdict verdict = verdict(login, Principals.keptWithOf(user), found);
        return verdict == Verdict.HOLDS && login.visiting() && !visitHolds(user, visitKept) ? Verdict.ENDED : verdict;
    }

    /**
     * The campaign login of a connection's user checked against the participant as it is now, for a subscription and
     * a connection just opened. A connection without a login holds.
     */
    public Verdict now(Principal user) {
        return Principals.find(user)
                .map(login -> login.visiting() && !visitHolds(user, false) ? Verdict.ENDED
                        : verdict(login, Principals.keptWithOf(user), load(login.participantId())))
                .orElse(Verdict.HOLDS);
    }

    /**
     * The verdict on a connection as it opens, found now and not remembered: what its first command finds is looked up
     * for it, as for any connection, not taken from this. The browser must still be logged in as well: whoever ends a
     * login closes its connections once the session is saved without it, so one counted in too late for that finds the
     * login gone here ({@link ParticipantSockets} asks once it is counted in).
     */
    public Verdict opening(Principal user) {
        ParticipantPrincipal login = Principals.find(user).orElse(null);
        if (login == null) {
            return Verdict.HOLDS;
        }
        Verdict verdict = login.visiting() && !visitHolds(user, false) ? Verdict.ENDED
                : verdict(login, Principals.keptWithOf(user), lookUp(login.participantId()));
        return verdict == Verdict.HOLDS && !logins.holds(Principals.httpSessionOf(user), login.participantId())
                ? Verdict.LOGGED_OUT : verdict;
    }

    /**
     * Forgets what was found longer ago than {@link #KEEP}, which a command would look up again anyway: so only those
     * who sent a command lately are remembered. One found again meanwhile stays, as it is no longer the old finding.
     */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        Instant old = clock.instant().minus(KEEP);
        known.values().removeIf(found -> found.at().isBefore(old));
        superadmins.values().removeIf(found -> found.at().isBefore(old));
    }

    /**
     * Forgets what was found about the participant: their connections were closed, as something about them changed. Who
     * is a superadmin is forgotten too, of everybody, as a visitor's connection is one of the place they visit.
     */
    public void forget(UUID participantId) {
        timesForgotten.incrementAndGet();
        known.remove(participantId);
        superadmins.clear();
    }

    /**
     * Whether the connection of a superadmin's switch still holds: its handshake's sign-in a superadmin's still (as
     * found within {@link #KEEP} for a command: {@code kept}), and no sign-in on its browser since its login was kept.
     */
    private boolean visitHolds(Principal user, boolean kept) {
        LoginDetails details = Principals.detailsOf(user).orElse(null);
        if (details == null || details.visitor() == null
                || visitsEnded.endedSince(details.httpSessionId(), details.keptAt())) {
            return false;
        }
        Superadmin found = kept ? superadmins.get(details.visitor()) : null;
        if (found == null || found.at().isBefore(clock.instant().minus(KEEP))) {
            long before = timesForgotten.get();
            found = new Superadmin(users.superadmin(details.visitor()), clock.instant());
            superadmins.put(details.visitor(), found);
            if (timesForgotten.get() != before) {
                superadmins.remove(details.visitor(), found); // as in load
            }
        }
        return found.is();
    }

    private Known load(UUID participantId) {
        long before = timesForgotten.get();
        Known found = lookUp(participantId);
        known.put(participantId, found);
        if (timesForgotten.get() != before) {
            // Something changed since it was looked up, maybe this participant: the next command looks again
            known.remove(participantId, found);
        }
        return found;
    }

    private Known lookUp(UUID participantId) {
        return users.participantNow(participantId)
                .map(now -> new Known(now.participant().getRole(), now.blocked(), now.participant().getUserId(),
                        now.timesBlocked(), now.ways(), clock.instant()))
                .orElseGet(() -> new Known(null, true, null, null, Set.of(), clock.instant()));
    }

    private static Verdict verdict(ParticipantPrincipal login, UserAccess.KeptWith kept, Known found) {
        if (found.gone()) {
            return Verdict.GONE;
        }
        if (!UserAccess.counts(found.userId(), found.timesBlocked(), found.ways(), kept)) {
            return Verdict.ENDED;
        }
        return login.isGm() && found.role() != Role.GM ? Verdict.DEMOTED : Verdict.HOLDS;
    }

    /** How many participants are remembered, for tests. */
    int remembered() {
        return known.size();
    }
}
