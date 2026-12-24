package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.jspecify.annotations.NonNull;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.UUID;

/**
 * The bytes of a campaign's pictures, kept once however many of its pictures ({@link StoredImage}) show them: the same
 * file uploaded again, under its name or another, is one of these. Never changed once stored; deleted with the last
 * picture that shows it.
 */
@Entity
@Table(name = "image_data")
@Getter
@NoArgsConstructor
public class ImageData extends NewEntity {

    @Id
    private @NonNull UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    /** The SHA-256 of {@link #data}, by which an upload the campaign has already is found. */
    @Column(nullable = false)
    private byte[] sha256;

    /** How many bytes {@link #data} is, for lists that show it without reading it. */
    @Column(nullable = false)
    private int size;

    @Column(nullable = false)
    private byte[] data;

    @Column(nullable = false)
    private Instant createdAt;

    /** The campaign's bytes {@code data}, whose SHA-256 ({@link #sha256(byte[])}) is {@code sha256}. */
    public ImageData(UUID sessionId, byte[] data, byte[] sha256) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.sha256 = sha256;
        this.size = data.length;
        this.data = data;
        this.createdAt = Instant.now();
    }

    /** The SHA-256 of the bytes, as stored in {@link #sha256}. */
    public static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
        }
    }
}
