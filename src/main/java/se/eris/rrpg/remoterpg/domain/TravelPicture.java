package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The picture the GM paints a travel map over, as a scanned map of the land. It is never sent to the players, not even
 * its id: it may show what they have not explored.
 *
 * @param imageId one of the campaign's pictures; null, in a command and in what is told of it, for no picture
 * @param scale   how large it is drawn: board pixels for each of its own
 * @param x       where its top left corner lies on the board, likewise {@code y}
 */
public record TravelPicture(@Nullable UUID imageId, double scale, int x, int y) {

    public static final double MIN_SCALE = 0.01;
    public static final double MAX_SCALE = 100;
    /** How far from the board's corner its own may be, in board pixels. */
    public static final int MAX_OFFSET = 20_000;

    /** That there is no picture. */
    public static final TravelPicture NONE = new TravelPicture(null, 1, 0, 0);

    /** The same as another picture. */
    public TravelPicture showing(@Nullable UUID otherImageId) {
        return new TravelPicture(otherImageId, scale, x, y);
    }
}
