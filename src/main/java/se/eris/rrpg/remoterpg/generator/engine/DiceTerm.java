package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.function.IntUnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

/**
 * Dice as players write them, the same in the dice log and in formulas: {@code 3d6}, {@code d20}, {@code 1T10} (T is
 * the Swedish way of writing d), and after the sides, in any order, what is done with them:
 * <ul>
 *     <li>{@code !} explodes them: a die that shows its highest side is rolled again and the new die added, and it may
 *     explode too ({@code d6!}). {@code ^} explodes them too, but a die that explodes counts one less: on a 10,
 *     {@code d10^} is 9 and another d10 added. A die of one side cannot explode.</li>
 *     <li>{@code kh} (or {@code k}) and {@code kl} keep the highest or the lowest of them, {@code dh} and {@code dl}
 *     drop the highest or the lowest, each with how many, 1 when left out: {@code 4d6kh3}, {@code 2d20kl1},
 *     {@code 4d6dl}.</li>
 *     <li>{@code cs} with a comparison counts the dice that succeed rather than adding them up: {@code 5d6cs>=6} is
 *     how many came up 6 ({@code >= <= > < =}).</li>
 * </ul>
 * The dice explode first, then some are kept or dropped, then those kept are counted or added up. The letters may be
 * written in either case. {@code !} followed by {@code =} is the comparison {@code !=}, not an explosion.
 *
 * @param count   how many dice are rolled
 * @param sides   how many sides each has
 * @param explode whether, and how, a die showing its highest side is rolled again
 * @param keep    which dice count; null: all of them
 * @param counts  what a die must show to count as a success; null: the dice are added up
 */
public record DiceTerm(int count, int sides, Explosion explode, Keep keep, Condition counts) {

    /** The most dice a term's explosions add, so a run of luck (or a die that always shows its highest) ends. */
    public static final int MAX_EXPLODED = 100;

    private static final Pattern CORE = Pattern.compile("(\\d*)[dDtT](\\d+)");
    private static final Pattern KEEP = Pattern.compile("(?i)(kh|kl|dh|dl|k)(\\d*)");
    private static final Pattern COUNT = Pattern.compile("(?i)cs(>=|<=|>|<|=)(\\d+)");
    /** What may not follow dice for them to be dice: a letter or digit makes it a word, as {@code d20x}. */
    private static final Pattern WORD_GOES_ON = Pattern.compile("[\\p{L}\\p{N}_]");

    /** Whether a die that shows its highest side is rolled again, and what it then counts. */
    public enum Explosion {
        /** It is not. */
        NONE(""),
        /** It is, and counts in full: {@code !}. */
        FULL("!"),
        /** It is, and counts one less: {@code ^}. */
        ONE_LESS("^");

        /** As written after the sides. */
        public final String symbol;

        Explosion(String symbol) {
            this.symbol = symbol;
        }
    }

    /** Which of the dice count: the {@code dice} highest or lowest kept, or dropped. */
    public record Keep(boolean highest, boolean dropped, int dice) {

        /** As written: kh3, kl1, dh1, dl2. */
        @Override
        public String toString() {
            return (dropped ? "d" : "k") + (highest ? "h" : "l") + dice;
        }
    }

    /** What a die must show to succeed: its face compared with {@code value} by {@code operator}. */
    public record Condition(String operator, int value) {

        public boolean met(int face) {
            return switch (operator) {
                case ">=" -> face >= value;
                case "<=" -> face <= value;
                case ">" -> face > value;
                case "<" -> face < value;
                default -> face == value;
            };
        }
    }

    /**
     * Dice that were rolled: what each die counts in {@code faces}, in the order rolled, a die's explosion right after
     * it (a die that exploded with {@code ^} counts one less than it showed: a d6 showing 6 counts 5); the places in
     * that list of those {@code dropped} (that do not count), of those that {@code exploded} (the die after each is its
     * explosion) and of the {@code successes} when the dice are counted; and the {@code value}, the kept dice added
     * up, or how many succeeded.
     */
    public record Rolled(DiceTerm term, List<Integer> faces, List<Integer> dropped, List<Integer> exploded,
                         List<Integer> successes, int value) {
    }

    /** Dice read from a text, and where in it they end. */
    public record Read(DiceTerm term, int end) {
    }

    /** {@code count} plain dice of {@code sides}. */
    public static @NonNull DiceTerm of(int count, int sides) {
        return new DiceTerm(count, sides, Explosion.NONE, null, null);
    }

