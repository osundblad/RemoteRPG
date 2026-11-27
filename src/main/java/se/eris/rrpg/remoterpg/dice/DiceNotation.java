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
 * A term that follows another without a sign starts a separate roll with a total of its own: {@code d20 d20 d6+1} is
 * three rolls, a d20, another d20 and a d6+1.
 * <p>
 * Unlike the random tables' expressions this only knows dice and whole numbers, and it keeps every die rolled, so a
 * roll can be shown die by die.
 */
public final class DiceNotation {

    static final int MAX_LENGTH = 200;
    /** Dice in one text, all rolls together. */
    static final int MAX_DICE = 100;
    static final int MAX_SIDES = 1000;
    static final int MAX_NUMBER = 100_000;

    private static final Pattern DICE = Pattern.compile("(\\d*)[dDtT](\\d+)(?![\\p{L}\\d])");
    private static final Pattern NUMBER = Pattern.compile("\\d+(?![\\p{L}\\d])");
    private static final Pattern LABEL = Pattern.compile("\\p{L}[\\p{L}\\p{N}_]*:?");

    /**
     * Dice ({@code sides > 0}: {@code count} dice of that many sides) or a plain {@code number}, added ({@code sign}
     * 1) or subtracted (-1).
     */
    public record Term(int sign, int count, int sides, int number) {

        public boolean isDice() {
            return sides > 0;
        }
    }

    /** A named part of a roll; the first part has no {@code label} unless the roll starts with a word. */
    public record Part(String label, List<Term> terms) {
    }

    /** A rolled term: the {@code dice} that came up (empty for a number) and what the term adds, sign included. */
    public record RolledTerm(int sign, int count, int sides, List<Integer> dice, int value) {
    }

    /** A rolled part and its {@code total}. */
    public record RolledPart(String label, List<RolledTerm> terms, int total) {
    }

    /** One of the separate rolls: its parts and their {@code total}. */
    public record RolledRoll(List<RolledPart> parts, int total) {
    }

    /** Everything rolled: one entry per separate roll, in the order written. */
    public record Result(List<RolledRoll> rolls) {
    }

    /** The separate rolls, each made of its parts. */
    private final List<List<Part>> rolls;

    private DiceNotation(List<List<Part>> rolls) {
        this.rolls = rolls;
    }

    /** The separate rolls, in the order written, each made of its parts. */
    public List<List<Part>> rolls() {
        return rolls;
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
        Rolls rolls = new Rolls();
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
            Matcher match = at(DICE, text, pos);
            if (match != null) {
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
                rolls.add(sign, count, sides, 0);
                sign = 0;
                pos = match.end();
                continue;
            }
            match = at(NUMBER, text, pos);
            if (match != null) {
                rolls.add(sign, 0, 0, number(match.group()));
                sign = 0;
                pos = match.end();
                continue;
            }
            match = at(LABEL, text, pos);
            if (match != null) {
                if (sign != 0) {
                    throw new IllegalArgumentException("A sign must come before dice or a number, not '%s'"
                            .formatted(match.group()));
                }
                String word = match.group();
                rolls.name(word.endsWith(":") ? word.substring(0, word.length() - 1) : word);
                pos = match.end();
                continue;
            }
            throw new IllegalArgumentException("Unexpected '%s'".formatted(c));
        }
        if (sign != 0) {
            throw new IllegalArgumentException("Dice cannot end with a sign");
        }
        return new DiceNotation(rolls.finish());
    }

    /** Collects the separate rolls while parsing: the finished ones, and the parts and terms of the one being read. */
    private static final class Rolls {

        private final List<List<Part>> finished = new ArrayList<>();
        private List<Part> parts = new ArrayList<>();
        private String label;
        private List<Term> terms = new ArrayList<>();

        /** Adds a term ({@code sign} 0: none written). Without a sign after another term it starts a separate roll. */
        void add(int sign, int count, int sides, int number) {
            if (sign == 0 && !terms.isEmpty()) {
                endRoll();
            }
            terms.add(new Term(sign == 0 ? 1 : sign, count, sides, number));
        }

        /** Starts a named part of the roll being read. */
        void name(String word) {
            endPart();
            label = word;
        }

        List<List<Part>> finish() {
            endRoll();
            if (finished.isEmpty()) {
                throw new IllegalArgumentException("Enter dice to roll, like 2d6+1");
            }
            return List.copyOf(finished);
        }

        private void endPart() {
            if (label != null || !terms.isEmpty()) {
                parts.add(part(label, terms));
            }
            label = null;
            terms = new ArrayList<>();
        }

        private void endRoll() {
            endPart();
            if (!parts.isEmpty()) {
                finished.add(List.copyOf(parts));
            }
            parts = new ArrayList<>();
        }
    }

    /** Rolls every die. {@code random} gives a number from 1 to its argument. */
    public Result roll(IntUnaryOperator random) {
        return new Result(rolls.stream().map(parts -> roll(parts, random)).toList());
    }

    private static RolledRoll roll(List<Part> parts, IntUnaryOperator random) {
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
        return new RolledRoll(List.copyOf(rolled), total);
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

    /** The pattern's match that starts right at {@code pos} (it may look ahead to the text's end), or null. */
    private static Matcher at(Pattern pattern, String text, int pos) {
        Matcher match = pattern.matcher(text).region(pos, text.length());
        return match.lookingAt() ? match : null;
    }
}
