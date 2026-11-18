package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AppUserRepository extends JpaRepository<AppUser, UUID> {

    Optional<AppUser> findByGoogleSub(String googleSub);

    /** The users with the email (stored in lower case), the most recently signed in first. */
    List<AppUser> findByEmailOrderByLastSignedInAtDesc(String email);
}
