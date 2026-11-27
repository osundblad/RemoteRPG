package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Whether a WebSocket connection's login still holds. A connection is logged in once, when it opens, so a removal, a
 * block or a change of role made since does not reach it by itself: the connections are closed when that happens, but
 * one opened at the same moment can slip through. Every message a client sends is checked against the participant as
 * it is now (see {@link SubscriptionGuard}), as {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter} does for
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
        GONE
    }

    private record Known(Role role, boolean gone, Instant at) {
    }

    private final ParticipantRepository participants;
    private final UserAccess users;
    private final Clock clock;
    private final ConcurrentMap<UUID, Known> known = new ConcurrentHashMap<>();

    @Autowired
    public ConnectionCheck(ParticipantRepository participants, UserAccess users) {
        this(participants, users, Clock.systemUTC());
    }

    ConnectionCheck(ParticipantRepository participants, UserAccess users, Clock clock) {
        this.participants = participants;
        this.users = users;
        this.clock = clock;
    }

    /** The login checked for a command: what was found within {@link #KEEP}, or the participant as it is now. */
    public Verdict forCommand(ParticipantPrincipal login) {
        Known found = known.get(login.participantId());
        if (found == null || found.at().isBefore(clock.instant().minus(KEEP))) {
            found = load(login.participantId());
        }
        return verdict(login, found);
    }

    /** The login checked against the participant as it is now, for a subscription. */
    public Verdict now(ParticipantPrincipal login) {
        return verdict(login, load(login.participantId()));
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
        Known found = participants.findById(participantId)
                .map(participant -> new Known(participant.getRole(),
                        participant.getUserId() != null && users.isBlocked(participant.getUserId()), clock.instant()))
                .orElseGet(() -> new Known(null, true, clock.instant()));
        known.put(participantId, found);
        return found;
    }

    private static Verdict verdict(ParticipantPrincipal login, Known found) {
        if (found.gone()) {
            return Verdict.GONE;
        }
        return login.isGm() && found.role() != Role.GM ? Verdict.DEMOTED : Verdict.HOLDS;
    }

    /** How many participants are remembered, for tests. */
    int remembered() {
        return known.size();
    }
}
