package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A freehand line drawn by the GM or, marked as {@code playerDrawn}, by a player. Points are stored as a flat "x,y,x,y,..." string. */
@Entity
@Table(name = "stroke")
@Getter
@Setter
@NoArgsConstructor
public class Stroke extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    @Column(nullable = false)
    private String color;

    @Column(nullable = false)
    private double width;

    @Column(nullable = false, columnDefinition = "text")
    private String points;

    /** Drawn by a player rather than the GM; players can clear these, and they are never hidden by fog. */
    @Column(nullable = false)
    private boolean playerDrawn;

    /** Who drew it; null for strokes drawn before this was recorded, and for imported ones. */
    private UUID authorParticipantId;

    @Column(nullable = false)
    private Instant createdAt;

    public Stroke(UUID sessionId, UUID mapId, String color, double width, String points, boolean playerDrawn) {
        this.playerDrawn = playerDrawn;
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.color = color;
        this.width = width;
        this.points = points;
        this.createdAt = Instant.now();
    }
}
