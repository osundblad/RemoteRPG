package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.text.Normalizer;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/**
 * What makes an object stairs (or a ladder, a trapdoor): the way up, the way down, or both. A way leads to the other
 * object on the same map that has a way with the same tag, whichever way that one goes; upper and lower case are the
 * same tag. The tag is all that joins them: nothing is kept of which object is at the other end.
 *
 * @param up   the way up; null when they do not go up
 * @param down the way down; null when they do not go down
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record Stairs(@Nullable Way up, @Nullable Way down) {

    /** The most characters a tag takes, as the object generator draws them. */
    public static final int MAX_TAG_LENGTH = 4;

    /** No stairs. */
    public static final Stairs NONE = new Stairs(null, null);

    /**
     * One way of the stairs.
     *
     * @param tag the tag it shares with the stairs it leads to; null only in what a player is sent, who is told that
     *            the way works and not what it is called
     * @param x   where on the object the way is walked, across it from its middle as a part of its width (-0.5 to 0.5),
     *            for a flight that is not over its middle, as an L-turn's; null, with {@code y}, for its middle
     * @param y   the same down it, as a part of its height
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Way(@Nullable String tag, @Nullable Double x, @Nullable Double y) {

        /** A way over the object's middle. */
        public Way(@Nullable String tag) {
            this(tag, null, null);
        }

        /** What the tag is compared by. */
        @NonNull String key() {
            return Stairs.key(tag);
        }
    }

    /** What a tag is compared by: the same for upper and lower case, and however its accents are written. */
    public static @NonNull String key(@Nullable String tag) {
        return tag == null ? "" : Normalizer.normalize(tag.strip(), Normalizer.Form.NFC).toUpperCase(Locale.ROOT);
    }

    /** The way that goes {@code way}; null when there is none. */
    public @Nullable Way way(StairsWay way) {
        return way == StairsWay.UP ? up : down;
    }

    /** The same stairs with {@code changed} (null: none) as the way that goes {@code way}. */
    public @NonNull Stairs with(StairsWay way, @Nullable Way changed) {
        return way == StairsWay.UP ? new Stairs(changed, down) : new Stairs(up, changed);
    }

    /** Whether they go neither up nor down. */
    public boolean goNowhere() {
        return up == null && down == null;
    }

    /** What the tags are compared by ({@link #key(String)}), the way up's first. */
    public @NonNull Set<String> keys() {
        Set<String> keys = new LinkedHashSet<>();
        if (up != null) {
            keys.add(up.key());
        }
        if (down != null) {
            keys.add(down.key());
        }
        return keys;
    }
}
