package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * A statement that adds to what the database keeps of a campaign beside its play state (a roll of its dice log, a line
 * of a fight's log): sent with the campaign's next save, after those made before it (see {@link DelayedWrites#later}).
 * Unlike a {@link Change} it is not what a thing is now, which a later change replaces: each one is sent, once.
 *
 * @param sql  the statement, with a mark for each value
 * @param args its values, in the order of the marks
 */
public record LaterWrite(String sql, List<@Nullable Object> args) {

    public LaterWrite {
        args = Collections.unmodifiableList(new ArrayList<>(args));
    }

    /** About how many bytes it takes in memory: its texts, and what the statement and its other values need. */
    int bytes() {
        int bytes = 500;
        for (Object arg : args) {
            bytes += arg instanceof String text ? text.length() : 0;
        }
        return bytes;
    }

    /** Without the values, which are the players' own: it may end up in a log. */
    @Override
    public String toString() {
        return "LaterWrite[" + sql + "]";
    }

    /** The statement with these values. */
    public static LaterWrite of(String sql, @Nullable Object... args) {
        return new LaterWrite(sql, Arrays.asList(args));
    }
}
