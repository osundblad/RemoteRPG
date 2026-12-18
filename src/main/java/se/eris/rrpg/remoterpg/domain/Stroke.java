package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/** A freehand line drawn by the GM or, marked as {@code playerDrawn}, by a player. Points are stored as a flat "x,y,x,y,..." string. */
@Getter
@Setter
@NoArgsConstructor
public class Stroke {

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    private String color;

    private double width;

    private String points;

    /** Drawn by a player rather than the GM; players can clear these, and they are never hidden by fog. */
    private boolean playerDrawn;

    /** Who drew it; null for strokes drawn before this was recorded, and for imported ones. */
    private @Nullable UUID authorParticipantId;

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
