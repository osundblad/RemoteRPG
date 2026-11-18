package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AppUserRepository extends JpaRepository<AppUser, UUID> {

    /** The users with the email (stored in lower case), the most recently signed in first. */
    List<AppUser> findByEmailOrderByLastSignedInAtDesc(String email);

    /** The user with the display name, ignoring case. */
    Optional<AppUser> findByDisplayNameIgnoreCase(String displayName);
}
