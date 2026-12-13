package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.TableSignalsDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * Who is connected, from their heartbeats; whose boards are hidden, which only the server knows; and what is known of a
 * participant found gone is not kept, their raised hand and Away included.
 */
class PresenceServiceTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final TableSignals signals = new TableSignals();
    private final PresenceService presence = new PresenceService(publisher, signals, new CampaignOrder(), now::get);
    private final UUID sessionId = UUID.randomUUID();
    private final UUID alice = UUID.randomUUID();

    @Test
    void aParticipantIsConnected_thenGoneAndForgotten_thenConnectedAgain() {
        presence.ping(sessionId, alice, false);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);

        now.addAndGet(PresenceService.TIMEOUT_MS + 1);
        presence.sweep();
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.DISCONNECTED);
        assertThat(presence.heartbeats()).isZero();

        presence.ping(sessionId, alice, false);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);
        assertThat(published(3)).containsExactly("PARTICIPANT_CONNECTED", "PARTICIPANT_DISCONNECTED",
                "PARTICIPANT_CONNECTED");
    }

    @Nested
    class Away {

        /** A board behind another tab or window still pings: AWAY to the server, never announced to the others. */
        @Test
        void aParticipantWhoseBoardIsHiddenIsAwayToTheServerOnly() {
            presence.ping(sessionId, alice, false);
            now.addAndGet(PresenceService.AWAY_MS - 1);
            presence.ping(sessionId, alice, true);
            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);

            now.addAndGet(2);
            presence.ping(sessionId, alice, true);
            presence.sweep();

            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.AWAY);
            assertThat(published(1)).containsExactly("PARTICIPANT_CONNECTED");
        }

        @Test
        void aBoardOpenedBehindAnotherTabIsAwayAtOnce_andShownItIsNot() {
            presence.ping(sessionId, alice, true);
            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.AWAY);

            presence.ping(sessionId, alice, false);
            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);
        }

        /** With two tabs, one shown and one hidden, the shown one's pings keep them connected. */
        @Test
        void oneShownBoardIsEnough() {
            for (int i = 0; i < 5; i++) {
                presence.ping(sessionId, alice, false);
                presence.ping(sessionId, alice, true);
                now.addAndGet(5_000);
            }

            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);
        }

        /** A heartbeat slowed down (as a browser slows a tab in the background) counts as away too. */
        @Test
        void aSlowHeartbeatIsAway() {
            presence.ping(sessionId, alice, false);
            now.addAndGet(PresenceService.AWAY_MS + 1);

            assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.AWAY);
        }

        @Test
        void othersSeeAnAwayParticipantConnected() {
            assertThat(Presence.AWAY.shown()).isEqualTo(Presence.CONNECTED);
            assertThat(Presence.CONNECTED.shown()).isEqualTo(Presence.CONNECTED);
            assertThat(Presence.DISCONNECTED.shown()).isEqualTo(Presence.DISCONNECTED);
        }
    }

    /** The events published, by type, in order. */
    private List<String> published(int times) {
        ArgumentCaptor<BoardEvent> events = ArgumentCaptor.forClass(BoardEvent.class);
        verify(publisher, times(times)).publish(eq(sessionId), events.capture());
        return events.getAllValues().stream().map(event -> event.type().name()).toList();
    }

    /**
     * A ping that comes while a sweep is between reading the heartbeat and writing what it found: the participant
     * stays connected, and is not announced as gone.
     */
    @Test
    void aPingDuringASweepKeepsAConnectedParticipantConnected() {
        presence.ping(sessionId, alice, false);
        clearInvocations(publisher);
        now.addAndGet(PresenceService.TIMEOUT_MS + 1);
        presence.beforeAnnouncing(() -> presence.ping(sessionId, alice, false));

        presence.sweep();

        verifyNoInteractions(publisher);
        presence.beforeAnnouncing(() -> { });
        presence.sweep();
        presence.ping(sessionId, alice, false);
        verifyNoInteractions(publisher);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.CONNECTED);
        assertThat(presence.heartbeats()).isEqualTo(2);
    }

    /** A participant who goes loses their raised hand and their Away, and everybody is told. */
    @Test
    void aParticipantFoundGoneLowersTheirHand_andIsNoLongerAway() {
        ParticipantPrincipal player = new ParticipantPrincipal(alice, sessionId, Role.PLAYER);
        presence.ping(sessionId, alice, false);
        signals.raiseHand(player, sessionId, true);
        signals.setAway(player, sessionId, true);
        clearInvocations(publisher);

        now.addAndGet(PresenceService.TIMEOUT_MS + 1);
        presence.sweep();

        ArgumentCaptor<BoardEvent> events = ArgumentCaptor.forClass(BoardEvent.class);
        verify(publisher, times(2)).publish(eq(sessionId), events.capture());
        assertThat(events.getAllValues()).extracting(event -> event.type().name())
                .containsExactly("PARTICIPANT_DISCONNECTED", "SIGNALS_CHANGED");
        assertThat(events.getAllValues().getLast().signals()).isEqualTo(TableSignalsDto.NONE);
        assertThat(signals.of(sessionId)).isEqualTo(TableSignalsDto.NONE);
    }

    @Test
    void aParticipantFoundGoneWithNoSignalsTellsOnlyThatTheyAreGone() {
        presence.ping(sessionId, alice, false);
        clearInvocations(publisher);

        now.addAndGet(PresenceService.TIMEOUT_MS + 1);
        presence.sweep();

        assertThat(published(1)).containsExactly("PARTICIPANT_DISCONNECTED");
    }

    /** A participant removed, or a campaign deleted, takes their heartbeats, hands and Away with them. */
    @Test
    void removingForgetsEverything() {
        ParticipantPrincipal player = new ParticipantPrincipal(alice, sessionId, Role.PLAYER);
        presence.ping(sessionId, alice, false);
        signals.raiseHand(player, sessionId, true);

        presence.remove(sessionId, alice);

        assertThat(presence.heartbeats()).isZero();
        assertThat(signals.of(sessionId)).isEqualTo(TableSignalsDto.NONE);
        assertThat(presence.presenceOf(sessionId, alice)).isEqualTo(Presence.DISCONNECTED);

        presence.ping(sessionId, alice, false);
        signals.setAway(player, sessionId, true);
        presence.removeSession(sessionId);

        assertThat(presence.heartbeats()).isZero();
        assertThat(signals.isAway(sessionId, alice)).isFalse();
    }
}
