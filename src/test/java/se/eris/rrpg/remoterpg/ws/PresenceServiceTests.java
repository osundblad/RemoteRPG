package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Presence;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/** Who is connected, from their heartbeats; what is known of a participant found gone is not kept. */
class PresenceServiceTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final PresenceService presence = new PresenceService(publisher, now::get);
    private final UUID sessionId = UUID.randomUUID();
    private final UUID alice = UUID.randomUUID();

    @Test
    void aParticipantIsConnected_thenAway_thenGoneAndForgotten() {
        presence.ping(sessionId, alice);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);

        now.addAndGet(PresenceService.AWAY_MS + 1);
        presence.sweep();
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.AWAY);

        now.addAndGet(PresenceService.TIMEOUT_MS);
        presence.sweep();
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.DISCONNECTED);
        assertThat(presence.heartbeats()).isZero();

        // connected, away, gone; and connected again with the next heartbeat
        presence.ping(sessionId, alice);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);
        ArgumentCaptor<BoardEvent> events = ArgumentCaptor.forClass(BoardEvent.class);
        verify(publisher, times(4)).publish(eq(sessionId), events.capture());
        assertThat(events.getAllValues()).extracting(BoardEvent::type).extracting(Enum::name)
                .containsExactly("PARTICIPANT_CONNECTED", "PARTICIPANT_AWAY", "PARTICIPANT_DISCONNECTED",
                        "PARTICIPANT_CONNECTED");
    }
}
