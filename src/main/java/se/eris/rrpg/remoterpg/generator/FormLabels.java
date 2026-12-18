package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Where a form keeps its labels, which say what it is (Svartfolk, Människor) for finding it: a YAML form in its
 * top-level {@code labels} entry ({@code labels: [Svartfolk, Människor]}), any other form in a front matter at its top,
 * a {@code ---} line, that entry and another {@code ---} line. They are no part of what the form makes, so they are
 * taken out before it is filled in. The entry is found by its lines, as the frontend finds it ({@code form-labels.ts}):
 * a form is not YAML until its tags are filled in.
 */
public final class FormLabels {

    /** The first line of the entry: the key at the start of a line, then its value or nothing. */
    private static final Pattern ENTRY = Pattern.compile("labels[ \\t]*:([ \\t].*)?");
    /** A line of a front matter's ends, {@code ---} and maybe spaces after it. */
    private static final Pattern FENCE = Pattern.compile("---[ \\t]*");

    private FormLabels() {
    }

    /** Whether the form of this name is YAML (by its extension), and keeps its labels as an entry of its own. */
    public static boolean isYaml(String formName) {
        String name = formName.toLowerCase(Locale.ROOT);
        return name.endsWith(".yaml") || name.endsWith(".yml");
    }

    /**
     * A form's text without its labels: {@code removed} lines were taken out from line {@code from} (from 1), none when
     * it has no labels.
     */
    public record Stripped(String text, int from, int removed) {

        /** The line of the form that the line {@code line} of the text was, both from 1. */
        public int originalLine(int line) {
            return line >= from ? line + removed : line;
        }
    }

    /**
     * The form without its labels: for a {@code yaml} form its first top-level {@code labels} entry, for another its
     * front matter when that holds only the entry (so a text that begins with a {@code ---} rule keeps it).
     */
    public static @NonNull Stripped strip(String form, boolean yaml) {
        List<Line> lines = lines(form);
        if (yaml) {
            for (int i = 0; i < lines.size(); i++) {
                if (ENTRY.matcher(lines.get(i).text()).matches()) {
                    return without(form, lines, i, entryEnd(lines, i));
                }
            }
            return none(form);
        }
        int bom = form.startsWith("\uFEFF") ? 1 : 0;
        if (lines.isEmpty() || !FENCE.matcher(lines.getFirst().text().substring(bom)).matches()) {
            return none(form);
        }
        int i = blanksFrom(lines, 1);
        if (i == lines.size() || !ENTRY.matcher(lines.get(i).text()).matches()) {
            return none(form);
        }
        int close = blanksFrom(lines, entryEnd(lines, i));
        if (close == lines.size() || !FENCE.matcher(lines.get(close).text()).matches()) {
            return none(form);
        }
        Stripped stripped = without(form.substring(bom), shifted(lines, bom), 0, close + 1);
        return new Stripped(form.substring(0, bom) + stripped.text(), stripped.from(), stripped.removed());
    }

    private static @NonNull Stripped none(String form) {
        return new Stripped(form, Integer.MAX_VALUE, 0);
    }

    /**
     * The line after the entry that starts on line {@code start}: its value goes on over lines that are indented or
     * items of a list ({@code - Svartfolk}), and blank lines between those.
     */
    private static int entryEnd(List<Line> lines, int start) {
        int end = start + 1;
        while (end < lines.size()) {
            int next = blanksFrom(lines, end);
            if (next == lines.size() || !continues(lines.get(next).text())) {
                break;
            }
            end = next + 1;
        }
        return end;
    }

    private static boolean continues(String line) {
        return line.startsWith(" ") || line.startsWith("\t") || line.equals("-") || line.startsWith("- ");
    }

    /** The first line from {@code from} that is not blank, or the number of lines when none is. */
    private static int blanksFrom(List<Line> lines, int from) {
        int i = from;
        while (i < lines.size() && lines.get(i).text().isBlank()) {
            i++;
        }
        return i;
    }

    /** The text without the lines {@code from} to {@code to} (not included), counted from 0. */
    private static @NonNull Stripped without(String form, List<Line> lines, int from, int to) {
        int start = lines.get(from).start();
        int end = to < lines.size() ? lines.get(to).start() : form.length();
        return new Stripped(form.substring(0, start) + form.substring(end), from + 1, to - from);
    }

    /** A line of the text: where it starts and its text without its line break. */
    private record Line(int start, String text) {
    }

    private static List<Line> lines(String form) {
        List<Line> lines = new ArrayList<>();
        int start = 0;
        while (start < form.length()) {
            int newline = form.indexOf('\n', start);
            int end = newline < 0 ? form.length() : newline;
            String text = form.substring(start, end);
            lines.add(new Line(start, text.endsWith("\r") ? text.substring(0, text.length() - 1) : text));
            start = end + 1;
        }
        return lines;
    }

    /** The lines as they are in the text without its first {@code by} characters (a byte order mark). */
    private static List<Line> shifted(List<Line> lines, int by) {
        List<Line> moved = new ArrayList<>(lines.size());
        for (int i = 0; i < lines.size(); i++) {
            Line line = lines.get(i);
            moved.add(i == 0 ? new Line(0, line.text().substring(by)) : new Line(line.start() - by, line.text()));
        }
        return moved;
    }
}
