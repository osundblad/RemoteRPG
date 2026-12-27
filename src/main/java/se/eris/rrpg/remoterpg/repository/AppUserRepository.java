package se.eris.rrpg.remoterpg.repository;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.AppUser;

import java.util.Collection;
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

    /**
     * The user's row, if there is one, locked until the transaction ends against everything that refers to it too: a
     * campaign or a place in one saved as theirs meanwhile waits, and is refused once they are deleted. The lock of
     * {@link #findLockedById} may let those through, as they change nothing of the user. For deleting the user, and for
     * a new display name: the database wants this lock to change a column with a unique index, and whoever had only
     * the other by then would hold up every change of the user while waiting for this one. Who waits for this one can
     * still hold up a change that meets another one of the user ({@link #waitForLocksAtMost}).
     */
    @Query(value = "select id from app_user where id = :id for update", nativeQuery = true)
    Optional<UUID> lockFully(@Param("id") UUID id);

    /**
     * From here on the transaction under way waits for a row another has locked only for so long (as "2s"), then the
     * statement fails; gives what was set.
     */
    @Query(value = "select set_config('lock_timeout', :time, true)", nativeQuery = true)
    String waitForLocksAtMost(@Param("time") String time);

    /**
     * The user's id, if there is one, their row held until the transaction ends so that they are not deleted before
     * that ({@link #lockFully} waits, so a new display name does too). Sign-ins and other changes of the user do
     * not wait for it, nor it for them.
     */
    @Query(value = "select id from app_user where id = :id for key share", nativeQuery = true)
    Optional<UUID> holdFromDeletion(@Param("id") UUID id);

    /**
     * The user's display name, if there is one, as the last rename that has ended left it, their row held as
     * {@link #holdFromDeletion} does: a new display name waits until the transaction ends.
     */
    @Query(value = "select display_name from app_user where id = :id for key share", nativeQuery = true)
    Optional<String> holdDisplayName(@Param("id") UUID id);

    /**
     * Whether the user owns a campaign (in the trash or not), has a place in one or has a table project, in the
     * database: campaigns' owners and members are written there in the transaction that changes them.
     */
    @Query(value = "select exists (select 1 from game_session where owner_user_id = :id)"
            + " or exists (select 1 from participant where user_id = :id)"
            + " or exists (select 1 from generator_project where owner = :projectOwner)", nativeQuery = true)
    boolean hasAnythingLeft(@Param("id") UUID id, @Param("projectOwner") String projectOwner);

    /**
     * The ids of the users with the email, as {@link #findByEmailOrderByLastSignedInAtDesc} (then by id, so in the same
     * order every time), the users not read.
     */
    @Query("select u.id from AppUser u where u.email = :email order by u.lastSignedInAt desc, u.id")
    List<UUID> idsByEmail(@Param("email") String email);

    /**
     * The id of the user whose display name has the key ({@code DisplayNames.key}), whose name shows as one with that
     * key; the user not read.
     */
    @Query("select u.id from AppUser u where u.displayNameKey = :key")
    Optional<UUID> idByDisplayNameKey(@Param("key") String key);

    /** Which of the keys ({@code DisplayNames.key}) users' display names have, read at once. */
    @Query("select u.displayNameKey from AppUser u where u.displayNameKey in :keys")
    List<String> takenDisplayNameKeys(@Param("keys") Collection<String> keys);

    /** Every user's display name with the key stored for it, by id, the users not read. */
    @Query("select new se.eris.rrpg.remoterpg.repository.AppUserRepository$StoredName(u.id, u.displayName,"
            + " u.displayNameKey) from AppUser u order by u.id")
    List<StoredName> storedNames();

    /** A user's display name and the key ({@code DisplayNames.key}) stored with it. */
    record StoredName(UUID id, String displayName, String displayNameKey) {
    }
}
