package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Stroke;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * {@code points} is a flat list: x0, y0, x1, y1, ... in map pixel coordinates. {@code authorParticipantId} is who drew
 * it, or null when that is not known. The points are plain numbers rather than a list of boxed ones: a map may hold
 * thousands of strokes of thousands of points, read for every snapshot.
 */
public record StrokeDto(UUID id, String color, double width, double[] points, boolean playerDrawn,
                        UUID authorParticipantId) {

    public static @NonNull StrokeDto from(Stroke s) {
        return new StrokeDto(s.getId(), s.getColor(), s.getWidth(), Points.parse(s.getPoints()), s.isPlayerDrawn(),
                s.getAuthorParticipantId());
    }

    /** The points as boxed numbers, for an archive. */
    public @NonNull List<Double> pointList() {
        return Points.boxed(points);
    }

    // An array compares by identity; two strokes are the same when everything in them is.
    @Override
    public boolean equals(Object other) {
        return other instanceof StrokeDto that && id.equals(that.id) && color.equals(that.color)
                && width == that.width && Arrays.equals(points, that.points) && playerDrawn == that.playerDrawn
                && Objects.equals(authorParticipantId, that.authorParticipantId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(id, color, width, Arrays.hashCode(points), playerDrawn, authorParticipantId);
    }

    @Override
    public @NonNull String toString() {
        return "StrokeDto[id=%s, color=%s, width=%s, points=%d values, playerDrawn=%s]"
                .formatted(id, color, width, points.length, playerDrawn);
    }
}
