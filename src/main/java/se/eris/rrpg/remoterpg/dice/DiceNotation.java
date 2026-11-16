package se.eris.rrpg.remoterpg.dice;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Dice as players write them: {@code 2d6+1}, {@code d20}, {@code 3T6-2} (T is the Swedish way of writing d), terms
 * joined by {@code +} and {@code -}. A word, optionally ending in a colon, starts a named part, so a damage text such as
 * {@code 1T6+1 sb: +T4} rolls as {@code 1T6+1} plus a part "sb" of {@code +T4}. The first term of a part needs no sign
 * and is then added.
 * <p>
 * Unlike the random tables' expressions this only knows dice and whole numbers, and it keeps every die rolled, so a
 * roll can be shown die by die.
 */
public final class DiceNotation {

    static final int MAX_LENGTH = 200;
    /** Dice in one roll, all terms together. */
    static final int MAX_DICE = 100;
    static final int MAX_SIDES = 1000;
    static final int MAX_NUMBER = 100_000;

    private static final Pattern DICE = Pattern.compile("\\G(\\d*)[dDtT](\\d+)(?![\\p{L}\\d])");
    private static final Pattern NUMBER = Pattern.compile("\\G\\d+(?![\\p{L}\\d])");
    private static final Pattern LABEL = Pattern.compile("\\G\\p{L}[\\p{L}\\p{N}_]*:?");

    /**
     * Dice ({@code sides > 0}: {@code count} dice of that many sides) or a plain {@code number}, added ({@code sign}
     * 1) or subtracted (-1).
     */
    public record Term(int sign, int count, int sides, int number) {

        public boolean isDice() {
            return sides > 0;
        }
    }

    /** A named part of the roll; the first part has no {@code label} unless the text starts with a word. */
    public record Part(String label, List<Term> terms) {
    }

    /** A rolled term: the {@code dice} that came up (empty for a number) and what the term adds, sign included. */
    public record RolledTerm(int sign, int count, int sides, List<Integer> dice, int value) {
    }

    /** A rolled part and its {@code total}. */
    public record RolledPart(String label, List<RolledTerm> terms, int total) {
    }

    /** A complete roll: its parts and their {@code total}. */
    public record Result(List<RolledPart> parts, int total) {
    }

    private final List<Part> parts;

    private DiceNotation(List<Part> parts) {
        this.parts = parts;
    }

    public List<Part> parts() {
        return parts;
    }

    /**
     * @throws IllegalArgumentException with a message for the user when the text is not dice
     */
    public static DiceNotation parse(String text) {
        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("Enter dice to roll, like 2d6+1");
        }
        if (text.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Dice must be at most %d characters".formatted(MAX_LENGTH));
        }
        List<Part> parts = new ArrayList<>();
        String label = null;
        List<Term> terms = new ArrayList<>();
        int sign = 0;
        int dice = 0;
        int pos = 0;
        while (pos < text.length()) {
            char c = text.charAt(pos);
            if (Character.isWhitespace(c)) {
                pos++;
                continue;
            }
            if (c == '+' || c == '-') {
                if (sign != 0) {
                    throw new IllegalArgumentException("Two signs in a row");
                }
                sign = c == '+' ? 1 : -1;
                pos++;
                continue;
            }
            Matcher match = DICE.matcher(text);
            if (match.find(pos) && match.start() == pos) {
                int count = match.group(1).isEmpty() ? 1 : number(match.group(1));
                int sides = number(match.group(2));
                if (count < 1) {
                    throw new IllegalArgumentException("Roll at least one die");
                }
                if (sides < 1 || sides > MAX_SIDES) {
                    throw new IllegalArgumentException("Dice must have 1 to %d sides".formatted(MAX_SIDES));
                }
                dice += count;
                if (dice > MAX_DICE) {
                    throw new IllegalArgumentException("Roll at most %d dice at once".formatted(MAX_DICE));
                }
                terms.add(new Term(termSign(sign, terms, match.group()), count, sides, 0));
                sign = 0;
                pos = match.end();
                continue;
            }
            match = NUMBER.matcher(text);
            if (match.find(pos) && match.start() == pos) {
                terms.add(new Term(termSign(sign, terms, match.group()), 0, 0, number(match.group())));
                sign = 0;
                pos = match.end();
                continue;
            }
            match = LABEL.matcher(text);
            if (match.find(pos) && match.start() == pos) {
                if (sign != 0) {
                    throw new IllegalArgumentException("A sign must come before dice or a number, not '%s'"
                            .formatted(match.group()));
                }
                if (label != null || !terms.isEmpty()) {
                    parts.add(part(label, terms));
                }
                String word = match.group();
                label = word.endsWith(":") ? word.substring(0, word.length() - 1) : word;
                terms = new ArrayList<>();
                pos = match.end();
                continue;
            }
            throw new IllegalArgumentException("Unexpected '%s'".formatted(c));
        }
        if (sign != 0) {
            throw new IllegalArgumentException("Dice cannot end with a sign");
        }
        if (label != null || !terms.isEmpty()) {
            parts.add(part(label, terms));
        }
        if (parts.isEmpty()) {
            throw new IllegalArgumentException("Enter dice to roll, like 2d6+1");
        }
        return new DiceNotation(List.copyOf(parts));
    }

    /** Rolls every die. {@code random} gives a number from 1 to its argument. */
    public Result roll(IntUnaryOperator random) {
        List<RolledPart> rolled = new ArrayList<>();
        int total = 0;
        for (Part part : parts) {
            List<RolledTerm> terms = new ArrayList<>();
            int partTotal = 0;
            for (Term term : part.terms()) {
                List<Integer> dice = new ArrayList<>();
                int value;
                if (term.isDice()) {
                    int sum = 0;
                    for (int i = 0; i < term.count(); i++) {
                        int die = random.applyAsInt(term.sides());
                        dice.add(die);
                        sum += die;
                    }
                    value = term.sign() * sum;
                } else {
                    value = term.sign() * term.number();
                }
                terms.add(new RolledTerm(term.sign(), term.count(), term.sides(), List.copyOf(dice), value));
                partTotal += value;
            }
            rolled.add(new RolledPart(part.label(), List.copyOf(terms), partTotal));
            total += partTotal;
        }
        return new Result(List.copyOf(rolled), total);
    }

    /** The sign of a term: as written, or + for the first term of a part; later terms must have one. */
    private static int termSign(int sign, List<Term> terms, String term) {
        if (sign != 0) {
            return sign;
        }
        if (!terms.isEmpty()) {
            throw new IllegalArgumentException("Missing + or - before '%s'".formatted(term));
        }
        return 1;
    }

    private static Part part(String label, List<Term> terms) {
        if (terms.isEmpty()) {
            throw new IllegalArgumentException("Nothing to roll after '%s'".formatted(label));
        }
        return new Part(label, List.copyOf(terms));
    }

    private static int number(String digits) {
        if (digits.length() > 6 || Integer.parseInt(digits) > MAX_NUMBER) {
            throw new IllegalArgumentException("Numbers must be at most %d".formatted(MAX_NUMBER));
        }
        return Integer.parseInt(digits);
    }
}
