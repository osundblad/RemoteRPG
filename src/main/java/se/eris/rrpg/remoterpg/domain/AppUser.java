package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.service.DisplayNames;

import java.time.Instant;
import java.util.UUID;

/**
 * Someone who signs in: with Google, Discord or Telegram, each a {@link UserIdentity} of theirs. The email is the one
 * a provider last verified (none for someone who signs in only with Telegram), the name the one last given.
 * Superadmins are named in configuration, not here (see AccessControl.md).
 * <p>
 * Saving writes only the columns that changed ({@link DynamicUpdate}): a sign-in, which writes the names and the time,
 * must not write back the status it read, which would undo an admin's block made meanwhile. An admin's change reads
 * the user locked ({@code AppUserRepository.findLockedById}), and so does a new display name ({@code lockFully}), so
 * that two at once are made one after the other.
 */
@Entity
@EntityListeners(UserChangeListener.class)
@DynamicUpdate
@Table(name = "app_user")
@Getter
@Setter
@NoArgsConstructor
public class AppUser extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    /** The email a provider last verified; null when none has. */
    private @Nullable String email;

    /** The name a provider last gave; null when it gave none. */
    private @Nullable String name;

    /**
     * The name the user is shown by: no other user's has the same {@link #displayNameKey}; changed by them or an admin
     * (see AccessControl.md).
     */
    @Column(nullable = false)
    private String displayName;

    /**
     * What the display name is compared by ({@link DisplayNames#key}), set with it: unique in the database, so that two
     * users can never be given names that show the same, not even at the same moment.
     */
    @Setter(AccessLevel.NONE)
    @Column(nullable = false)
    private String displayNameKey;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private UserStatus status;

    /** Made admin by a superadmin. */
    @Column(nullable = false)
    private boolean admin;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant lastSignedInAt;

    /**
     * How many times the user has been blocked. Their sign-ins and campaign logins count only while this is what it was
     * when they were made, so none made before a block works again once they are let back in.
     */
    @Column(nullable = false)
    private int timesBlocked;

    /** The user's own settings that follow them to every device; {@link UserSettings#NONE} while they chose none. */
    @Convert(converter = UserSettingsColumn.class)
    private UserSettings settings = UserSettings.NONE;

    /** The user's own settings: {@link UserSettings#NONE} too for a column read as null. */
    public UserSettings getSettings() {
        return settings == null ? UserSettings.NONE : settings;
    }

    /** The name the user is shown by, and with it what it is compared by. */
    public void setDisplayName(String displayName) {
        this.displayName = displayName;
        this.displayNameKey = DisplayNames.key(displayName);
    }

    public AppUser(@Nullable String email, @Nullable String name, String displayName) {
        this.id = UUID.randomUUID();
        this.displayName = displayName;
        this.displayNameKey = DisplayNames.key(displayName);
        this.email = email;
        this.name = name;
        this.status = UserStatus.PENDING;
        this.createdAt = Instant.now();
        this.lastSignedInAt = this.createdAt;
    }

    /**
     * A copy of the user as stored, which is not the entity manager's: the caller's to read and to change, and saving
     * it changes the stored user as saving one read from the database would.
     */
    public AppUser detachedCopy() {
        AppUser copy = new AppUser();
        copy.id = id;
        copy.email = email;
        copy.name = name;
        copy.displayName = displayName;
        copy.displayNameKey = displayNameKey;
        copy.status = status;
        copy.admin = admin;
        copy.createdAt = createdAt;
        copy.lastSignedInAt = lastSignedInAt;
        copy.timesBlocked = timesBlocked;
        copy.settings = settings;
        copy.markStored();
        return copy;
    }

    /**
     * How the user is shown where an email is wanted: their email, or their display name when they have none. That it is
     * no email is said, as anybody may choose a name that looks like one.
     */
    public String label() {
        return getEmail() != null ? getEmail() : getDisplayName() + " (no email)";
    }
}
