package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** A connection's login is checked against the participant as they are now. */
class ConnectionCheckTests {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final Users users = mock(Users.class);
    private final UserAccess access = new UserAccess(users, participants);
    private final UUID sessionId = UUID.randomUUID();
    private final Participant participant = new Participant(sessionId, "Pat", Role.GM);
    private final ParticipantPrincipal asGm = new ParticipantPrincipal(participant.getId(), sessionId, Role.GM);

    private ConnectionCheck at(Instant now) {
        return new ConnectionCheck(access, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    void holdsWhileTheParticipantIsAsTheLoginSays() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));

        assertThat(at(NOW).now(asGm)).isEqualTo(ConnectionCheck.Verdict.HOLDS);
    }

    @Test
    void aGameMastersLoginOfSomebodyWhoIsAPlayerNowIsDemoted_aPlayersLoginStillHolds() {
        participant.setRole(Role.PLAYER);
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));

        assertThat(at(NOW).now(asGm)).isEqualTo(ConnectionCheck.Verdict.DEMOTED);
        assertThat(at(NOW).now(new ParticipantPrincipal(participant.getId(), sessionId, Role.PLAYER)))
                .isEqualTo(ConnectionCheck.Verdict.HOLDS);
    }

    @Test
    void aRemovedParticipantOrABlockedUserIsGone() {
        when(participants.findById(participant.getId())).thenReturn(Optional.empty());
        assertThat(at(NOW).now(asGm)).isEqualTo(ConnectionCheck.Verdict.GONE);

        UUID userId = UUID.randomUUID();
        participant.setUserId(userId);
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        when(users.isBlocked(userId)).thenReturn(true);
        assertThat(at(NOW).now(asGm)).isEqualTo(ConnectionCheck.Verdict.GONE);
    }

    @Test
    void commandsUseWhatWasFoundLately_subscriptionsAlwaysLook() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        ConnectionCheck check = at(NOW);

        check.forCommand(asGm);
        check.forCommand(asGm);
        verify(participants, times(1)).findById(participant.getId());

        check.now(asGm);
        verify(participants, times(2)).findById(participant.getId());
    }

    @Test
    void whatWasFoundIsLookedAtAgainAfterAWhile_orOnceForgotten() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        at(NOW).forCommand(asGm);
        ConnectionCheck check = at(NOW);
        check.forCommand(asGm);
        participant.setRole(Role.PLAYER);

        assertThat(check.forCommand(asGm)).isEqualTo(ConnectionCheck.Verdict.HOLDS); // as found a moment ago
        check.forget(participant.getId());
        assertThat(check.forCommand(asGm)).isEqualTo(ConnectionCheck.Verdict.DEMOTED);
        assertThat(check.remembered()).isEqualTo(1);
    }

    /** A clock that stands still until moved. */
    private static final class MovingClock extends Clock {
        Instant now = NOW;

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Test
    void theSweepForgetsWhatIsOlderThanItIsKept_andKeepsWhatWasFoundLately() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        Participant other = new Participant(sessionId, "Sam", Role.PLAYER);
        when(participants.findById(other.getId())).thenReturn(Optional.of(other));
        MovingClock clock = new MovingClock();
        ConnectionCheck check = new ConnectionCheck(access, clock);
        check.forCommand(asGm);
        clock.now = NOW.plus(ConnectionCheck.KEEP).plusSeconds(1);
        check.forCommand(new ParticipantPrincipal(other.getId(), sessionId, Role.PLAYER));

        check.sweep();

        assertThat(check.remembered()).isEqualTo(1); // the one found a moment ago
        // what the sweep forgot is looked up again, as it would have been for its age: the verdict is the same
        participant.setRole(Role.PLAYER);
        assertThat(check.forCommand(asGm)).isEqualTo(ConnectionCheck.Verdict.DEMOTED);
        verify(participants, times(2)).findById(participant.getId());
    }

    @Test
    void theSweepNeverForgetsAFindingStillInUse() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        MovingClock clock = new MovingClock();
        ConnectionCheck check = new ConnectionCheck(access, clock);
        check.forCommand(asGm);
        clock.now = NOW.plus(ConnectionCheck.KEEP);

        check.sweep();
        participant.setRole(Role.PLAYER);

        assertThat(check.forCommand(asGm)).isEqualTo(ConnectionCheck.Verdict.HOLDS); // still as found, within KEEP
        verify(participants, times(1)).findById(participant.getId());
    }
}
