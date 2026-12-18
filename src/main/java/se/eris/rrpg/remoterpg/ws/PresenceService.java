package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.service.PresenceTracker;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Tracks who is present from the heartbeat the clients send every few seconds. A participant is connected while a
 * ping has arrived within {@link #TIMEOUT_MS}, and DISCONNECTED once it lapses: a sweep announces the ones found gone,
 * and their first ping after it announces them connected again.
 * <p>
 * Each ping says whether its board is shown. A participant whose boards have all been hidden for {@link #AWAY_MS} (or
 * whose heartbeat has slowed down, as a browser slows a tab in the background) is AWAY to the server, for the Discord
 * turn posts, but that is never announced: the others see them connected, never that their tab is hidden.
 * <p>
 * Someone found gone also loses their raised hand and their Away ({@link TableSignals#gone}), which everybody is told
 * of in the campaign's turn ({@link CampaignOrder}), as the commands that change them are.
 */
@Service
public class PresenceService implements PresenceTracker {

    /** A participant none of whose boards has been shown for this long is away, to the server. */
    static final long AWAY_MS = 15_000;
    /** A participant is considered gone this long after their last ping. */
    static final long TIMEOUT_MS = 30_000;

    private final BoardEventPublisher publisher;
    private final TableSignals signals;
    private final CampaignOrder order;

    /** Per session: participant id to the epoch millis of their last ping. */
    private final ConcurrentMap<UUID, ConcurrentMap<UUID, Long>> lastSeen = new ConcurrentHashMap<>();
    /** Per session: participant id to the epoch millis of their last ping from a board that was shown. */
    private final ConcurrentMap<UUID, ConcurrentMap<UUID, Long>> lastShown = new ConcurrentHashMap<>();
    /** Per session: the participants last announced as connected, so events are only sent on a change. */
    private final ConcurrentMap<UUID, Set<UUID>> announced = new ConcurrentHashMap<>();

    private final LongSupplier clock;
    /** Runs in a sweep between reading a heartbeat and announcing what it found, for tests to ping meanwhile. */
    private Runnable beforeAnnouncing = () -> { };

    @Autowired
    public PresenceService(BoardEventPublisher publisher, TableSignals signals, CampaignOrder order) {
        this(publisher, signals, order, System::currentTimeMillis);
    }

    /** With another clock (epoch millis), for tests. */
    PresenceService(BoardEventPublisher publisher, TableSignals signals, CampaignOrder order, LongSupplier clock) {
        this.publisher = publisher;
        this.signals = signals;
        this.order = order;
        this.clock = clock;
    }

    /** Runs {@code hook} in each sweep between reading a heartbeat and announcing what it found, for tests. */
    void beforeAnnouncing(Runnable hook) {
        this.beforeAnnouncing = hook;
    }

    /** How many heartbeats are kept, for tests: those of the participants not yet found gone. */
    int heartbeats() {
        return lastSeen.values().stream().mapToInt(Map::size).sum()
                + lastShown.values().stream().mapToInt(Map::size).sum();
    }

    /**
     * Records a heartbeat, from a board that is shown or (with {@code hidden}) behind another tab or window. Announces
     * the participant as connected whenever that is a change (the first ping, or the first after they were found
     * gone).
     */
    public void ping(UUID sessionId, UUID participantId, boolean hidden) {
        long now = now();
        lastSeen.computeIfAbsent(sessionId, _ -> new ConcurrentHashMap<>()).put(participantId, now);
        if (!hidden) {
            lastShown.computeIfAbsent(sessionId, _ -> new ConcurrentHashMap<>()).put(participantId, now);
        }
        if (announced.computeIfAbsent(sessionId, _ -> ConcurrentHashMap.newKeySet()).add(participantId)) {
            publisher.publish(sessionId, BoardEvent.participantConnected(stub(participantId)));
        }
    }

    /**
     * The current presence of a participant: DISCONNECTED once their heartbeat has lapsed, AWAY while none of their
     * boards has been shown for a while, else CONNECTED.
     */
    @Override
    public Presence presenceOf(UUID sessionId, UUID participantId) {
        Long seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>()).get(participantId);
        if (seen == null || now() - seen > TIMEOUT_MS) {
            return Presence.DISCONNECTED;
        }
        Long shown = lastShown.getOrDefault(sessionId, new ConcurrentHashMap<>()).get(participantId);
        return shown == null || now() - shown > AWAY_MS ? Presence.AWAY : Presence.CONNECTED;
    }

    /**
     * Forgets a participant (e.g., when the GM removes them), and their hand and Away, without announcing a
     * disconnect.
     */
    @Override
    public void remove(UUID sessionId, UUID participantId) {
        Map<UUID, Long> seen = lastSeen.get(sessionId);
        if (seen != null) {
            seen.remove(participantId);
        }
        Map<UUID, Long> shown = lastShown.get(sessionId);
        if (shown != null) {
            shown.remove(participantId);
        }
        Set<UUID> connected = announced.get(sessionId);
        if (connected != null) {
            connected.remove(participantId);
        }
        signals.forget(sessionId, participantId);
    }

    /** Forgets every heartbeat, hand and Away after a campaign is deleted. */
    @Override
    public void removeSession(UUID sessionId) {
        lastSeen.remove(sessionId);
        lastShown.remove(sessionId);
        announced.remove(sessionId);
        signals.forgetCampaign(sessionId);
    }

    /**
     * Announces every participant found gone since they were last announced as connected. A ping may come at any
     * moment of it, and wins: a participant is announced gone only when no ping came after the heartbeat the sweep
     * read (see {@link #found}).
     */
    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        long now = now();
        for (Map.Entry<UUID, Set<UUID>> session : announced.entrySet()) {
            UUID sessionId = session.getKey();
            Map<UUID, Long> seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>());
            for (UUID participantId : session.getValue()) {
                Long at = seen.get(participantId);
                if (at != null && now - at <= TIMEOUT_MS) {
                    continue;
                }
                beforeAnnouncing.run();
                if (found(session.getValue(), seen, participantId, at)) {
                    forgetShown(sessionId, participantId, at);
                    publisher.publish(sessionId, BoardEvent.participantDisconnected(stub(participantId)));
                    lowerSignals(sessionId, participantId);
                }
            }
        }
    }

    /**
     * Takes the participant off the connected ones the sweep read; false when there is nothing to announce. A ping
     * that came after the heartbeat was read found them connected still: they are put back, and nothing is announced.
     * A ping after this check finds them gone and announces itself as connected.
     */
    private static boolean found(Set<UUID> connected, Map<UUID, Long> seen, UUID participantId, @Nullable Long at) {
        if (!connected.remove(participantId)) {
            return false;
        }
        if (!Objects.equals(seen.get(participantId), at)) {
            connected.add(participantId);
            return false;
        }
        if (at != null) {
            seen.remove(participantId, at); // nor kept for ever; unless a ping came meanwhile
        }
        return true;
    }

    /** Forgets when a participant found gone last had a board shown, unless a ping came after the sweep read. */
    private void forgetShown(UUID sessionId, UUID participantId, @Nullable Long at) {
        Map<UUID, Long> shown = lastShown.get(sessionId);
        if (shown != null) {
            shown.computeIfPresent(participantId, (_, time) -> at == null || time <= at ? null : time);
        }
    }

    /** Lowers the hand of a participant found gone, and ends their Away, telling everybody in the campaign's turn. */
    private void lowerSignals(UUID sessionId, UUID participantId) {
        order.lock(sessionId);
        try {
            signals.gone(sessionId, participantId).ifPresent(event -> publisher.publish(sessionId, event));
        } finally {
            order.unlock(sessionId);
        }
    }

    /** A lightweight participant carrying only the id the clients need to update their list. */
    private ParticipantDto stub(UUID participantId) {
        return ParticipantDto.stub(participantId, Presence.DISCONNECTED);
    }

    private long now() {
        return clock.getAsLong();
    }
}
