package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * Someone who signs in: with Google, Discord or Telegram, each a {@link UserIdentity} of theirs. The email is the one
 * a provider last verified (none for someone who signs in only with Telegram), the name the one last given.
 * Superadmins are named in configuration, not here (see AccessControl.md).
 */
@Entity
@Table(name = "app_user")
@Getter
@Setter
@NoArgsConstructor
public class AppUser extends NewEntity {

    @Id
    private UUID id;

    /** The email a provider last verified; null when none has. */
    private String email;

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
