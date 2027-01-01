package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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
 * A campaign's picture: its name, folder and type, and the id everything that shows it (a map, a token, an object, a
 * floor, the campaign) refers to. What it shows is its {@link ImageData}, which other pictures of the campaign with the
 * same bytes share.
 */
@Entity
@Table(name = "image")
@Getter
@Setter
@NoArgsConstructor
public class StoredImage extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    /** Slash separated, e.g. "Monsters/Undead"; empty when the image is in no folder. */
    @Column(nullable = false)
    private String folder = "";

    /** As stored: a floor's picture is a BACKGROUND here (see {@link #floor}). */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    @Getter(AccessLevel.NONE)
    @Setter(AccessLevel.NONE)
    private ImageType type;

    /** A floor's texture, stored with a type that versions from before floors know. */
    @Column(nullable = false)
    @Getter(AccessLevel.NONE)
    @Setter(AccessLevel.NONE)
    private boolean floor;

    @Column(nullable = false)
    private String contentType;

    /** Its bytes ({@link ImageData}), which never change: a picture shows what it showed when it was stored. */
    @Column(nullable = false)
    private UUID dataId;

    @Column(nullable = false)
    private Instant createdAt;

    /** The library image this is a campaign's copy of; null for an image uploaded to the campaign. */
    private @Nullable UUID libraryImageId;

    /** Which of the textures that come with the app this is, as "planks@1"; null for any other image. */
    private @Nullable String builtin;

    /** A new picture, without its bytes yet: {@code ImageService.save} stores them, or finds them stored. */
    public StoredImage(UUID sessionId, String name, ImageType type, String contentType) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.type = storedAs(type);
        this.floor = type == ImageType.FLOOR;
        this.contentType = contentType;
        this.createdAt = Instant.now();
    }

    public ImageType getType() {
        return type(type, floor);
    }

    public void setType(ImageType type) {
        this.type = storedAs(type);
        this.floor = type == ImageType.FLOOR;
    }

    /** The type a picture of this type is stored with. */
    public static ImageType storedAs(ImageType type) {
        return type == ImageType.FLOOR ? ImageType.BACKGROUND : type;
    }

    /** The type of a picture stored with {@code stored}, and as a floor's or not. */
    public static ImageType type(ImageType stored, boolean floor) {
        return floor ? ImageType.FLOOR : stored;
    }
}
