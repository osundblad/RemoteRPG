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
 * Someone who signs in with Google, known by Google's stable account id ({@code sub}); the email and name are as
 * Google last gave them. Superadmins are named in configuration, not here (see AccessControl.md).
 */
@Entity
@Table(name = "app_user")
@Getter
@Setter
@NoArgsConstructor
public class AppUser {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true)
    private String googleSub;

    @Column(nullable = false)
    private String email;

    private String name;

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

    public AppUser(String googleSub, String email, String name) {
        this.id = UUID.randomUUID();
        this.googleSub = googleSub;
        this.email = email;
        this.name = name;
        this.status = UserStatus.PENDING;
        this.createdAt = Instant.now();
        this.lastSignedInAt = this.createdAt;
    }
}
