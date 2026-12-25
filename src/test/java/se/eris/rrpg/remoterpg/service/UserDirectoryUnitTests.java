package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The users kept in memory, where the database answers for one of them but not for all. */
class UserDirectoryUnitTests {

    private final AppUserRepository userRows = mock(AppUserRepository.class);
    private final UserIdentityRepository identities = mock(UserIdentityRepository.class);
    private final Users users = new Users(userRows, identities, mock(GameSessionRepository.class),
            new RrpgAuthProperties(true, List.of()), mock(ApplicationEventPublisher.class),
            new UserDirectory(userRows, identities, new UserChanges(), mock(PlatformTransactionManager.class)));

    @Test
    void whenAllUsersCannotBeReadTheOneAskedForIs() {
        UUID id = UUID.randomUUID();
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        when(user.getStatus()).thenReturn(UserStatus.BLOCKED);
        when(userRows.findAll()).thenThrow(new IllegalArgumentException("another's row"));
        when(userRows.findById(id)).thenReturn(Optional.of(user));

        assertThat(users.isBlocked(id)).isTrue();
        assertThat(users.isBlocked(id)).isTrue();

        verify(userRows).findAll();
        verify(userRows, times(2)).findById(id);
    }
}
