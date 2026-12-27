package se.eris.rrpg.remoterpg.dice;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.DiceRecord;
import se.eris.rrpg.remoterpg.generator.engine.DiceTerm;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What players write in the dice log: dice and formulas in the language of the random tables' expressions (see
 * {@link DiceExpression}): {@code 2d6+1}, {@code 3T6-2} (T is the Swedish way of writing d), {@code 4d6kh3},
 * {@code d6!}, {@code d10^}, {@code 5d6cs>=6} (see {@link DiceTerm}), {@code ndl(1, 2, 20)}, {@code floor(d6 / 2)},
 * and tests such as {@code d100 <= 45}, whose result is a success or a failure. Two things only the dice log reads:
 * <ul>
 *     <li>A term that follows another without a sign starts a separate roll with a total of its own:
 *     {@code d20 d20 d6+1} is three rolls, a d20, another d20 and a d6+1.</li>
 *     <li>A word, maybe ending in a colon, or a text in quotes, names a part of the roll: {@code 1T6+1 sb: +T4} rolls
 *     as {@code 1T6+1} plus a part "sb:" of {@code +T4}, and {@code "Three d6: " 3d6} has one part, "Three d6:". The
 *     part after a name is added to the roll, whatever its sign.</li>
 * </ul>
 * Plain sums of dice and whole numbers are shown term by term ({@code [2, 5] + 1}); a formula shows the dice it rolled
 * and its value. A test, and a formula whose value is text, is a roll on its own.
 */
public final class DiceNotation {

    /** The longest text of dice to roll. */
    public static final int MAX_LENGTH = 200;
    /** Dice in one text, all rolls together; the dice that explosions add are not counted. */
    static final int MAX_DICE = 100;
    static final int MAX_SIDES = 1000;
    static final int MAX_NUMBER = 100_000;

    private static final Pattern NUMBER = Pattern.compile("\\d+(?![\\p{L}\\d])");
    private static final Pattern WORD = Pattern.compile("\\p{L}[\\p{L}\\p{N}_]*:?");
    private static final Pattern TEST = Pattern.compile("<=|>=|==|!=|<|>");
    /** What may follow a sum in a formula, so that the sum is not all of its part. */
    private static final String FORMULA_GOES_ON = "*/%^?:&|=!<>()[],.";
    /** What the formula engine adds to its errors, which the dice log leaves out: the user just wrote the text. */
    private static final Pattern IN_EXPRESSION = Pattern.compile(" in expression \\[.*]$", Pattern.DOTALL);

    /** Dice, or a whole {@code number} when there are none, added ({@code sign} 1) or subtracted (-1). */
    public record Term(int sign, DiceTerm dice, int number) {

        public boolean isDice() {
            return dice != null;
        }
    }

    /**
     * A part of a roll: its {@code label} as shown ({@code sb:}, {@code Three d6:}), or null; and either a sum of
     * {@code terms}, maybe compared with another by {@code test} ({@code d20+5 >= 15}), or a {@code formula}.
     */
    public record Part(String label, List<Term> terms, Test test, Formula formula) {

        /** Whether its result is a success or a failure. */
        boolean isTest() {
            return test != null || formula != null && formula.test();
        }
    }

    /** What a sum is compared with: by its {@code operator} ({@code <=}, ...), with the sum of {@code terms}. */
    public record Test(String operator, List<Term> terms) {
    }

    /** A formula, as written, and whether it is a test (its value is then 1 for a success, 0 for a failure). */
    public record Formula(String text, boolean test) {
    }

    /**
     * A rolled term: the {@code dice} that came up (empty for a number), each as it counts (a die that exploded with
     * {@code ^} one less than it showed), and the {@code value} the term adds, sign included. The places in
     * {@code dice} of those {@code dropped} (they do not count), of those that {@code exploded} (the die after each is
     * its explosion) and of the {@code successes} when the dice are counted; each is left out of the JSON when empty.
     */
    public record RolledTerm(int sign, int count, int sides, List<Integer> dice, int value,
                             @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Integer> dropped,
                             @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Integer> exploded,
                             @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Integer> successes) {

        /** Lists left out of the JSON (when empty) are read back as empty ones. */
        public RolledTerm {
            dropped = dropped == null ? List.of() : dropped;
            exploded = exploded == null ? List.of() : exploded;
            successes = successes == null ? List.of() : successes;
        }

        /** Dice that all count, none exploded and none counted, or a number. */
        public RolledTerm(int sign, int count, int sides, List<Integer> dice, int value) {
            this(sign, count, sides, dice, value, List.of(), List.of(), List.of());
        }

        /** The dice rolled, added ({@code sign} 1) or subtracted (-1). */
        public static @NonNull RolledTerm of(int sign, DiceTerm.Rolled rolled) {
            return new RolledTerm(sign, rolled.term().count(), rolled.term().sides(), rolled.faces(),
                    sign * rolled.value(), rolled.dropped(), rolled.exploded(), rolled.successes());
        }
    }