    /**
     * The dice written at {@code pos} in {@code text}, with what is done with them; null when what is there is not
     * dice, such as a number, a word ({@code dex}, {@code d20x}) or a function ({@code d(6)}). A number of dice or of
     * sides too large to be a whole number is read as {@link Integer#MAX_VALUE}, for the caller's limit to refuse.
     *
     * @throws IllegalArgumentException when it is dice, but what is done with them cannot be: a die of one side
     *                                  exploding, more dice kept or dropped than are rolled, keeping and dropping both,
     *                                  or the same written twice
     */
    public static @Nullable Read read(String text, int pos) {
        Matcher core = CORE.matcher(text).region(pos, text.length());
        if (!core.lookingAt()) {
            return null;
        }
        int count = core.group(1).isEmpty() ? 1 : whole(core.group(1));
        int sides = whole(core.group(2));
        int end = core.end();
        Explosion explode = Explosion.NONE;
        Keep keep = null;
        Condition counts = null;
        while (end < text.length()) {
            Matcher match;
            if (text.charAt(end) == '!' && !text.startsWith("!=", end) || text.charAt(end) == '^') {
                if (explode != Explosion.NONE) {
                    throw new IllegalArgumentException("Dice explode once, with '!' or '^'");
                }
                explode = text.charAt(end) == '!' ? Explosion.FULL : Explosion.ONE_LESS;
                end++;
            } else if ((match = at(KEEP, text, end)) != null) {
                if (keep != null) {
                    throw new IllegalArgumentException("Dice are kept or dropped once, not '%s' and '%s'"
                            .formatted(keep, match.group()));
                }
                String which = match.group(1).toLowerCase(Locale.ROOT);
                keep = new Keep(!which.endsWith("l"), which.startsWith("d"),
                        match.group(2).isEmpty() ? 1 : whole(match.group(2)));
                end = match.end();
            } else if ((match = at(COUNT, text, end)) != null) {
                if (counts != null) {
                    throw new IllegalArgumentException("Dice are counted once: 'cs' is written twice");
                }
                counts = new Condition(match.group(1), whole(match.group(2)));
                end = match.end();
            } else {
                break;
            }
        }
        if (end < text.length() && WORD_GOES_ON.matcher(text).region(end, end + 1).lookingAt()) {
            return null;
        }
        if (explode != Explosion.NONE && sides == 1) {
            throw new IllegalArgumentException("A die of one side cannot explode");
        }
        if (keep != null && keep.dice() > count) {
            throw new IllegalArgumentException("%d dice cannot %s %d".formatted(count,
                    keep.dropped() ? "drop" : "keep", keep.dice()));
        }
        return new Read(new DiceTerm(count, sides, explode, keep, counts), end);
    }

    /**
     * Rolls the dice, each with {@code random}, which gives a number from 1 to its argument.
     *
     * @throws IllegalArgumentException when they are more than {@link DiceExpression#MAX_DICE}, whatever limit of its
     *                                  own the caller has
     */
    public @NonNull Rolled roll(IntUnaryOperator random) {
        if (count > DiceExpression.MAX_DICE) {
            throw new IllegalArgumentException("At most %d dice".formatted(DiceExpression.MAX_DICE));
        }
        List<Integer> faces = new ArrayList<>();
        List<Integer> exploded = new ArrayList<>();
        int extra = 0;
        for (int i = 0; i < count; i++) {
            int face = random.applyAsInt(sides);
            while (explode != Explosion.NONE && face == sides && extra < MAX_EXPLODED) {
                faces.add(explode == Explosion.ONE_LESS ? face - 1 : face);
                exploded.add(faces.size() - 1);
                face = random.applyAsInt(sides);
                extra++;
            }
            faces.add(face);
        }
        List<Integer> dropped = dropped(faces);
        BitSet out = new BitSet(faces.size());
        dropped.forEach(out::set);
        List<Integer> successes = new ArrayList<>();
        int value = 0;
        for (int i = 0; i < faces.size(); i++) {
            if (out.get(i)) {
                continue;
            }
            if (counts == null) {
                value += faces.get(i);
            } else if (counts.met(faces.get(i))) {
                successes.add(i);
                value++;
            }
        }
        return new Rolled(this, List.copyOf(faces), dropped, List.copyOf(exploded), List.copyOf(successes), value);
    }

    /**
     * The places of the dice that do not count, in order. Of dice that show the same, the one rolled first is taken
     * first, whether to keep or to drop.
     */
    private @NonNull List<Integer> dropped(List<Integer> faces) {
        if (keep == null) {
            return List.of();
        }
        Comparator<Integer> byFace = Comparator.comparing(faces::get);
        // The highest (or lowest) first: the dice to keep when keeping, to drop when dropping.
        List<Integer> order = IntStream.range(0, faces.size()).boxed()
                .sorted(keep.highest() ? byFace.reversed() : byFace)
                .toList();
        int taken = Math.min(keep.dice(), faces.size());
        List<Integer> out = keep.dropped() ? order.subList(0, taken) : order.subList(taken, order.size());
        return out.stream().sorted().toList();
    }

    /** The dice as written: 1d6, 2d20kh1, 5d6!cs>=6, 1d10^. */
    @Override
    public @NonNull String toString() {
        return count + "d" + sides + explode.symbol + (keep == null ? "" : keep)
                + (counts == null ? "" : "cs" + counts.operator() + counts.value());
    }

    private static int whole(String digits) {
        return digits.length() > 9 ? Integer.MAX_VALUE : Integer.parseInt(digits);
    }

    /** The pattern's match that starts right at {@code pos}, or null. */
    private static @Nullable Matcher at(Pattern pattern, String text, int pos) {
        Matcher match = pattern.matcher(text).region(pos, text.length());
        return match.lookingAt() ? match : null;
    }
}
