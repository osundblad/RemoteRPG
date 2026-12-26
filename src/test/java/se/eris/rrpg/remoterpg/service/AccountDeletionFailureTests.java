package se.eris.rrpg.remoterpg.service;

import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Deleting an account while the database stops answering (see AccountDeletionTests for what goes with one). */
class AccountDeletionFailureTests {

    private final Users users = mock(Users.class);
    private final SignInSessions signIns = mock(SignInSessions.class);
    private final AccountDeletion deletion = new AccountDeletion(users, mock(GameSessionRepository.class),
            mock(ParticipantRepository.class), mock(SessionService.class), mock(CampaignMembers.class),
            mock(GeneratorService.class), mock(CharacterSheets.class), signIns, mock(PlayState.class),
            mock(ApplicationEventPublisher.class));
    private final UUID user = UUID.randomUUID();
    private final Users.Actor actor = new Users.Actor(Users.ServerRole.USER, user);
    private final Users.DeletionStarted started = new Users.DeletionStarted(true, UserStatus.APPROVED, 1, List.of());

    private void delete() {
        deletion.delete(actor, user, true, SharedCampaigns.DELETE, _ -> {
        }, _ -> {
        }, _ -> {
        }, _ -> {
        });
    }

    @Test
    void aFailureToLetTheUserBackInIsToldWithTheOneBefore() {
        RuntimeException first = new DataAccessResourceFailureException("no connection");
        RuntimeException then = new DataAccessResourceFailureException("still none");
        when(users.startDeletion(actor, user, true)).thenReturn(started);
        when(signIns.endAll(any())).thenThrow(first);
        doThrow(then).when(users).deletionFailed(user, started);

        assertThatThrownBy(this::delete).isSameAs(first);

        assertThat(first.getSuppressed()).containsExactly(then);
    }

    @Test
    void aDeletionThatNeverStartedLetsNobodyIn() {
        when(users.startDeletion(actor, user, true)).thenThrow(new DataAccessResourceFailureException("none"));

        assertThatThrownBy(this::delete).isInstanceOf(DataAccessResourceFailureException.class);

        verify(users, never()).deletionFailed(any(), any());
    }
}
