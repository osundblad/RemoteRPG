package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.Points;
import se.eris.rrpg.remoterpg.fog.Polyline;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

/**
 * A line that blocks vision: a solid wall, a door or window that only blocks while closed, or a secret door. Players
 * only ever learn about doors and windows, and only about those in explored areas. A plain wall may bend on its way
 * ({@link #getBends}); the others are straight.
 */
@Getter
@Setter
@NoArgsConstructor
public class Wall {

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    private double x1;

    private double y1;

    private double x2;

    private double y2;

    /** The points between its ends, as a drawing's points are stored ("x0,y0,x1,y1,..."); null for a straight wall. */
    private @Nullable String bends;

    /**
     * The wall that bent, as it was before it was cut, by its id then: of its pieces, straight ones too, and of a door,
     * secret door or window put in it. Null for all others.
     */
    private @Nullable UUID curveId;

    private WallKind kind;

    private boolean doorOpen;

    /** Secret doors only: the GM has revealed it, so it now works as an ordinary (closed or open) door. */
    private boolean revealed;

    /** The color the GM drew it in ({@code #rrggbb}); null for the default look. */
    private @Nullable String color;

    /** How thick it is drawn, centered on its line; only the look (see {@link WallThickness}). */
    private WallThickness thickness = WallThickness.THIN;

    /** How its free ends are drawn; only the look (see {@link WallCap}). */
    private WallCap cap = WallCap.ROUND;

    /**
     * The object it belongs to, such as the house whose wall, door or window it is: it follows the object when that
     * is moved, turned, resized, duplicated or deleted. Null for a wall of its own.
     */
    private UUID objectId;

    private Instant createdAt;

    public Wall(UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, WallKind kind) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.x1 = x1;
        this.y1 = y1;
        this.x2 = x2;
        this.y2 = y2;
        this.kind = kind;
        this.createdAt = Instant.now();
    }

    /** Whether it stops the PCs' sight: everything but an open door or window (see {@link WallKind#blocksVision}). */
    public boolean blocksVision() {
        return kind == null || kind.blocksVision(revealed, doorOpen);
    }

    /**
     * Whether it stops a token, on a map whose walls stop the players' tokens: walls, closed doors, secret doors not
     * found, and windows, open or not.
     */
    public boolean blocksTokens() {
        return kind == WallKind.WINDOW || blocksVision();
    }

    /** Something that can be opened and closed: a door, a window, or a secret door that has been revealed. */
    @SuppressWarnings("BooleanMethodIsAlwaysInverted")
    public boolean isOpenable() {
        return kind != null && kind.opens(revealed);
    }

    /** Reveals a secret door; it is closed afterwards and works as an ordinary door but stays dashed. */
    public void reveal() {
        if (kind == WallKind.SECRET_DOOR) {
            revealed = true;
            doorOpen = false;
        }
    }

    /** Hides a found secret door again: closed, a secret door the players see as a plain wall until it is found anew. */
    public void hide() {
        if (kind == WallKind.SECRET_DOOR) {
            revealed = false;
            doorOpen = false;
        }
    }

    /** The wall that bends which this one is, or is a piece of, or is in ({@link #getCurveId}); null for none. */
    public @Nullable UUID curve() {
        return curveId == null && bends != null ? id : curveId;
    }

    /** The line it runs along, from its first end by its bends to its second. */
    public @NonNull Polyline line() {
        return Polyline.of(x1, y1, Points.parse(bends), x2, y2);
    }

    /** The straight lines it is made of: one, or for a wall that bends one more than it has bends. */
    public @NonNull List<Segment> segments() {
        return line().lines();
    }

    /** How many straight lines it is made of, which is what it costs to work out what is seen past it. */
    public int lineCount() {
        return bends == null || bends.isEmpty() ? 1 : 1 + (int) (bends.chars().filter(c -> c == ',').count() + 1) / 2;
    }

    /** Sets the points between its ends (x, y, x, y, ...), as they are given; none for a straight wall. */
    public void bendAt(double[] points) {
        bends = points.length == 0 ? null
                : Arrays.stream(points).mapToObj(Double::toString).collect(Collectors.joining(","));
    }

    /** Puts each of its points, {x, y}, its ends and its bends, where {@code place} says. */
    public void movePoints(UnaryOperator<double[]> place) {
        double[] start = place.apply(new double[]{x1, y1});
        double[] end = place.apply(new double[]{x2, y2});
        double[] points = Points.parse(bends);
        for (int i = 0; i + 1 < points.length; i += 2) {
            double[] moved = place.apply(new double[]{points[i], points[i + 1]});
            points[i] = moved[0];
            points[i + 1] = moved[1];
        }
        x1 = start[0];
        y1 = start[1];
        x2 = end[0];
        y2 = end[1];
        bendAt(points);
    }

    /** How long it is, along its bends. */
    public double length() {
        return line().length();
    }
}
