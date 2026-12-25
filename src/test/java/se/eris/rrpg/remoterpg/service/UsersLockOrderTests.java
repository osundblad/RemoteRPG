package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.context.ApplicationEventPublisher;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A sign-in that may lock more than one user locks them in the order of their ids before anything else, so two
 * sign-ins that lock the same two users never wait for each other for good.
 */
class UsersLockOrderTests {

    private final AppUserRepository userRows = mock(AppUserRepository.class);
    private final UserIdentityRepository identities = mock(UserIdentityRepository.class);
    private final Users users = new Users(userRows, identities, mock(GameSessionRepository.class),
            new RrpgAuthProperties(true, List.of()), mock(ApplicationEventPublisher.class),
            UserDirectory.asking(userRows, identities));
    private final UUID low = new UUID(0, 1);
    private final UUID high = new UUID(0, 2);

    private AppUser user(UUID id) {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        when(user.getStatus()).thenReturn(UserStatus.APPROVED);
        when(userRows.findById(id)).thenReturn(Optional.of(user));
        when(userRows.findLockedById(id)).thenReturn(Optional.of(user));
        when(userRows.existsById(id)).thenReturn(true);
        return user;
    }

    /**
     * Its way to sign in is the higher id's, and the browser is signed in as the lower: the lower is locked first, and
     * both are before the sign-in is refused as another account's.
     */
    @Test
    void theUsersASignInMayLockAreLockedInTheOrderOfTheirIds() {
        user(low);
        user(high);
        UserIdentity identity = new UserIdentity(high, SignInProvider.TELEGRAM, "42");
        when(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, "42")).thenReturn(Optional.of(identity));

        Users.Account account = new Users.Account(SignInProvider.TELEGRAM, "42", null, false, "Ulla");
        assertThatThrownBy(() -> users.record(account, low)).isInstanceOf(Users.AnotherAccount.class);

        InOrder order = inOrder(userRows);
        order.verify(userRows).findLockedById(low);
        order.verify(userRows).findLockedById(high);
        verify(identities, never()).save(any());
    }

    /**
     * A sign-in asked for waits for its user's lock before it looks: what a removal holding the lock takes away, the
     * way itself or the one the browser is signed in with, is not given back.
     */
    @Test
    void whatIsGoneOnceTheUserIsLockedIsNotAddedAgain() {
        user(low);
        UserIdentity removed = new UserIdentity(low, SignInProvider.TELEGRAM, "42");
        when(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, "42")).thenReturn(Optional.of(removed));
        when(identities.findById(removed.getId())).thenReturn(Optional.of(removed));
        AppUser locked = userRows.findById(low).orElseThrow();
        when(userRows.findLockedById(low)).thenAnswer(_ -> {
            when(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, "42")).thenReturn(Optional.empty());
            when(identities.findById(removed.getId())).thenReturn(Optional.empty());
            return Optional.of(locked);
        });

        for (UUID again : new UUID[]{removed.getId(), null}) {
            for (String subject : List.of("42", "43")) {
                Users.Account account = new Users.Account(SignInProvider.TELEGRAM, subject, null, false, "Ulla");
                assertThatThrownBy(() -> users.recordAsked(account,
                        new Users.AskedFor(low, again, removed.getId(), 0))).isInstanceOf(Users.AnotherAccount.class);
            }
        }

        verify(identities, never()).save(any());
    }

    /** One user alone, with nothing asked for, is locked where it is found. */
    @Test
    void aSignInOfOneUserLocksNothingFirst() {
        user(high);
        UserIdentity identity = new UserIdentity(high, SignInProvider.TELEGRAM, "42");
        when(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, "42")).thenReturn(Optional.of(identity));
        when(identities.save(any())).thenAnswer(call -> call.getArgument(0));

        users.record(new Users.Account(SignInProvider.TELEGRAM, "42", null, false, "Ulla"), null);

        verify(userRows, never()).findLockedById(low);
        verify(userRows).findLockedById(high);
    }
}
