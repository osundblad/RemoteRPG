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

import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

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
     * Secret that proves somebody is this participant. The client keeps it and presents it when joining again, which
     * gives the same player back their identity (and so their PC tokens) after leaving or on another device.
     * Never part of what other participants receive.
     */
    @Column(nullable = false, unique = true)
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
        this.rejoinKey = newRejoinKey();
        this.createdAt = Instant.now();
    }

    private static final SecureRandom RANDOM = new SecureRandom();

    /** 256 random bits as 64 hex characters. */
    private static String newRejoinKey() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }
}
