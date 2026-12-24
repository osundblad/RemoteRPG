package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;

import java.time.Instant;
import java.util.UUID;

/** A label in the image library, such as "lion" or "statue"; known by its id, so its name may change freely. */
@Entity
@Table(name = "library_label")
@Getter
@Setter
@NoArgsConstructor
public class LibraryLabel extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    @Column(nullable = false, length = 50)
    private String name;

    @Column(nullable = false)
    private Instant createdAt;

    public LibraryLabel(String name) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.createdAt = Instant.now();
    }
}
