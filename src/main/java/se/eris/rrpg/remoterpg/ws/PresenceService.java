package se.eris.rrpg.remoterpg.ws;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Tracks who is present from the heartbeat the clients send every few seconds. A participant counts as connected
 * while a ping has arrived within {@link #TIMEOUT_MS}; a sweep announces the ones that have gone quiet.
 */
@Service
public class PresenceService {

    /** A participant is considered gone this long after their last ping. */
    static final long TIMEOUT_MS = 30_000;

    private final BoardEventPublisher publisher;

    /** Per session: participant id to the epoch millis of their last ping. */
    private final ConcurrentMap<UUID, ConcurrentMap<UUID, Long>> lastSeen = new ConcurrentHashMap<>();
    /** Per session: participant ids currently announced as connected, to avoid repeating events. */
    private final ConcurrentMap<UUID, Map<UUID, Boolean>> connected = new ConcurrentHashMap<>();

    public PresenceService(BoardEventPublisher publisher) {
        this.publisher = publisher;
    }

    /** Records a heartbeat. Announces the participant as connected the first time (or after a gap). */
    public void ping(UUID sessionId, UUID participantId) {
        lastSeen.computeIfAbsent(sessionId, s -> new ConcurrentHashMap<>()).put(participantId, now());
        Map<UUID, Boolean> announced = connected.computeIfAbsent(sessionId, s -> new ConcurrentHashMap<>());
        if (announced.putIfAbsent(participantId, Boolean.TRUE) == null) {
            publisher.publish(sessionId, BoardEvent.participantConnected(stub(participantId)));
        }
    }

    /** Whether the participant has pinged recently enough to count as present. */
    public boolean isConnected(UUID sessionId, UUID participantId) {
        Long seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>()).get(participantId);
        return seen != null && now() - seen <= TIMEOUT_MS;
    }

    /** Forgets a participant (e.g. when the GM removes them), without announcing a disconnect. */
    public void remove(UUID sessionId, UUID participantId) {
        Map<UUID, Long> seen = lastSeen.get(sessionId);
        if (seen != null) {
            seen.remove(participantId);
        }
        Map<UUID, Boolean> announced = connected.get(sessionId);
        if (announced != null) {
            announced.remove(participantId);
        }
    }

    /** Announces every participant whose heartbeat has lapsed as disconnected. */
    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        long cutoff = now() - TIMEOUT_MS;
        for (Map.Entry<UUID, Map<UUID, Boolean>> session : connected.entrySet()) {
            UUID sessionId = session.getKey();
            Map<UUID, Long> seen = lastSeen.getOrDefault(sessionId, new ConcurrentHashMap<>());
            for (UUID participantId : session.getValue().keySet()) {
                Long at = seen.get(participantId);
                if (at == null || at < cutoff) {
                    session.getValue().remove(participantId);
                    publisher.publish(sessionId, BoardEvent.participantDisconnected(stub(participantId)));
                }
            }
        }
    }

    /** A lightweight participant carrying only the id the clients need to update their list. */
    private ParticipantDto stub(UUID participantId) {
        return new ParticipantDto(participantId, null, null, false);
    }

    private long now() {
        return System.currentTimeMillis();
    }
}