    /**
     * A rolled part and its {@code total}. A sum's terms are shown with their signs; a {@code formula}'s are the dice
     * it rolled, its total worked out from them. A test of a sum has what it was {@code compared} with.
     */
    public record RolledPart(String label, List<RolledTerm> terms, int total,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Compared compared,
                             @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean formula) {

        /** A part that is a sum. */
        public RolledPart(String label, List<RolledTerm> terms, int total) {
            this(label, terms, total, null, false);
        }
    }

    /** The other side of a test: its {@code operator} ({@code <=}, ...) and the sum of {@code terms}, its total. */
    public record Compared(String operator, List<RolledTerm> terms, int total) {
    }

    /**
     * One of the separate rolls: its parts and their {@code total}. A test has its {@code success} (and a total of 1
     * or 0); a formula whose value is text, or a number that is not whole, has it as {@code text}. A test rolled from a
     * sheet may have a {@code level} beyond its success, such as a critical or a fumble.
     */
    public record RolledRoll(List<RolledPart> parts, int total,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Boolean success,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String text,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String level) {

        public RolledRoll(List<RolledPart> parts, int total) {
            this(parts, total, null, null, null);
        }

        public RolledRoll(List<RolledPart> parts, int total, Boolean success, String text) {
            this(parts, total, success, text, null);
        }
    }

    /** Everything rolled: one entry per separate roll, in the order written. */
    public record Result(List<RolledRoll> rolls) {
    }

    /** The separate rolls, each made of its parts. */
    private final List<List<Part>> rolls;
    /** The dice of the sums, which with those the formulas roll may be at most {@link #MAX_DICE}. */
    private final int sumDice;

    private DiceNotation(List<List<Part>> rolls, int sumDice) {
        this.rolls = rolls;
        this.sumDice = sumDice;
    }

    /** The separate rolls, in the order written, each made of its parts. */
    public List<List<Part>> rolls() {
        return rolls;
    }

