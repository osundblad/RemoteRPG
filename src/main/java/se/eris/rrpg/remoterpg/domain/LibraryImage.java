package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * A picture in the server-wide image library, uploaded by an admin and labeled. Campaigns never point at it: a game
 * master using it gets a copy among the campaign's own images (see {@link StoredImage#getLibraryImageId()}).
 */
@Entity
@Table(name = "library_image")
@Getter
@Setter
@NoArgsConstructor
public class LibraryImage extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(nullable = false)
    private String contentType;

    @Column(nullable = false)
    private byte[] data;

    /**
     * The SHA-256 of {@link #data}, by which an upload the library has already is found. The database works it out, so
     * it is only for queries: not known here for a picture not read from there.
     */
    @Column(insertable = false, updatable = false)
    @Getter(AccessLevel.NONE)
    @Setter(AccessLevel.NONE)
    private byte @Nullable [] sha256;

    /** In pixels; null when the picture could not be measured (WebP, uploaded before the server read its size). */
    private @Nullable Integer width;
    private @Nullable Integer height;

    /** The admin who uploaded it; null once their account is gone. */
    private @Nullable UUID uploadedBy;

    @Column(nullable = false)
    private Instant createdAt;

    /** When an admin deleted it: it waits in the trash, where it can be restored; null while in the library. */
    private @Nullable Instant trashedAt;

    @ManyToMany
    @JoinTable(name = "library_image_label", joinColumns = @JoinColumn(name = "image_id"),
            inverseJoinColumns = @JoinColumn(name = "label_id"))
    private Set<LibraryLabel> labels = new HashSet<>();

    public LibraryImage(String name, String contentType, byte[] data, @Nullable Integer width,
                        @Nullable Integer height, @Nullable UUID uploadedBy) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.contentType = contentType;
        this.data = data;
        this.width = width;
        this.height = height;
        this.uploadedBy = uploadedBy;
        this.createdAt = Instant.now();
    }
}
