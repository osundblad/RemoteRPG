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
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A random table of a {@link GeneratorProject}, kept as the JSON of the magic-item table format, or as uploaded text
 * that is still to be fixed (see {@link #problem}).
 */
@Entity
@Table(name = "generator_table")
@Getter
@Setter
@NoArgsConstructor
public class GeneratorTable extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    @Column(nullable = false)
    private UUID projectId;

    /** Unique in the project; other tables roll it with {@code $[name]}. */
    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String content;

    @Column(nullable = false)
    private Instant updatedAt;

    /**
     * Why the table cannot be used yet, for a file uploaded as it was so it can be fixed in the Raw tab; null for a
     * usable table. With a problem, {@link #content} is the uploaded text rather than the table format's JSON.
     */
    private @Nullable String problem;

    /**
     * How large the table counts as for what may be read at once: a twelfth of the memory it takes once read, at the
     * most, or the bytes of its text when that is more, as it is for long texts. A table of usual rows counts as about
     * its text, and one of short rows usually as up to four times that. The database works it out when the table is
     * saved (see its column in V144__baseline.sql, with the numbers), so it is 0 here until the table is read again.
     */
    @Column(insertable = false, updatable = false)
    @Setter(AccessLevel.NONE)
    private long sizeOnceRead;

    public GeneratorTable(UUID projectId, String name, String content) {
        this.id = UUID.randomUUID();
        this.projectId = projectId;
        this.name = name;
        this.content = content;
        this.updatedAt = Instant.now();
    }
}
