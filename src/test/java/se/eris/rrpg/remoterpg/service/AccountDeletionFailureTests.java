package se.eris.rrpg.remoterpg.service;

import org.mockito.InOrder;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Deleting an account while the database stops answering (see AccountDeletionTests for what goes with one). */
class AccountDeletionFailureTests {

    private final Users users = mock(Users.class);
    private final SignInSessions signIns = mock(SignInSessions.class);
    private final GameSessionRepository campaigns = mock(GameSessionRepository.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final PlayState state = mock(PlayState.class);
    private final AccountDeletion deletion = new AccountDeletion(users, campaigns, participants,
            mock(SessionService.class), mock(CampaignMembers.class),
            mock(GeneratorService.class), mock(CharacterSheets.class), signIns, state,
            mock(ApplicationEventPublisher.class), TableRefreshesProbe.atOnce());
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
        doThrow(first).when(signIns).endAll(any());
        doThrow(then).when(users).deletionFailed(user, started);

        assertThatThrownBy(this::delete).isSameAs(first);

        assertThat(first.getSuppressed()).containsExactly(then);
    }

    /** One stored just before the first were ended would count for the same person's next account. */
    @Test
    void signInsMadeWhileTheAccountIsDeletedEndToo_andAFailureOfThatUndoesNothing() {
        when(users.startDeletion(actor, user, true)).thenReturn(started);
        when(users.delete(user, started)).thenReturn(true);
        doNothing().doThrow(new DataAccessResourceFailureException("no connection")).when(signIns).endAll(any());

        delete();

        InOrder inOrder = inOrder(users, signIns);
        inOrder.verify(signIns).endAll(started.ways());
        inOrder.verify(users).delete(user, started);
        inOrder.verify(signIns).endAll(started.ways());
        verify(users, never()).deletionFailed(any(), any());
    }

    @Test
    void aDeletionThatNeverStartedLetsNobodyIn() {
        when(users.startDeletion(actor, user, true)).thenThrow(new DataAccessResourceFailureException("none"));

        assertThatThrownBy(this::delete).isInstanceOf(DataAccessResourceFailureException.class);

        verify(users, never()).deletionFailed(any(), any());
    }

    /**
     * Somebody joins a campaign of the user's once the user is barred: refused before anything is deleted. Their boards
     * and sign-ins are ended all the same, as one an admin was deleting stays barred.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aChoiceThatIsMissingAfterAllIsAskedForBeforeAnythingIsDeleted(boolean own) {
        List<UUID> cutOff = new ArrayList<>();
        GameSession campaign = new GameSession("The River", "CODE");
        Participant guest = new Participant(campaign.getId(), "Gus", Role.PLAYER);
        when(users.requireMayDelete(actor, user, own)).thenReturn(new AppUser("o@example.com", "Olle", "Olle"));
        when(users.startDeletion(actor, user, own)).thenReturn(started);
        when(campaigns.findByOwnerUserId(user)).thenReturn(List.of(campaign));
        when(participants.findCommittedIn(List.of(campaign.getId()))).thenReturn(Map.of())
                .thenReturn(Map.of(campaign.getId(), List.of(guest)));

        refused(() -> deletion.delete(actor, user, own, null, _ -> {
        }, _ -> {
        }, cutOff::add, _ -> {
        }), HttpStatus.CONFLICT, "Choose first");

        assertThat(cutOff).containsExactly(user);
        verify(signIns).endAll(started.ways());
        verifyNoInteractions(state);
        verify(users).deletionFailed(user, started);
    }
}
