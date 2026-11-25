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

@Entity
@Table(name = "image")
@Getter
@Setter
@NoArgsConstructor
public class StoredImage extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    /** Slash separated, e.g. "Monsters/Undead"; empty when the image is in no folder. */
    @Column(nullable = false)
    private String folder = "";

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ImageType type;

    @Column(nullable = false)
    private String contentType;

    @Column(nullable = false)
    private byte[] data;

    @Column(nullable = false)
    private Instant createdAt;

    /** The library image this is a campaign's copy of; null for an image uploaded to the campaign. */
    private UUID libraryImageId;

    /** Which of the textures that come with the app this is, as "planks@1"; null for any other image. */
    private String builtin;

    public StoredImage(UUID sessionId, String name, ImageType type, String contentType, byte[] data) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.type = type;
        this.contentType = contentType;
        this.data = data;
        this.createdAt = Instant.now();
    }
}
