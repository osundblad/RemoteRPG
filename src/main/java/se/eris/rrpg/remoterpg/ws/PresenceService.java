package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.service.PresenceTracker;

import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Tracks who is present from the heartbeat the clients send every few seconds. A participant is CONNECTED while a
 * ping has arrived within {@link #AWAY_MS}, AWAY once the heartbeat has been quiet for longer (e.g., a backgrounded
 * tab), and DISCONNECTED once it lapses past {@link #TIMEOUT_MS}. A sweep announces the ones whose state changed.
 */
@Service
public class PresenceService implements PresenceTracker {

    /** A participant is shown as merely away once no ping has arrived for this long. */
    static final long AWAY_MS = 15_000;
    /** A participant is considered gone this long after their last ping. */
    static final long TIMEOUT_MS = 30_000;

    private final BoardEventPublisher publisher;

    /** Per session: participant id to the epoch millis of their last ping. */
    private final ConcurrentMap<UUID, ConcurrentMap<UUID, Long>> lastSeen = new ConcurrentHashMap<>();
    /** Per session: the presence state last announced per participant, so events are only sent on a change. */
    private final ConcurrentMap<UUID, ConcurrentMap<UUID, Presence>> announced = new ConcurrentHashMap<>();

    private final LongSupplier clock;
    /** Runs in a sweep between reading a heartbeat and announcing what it found, for tests to ping meanwhile. */
    private Runnable beforeAnnouncing = () -> { };

    @Autowired
    public PresenceService(BoardEventPublisher publisher) {
        this(publisher, System::currentTimeMillis);
    }

    /** With another clock (epoch millis), for tests. */
    PresenceService(BoardEventPublisher publisher, LongSupplier clock) {
        this.publisher = publisher;
        this.clock = clock;
    }

    /** Runs {@code hook} in each sweep between reading a heartbeat and announcing what it found, for tests. */
    void beforeAnnouncing(Runnable hook) {
        this.beforeAnnouncing = hook;
    }

    /** How many heartbeats are kept, for tests: those of the participants not yet found gone. */
    int heartbeats() {
        return lastSeen.values().stream().mapToInt(Map::size).sum();
    }

    /** Records a heartbeat. Announces the participant as connected whenever that is a change (first ping or a gap). */
    public void ping(UUID sessionId, UUID participantId) {
        lastSeen.computeIfAbsent(sessionId, _ -> new ConcurrentHashMap<>()).put(participantId, now());
        ConcurrentMap<UUID, Presence> states = announced.computeIfAbsent(sessionId, _ -> new ConcurrentHashMap<>());
        if (states.put(participantId, Presence.CONNECTED) != Presence.CONNECTED) {
            publisher.publish(sessionId, BoardEvent.participantConnected(stub(participantId)));
        }
    }

    /** The current presence of a participant, computed from how long ago they last pinged. */
    @Override
    public Presence presenceOf(UUID sessionId, UUID participantId) {
        Long seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>()).get(participantId);
        return seen == null ? Presence.DISCONNECTED : presenceFor(now() - seen);
    }

    /** Forgets a participant (e.g., when the GM removes them), without announcing a disconnect. */
    @Override
    public void remove(UUID sessionId, UUID participantId) {
        Map<UUID, Long> seen = lastSeen.get(sessionId);
        if (seen != null) {
            seen.remove(participantId);
        }
        Map<UUID, Presence> states = announced.get(sessionId);
        if (states != null) {
            states.remove(participantId);
        }
    }

    /** Forgets every heartbeat after a campaign is deleted. */
    @Override
    public void removeSession(UUID sessionId) {
        lastSeen.remove(sessionId);
        announced.remove(sessionId);
    }

    /**
     * Announces every participant whose presence has changed since it was last announced. A ping may come at any
     * moment of it, and wins: what the sweep found is written only over the state it read, and announced only when no
     * ping came after the heartbeat it read (see {@link #announce}).
     */
    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        long now = now();
        for (Map.Entry<UUID, ConcurrentMap<UUID, Presence>> session : announced.entrySet()) {
            UUID sessionId = session.getKey();
            Map<UUID, Long> seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>());
            for (Map.Entry<UUID, Presence> entry : session.getValue().entrySet()) {
                UUID participantId = entry.getKey();
                Presence old = entry.getValue();
                Long at = seen.get(participantId);
                Presence desired = at == null ? Presence.DISCONNECTED : presenceFor(now - at);
                if (desired == old) {
                    continue;
                }
                beforeAnnouncing.run();
                if (announce(session.getValue(), seen, participantId, old, desired, at)) {
                    publisher.publish(sessionId, event(desired, participantId));
                }
            }
        }
    }

    /**
     * Writes the participant's new presence over the one the sweep read; false when there is nothing to announce. A
     * ping that changed the state meanwhile announced itself, and the write fails. A ping that came after the
     * heartbeat was read but found the state unchanged (connected still) is put back: it holds, and nothing is
     * announced. A ping after this check finds the new state and announces itself as connected.
     */
    private static boolean announce(ConcurrentMap<UUID, Presence> states, Map<UUID, Long> seen, UUID participantId,
                                    Presence old, Presence desired, Long at) {
        boolean written = desired == Presence.DISCONNECTED
                ? states.remove(participantId, old) // a fresh ping re-announces them as connected
                : states.replace(participantId, old, desired);
        if (!written) {
            return false;
        }
        if (!Objects.equals(seen.get(participantId), at)) {
            if (desired == Presence.DISCONNECTED) {
                states.putIfAbsent(participantId, old);
            } else {
                states.replace(participantId, desired, old);
            }
            return false;
        }
        if (desired == Presence.DISCONNECTED && at != null) {
            seen.remove(participantId, at); // nor kept for ever; unless a ping came meanwhile
        }
        return true;
    }

    private static Presence presenceFor(long idleMs) {
        if (idleMs <= AWAY_MS) {
            return Presence.CONNECTED;
        }
        return idleMs <= TIMEOUT_MS ? Presence.AWAY : Presence.DISCONNECTED;
    }

    private BoardEvent event(Presence presence, UUID participantId) {
        ParticipantDto stub = stub(participantId);
        return switch (presence) {
            case CONNECTED -> BoardEvent.participantConnected(stub);
            case AWAY -> BoardEvent.participantAway(stub);
            case DISCONNECTED -> BoardEvent.participantDisconnected(stub);
        };
    }

    /** A lightweight participant carrying only the id the clients need to update their list. */
    private ParticipantDto stub(UUID participantId) {
        return ParticipantDto.stub(participantId, Presence.DISCONNECTED);
    }

    private long now() {
        return clock.getAsLong();
    }
}
