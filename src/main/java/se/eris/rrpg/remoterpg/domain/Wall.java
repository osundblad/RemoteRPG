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
import se.eris.rrpg.remoterpg.fog.Segment;

import java.time.Instant;
import java.util.UUID;

/** A line that blocks vision: a solid wall, or a door that only blocks while closed. Only the GM sees these. */
@Entity
@Table(name = "wall")
@Getter
@Setter
@NoArgsConstructor
public class Wall {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private double x1;

    @Column(nullable = false)
    private double y1;

    @Column(nullable = false)
    private double x2;

    @Column(nullable = false)
    private double y2;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private WallKind kind;

    @Column(nullable = false)
    private boolean doorOpen;

    @Column(nullable = false)
    private Instant createdAt;

    public Wall(UUID sessionId, double x1, double y1, double x2, double y2, WallKind kind) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.x1 = x1;
        this.y1 = y1;
        this.x2 = x2;
        this.y2 = y2;
        this.kind = kind;
        this.createdAt = Instant.now();
    }

    public boolean blocksVision() {
        return kind == WallKind.WALL || !doorOpen;
    }

    public Segment segment() {
        return new Segment(x1, y1, x2, y2);
    }
}
