package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

/**
 * What a check says is wrong with a table or a form: the first {@link #MOST} messages, each at most
 * {@link #MAX_LENGTH} characters, and how many more there were. A message quotes what is wrong, and a table may have
 * very many rows with the same fault, so without a limit they could be many times as large as the table itself.
 */
public final class Messages {

    static final int MOST = 50;
    static final int MAX_LENGTH = 500;
    /** The longest name quoted in many messages, such as a table's in those of its rows. */
    static final int MAX_NAME = 100;

    private final List<String> first = new ArrayList<>();
    private int more;
    private final boolean kept;

    Messages() {
        this(true);
    }

    /** @param kept false for messages nobody reads: they are not even written */
    Messages(boolean kept) {
        this.kept = kept;
    }

    /** False when nobody reads them: what only they need is then not worked out. */
    boolean kept() {
        return kept;
    }

    /** As {@link #add(String)}, of a message written only when it is among those kept. */
    void add(Supplier<String> message) {
        if (!kept) {
            return;
        }
        if (first.size() < MOST) {
            add(message.get());
        } else {
            more++;
        }
    }

    void add(String message) {
        if (!kept) {
            return;
        }
        if (first.size() < MOST) {
            first.add(cut(message, MAX_LENGTH));
        } else {
            more++;
        }
    }

    /** The messages, the last of them saying how many were left out, if any were. */
    @NonNull List<String> list() {
        if (more == 0) {
            return List.copyOf(first);
        }
        List<String> all = new ArrayList<>(first);
        all.add("and %d more".formatted(more));
        return List.copyOf(all);
    }

    /** The text, or its beginning with an ellipsis when it is longer than {@code most} characters. */
    public static @NonNull String cut(String text, int most) {
        if (text.length() <= most) {
            return text;
        }
        // Not between the two halves of a character outside the basic plane, which the database could not store
        int end = Character.isHighSurrogate(text.charAt(most - 2)) ? most - 2 : most - 1;
        return text.substring(0, end) + "\u2026";
    }
}
