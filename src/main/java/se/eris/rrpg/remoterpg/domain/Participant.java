package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.hibernate.annotations.DynamicUpdate;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

/**
 * Somebody in a campaign. Only the columns that changed are written ({@link DynamicUpdate}), so two changes made at the
 * same time to different columns (a new role and a new name) both stay.
 */
@DynamicUpdate
@Entity
@Table(name = "participant")
@Getter
@Setter
@NoArgsConstructor
public class Participant extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String displayName;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Role role;

    /**
     * The SHA-256 (hex) of the secret that gives the same player back their identity (and so their PC tokens) after
     * leaving or on another device. Only the hash is kept, so a copy of the database cannot be used to come back as
     * anybody; the key itself is handed out once, when it is made ({@link #newRejoinKey()}).
     */
    @Column(name = "rejoin_key_hash", nullable = false, unique = true)
    private String rejoinKeyHash;

    /**
     * The rejoin key itself, while it is known in this request: just made, or the one the participant came back
     * with; null otherwise. Never stored.
     */
    @Transient
    private String rejoinKey;


    @Column(nullable = false)
    private Instant createdAt;

    /** The signed-in user this participant is, or null for a guest (see AccessControl.md). */
    private UUID userId;

    public Participant(UUID sessionId, String displayName, Role role) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.displayName = displayName;
        this.role = role;
        newRejoinKey();
        this.createdAt = Instant.now();
    }

    private static final SecureRandom RANDOM = new SecureRandom();

    /**
     * Makes a new rejoin key, 256 random bits as 64 hex characters, in place of the one before, which no longer works.
     * Returns it, to be handed to the participant; only its hash is kept.
     */
    public String newRejoinKey() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        rejoinKey = HexFormat.of().formatHex(bytes);
        rejoinKeyHash = hashOf(rejoinKey);
        return rejoinKey;
    }

    /** The SHA-256 of a rejoin key as 64 hex characters, as it is kept (and as migration V84 made it). */
    public static String hashOf(String rejoinKey) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(rejoinKey.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
