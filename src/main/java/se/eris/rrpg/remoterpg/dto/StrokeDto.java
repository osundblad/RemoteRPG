package se.eris.rrpg.remoterpg.dto;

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

    public static StrokeDto from(Stroke s) {
        return new StrokeDto(s.getId(), s.getColor(), s.getWidth(), points(s.getPoints()), s.isPlayerDrawn(),
                s.getAuthorParticipantId());
    }

    /** The points of a stroke as stored, "x0,y0,x1,y1,...", read without boxing each number. */
    public static double[] points(String stored) {
        if (stored == null || stored.isEmpty()) {
            return new double[0];
        }
        int count = 1;
        for (int i = 0; i < stored.length(); i++) {
            if (stored.charAt(i) == ',') {
                count++;
            }
        }
        double[] points = new double[count];
        int start = 0;
        for (int n = 0; n < count; n++) {
            int end = stored.indexOf(',', start);
            if (end < 0) {
                end = stored.length();
            }
            points[n] = Double.parseDouble(stored.substring(start, end));
            start = end + 1;
        }
        return points;
    }

    /** The points as boxed numbers, for an archive. */
    public List<Double> pointList() {
        return Arrays.stream(points).boxed().toList();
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
    public String toString() {
        return "StrokeDto[id=%s, color=%s, width=%s, points=%d values, playerDrawn=%s]"
                .formatted(id, color, width, points.length, playerDrawn);
    }
}
