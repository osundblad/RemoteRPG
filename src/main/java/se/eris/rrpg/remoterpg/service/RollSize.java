package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledPart;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledRoll;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledTerm;
import se.eris.rrpg.remoterpg.dto.RollDto;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** How large a line of the dice log is, by which the log is limited, as well as by the number of its lines. */
final class RollSize {

    /** About what a line takes in memory with nothing rolled, and a separate roll, a part, a term and a die of it. */
    private static final int LINE = 500;
    private static final int ROLL = 120;
    private static final int PART = 80;
    private static final int TERM = 100;
    private static final int DIE = 20;
    /** What a text takes besides its characters. */
    private static final int TEXT = 50;

    /** The longest label of a line the server makes, which may name a skill with its difficulty, or a weapon. */
    static final int MAX_LABEL = 200;

    private RollSize() {
    }

    /** How many dice came up and numbers stand in the rolls; a part with neither counts as one. */
    static int count(@Nullable List<RolledRoll> rolls) {
        int count = 0;
        if (rolls != null) {
            for (RolledRoll roll : rolls) {
                count += count(roll);
            }
        }
        return count;
    }

    private static int count(RolledRoll roll) {
        int count = 0;
        for (RolledPart part : roll.parts()) {
            count += Math.max(1, count(part.terms(), 1))
                    + (part.compared() == null ? 0 : Math.max(1, count(part.compared().terms(), 1)));
        }
        return Math.max(1, count);
    }

    /** How many dice came up in the terms, each term counting at least {@code least} (a number has no dice). */
    private static int count(List<RolledTerm> terms, int least) {
        int count = 0;
        for (RolledTerm term : terms) {
            count += Math.max(least, term.dice().size());
        }
        return count;
    }

    /**
     * The line with at most {@code max} dice and numbers in it: the rolls that do not fit have only their totals, and
     * once those come to {@code max} too, nothing. Its label is cut to {@link #MAX_LABEL}. The line itself when it all
     * fits, as every ordinary one does.
     */
    static @NonNull RollDto shortened(RollDto line, int max) {
        long count = count(line.results());
        if (line.pcs() != null) {
            for (RollDto.PcRoll pc : line.pcs()) {
                count += count(pc.results());
            }
        }
        String label = cut(line.label(), MAX_LABEL);
        if (count <= max) {
            return Objects.equals(label, line.label()) ? line
                    : line.stamped(line.name(), line.notation(), line.results(), line.pcs(), label, line.admin());
        }
        Room room = new Room(max);
        List<RolledRoll> results = room.fit(line.results());
        List<RollDto.PcRoll> pcs = line.pcs() == null ? null : line.pcs().stream()
                .map(pc -> new RollDto.PcRoll(pc.tokenId(), pc.name(), room.fit(pc.results()))).toList();
        return line.stamped(line.name(), line.notation(), results, pcs, label, line.admin());
    }

    /** The room left in a line, for rolls as they are and for totals. */
    private static final class Room {

        private int whole;
        private int totals;

        Room(int max) {
            whole = max;
            totals = max;
        }

        @Nullable List<RolledRoll> fit(@Nullable List<RolledRoll> rolls) {
            if (rolls == null) {
                return null;
            }
            List<RolledRoll> fitting = new ArrayList<>();
            for (RolledRoll roll : rolls) {
                int count = count(roll);
                if (count <= whole) {
                    whole -= count;
                    fitting.add(roll);
                } else if (totals > 0) {
                    totals--;
                    RolledTerm total = new RolledTerm(roll.total() < 0 ? -1 : 1, 0, 0, List.of(), roll.total());
                    fitting.add(new RolledRoll(List.of(new RolledPart(null, List.of(total), roll.total())),
                            roll.total(), roll.success(), roll.text(), roll.level()));
                }
            }
            return List.copyOf(fitting);
        }
    }

    /** The text, or as much of it as fits in {@code max} characters, ending in an ellipsis. */
    static @Nullable String cut(@Nullable String text, int max) {
        if (text == null || text.length() <= max) {
            return text;
        }
        int end = Character.isHighSurrogate(text.charAt(max - 2)) ? max - 2 : max - 1;
        return text.substring(0, end) + "\u2026";
    }

    /** About how many bytes the line takes in memory. */
    static long bytes(RollDto line) {
        long bytes = LINE + bytes(line.name()) + bytes(line.notation()) + bytes(line.label()) + bytes(line.note())
                + bytes(line.results());
        if (line.pcs() != null) {
            for (RollDto.PcRoll pc : line.pcs()) {
                bytes += ROLL + bytes(pc.name()) + bytes(pc.results());
            }
        }
        return bytes;
    }

    private static long bytes(@Nullable List<RolledRoll> rolls) {
        long bytes = 0;
        if (rolls != null) {
            for (RolledRoll roll : rolls) {
                bytes += ROLL + bytes(roll.text()) + bytes(roll.level());
                for (RolledPart part : roll.parts()) {
                    bytes += PART + bytes(part.label()) + ofTerms(part.terms())
                            + (part.compared() == null ? 0 : ofTerms(part.compared().terms()));
                }
            }
        }
        return bytes;
    }

    private static long ofTerms(List<RolledTerm> terms) {
        long bytes = 0;
        for (RolledTerm term : terms) {
            bytes += TERM + (long) DIE * (term.dice().size() + term.dropped().size() + term.exploded().size()
                    + term.successes().size());
        }
        return bytes;
    }

    private static long bytes(@Nullable String text) {
        return text == null ? 0 : TEXT + 2L * text.length();
    }
}
