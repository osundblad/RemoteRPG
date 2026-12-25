package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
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
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * One way a user signs in: an account at a provider, known by the provider's own id for it ({@code subject}), with
 * the email and name it last gave (see AccessControl.md).
 */
@Entity
@EntityListeners(UserChangeListener.class)
@Table(name = "user_identity")
@Getter
@Setter
@NoArgsConstructor
public class UserIdentity extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    @Column(nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private SignInProvider provider;

    @Column(nullable = false)
    private String subject;

    private @Nullable String email;

    /** Whether the provider has checked that the account holds the email. */
    @Column(nullable = false)
    private boolean emailVerified;

    private @Nullable String name;

    @Column(nullable = false)
    private Instant createdAt;

    public UserIdentity(UUID userId, SignInProvider provider, String subject) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.provider = provider;
        this.subject = subject;
        this.createdAt = Instant.now();
    }
}