    /**
     * @throws IllegalArgumentException with a message for the user when the text is not dice
     */
    public static @NonNull DiceNotation parse(String text) {
        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("Enter dice to roll, like 2d6+1");
        }
        if (text.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Dice must be at most %d characters".formatted(MAX_LENGTH));
        }
        try {
            Reader reader = new Reader(text);
            return new DiceNotation(reader.rolls(), reader.dice);
        } catch (IllegalArgumentException e) {
            throw plain(e);
        }
    }

    /** Reads a text into rolls, and their parts. */
    private static final class Reader {

        private final String text;
        private int pos;
        /** The dice in the sums read so far; a formula's dice are counted as they are rolled. */
        private int dice;

        Reader(String text) {
            this.text = text;
        }

        @NonNull List<List<Part>> rolls() {
            List<List<Part>> rolls = new ArrayList<>();
            List<Part> parts = new ArrayList<>();
            String label = null;
            while (true) {
                skipSpace();
                if (pos >= text.length()) {
                    break;
                }
                String name = label();
                if (name != null) {
                    if (label != null) {
                        throw new IllegalArgumentException("Nothing to roll after '%s'".formatted(label));
                    }
                    label = name;
                    continue;
                }
                char c = text.charAt(pos);
                if (c != '+' && c != '-' && label == null && !parts.isEmpty()) {
                    rolls.add(roll(parts));
                    parts = new ArrayList<>();
                }
                parts.add(part(label));
                label = null;
            }
            if (label != null) {
                throw new IllegalArgumentException("Nothing to roll after '%s'".formatted(label));
            }
            if (!parts.isEmpty()) {
                rolls.add(roll(parts));
            }
            return List.copyOf(rolls);
        }

        /** A roll's parts; a test is a roll on its own. */
        private static @NonNull List<Part> roll(List<Part> parts) {
            if (parts.size() > 1 && parts.stream().anyMatch(Part::isTest)) {
                throw new IllegalArgumentException("A test, such as d20 >= 15, cannot be added to other dice");
            }
            return List.copyOf(parts);
        }

        /**
         * The name of a part starting here, as shown, which is then read: a text in quotes, or a word that is not
         * dice ({@code d20}) or a function ({@code floor(}); null when there is none.
         */
        private @Nullable String label() {
            char c = text.charAt(pos);
            if (c == '"' || c == '\'') {
                int end = text.indexOf(c, pos + 1);
                if (end < 0) {
                    throw new IllegalArgumentException("A text in quotes is never closed");
                }
                String label = text.substring(pos + 1, end).strip();
                if (label.isEmpty()) {
                    throw new IllegalArgumentException("Write a name between the quotes");
                }
                pos = end + 1;
                return label;
            }
            Matcher word = at(WORD, pos);
            if (word == null || DiceTerm.read(text, pos) != null) {
                return null;
            }
            String name = word.group();
            if (!name.endsWith(":") && nextIs(word.end(), '(')) {
                return null;
            }
            pos = word.end();
            return name.endsWith(":") ? name : name + ":";
        }

        /** The part starting here: a sum, a test of one, or else a formula. */
        private @NonNull Part part(String label) {
            int start = pos;
            List<Term> left = sum();
            if (left != null) {
                Matcher operator = at(TEST, pos);
                if (operator == null && ended()) {
                    count(left);
                    return new Part(label, left, null, null);
                }
                if (operator != null) {
                    pos = operator.end();
                    List<Term> right = sum();
                    if (right != null && ended()) {
                        count(left);
                        count(right);
                        return new Part(label, left, new Test(operator.group(), right), null);
                    }
                }
            }
            DiceExpression.Extent formula = DiceExpression.checkPart(text, start);
            pos = formula.end();
            return new Part(label, null, null, new Formula(text.substring(start, pos).strip(), formula.test()));
        }

        /**
         * Dice and whole numbers joined by {@code +} and {@code -}, the first maybe with a sign too, and the space
         * after them; null when what is here is not only that, such as a formula, which is then read from its start.
         */
        private @Nullable List<Term> sum() {
            List<Term> terms = new ArrayList<>();
            while (true) {
                skipSpace();
                int sign = 0;
                if (pos < text.length() && (text.charAt(pos) == '+' || text.charAt(pos) == '-')) {
                    sign = text.charAt(pos) == '+' ? 1 : -1;
                    pos++;
                    skipSpace();
                } else if (!terms.isEmpty()) {
                    return terms;
                }
                Term term = term(sign == 0 ? 1 : sign);
                if (term == null) {
                    return null;
                }
                terms.add(term);
            }
        }

        /** Dice or a whole number here, or null. */
        private @Nullable Term term(int sign) {
            DiceTerm.Read read = DiceTerm.read(text, pos);
            if (read != null) {
                DiceTerm dice = read.term();
                if (dice.count() < 1) {
                    throw new IllegalArgumentException("Roll at least one die");
                }
                if (dice.sides() < 1 || dice.sides() > MAX_SIDES) {
                    throw sides();
                }
                pos = read.end();
                return new Term(sign, dice, 0);
            }
            Matcher number = at(NUMBER, pos);
            if (number == null) {
                return null;
            }
            pos = number.end();
            return new Term(sign, null, number(number.group()));
        }

        /** Whether the sum just read ends its part: nothing follows that makes it part of a formula. */
        private boolean ended() {
            skipSpace();
            return pos >= text.length() || FORMULA_GOES_ON.indexOf(text.charAt(pos)) < 0;
        }

        private void count(List<Term> terms) {
            for (Term term : terms) {
                if (term.isDice()) {
                    if (term.dice().count() > MAX_DICE - dice) {
                        throw tooManyDice();
                    }
                    dice += term.dice().count();
                }
            }
        }

        /** Whether the next character from {@code from}, after any space, is {@code c}. */
        private boolean nextIs(int from, char c) {
            int at = from;
            while (at < text.length() && Character.isWhitespace(text.charAt(at))) {
                at++;
            }
            return at < text.length() && text.charAt(at) == c;
        }

        private void skipSpace() {
            while (pos < text.length() && Character.isWhitespace(text.charAt(pos))) {
                pos++;
            }
        }

        /** The pattern's match that starts right at {@code from} (it may look ahead to the text's end), or null. */
        private @Nullable Matcher at(Pattern pattern, int from) {
            Matcher match = pattern.matcher(text).region(from, text.length());
            return match.lookingAt() ? match : null;
        }
    }

    /**
     * Rolls every die. {@code random} gives a number from 1 to its argument.
     *
     * @throws IllegalArgumentException when a formula cannot be worked out with the dice that came up, such as a
     *                                  division by zero, or the branch it took rolls more dice than the log takes
     */
    public @NonNull Result roll(IntUnaryOperator random) {
        Dice dice = new Dice(random, sumDice);
        try {
            return new Result(rolls.stream().map(parts -> roll(parts, dice)).toList());
        } catch (IllegalArgumentException e) {
            throw plain(e);
        }
    }

    private static @NonNull RolledRoll roll(List<Part> parts, Dice dice) {
        List<RolledPart> rolled = new ArrayList<>();
        int total = 0;
        Boolean success = null;
        String text = null;
        for (Part part : parts) {
            if (part.formula() != null) {
                List<RolledTerm> terms = new ArrayList<>();
                DiceExpression.Part value = DiceExpression.evaluatePart(part.formula().text(), 0, dice.into(terms));
                int partTotal = 0;
                Integer whole = value.text() ? null : whole(value.value());
                if (value.test()) {
                    success = DiceExpression.truthy(value.value());
                    partTotal = success ? 1 : 0;
                } else if (whole != null) {
                    partTotal = whole;
                } else if (parts.size() > 1) {
                    throw new IllegalArgumentException("'%s' is not a whole number to add to other dice"
                            .formatted(value.value()));
                } else {
                    text = value.value();
                }
                rolled.add(new RolledPart(part.label(), List.copyOf(terms), partTotal, null, true));
                total += partTotal;
                continue;
            }
            List<RolledTerm> terms = sum(part.terms(), dice.random);
            int partTotal = total(terms);
            Compared compared = null;
            if (part.test() != null) {
                List<RolledTerm> other = sum(part.test().terms(), dice.random);
                compared = new Compared(part.test().operator(), other, total(other));
                success = compare(partTotal, part.test().operator(), compared.total());
                total = success ? 1 : 0;
            } else {
                total += partTotal;
            }
            rolled.add(new RolledPart(part.label(), terms, partTotal, compared, false));
        }
        return new RolledRoll(List.copyOf(rolled), total, success, text);
    }

    private static @NonNull List<RolledTerm> sum(List<Term> terms, IntUnaryOperator random) {
        return terms.stream()
                .map(term -> term.isDice()
                        ? RolledTerm.of(term.sign(), term.dice().roll(random))
                        : new RolledTerm(term.sign(), 0, 0, List.of(), term.sign() * term.number()))
                .toList();
    }

    private static int total(List<RolledTerm> terms) {
        return terms.stream().mapToInt(RolledTerm::value).sum();
    }

    private static boolean compare(int left, String operator, int right) {
        return switch (operator) {
            case "<=" -> left <= right;
            case ">=" -> left >= right;
            case "<" -> left < right;
            case ">" -> left > right;
            case "==" -> left == right;
            default -> left != right;
        };
    }

    /** The value as a whole number, or null when it is not one (2.5, or too large). */
    private static @Nullable Integer whole(String value) {
        try {
            return Integer.valueOf(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /**
     * The dice of one roll of the text: rolls those of the formulas, keeps what each formula rolled, and refuses dice
     * with more sides, or more dice in all, than the dice log takes (a formula's are only known once rolled).
     */
    private static final class Dice {

        private final IntUnaryOperator random;
        /** The dice rolled: those of the sums, counted when read, and those the formulas rolled so far. */
        private int rolled;

        Dice(IntUnaryOperator random, int sumDice) {
            this.random = random;
            this.rolled = sumDice;
        }

        /** The dice for a formula, which keep what it rolls in {@code terms}. */
        @NonNull DiceRecord into(List<RolledTerm> terms) {
            return new DiceRecord() {
                @Override
                public int applyAsInt(int sides) {
                    if (sides > MAX_SIDES) {
                        throw sides();
                    }
                    return random.applyAsInt(sides);
                }

                @Override
                public void rolled(DiceTerm.Rolled dice) {
                    rolled += Math.max(1, dice.term().count()); // a function may roll none, or fewer
                    if (rolled > MAX_DICE) {
                        throw tooManyDice();
                    }
                    terms.add(RolledTerm.of(1, dice));
                }
            };
        }
    }

    private static @NonNull IllegalArgumentException sides() {
        return new IllegalArgumentException("Dice must have 1 to %d sides".formatted(MAX_SIDES));
    }

    private static @NonNull IllegalArgumentException tooManyDice() {
        return new IllegalArgumentException("Roll at most %d dice at once".formatted(MAX_DICE));
    }

    private static int number(String digits) {
        if (digits.length() > 6 || Integer.parseInt(digits) > MAX_NUMBER) {
            throw new IllegalArgumentException("Numbers must be at most %d".formatted(MAX_NUMBER));
        }
        return Integer.parseInt(digits);
    }

    /** The error without what the formula engine adds to it: the user has just written the text. */
    private static IllegalArgumentException plain(IllegalArgumentException e) {
        String message = e.getMessage() == null ? "" : e.getMessage();
        String shorter = IN_EXPRESSION.matcher(message).replaceFirst("");
        return shorter.equals(message) ? e : new IllegalArgumentException(shorter, e);
    }
}
