package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserIdentityRepository extends JpaRepository<UserIdentity, UUID> {

    Optional<UserIdentity> findByProviderAndSubject(SignInProvider provider, String subject);

    /** The sign-ins whose provider has verified this email (stored in lower case), the oldest first, then by id. */
    List<UserIdentity> findByEmailAndEmailVerifiedTrueOrderByCreatedAtAscIdAsc(String email);

    List<UserIdentity> findByUserIdIn(Collection<UUID> userIds);

    /** Every way to sign in with the provider (all the Telegram accounts, say). */
    List<UserIdentity> findByProvider(SignInProvider provider);
}
