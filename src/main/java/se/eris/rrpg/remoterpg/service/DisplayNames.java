package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The rules for the names people are shown by (see AccessControl.md): a user's display name, and a guest's name in a
 * campaign. A name is {@linkplain #tidied tidied} and 1-{@value #MAX_LENGTH} characters long; two users' names may
 * not have the same {@linkplain #key key}, so that no name shows the same as another's. A name that looks like an
 * admin's is only for admins and superadmins, so nobody else can pass for one: it holds admin (so also administrator,
 * superadmin) or moderator anywhere, or staff, root or system as a word, also when disguised with accents, lookalike
 * digits, signs or letters of other scripts that look like Latin ones (Unicode's confusables, see
 * {@value #LOOKALIKES_FILE}), invisible characters, or spaces between the letters.
 */
public final class DisplayNames {

    public static final int MAX_LENGTH = 50;

    /** Found anywhere in the name's letters, spaces and signs left out: "a d m i n" and "SuperAdmin" are caught. */
    private static final Set<String> ANYWHERE = Set.of("admin", "moderator");
    /** Found as a word only, as they are inside ordinary names: Staffan, Grootbeard, Ecosystem. */
    private static final Set<String> WORDS = Set.of("staff", "root", "system");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    /**
     * The look-alike table on the classpath: made from Unicode's confusables data, each line a code point in hex and
     * the plain letter or digit it reads as (see the file's header for how it was made and its license).
     */
    static final String LOOKALIKES_FILE = "display-name-lookalikes.txt";
    private static final Pattern LOOKALIKE_LINE = Pattern.compile("([0-9A-F]{4,6}) ([a-z0-9])");
    /** Characters that look like a plain letter or digit, each with the one it reads as, from the table. */
    private static final Map<Integer, Integer> LOOKALIKES = lookalikes(LOOKALIKES_FILE);
    /** The tag that ends the tags of a flag of a region. */
    private static final int CANCEL_TAG = 0xE007F;
    /**
     * The scripts whose letters join each other, where a zero-width non-joiner between two letters keeps them apart
     * and so shows: Unicode's Joining_Type, which Java does not know, is given for the letters of these.
     */
    private static final Set<Character.UnicodeScript> JOINING = EnumSet.of(Character.UnicodeScript.ARABIC,
            Character.UnicodeScript.SYRIAC, Character.UnicodeScript.MONGOLIAN, Character.UnicodeScript.NKO,
            Character.UnicodeScript.MANDAIC, Character.UnicodeScript.MANICHAEAN,
            Character.UnicodeScript.PSALTER_PAHLAVI, Character.UnicodeScript.ADLAM,
            Character.UnicodeScript.HANIFI_ROHINGYA, Character.UnicodeScript.SOGDIAN,
            Character.UnicodeScript.PHAGS_PA, Character.UnicodeScript.CHORASMIAN,
            Character.UnicodeScript.OLD_UYGHUR);

    private DisplayNames() {
    }

    /**
     * The name as it is kept and shown ({@link #tidied}).
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when it is empty or too long
     */
    public static String clean(@Nullable String name) {
        String tidied = tidied(name);
        if (tidied.isEmpty() || tidied.length() > MAX_LENGTH) {
            throw Errors.badRequest("A name has 1-" + MAX_LENGTH + " characters");
        }
        return tidied;
    }

    /**
     * The name as it is kept and shown, of any length: as {@link VisibleText} (no control or direction characters,
     * nothing that shows as nothing at its ends), composed (NFC, so an accent typed apart is one letter with it), every
     * run of blanks (a no-break space, an ideographic space, a filler that looks blank) one space, and the invisible
     * characters that {@link VisibleText} keeps inside a name kept only where they take part in what is shown:
     * <ul>
     *     <li>the zero-width joiner between two emoji (a family, a woman coding);</li>
     *     <li>the zero-width joiner and non-joiner between two letters of a script whose letters join (Persian, say),
     *     or after a sign of a script's own that changes the letter before it (a virama in Hindi or Sinhala, say);</li>
     *     <li>a variation selector that picks how the character before it looks ({@link VisibleText#selects}: after an
     *     emoji, an ideograph or a Mongolian letter);</li>
     *     <li>tag characters as a whole flag of a region: after a black flag, ended by the cancel tag;</li>
     *     <li>the Hangul fillers in an old Korean syllable: the leading one before a vowel, the vowel one after a
     *     leading consonant.</li>
     * </ul>
     * Other format characters (U+FFF9 to U+FFFB, U+0600 to U+0605, the Egyptian hieroglyph controls and the like) are
     * left out. A name tidied again stays as it is.
     */
    public static @NonNull String tidied(@Nullable String name) {
        String tidied = VisibleText.cleaned(name);
        String before;
        do { // what is left out may bring characters together that change what is kept: again until nothing changes
            before = tidied;
            tidied = VisibleText.cleaned(spacesFolded(takingPart(Normalizer.normalize(tidied, Normalizer.Form.NFC))));
        } while (!tidied.equals(before));
        return tidied;
    }

    /**
     * What two names are compared by: two names with the same key show the same, or nearly. The name {@linkplain
     * #tidied tidied}, without the invisible characters (joiners, variation selectors, tags, Hangul fillers, format
     * characters), with compatibility characters as their plain ones (NFKC: a full-width letter, a ligature, a
     * superscript digit) and case folded (upper case, then lower: "Stra\u00dfe" is "strasse", a dotless i an i).
     */
    public static @NonNull String key(@Nullable String name) {
        String tidied = tidied(name);
        StringBuilder visible = new StringBuilder(tidied.length());
        tidied.codePoints()
                .filter(cp -> !VisibleText.isJoiner(cp) && !VisibleText.isVariationSelector(cp)
                        && !VisibleText.isTag(cp) && !VisibleText.isFiller(cp)
                        && Character.getType(cp) != Character.FORMAT && !VisibleText.isDefaultIgnorable(cp))
                .forEach(visible::appendCodePoint);
        String compatible = Normalizer.normalize(visible, Normalizer.Form.NFKC);
        String folded = compatible.toUpperCase(Locale.ROOT).toLowerCase(Locale.ROOT);
        return spacesFolded(Normalizer.normalize(folded, Normalizer.Form.NFKC)).strip();
    }

    /**
     * Whether the name looks like an admin's (see the class description), judged by its {@link #key}. A look-alike
     * may stand for the letter it looks like or, when it is a sign, a digit or a letter drawn as a bar, for a space
     * between words, whichever finds a word: "R00t" and "Root!" are root, and so is "Olle" and "R00t" joined by an em
     * dash, whose zeros are letters while the dash keeps the words apart.
     */
    public static boolean looksLikeAdmin(String name) {
        // Marks off before the key changes case, which would turn the Greek iota subscript (a small mark under or
        // after a letter) into a full iota, read as an i
        int[] chars = unaccented(key(unaccented(name))).codePoints().toArray();
        int[] asLetter = new int[chars.length];
        boolean[] canBreak = new boolean[chars.length];
        for (int i = 0; i < chars.length; i++) {
            int letter = lookalike(chars[i]);
            asLetter[i] = letter >= 'a' && letter <= 'z' ? letter : -1;
            boolean bar = (letter == 'i' || letter == 'l') && !Character.isLowerCase(chars[i])
                    && !Character.isUpperCase(chars[i]);
            canBreak[i] = asLetter[i] < 0 || !Character.isLetter(chars[i]) || bar;
        }
        return ANYWHERE.stream().anyMatch(word -> anywhere(word, asLetter, canBreak))
                || WORDS.stream().anyMatch(word -> asAWord(word, asLetter, canBreak));
    }

    /**
     * Whether the word's letters follow each other in the name, with nothing between them but characters that can
     * stand for a space: "a d m i n" and "Adm-in" with an em dash are admin, "SuperAdmin" holds it.
     */
    private static boolean anywhere(String word, int[] asLetter, boolean[] canBreak) {
        // the lengths of the word's beginning that the name so far can end in
        boolean[] matched = new boolean[word.length() + 1];
        for (int i = 0; i < asLetter.length; i++) {
            boolean[] next = new boolean[word.length() + 1];
            matched[0] = true;
            for (int k = 0; k < word.length(); k++) {
                if (matched[k] && asLetter[i] == word.charAt(k)) {
                    next[k + 1] = true;
                }
                if (matched[k] && canBreak[i]) {
                    next[k] = true;
                }
            }
            if (next[word.length()]) {
                return true;
            }
            matched = next;
        }
        return false;
    }

    /**
     * Whether the word stands in the name as a word of its own: its letters in a row, with the name's start or end, or
     * a character that can stand for a space, on either side (so "Staffan" is not staff).
     */
    private static boolean asAWord(String word, int[] asLetter, boolean[] canBreak) {
        for (int start = 0; start + word.length() <= asLetter.length; start++) {
            int end = start + word.length();
            boolean apart = (start == 0 || canBreak[start - 1]) && (end == asLetter.length || canBreak[end]);
            int k = 0;
            while (apart && k < word.length() && asLetter[start + k] == word.charAt(k)) {
                k++;
            }
            if (apart && k == word.length()) {
                return true;
            }
        }
        return false;
    }

    /**
     * The name cleaned, refused (400) when it looks like an admin's and the person it is for is not an admin: for a
     * guest's name, and a user's display name.
     */
    public static String checked(String name, boolean forAnAdmin) {
        String cleaned = clean(name);
        if (!forAnAdmin && looksLikeAdmin(cleaned)) {
            throw Errors.badRequest("Names that look like an admin's are only for admins");
        }
        return cleaned;
    }

    /**
     * How many characters the look-alike table knows. Asking loads it, so a bean that asks when it is made stops the
     * startup when the table is missing or broken, rather than the first name checked.
     */
    public static int lookalikeCount() {
        return LOOKALIKES.size();
    }

    /**
     * The look-alike table read from the classpath resource: code point to the plain letter or digit it reads as.
     *
     * @throws IllegalStateException when the resource is missing, holds a line that is not a comment or an entry, or
     *                               no entries
     */
    static Map<Integer, Integer> lookalikes(String resource) {
        try (InputStream in = DisplayNames.class.getResourceAsStream("/" + resource)) {
            if (in == null) {
                throw new IllegalStateException("The look-alike table " + resource + " is missing from the classpath");
            }
            Map<Integer, Integer> table = new HashMap<>();
            for (String line : new String(in.readAllBytes(), StandardCharsets.US_ASCII).split("\\R")) {
                if (line.isEmpty() || line.startsWith("#")) {
                    continue;
                }
                Matcher entry = LOOKALIKE_LINE.matcher(line);
                if (!entry.matches()) {
                    throw new IllegalStateException("The look-alike table " + resource + " has an odd line: " + line);
                }
                table.put(Integer.parseInt(entry.group(1), 16), (int) entry.group(2).charAt(0));
            }
            if (table.isEmpty()) {
                throw new IllegalStateException("The look-alike table " + resource + " has no entries");
            }
            return Map.copyOf(table);
        } catch (IOException e) {
            throw new UncheckedIOException("The look-alike table " + resource + " could not be read", e);
        }
    }

    /** The text with each invisible character that takes part in nothing left out (see {@link #tidied}). */
    private static String takingPart(String text) {
        StringBuilder kept = new StringBuilder(text.length());
        int i = 0;
        while (i < text.length()) {
            int cp = text.codePointAt(i);
            int next = i + Character.charCount(cp);
            int after = next < text.length() ? text.codePointAt(next) : -1;
            int last = kept.isEmpty() ? -1 : kept.codePointBefore(kept.length());
            if (VisibleText.isTag(cp)) {
                int end = next;
                while (end < text.length() && VisibleText.isTag(text.codePointAt(end))) {
                    end += Character.charCount(text.codePointAt(end));
                }
                String tags = text.substring(i, end);
                if (last != -1 && VisibleText.isBlackFlag(last) && isFlagTags(tags)) {
                    kept.append(tags);
                }
                i = end;
                continue;
            }
            if (keeps(cp, last, after, kept)) {
                kept.appendCodePoint(VisibleText.isBlank(cp) && !isHangulFiller(cp) ? ' ' : cp);
            }
            i = next;
        }
        return kept.toString();
    }

    /**
     * Whether the character is kept, with {@code last} the one kept before it and {@code after} the one after it (-1:
     * none).
     */
    private static boolean keeps(int cp, int last, int after, CharSequence kept) {
        if (VisibleText.isJoiner(cp)) {
            return last != -1 && after != -1
                    && (cp == 0x200D && joinsEmoji(last, after) || joinerShows(last, after, kept));
        }
        if (VisibleText.isVariationSelector(cp)) {
            return last != -1 && VisibleText.selects(last, cp);
        }
        if (cp == 0x115F) {
            return after != 0x1160 && isHangulVowel(after);
        }
        if (cp == 0x1160) {
            return last != 0x115F && isHangulLeading(last);
        }
        return Character.getType(cp) != Character.FORMAT;
    }

    /** Whether a zero-width joiner between the two makes one emoji of them (a skin tone or a selector on the first). */
    private static boolean joinsEmoji(int last, int after) {
        return Character.isExtendedPictographic(after)
                && (Character.isExtendedPictographic(last) || Character.isEmojiModifier(last) || last == 0xFE0F);
    }

    /**
     * Whether a zero-width joiner or non-joiner between {@code last} and {@code after} changes how the letters show:
     * between two letters of a script whose letters join (the marks on the letter before skipped), or after a sign of
     * the script's own (a virama) before a letter of it.
     */
    private static boolean joinerShows(int last, int after, CharSequence kept) {
        if (!Character.isLetter(after)) {
            return false;
        }
        Character.UnicodeScript script = Character.UnicodeScript.of(after);
        if (Character.UnicodeScript.of(last) == script && isMark(last)) {
            return script != Character.UnicodeScript.COMMON && script != Character.UnicodeScript.INHERITED;
        }
        int base = last;
        int at = kept.length() - Character.charCount(last);
        while (isMark(base) && Character.UnicodeScript.of(base) == Character.UnicodeScript.INHERITED && at > 0) {
            base = Character.codePointBefore(kept, at);
            at -= Character.charCount(base);
        }
        return Character.isLetter(base) && Character.UnicodeScript.of(base) == script && JOINING.contains(script);
    }

    private static boolean isMark(int cp) {
        int type = Character.getType(cp);
        return type == Character.NON_SPACING_MARK || type == Character.COMBINING_SPACING_MARK;
    }

    /** Tag characters that make a flag: at least one, then the cancel tag. */
    private static boolean isFlagTags(String tags) {
        return tags.codePointCount(0, tags.length()) >= 2 && tags.codePointBefore(tags.length()) == CANCEL_TAG
                && tags.codePoints().filter(cp -> cp == CANCEL_TAG).count() == 1;
    }

    /** The Hangul fillers that take part in old Korean syllables (U+3164 and U+FFA0 only look blank). */
    private static boolean isHangulFiller(int cp) {
        return cp == 0x115F || cp == 0x1160;
    }

    /** A leading consonant of a Hangul syllable (Hangul_Syllable_Type L, which Java does not know). */
    private static boolean isHangulLeading(int cp) {
        return cp >= 0x1100 && cp <= 0x115F || cp >= 0xA960 && cp <= 0xA97C;
    }

    /** A vowel of a Hangul syllable (Hangul_Syllable_Type V, which Java does not know). */
    private static boolean isHangulVowel(int cp) {
        return cp >= 0x1160 && cp <= 0x11A7 || cp >= 0xD7B0 && cp <= 0xD7C6;
    }

    /** Every run of blanks one space (not the Hangul fillers, which {@link #takingPart} judges). */
    private static String spacesFolded(String text) {
        StringBuilder folded = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            boolean blank = VisibleText.isBlank(cp) && !isHangulFiller(cp);
            if (!blank) {
                folded.appendCodePoint(cp);
            } else if (folded.isEmpty() || folded.charAt(folded.length() - 1) != ' ') {
                folded.append(' ');
            }
        });
        return folded.toString();
    }

    /**
     * Lower case, accents taken off, and digits, signs and letters that stand in for Latin letters turned into those
     * letters: those listed here first, then those in the look-alike table ({@value #LOOKALIKES_FILE}, a map lookup
     * per character).
     */
    static @NonNull String plain(@Nullable String name) {
        StringBuilder plain = new StringBuilder();
        unaccented(name).codePoints().forEach(c -> plain.appendCodePoint(lookalike(c)));
        return plain.toString();
    }

    /** The name decomposed, with its accents and other marks taken off, in lower case. */
    private static String unaccented(@Nullable String name) {
        String decomposed = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKD);
        return MARKS.matcher(decomposed).replaceAll("").toLowerCase(Locale.ROOT);
    }

    /** The plain letter or digit the character looks like (lower case, accents off), or the character itself. */
    private static int lookalike(int c) {
        return switch (c) {
                case '4', '@' -> 'a';
                case '1', '!', '|' -> 'i';
                case '0' -> 'o';
                case '3' -> 'e';
                case '5', '$' -> 's';
                case '7' -> 't';
                // Cyrillic and Greek letters that look like Latin ones (lower case, as the name is by now)
                case '\u0430', '\u03b1' -> 'a';
                case '\u0501' -> 'd';
                case '\u0435', '\u0451', '\u0454', '\u03b5' -> 'e';
                case '\u0456', '\u0457', '\u04cf', '\u03b9', '\u03af' -> 'i';
                case '\u0458' -> 'j';
                case '\u043a', '\u03ba' -> 'k';
                case '\u043c' -> 'm';
                case '\u043d', '\u03b7' -> 'n';
                case '\u043e', '\u03bf', '\u03cc', '\u03c3' -> 'o';
                case '\u0440', '\u03c1' -> 'p';
                case '\u0433' -> 'r';
                case '\u0455' -> 's';
                case '\u0442', '\u03c4' -> 't';
                case '\u0441', '\u03f2' -> 'c';
                case '\u0443', '\u03b3' -> 'y';
                case '\u0445', '\u03c7' -> 'x';
                case '\u03bd' -> 'v';
                case '\u03c5', '\u03bc' -> 'u';
                // Latin letters that look like plain ones: with a stroke (which no accent takes off), the Latin alpha,
                // iota and epsilon, the dotless i, and small capitals
                case '\u0251', '\u1d00' -> 'a';
                case '\u1d04' -> 'c';
                case '\u0111', '\u0256', '\u0257', '\u1d05' -> 'd';
                case '\u025b', '\u1d07' -> 'e';
                case '\u0127', '\u029c' -> 'h';
                case '\u0131', '\u0269', '\u026a', '\u0268' -> 'i';
                case '\u1d0b' -> 'k';
                case '\u0142', '\u029f' -> 'l';
                case '\u1d0d' -> 'm';
                case '\u0274' -> 'n';
                case '\u00f8', '\u0275', '\u1d0f' -> 'o';
                case '\u1d18' -> 'p';
                case '\u0280' -> 'r';
                case '\ua731', '\u0282' -> 's';
                case '\u0167', '\u1d1b' -> 't';
                case '\u1d1c', '\u028b' -> 'u';
                case '\u1d20' -> 'v';
                case '\u028f' -> 'y';
                // the rest from Unicode's confusables: Lisu, Cherokee, Canadian syllabics, Latin with hooks and more
                default -> LOOKALIKES.getOrDefault(c, c);
            };
    }
}
