package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * Someone who signs in: with Google, Discord or Telegram, each a {@link UserIdentity} of theirs. The email is the one
 * a provider last verified (none for someone who signs in only with Telegram), the name the one last given.
 * Superadmins are named in configuration, not here (see AccessControl.md).
 * <p>
 * Saving writes only the columns that changed ({@link DynamicUpdate}): a sign-in, which writes the names and the time,
 * must not write back the status it read, which would undo an admin's block made meanwhile. An admin's change reads
 * the user locked ({@code AppUserRepository.findLockedById}), so that two at once are made one after the other.
 */
@Entity
@DynamicUpdate
@Table(name = "app_user")
@Getter
@Setter
@NoArgsConstructor
public class AppUser extends NewEntity {

    @Id
    private UUID id;

    /** The email a provider last verified; null when none has. */
    private @Nullable String email;

    /** The name a provider last gave. */
    private String name;

    /** The name the user is shown by: unique ignoring case, changed by them or an admin (see AccessControl.md). */
    @Column(nullable = false)
    private String displayName;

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

    public AppUser(String email, String name, String displayName) {
        this.id = UUID.randomUUID();
        this.displayName = displayName;
        this.email = email;
        this.name = name;
        this.status = UserStatus.PENDING;
        this.createdAt = Instant.now();
        this.lastSignedInAt = this.createdAt;
    }
}
