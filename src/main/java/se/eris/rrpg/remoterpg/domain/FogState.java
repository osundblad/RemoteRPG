package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.util.UUID;

/** Persisted fog bitmaps of a map, kept apart from the session row so they are only loaded when needed. */
@Entity
// Only the bitmaps that changed are written: a PC moving within explored ground leaves "explored" as it was.
@DynamicUpdate
@Table(name = "fog_state")
@Getter
@Setter
@NoArgsConstructor
public class FogState {

    @Id
    private UUID mapId;

    @Column(nullable = false)
    private byte[] visible;

    @Column(nullable = false)
    private byte[] explored;

    /** Which parts of which walls the PCs have looked at, see {@code SeenWalls}. */
    @Column(nullable = false)
    private byte[] seenWalls;

    /** The PCs' exact fields of vision at the last recalculation, see {@code Sights}. */
    @Column(nullable = false)
    private byte[] sight;

    @Column(nullable = false)
    private Instant updatedAt;

    /**
     * Which write of the map's fog state this is: a new value from the database's {@code fog_state_version} sequence on
     * every write (see {@code FogService}), never given twice. Not written through the entity.
     */
    @Column(insertable = false, updatable = false)
    private long version;

    public FogState(UUID mapId, byte[] visible, byte[] explored, byte[] seenWalls, byte[] sight) {
        this.mapId = mapId;
        this.visible = visible;
        this.explored = explored;
        this.seenWalls = seenWalls;
        this.sight = sight;
        this.updatedAt = Instant.now();
    }
}
