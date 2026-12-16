package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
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
        when(users.timesBlocked(Set.of(userId))).thenReturn(Map.of(userId, Users.NEVER_COUNTS));
        assertThat(at(NOW).now(asGm)).isEqualTo(ConnectionCheck.Verdict.GONE);
        assertThat(at(NOW).forCommand(asGm)).isEqualTo(ConnectionCheck.Verdict.GONE);
    }

    /**
     * A connection's login keeps how many times its user had been blocked when it was made (the details of its
     * authentication from the handshake): once the user has been blocked since, it has ended, also after they were let
     * back in, for subscriptions and commands alike; a connection without a login holds (the topics refuse it).
     */
    @Test
    void aLoginFromBeforeTheUsersLastBlockHasEnded() {
        UUID userId = UUID.randomUUID();
        participant.setUserId(userId);
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        when(users.timesBlocked(Set.of(userId))).thenReturn(Map.of(userId, 2));

        assertThat(at(NOW).now(connection(2))).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        assertThat(at(NOW).forCommand(connection(2))).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        assertThat(at(NOW).now(connection(1))).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).forCommand(connection(1))).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).now(asGm)).as("a login that does not say counts as a guest's place's")
                .isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).now(null)).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        assertThat(at(NOW).forCommand(null)).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        assertThat(at(NOW).opening(null)).isEqualTo(ConnectionCheck.Verdict.HOLDS);
    }

    /**
     * A connection as it opens gets the same verdicts, found then and not remembered: its first command looks the
     * participant up again, so it is not let through on what was found at the opening.
     */
    @Test
    void aConnectionOpeningIsJudgedLikeTheOthers_withoutRememberingIt() {
        UUID userId = UUID.randomUUID();
        participant.setUserId(userId);
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        when(users.timesBlocked(Set.of(userId))).thenReturn(Map.of(userId, 2));
        ConnectionCheck check = at(NOW);

        assertThat(check.opening(connection(2))).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        assertThat(check.opening(connection(1))).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(check.remembered()).isZero();
        participant.setRole(Role.PLAYER);
        assertThat(check.opening(connection(2))).isEqualTo(ConnectionCheck.Verdict.DEMOTED);
        when(participants.findById(participant.getId())).thenReturn(Optional.empty());
        assertThat(check.forCommand(connection(2))).as("looked up again").isEqualTo(ConnectionCheck.Verdict.GONE);
        assertThat(check.opening(connection(2))).isEqualTo(ConnectionCheck.Verdict.GONE);
    }

    /**
     * The connection's user as the handshake made it: the GM login, kept with the place's user as it is now and the
     * times that user had been blocked.
     */
    private UsernamePasswordAuthenticationToken connection(int timesBlocked) {
        UsernamePasswordAuthenticationToken user = UsernamePasswordAuthenticationToken.authenticated(asGm, null,
                List.of());
        user.setDetails(new UserAccess.KeptWith(participant.getUserId(), timesBlocked));
        return user;
    }

    /**
     * A connection made as a guest's place has ended once a user has taken the place over, for subscriptions and as it
     * opens; one made as the user's place since holds.
     */
    @Test
    void aConnectionMadeAsAGuestsPlaceHasEndedOnceAUserHasTakenItOver() {
        when(participants.findById(participant.getId())).thenReturn(Optional.of(participant));
        UsernamePasswordAuthenticationToken asGuest = connection(0);
        assertThat(at(NOW).now(asGuest)).isEqualTo(ConnectionCheck.Verdict.HOLDS);
        UUID userId = UUID.randomUUID();
        participant.setUserId(userId);
        when(users.timesBlocked(Set.of(userId))).thenReturn(Map.of(userId, 0));

        assertThat(at(NOW).now(asGuest)).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).opening(asGuest)).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).forCommand(asGuest)).isEqualTo(ConnectionCheck.Verdict.ENDED);
        assertThat(at(NOW).now(connection(0))).as("made as hers").isEqualTo(ConnectionCheck.Verdict.HOLDS);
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
