package se.eris.rrpg.remoterpg.repository;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.AppUser;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AppUserRepository extends JpaRepository<AppUser, UUID> {

    /** The users with the email (stored in lower case), the most recently signed in first. */
    List<AppUser> findByEmailOrderByLastSignedInAtDesc(String email);

    /**
     * The user, its row locked until the transaction ends: so that admins' changes of one user are made one after the
     * other, each on the user as the one before left them, none lost (see {@link AppUser}).
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from AppUser u where u.id = :id")
    Optional<AppUser> findLockedById(@Param("id") UUID id);

    /** The user with the display name, ignoring case. */
    Optional<AppUser> findByDisplayNameIgnoreCase(String displayName);
}
