package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The forms that the rows of one roll say to fill in, and how many times: collected while the tables are rolled, and
 * filled in after by whoever rolled. A roll nobody fills the forms of in (one of a form's tags, or of a derived value)
 * {@linkplain #ignored() ignores} them, so a form cannot have further forms filled in.
 */
public final class FormsToRoll {

    private static final FormsToRoll IGNORED = new FormsToRoll(-1);

    /** A form to fill in {@code count} times, as the table's row says. */
    public record FormToRoll(String table, String form, int count) {
    }

    private final int max;
    private int total;
    private final List<FormToRoll> forms = new ArrayList<>();

    private FormsToRoll(int max) {
        this.max = max;
    }

    /** Collects forms to be filled in up to {@code max} times together. */
    public static @NonNull FormsToRoll upTo(int max) {
        return new FormsToRoll(max);
    }

    /** Leaves the forms alone: their counts are not even worked out, as they may need dice or variables. */
    public static @NonNull FormsToRoll ignored() {
        return IGNORED;
    }

    /**
     * Adds the forms of a row of the table.
     *
     * @throws IllegalArgumentException when a count is not a whole number of at least 0
     * @throws IllegalStateException    when it is more than may be filled in
     */
    public void add(String table, EvaluatedTableEntry entry) {
        if (max < 0) {
            return;
        }
        for (Map.Entry<String, String> form : entry.forms().entrySet()) {
            int count = count(table, form.getKey(), form.getValue());
            total += count;
            if (count > 0) {
                forms.add(new FormToRoll(table, form.getKey(), count));
            }
        }
    }

    private int count(String table, String form, String text) {
        double count;
        try {
            count = Double.parseDouble(text.strip());
        } catch (NumberFormatException e) {
            count = Double.NaN;
        }
        if (!(count >= 0) || count != Math.rint(count)) {
            throw new IllegalArgumentException("Table %s: the number of the form %s is %s, not a whole number of at least 0"
                    .formatted(table, form, text));
        }
        if (count > max - total) {
            throw new IllegalStateException("Table %s: one roll fills in at most %d forms".formatted(table, max));
        }
        return (int) count;
    }

    /** What was collected, in the order the tables were rolled. */
    public @NonNull List<FormToRoll> forms() {
        return List.copyOf(forms);
    }
}
