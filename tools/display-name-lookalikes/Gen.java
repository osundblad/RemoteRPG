import java.nio.file.*;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

/** Builds display-name-lookalikes.txt from the parsed confusables (ASCII hex) and Java's character names. */
public class Gen {
    static Map<Integer, int[]> protos = new HashMap<>();

    static String str(int... cps) { return new String(cps, 0, cps.length); }

    static String stripMarks(String s) {
        StringBuilder b = new StringBuilder();
        Normalizer.normalize(s, Normalizer.Form.NFD).codePoints().filter(cp -> {
            int t = Character.getType(cp);
            return t != Character.NON_SPACING_MARK && t != Character.ENCLOSING_MARK && t != Character.COMBINING_SPACING_MARK;
        }).forEach(b::appendCodePoint);
        return b.toString();
    }

    /** The one ASCII letter or digit the string is, marks left out, or 0. */
    static char ascii(String s) {
        String t = stripMarks(s);
        return t.length() == 1 && t.charAt(0) < 128 && Character.isLetterOrDigit(t.charAt(0)) ? t.charAt(0) : 0;
    }

    /** As plain() reads a letter or digit: lower case, and its digits as letters. */
    static char target(char c, boolean confusable) {
        char l = Character.toLowerCase(c);
        return switch (l) {
            case '0' -> 'o'; case '1' -> 'i'; case '3' -> 'e'; case '4' -> 'a'; case '5' -> 's'; case '7' -> 't';
            case 'l' -> confusable ? 'i' : 'l';
            default -> l;
        };
    }

    static char fromConfusables(int cp) {
        int[] p = protos.get(cp);
        if (p == null) return 0;
        char a = ascii(str(p));
        if (a != 0) return target(a, true);
        String q = stripMarks(str(p));
        if (q.codePointCount(0, q.length()) == 1) {
            String folded = byLetter(q);
            if (folded.codePointCount(0, folded.length()) == 1) {
                int f = folded.codePointAt(0);
                int[] fp = protos.get(f);
                char b = ascii(fp == null ? folded : str(fp));
                if (b != 0) return target(b, true);
            }
        }
        return 0;
    }

    static final Pattern LATIN = Pattern.compile("LATIN (?:SMALL |CAPITAL )LETTER ([A-Z]) WITH .+|LATIN LETTER SMALL CAPITAL ([A-Z])(?: WITH .+)?");

    static char fromName(int cp) {
        if (!Character.isLetter(cp)) return 0;
        String name = Character.getName(cp);
        if (name == null) return 0;
        Matcher m = LATIN.matcher(name);
        if (!m.matches()) return 0;
        String g = m.group(1) != null ? m.group(1) : m.group(2);
        return target(g.charAt(0), false);
    }

    /** What plain() looks up for the text: decomposed, marks off, lower case letter by letter. */
    static String seen(String s) {
        StringBuilder lower = new StringBuilder();
        Normalizer.normalize(s, Normalizer.Form.NFKD).replaceAll("\\p{M}+", "").codePoints()
                .forEach(cp -> lower.appendCodePoint(Character.toLowerCase(cp)));
        return lower.toString();
    }

    /** As the admin-name rule folds (DisplayNames.foldedByLetter): NFKC, upper then lower letter by letter, NFKC. */
    static String keyed(String s) {
        return Normalizer.normalize(byLetter(Normalizer.normalize(s, Normalizer.Form.NFKC)), Normalizer.Form.NFKC);
    }

    /** Upper then lower case, letter by letter, as DisplayNames.foldedByLetter changes the case. */
    static String byLetter(String s) {
        StringBuilder folded = new StringBuilder();
        s.codePoints().forEach(cp -> folded.appendCodePoint(Character.toLowerCase(Character.toUpperCase(cp))));
        return folded.toString();
    }

    static boolean single(String s) { return !s.isEmpty() && s.codePointCount(0, s.length()) == 1 && s.codePointAt(0) >= 128; }

    public static void main(String[] args) throws Exception {
        List<String> lines = Files.readAllLines(Path.of(args[0]));
        String version = lines.get(0).substring("# version ".length());
        String date = lines.get(1).substring("# date ".length());
        for (String line : lines.subList(2, lines.size())) {
            String[] f = line.split(" ");
            int[] p = new int[f.length - 1];
            for (int i = 1; i < f.length; i++) p[i - 1] = Integer.parseInt(f[i], 16);
            protos.put(Integer.parseInt(f[0], 16), p);
        }
        TreeMap<Integer, Character> direct = new TreeMap<>();
        int fromConf = 0, fromNames = 0;
        for (int cp = 0x80; cp <= 0x10FFFF; cp++) {
            if (seen(str(cp)).isEmpty()) continue; // a mark: plain() takes those off before it looks
            // A character this JDK does not know yet: the app, which runs on the same JDK, cannot judge it either.
            if (Character.getType(cp) == Character.UNASSIGNED) continue;
            char t = fromConfusables(cp);
            if (t != 0) { direct.put(cp, t); fromConf++; continue; }
            t = fromName(cp);
            if (t != 0 && single(seen(str(cp)))) { direct.put(cp, t); fromNames++; }
        }
        TreeMap<Integer, Character> all = new TreeMap<>(direct);
        int folded = 0, conflicts = 0;
        for (var e : direct.entrySet()) {
            String s = str(e.getKey());
            for (String form : List.of(seen(s), seen(keyed(s)))) {
                if (!single(form)) continue;
                int f = form.codePointAt(0);
                if (Character.getType(f) == Character.UNASSIGNED) continue;
                Character had = all.get(f);
                if (had == null) { all.put(f, e.getValue()); folded++; }
                else if (had != e.getValue() && !direct.containsKey(f)) {
                    conflicts++;
                    System.err.printf("conflict %04X: %c vs %c (from %04X)%n", f, had, e.getValue(), e.getKey());
                }
            }
        }
        StringBuilder out = new StringBuilder();
        for (String h : Files.readAllLines(Path.of(args[2]))) out.append(h.isEmpty() ? "#" : "# " + h).append('\n');
        String header = out.toString().replace("@VERSION@", version).replace("@DATE@", date)
                .replace("@COUNT@", Integer.toString(all.size())).replace("@JAVA@", Runtime.version().feature() + "");
        out = new StringBuilder(header);
        for (var e : all.entrySet()) out.append(String.format("%04X %c%n", e.getKey(), e.getValue()));
        Files.writeString(Path.of(args[1]), out);
        System.out.printf("confusables %d, names %d, folded forms %d, conflicts %d, total %d%n",
                fromConf, fromNames, folded, conflicts, all.size());
    }
}
