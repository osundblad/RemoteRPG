package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.GmView;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Players asking to follow the game master's view, and the game master sharing it: who is waiting, per campaign, so
 * the GM's answer reaches exactly them, and how often the GM is nudged. Kept in this server's memory (see "One
 * instance" in CLAUDE.md).
 */
@Component
public class GmViewRequests {

    /** The game master is not pestered more than this often by players asking to follow their view. */
    static final long REQUEST_INTERVAL_MS = 1000;

    /** How long a campaign's last ask is remembered, and so who waits there for a view the GM never shares. */
    static final long FORGET_AFTER_MS = 60_000;

    private final FogService fog;
    private final BoardEventPublisher publisher;

    /** When the game master was last asked for their view, per campaign, so the ask stays at most once a second. */
    private final MinInterval<UUID> nudges;

    /** Who is waiting to follow the GM's view, per campaign. The GM's next answer goes to exactly these players. */
    private final ConcurrentMap<UUID, Set<UUID>> waiting = new ConcurrentHashMap<>();

    @Autowired
    public GmViewRequests(FogService fog, BoardEventPublisher publisher) {
        this(fog, publisher, System::currentTimeMillis);
    }

    GmViewRequests(FogService fog, BoardEventPublisher publisher, LongSupplier clock) {
        this.fog = fog;
        this.publisher = publisher;
        this.nudges = new MinInterval<>(REQUEST_INTERVAL_MS, clock);
    }

    /**
     * A member of the campaign asks where the game master is looking. The asker is remembered so the GM's answer
     * reaches only them; the GM is nudged at most once a second per campaign, so a flurry of asks is a single prompt.
     */
    public void request(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireMember(actor, sessionId);
        // Remember the asker even when the GM is not nudged again, so they still get the next shared view.
        waiting.computeIfAbsent(sessionId, _ -> ConcurrentHashMap.newKeySet()).add(actor.participantId());
        if (nudges.allow(sessionId)) {
            publisher.toGm(sessionId, BoardEvent.gmViewRequest());
        }
    }

    /**
     * The game master shares their view. It is delivered privately to each player who asked to follow (and only when
     * that map is one of the campaign's and revealed), so other players stay where they are. On a map the players may
     * not see, those who asked keep waiting until the GM shares one they may.
     */
    public void share(ParticipantPrincipal actor, UUID sessionId, GmView view) {
        Authorization.requireGm(actor, sessionId, "Only the game master can share their view");
        if (view.mapId() == null || !fog.isRevealedIn(sessionId, view.mapId())) {
            return;
        }
        Set<UUID> askers = waiting.remove(sessionId);
        if (askers == null) {
            return;
        }
        BoardEvent event = BoardEvent.gmView(view);
        askers.forEach(asker -> publisher.gmViewTo(asker, event));
    }

    /**
     * Forgets the asks older than a minute, and who waited for a view the GM never shared, so the maps do not keep an
     * entry for every campaign there has ever been. Only the last second matters for the nudges.
     */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void forget() {
        nudges.forgetOlderThan(FORGET_AFTER_MS);
        // Nobody has asked for the GM's view in a minute (every ask records or falls within a recorded time): a GM
        // who never answered leaves no waiting list behind.
        waiting.keySet().removeIf(sessionId -> !nudges.seenWithin(sessionId, FORGET_AFTER_MS));
    }

    /** How many campaigns have players waiting, for tests. */
    int campaignsWaiting() {
        return waiting.size();
    }
}
