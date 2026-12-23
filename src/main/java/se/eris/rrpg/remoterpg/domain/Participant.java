package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

/**
 * Somebody in a campaign. Kept in memory with the rest of the campaign's play state (see {@code CampaignStore}), whose
 * changes are made one at a time, in the campaign's turn.
 */
@Getter
@Setter
@NoArgsConstructor
public class Participant {

    private UUID id;

    private UUID sessionId;

    private String displayName;

    private Role role;

    /**
     * The SHA-256 (hex) of the secret that gives the same player back their identity (and so their PC tokens) after
     * leaving or on another device. Only the hash is kept, so a copy of the database cannot be used to come back as
     * anybody; the key itself is handed out once, when it is made ({@link #newRejoinKey()}).
     */
    private String rejoinKeyHash;

    /**
     * The rejoin key itself, while it is known in this request: just made, or the one the participant came back
     * with; null otherwise. Never stored.
     */
    private @Nullable String rejoinKey;

    private Instant createdAt;

    /** The signed-in user this participant is, or null for a guest (see AccessControl.md). */
    private @Nullable UUID userId;

    /**
     * When they archived the campaign on their home page, which moves it out of the way there and changes nothing else;
     * null while it is among their campaigns. Nobody else is told.
     */
    private @Nullable Instant archivedAt;

    public Participant(UUID sessionId, String displayName, Role role) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.displayName = displayName;
        this.role = role;
        makeRejoinKey();
        this.createdAt = Instant.now();
    }

    private static final SecureRandom RANDOM = new SecureRandom();

    /**
     * Makes a new rejoin key, 256 random bits as 64 hex characters, in place of the one before, which no longer works.
     * Returns it, to be handed to the participant; only its hash is kept.
     */
    public String newRejoinKey() {
        return makeRejoinKey();
    }

    /** {@link #newRejoinKey()}, which the constructor calls too: as a private method, no subclass can change it. */
    private String makeRejoinKey() {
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
