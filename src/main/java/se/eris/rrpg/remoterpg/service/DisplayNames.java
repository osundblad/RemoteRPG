package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.function.IntPredicate;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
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
 * {@value #LOOKALIKES_FILE}), invisible characters, or spaces between the letters. A name holds no emoji, an admin's
 * neither ({@link #holdsEmoji}): the board marks a real admin with a shield the app draws, which an emoji such as a
 * shield or a check mark typed after a name would pass for.
 */
public final class DisplayNames {

    public static final int MAX_LENGTH = 50;

    /** Found anywhere in the name's letters, spaces and signs left out: "a d m i n" and "SuperAdmin" are caught. */
    private static final Set<String> ANYWHERE = Set.of("admin", "moderator");
    /** Found as a word only, as they are inside ordinary names: Staffan, Grootbeard, Ecosystem. */
    private static final Set<String> WORDS = Set.of("staff", "root", "system");
    /**
     * Admin and moderator with "rn" for the m, as Unicode's confusables give it ("Adrnin"); only for these, as "rn" is
     * common inside words ("Lilla systern", the little sister).
     */
    private static final Set<String> ANYWHERE_RN = Set.of("adrnin", "rnoderator");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    /**
     * The look-alike table on the classpath: made from Unicode's confusables data, each line a code point in hex and
     * the plain letter or digit it reads as (see the file's header for how it was made and its license).
     */
    static final String LOOKALIKES_FILE = "display-name-lookalikes.txt";
    private static final Pattern LOOKALIKE_LINE = Pattern.compile("([0-9A-F]{4,6}) ([a-z0-9])");
    /** Characters that look like a plain letter or digit, each with the one it reads as, from the table. */
    private static final Map<Integer, Integer> LOOKALIKES = lookalikes(LOOKALIKES_FILE);
    /**
     * Alphabets of "fancy text", as the generators that turn plain letters into them give them, each from a to z; only
     * the letters of the admin words are given ("-" for the rest), and only where they are no plain letter. None that
     * spells an admin word in a script's everyday letters alone: names in that script would read as one.
     */
    private static final List<String> FANCY_ALPHABETS = List.of(
            // Canadian syllabics
            "\u15E9--\u15EA-\u15B4------\u15F0\u144E---\u1587\u1515-------",
            // Thai
            "\u0E04--\u0E54\u0454\u0166--\u0E40---\u0E53\u0E20\u0E4F--\u0433\u0E23\u0547----\u05E5-",
            // CJK and bopomofo
            "\u5342--\u15EA\u4E47\u5343--\u4E28---\u722A\u51E0\u3116--\u5C3A\u4E02\u3112----\u311A-",
            // Greek-like
            "\u039B---\u03A3--------\u041F\u04E8--\u042F\u01A7\u01AC------",
            // Cyrillic-like
            "\u0414---\u039E--------\u0418\u0424--\u042F-\u0393----\u0423-",
            // currency
            "\u20B3--\u0110\u0246\u20A3--\u0142---\u20A5\u20A6\u00D8--\u2C64\u20B4\u20AE----\u024E-",
            // squiggle
            "\u01DF--\u0256\u025B\u0284--\u0268---\u028D\u057C\u0585--\u0280\u0586\u0236----\u028F-",
            // small capitals
            "\u1D00--\u1D05\u1D07\uA730--\u026A---\u1D0D\u0274\u1D0F--\u0280\uA731\u1D1B----\u028F-",
            // struck
            "\u023A--\u0111\u0247---\u0268-----\u00F8--\u024D-\u0167----\u024F-",
            // mixed
            "\u0105--\u0256\u025B\u0284--\u0131---\u0271\u014B\u01A1--\u0F5E\u0282\u026C----\u10E7-",
            // Tai Viet
            "\uAA96--\u1994\uAAC0\u183B--\uA838---\uAA91\uAA80\uAAAE--\u1945\uD835\uDE34\uD835\uDCFD-"
                    + "---\uAA97-");
    /**
     * Characters that look like letters the table cannot hold, read as those first: Unicode's confusables give
     * several letters for them (as "oo" or "rn", which looks like m), the table reads them as another letter than they
     * show, or it has none for them: circles, rings and dotted circles drawn as an o, signs and spacing marks drawn as
     * a small circle (which would go with the accents), zeros of other scripts, the letters of "fancy text" taken from
     * other scripts and from currency, mathematical and other signs (whole alphabets of them,
     * {@link #FANCY_ALPHABETS}), bars drawn as an i, and the negative circled and squared capitals; each with its other
     * case, outside Greek. Each is also looked up by its plain form (NFKD), so a halfwidth form reads as its full form.
     */
    private static final Map<Integer, String> SPELLED = spelled();
    /**
     * The long s in its forms, and the esh and the integral signs, drawn like it: they look like an f, and the long s
     * is an s, so each is read as either.
     */
    private static final Set<Integer> LONG_S = Set.of(0x017F, 0x1E9B, 0x1E9C, 0x1E9D, 0x0283, 0x222B, 0x222E, 0x2231,
            0x2232, 0x2233);
    /**
     * Check marks and shields drawn as text, not as emoji, which pass for the shield the app draws by an admin's name
     * (its icon is a shield with a check mark): the check marks, the squares with one and the letter drawn as one, the
     * roots, the shields, shogi pieces, pentagons and octagons.
     */
    private static final Set<Integer> SHIELDS = Set.of(0x2713, 0x2714, 0x1F5F8, 0x1F5F9, 0x1FBB1, 0x10102, 0x237B,
            0x2C71, 0x221A, 0x221B, 0x221C, 0x26C9, 0x26CA, 0x26E8, 0x101DB, 0x2616, 0x2617, 0x2B1F, 0x2B20, 0x2BC2,
            0x2BC3, 0x2BC4, 0x2B53, 0x2B54, 0x23B7, 0x0606, 0x0607, 0x27E4, 0x27E5);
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

    /** The characters of {@link #SPELLED}, each with the letters it reads as. */
    private static Map<Integer, String> spelled() {
        Map<Integer, String> spelled = new HashMap<>();
        for (int cp : new int[] {0x221E, 0xA74E, 0xA74F, 0xA698, 0xA699, 0x3180, 0x1147, 0x11EE, 0x267E, 0x29DC,
                0x29DD, 0x29DE, 0xA66A, 0xA66B, 0xA66C, 0xA66D}) {
            spelled.put(cp, "oo");
        }
        for (int cp : new int[] {0x25CB, 0x25EF, 0x25E6, 0x2218, 0x26AC, 0x02DA, 0x2E30, 0x0970, 0x09FD, 0x0AF0,
                0x26AA, 0x2B55, 0x2B58, 0x25CC, 0x274D, 0x1F785, 0x1F786, 0x1F787, 0x0298, 0xA668, 0xA669, 0xA66E,
                0xA69A, 0xA69B, 0x0C02, 0x0C82, 0x0D02, 0x0D82, 0x0B02, 0x11302, 0x1BEA, 0x1F788, 0x1F789, 0x00B0,
                0x2299, 0x2D59, 0x25CE, 0x25C9, 0x233E, 0x29C7, 0x29BE, 0x29BF, 0x2B56, 0x2B57, 0x2B2F, 0x25CF,
                0x2A00, 0x2298, 0x1D13, 0x2609, 0x104C3, 0x2295, 0x2A01, 0x229A, 0x25CD, 0x2686, 0x2B24, 0x1424,
                0x18DE, 0xA836, 0x110BB, 0x1123D, 0x1144F, 0x114C6, 0x11643, 0x1183B, 0x1C50, 0xA8D0, 0x1810,
                0xA9F0, 0xA900, 0x19D0, 0xA9D0, 0xAA50, 0xABF0, 0x1B50, 0x1BB0, 0x1C40, 0x1946, 0x0F20, 0x0E4F,
                0x25D0, 0x25D1, 0x29BB, 0x2A37, 0x2A38, 0x2B59, 0x2687, 0x2688, 0x2689, 0x229B}) {
            spelled.put(cp, "o");
        }
        for (int cp : new int[] {0x0560, 0x11700, 0x118E3, 0xAB51, 0x20A5, 0x028D, 0xA7FD, 0xA7FF, 0x0E53,
                0x722A}) {
            spelled.put(cp, "m");
        }
        for (int cp : new int[] {0x0142, 0x0140, 0x01C3, 0x2D51, 0x2758, 0x00A6, 0x258F, 0x23B8, 0x0E40,
                0x4E28, 0x2759, 0x275A, 0x23B9, 0x2595, 0x258E, 0x258D, 0x23D0, 0x23AA, 0x23A2, 0x23A5, 0x239C,
                0x239F, 0x3021, 0x2016, 0x2551, 0x01C1, 0x3163}) {
            spelled.put(cp, "i");
        }
        for (int cp : new int[] {0x039B, 0x15E9, 0x0245, 0x028C, 0x1431, 0xA4E5, 0xA7DA, 0x104B0, 0x2D37, 0x2227,
                0x22C0, 0x1D27, 0x0394, 0x20B3, 0x0414, 0x0E04, 0x5342, 0x2206, 0x25B3, 0x1403}) {
            spelled.put(cp, "a");
        }
        for (int cp : new int[] {0x1F1A5, 0x0503, 0x2202, 0x0E54}) {
            spelled.put(cp, "d");
        }
        for (int cp : new int[] {0x0418, 0x0438, 0x20A6, 0x041F, 0x03A0, 0x03C0, 0x0E20, 0x51E0,
                0x220F, 0x2293, 0x1D28, 0x2CA0}) {
            spelled.put(cp, "n");
        }
        for (int cp : new int[] {0x03A3, 0x2211, 0x20AC, 0x0454, 0x2208, 0x220A, 0x01DD, 0x0259, 0x0258, 0x0510,
                0x01A9}) {
            spelled.put(cp, "e");
        }
        for (int cp : new int[] {0x1515, 0x0586, 0x01A7, 0xA644, 0x00A7, 0x0E23, 0x1F10F}) {
            spelled.put(cp, "s");
        }
        for (int cp : new int[] {0x20A3, 0x0492, 0x0493}) {
            spelled.put(cp, "f");
        }
        spelled.put(0x042F, "r");
        spelled.put(0x044F, "r");
        spelled.put(0x05E5, "y");
        spelled.put(0x2020, "t");
        spelled.put(0x2021, "t");
        spelled.put(0x2E38, "t");
        spelled.put(0x20B8, "t");
        spelled.put(0x252C, "t");
        for (int letter = 0; letter < 26; letter++) {
            spelled.put(0x1F150 + letter, Character.toString('a' + letter)); // negative circled capitals
            spelled.put(0x1F170 + letter, Character.toString('a' + letter)); // negative squared capitals
        }
        spelled.put(0x019A, "t");
        spelled.put(0xA728, "te");
        spelled.put(0xA729, "te");
        for (String alphabet : FANCY_ALPHABETS) {
            int[] letters = alphabet.codePoints().toArray();
            for (int letter = 0; letter < letters.length; letter++) {
                if (letters[letter] != '-') {
                    spelled.putIfAbsent(letters[letter], Character.toString('a' + letter));
                }
            }
        }
        // The other case of each, which looks the same but for its size outside Greek (a capital sigma looks like an
        // E, its small letter like an o); a plain letter stays as it is (the dotless i's capital is the I), and so
        // does one the table reads as a letter (the Cyrillic capital ghe, whose small letter looks like an r, as a Y)
        for (Map.Entry<Integer, String> entry : Map.copyOf(spelled).entrySet()) {
            int cp = entry.getKey();
            if (Character.UnicodeScript.of(cp) != Character.UnicodeScript.GREEK) {
                for (int other : new int[] {Character.toLowerCase(cp), Character.toUpperCase(cp)}) {
                    Integer listed = LOOKALIKES.get(other);
                    if (other >= 0x80 && (listed == null || listed < 'a' || listed > 'z')) {
                        spelled.putIfAbsent(other, entry.getValue());
                    }
                }
            }
        }
        return Map.copyOf(spelled);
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
     * left out, and so is what else has no look of its own ({@link VisibleText#isUnseen}). A name tidied again stays
     * as it is.
     */
    public static @NonNull String tidied(@Nullable String name) {
        // Cleaned first: what is left out between two halves of a character would otherwise make one of them
        return tidiedForKey(VisibleText.withoutUnseen(VisibleText.cleaned(name)));
    }

    /**
     * The name {@linkplain #tidied tidied}, but with what {@link VisibleText#isUnseen} kept: the keys stored for names
     * from before that was left out were made with it.
     */
    private static @NonNull String tidiedForKey(@Nullable String name) {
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
        return spacesFolded(foldedWhole(compatible(name))).strip();
    }

    /** The text with its case folded as one string (upper case, then lower), then as its plain characters (NFKC). */
    private static String foldedWhole(String text) {
        return Normalizer.normalize(text.toUpperCase(Locale.ROOT).toLowerCase(Locale.ROOT), Normalizer.Form.NFKC);
    }

    /**
     * The text with its case folded letter by letter (upper, then lower), so that no rule looking at a letter's
     * neighbors changes it (the whole name's lower case makes a small sigma before a space a final sigma, which looks
     * like a c rather than an o), then as its plain characters (NFKC).
     */
    private static String foldedByLetter(String text) {
        StringBuilder folded = new StringBuilder(text.length());
        Normalizer.normalize(text, Normalizer.Form.NFKC).codePoints()
                .forEach(cp -> folded.appendCodePoint(Character.toLowerCase(Character.toUpperCase(cp))));
        return Normalizer.normalize(folded, Normalizer.Form.NFKC);
    }

    /** The name {@linkplain #tidied tidied}, without its invisible characters, as it shows. */
    private static String visible(@Nullable String name) {
        String tidied = tidiedForKey(name);
        StringBuilder visible = new StringBuilder(tidied.length());
        tidied.codePoints()
                .filter(cp -> !VisibleText.isJoiner(cp) && !VisibleText.isVariationSelector(cp)
                        && !VisibleText.isTag(cp) && !VisibleText.isFiller(cp)
                        && Character.getType(cp) != Character.FORMAT && !VisibleText.isDefaultIgnorable(cp))
                .forEach(visible::appendCodePoint);
        return visible.toString();
    }

    /** The name {@linkplain #visible as it shows}, with compatibility characters as their plain ones (NFKC). */
    private static String compatible(@Nullable String name) {
        return Normalizer.normalize(visible(name), Normalizer.Form.NFKC);
    }

    /**
     * Whether the name looks like an admin's (see the class description). Each character is read in every way it can
     * be ({@link #readings}), and the name looks like one when some choice of a reading for each character finds an
     * admin word: "\u039cODE\u0413ATOR" needs the Greek capital mu read as it is typed and the Cyrillic capital ghe
     * through its small letter. The whole name is also read as its {@link #key}, as it was read before characters
     * were read one by one, so nothing found that way is missed. A look-alike may stand for the letter it looks like
     * or, when it is a sign, a digit or a letter drawn as a bar, for a space between words, whichever finds a word:
     * "R00t" and "Root!" are root, and so is "Olle" and "R00t" joined by an em dash, whose zeros are letters while
     * the dash keeps the words apart.
     */
    public static boolean looksLikeAdmin(String name) {
        // Marks off before the case changes, which would turn the Greek iota subscript (a small mark under or after a
        // letter) into a full iota, read as an i
        List<Set<List<Unit>>> byKey = new ArrayList<>();
        unaccented(key(unaccented(name))).codePoints().forEach(c -> byKey.add(Set.of(List.of(unit(c)))));
        List<Set<List<Unit>>> byCharacter = new ArrayList<>();
        visible(name).codePoints().forEach(cp -> byCharacter.add(readings(cp)));
        return holdsAnAdminWord(byKey) || holdsAnAdminWord(byCharacter);
    }

    /**
     * A character as one way of reading it gives it: the plain letter it reads as ({@code -1} for none), and whether
     * it can stand for a space between words.
     */
    private record Unit(int letter, boolean canBreak) {
    }

    /**
     * The character as the admin-name rule reads it: its look-alike letter; it can stand for a space when it is no
     * letter of the name's (a sign, a digit, an unknown letter) or a letter drawn as a bar (neither small nor
     * capital, read as an i or an l).
     */
    private static Unit unit(int c) {
        int letter = lookalike(c);
        int asLetter = letter >= 'a' && letter <= 'z' ? letter : -1;
        boolean bar = (letter == 'i' || letter == 'l') && !Character.isLowerCase(c) && !Character.isUpperCase(c);
        return new Unit(asLetter, asLetter < 0 || !Character.isLetter(c) || bar);
    }

    /** The text's characters as units, one each. */
    private static List<Unit> units(String text) {
        List<Unit> units = new ArrayList<>();
        text.codePoints().forEach(c -> units.add(unit(c)));
        return units;
    }

    /**
     * The ways one character of a name can be read, each as the units it becomes (none for a mark or an accent, two
     * for a ligature or the infinity sign read as "oo"): through its case folded as a word's ({@link #foldedWhole}:
     * the Cyrillic capital ghe reads as an r through its small letter), {@linkplain #asTyped as typed} with its case
     * folded letter by letter (the Greek capital mu as M), with a long s as an f and as an s, and as itself when the
     * look-alike table reads it as a letter.
     */
    private static Set<List<Unit>> readings(int cp) {
        String character = Character.toString(cp);
        Set<List<Unit>> readings = new LinkedHashSet<>();
        readings.add(units(unaccented(foldedWhole(unaccented(character)))));
        readings.add(units(unaccented(foldedByLetter(unaccented(asTyped(character, true))))));
        readings.add(units(unaccented(foldedByLetter(unaccented(asTyped(character, false))))));
        Unit itself = unit(cp);
        if (itself.letter() >= 0) {
            readings.add(List.of(itself));
        }
        if (cp >= 0xAC00 && cp <= 0xD7A3) {
            // A Korean syllable shows as one sign, whatever its parts: its silent first sound, read as an o once it is
            // taken apart, would join it to the word before ("Root" and the syllable "a" after it)
            readings.add(List.of(new Unit(-1, true)));
        }
        return readings;
    }

    /** Whether some choice of a reading for each character holds an admin word anywhere, or another as a word. */
    private static boolean holdsAnAdminWord(List<Set<List<Unit>>> name) {
        return ANYWHERE.stream().anyMatch(word -> anywhere(word, name))
                || ANYWHERE_RN.stream().anyMatch(word -> anywhere(word, name))
                || WORDS.stream().anyMatch(word -> asAWord(word, name));
    }

    /**
     * The name with each character read as the look-alike table reads it where changing its case or its
     * compatibility form first would hide what it looks like: a capital (the Greek capital nu looks like N, its small
     * letter like v; the mathematical capital mu like M) or a compatibility character (the long s looks like f, its
     * plain form is s); signs and caseless letters (an Arabic alef, drawn as a bar) are left as they are, to keep
     * words apart. A small l, or a letter whose plain form is one, reads as the i it shows like in the fonts the app
     * uses, and so does an l in the plain letters of a compatibility character (the square "ln"); no admin word holds
     * an l. A letter the table does not list is looked up by its plain form too (the Greek capital upsilon with an
     * accent looks like Y). {@link #SPELLED} come first, and the {@link #LONG_S} is read as an f or as an s.
     */
    private static String asTyped(String name, boolean longSAsF) {
        StringBuilder read = new StringBuilder(name.length());
        name.codePoints().forEach(cp -> {
            String plain = MARKS.matcher(Normalizer.normalize(Character.toString(cp), Normalizer.Form.NFKD))
                    .replaceAll("");
            Integer listed = LOOKALIKES.containsKey(cp) || plain.codePointCount(0, plain.length()) != 1
                    ? LOOKALIKES.get(cp) : LOOKALIKES.get(plain.codePointAt(0));
            boolean cased = Character.isUpperCase(cp) || Character.isTitleCase(cp) || Character.isLowerCase(cp);
            boolean compatibility = !plain.equals(Character.toString(cp));
            int single = plain.codePointCount(0, plain.length()) == 1 ? plain.codePointAt(0) : cp;
            if (LONG_S.contains(cp) || LONG_S.contains(single)) {
                read.append(longSAsF ? 'f' : 's');
            } else if (SPELLED.containsKey(cp) || SPELLED.containsKey(single)) {
                read.append(SPELLED.getOrDefault(cp, SPELLED.get(single)));
            } else if (plain.equals("l")) {
                read.append('i');
            } else if (compatibility && plain.length() > 1 && plain.indexOf('l') >= 0
                    && plain.chars().allMatch(c -> c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z')) {
                read.append(plain.replace('l', 'i'));
            } else if (listed != null && listed >= 'a' && listed <= 'z' && cased
                    && (Character.isUpperCase(cp) || Character.isTitleCase(cp) || compatibility)) {
                read.appendCodePoint(listed);
            } else {
                read.appendCodePoint(cp);
            }
        });
        return read.toString();
    }

    /**
     * Whether the word's letters follow each other in the name, with nothing between them but characters that can
     * stand for a space: "a d m i n" and "Adm-in" with an em dash are admin, "SuperAdmin" holds it. The name is a
     * list of characters, each with the ways it can be read; a word is found when some choice of them spells it.
     */
    private static boolean anywhere(String word, List<Set<List<Unit>>> name) {
        // the lengths of the word's beginning that the name so far can end in
        boolean[] matched = new boolean[word.length() + 1];
        for (Set<List<Unit>> readings : name) {
            boolean[] next = new boolean[word.length() + 1];
            for (List<Unit> reading : readings) {
                boolean[] here = matched.clone();
                for (Unit unit : reading) {
                    here[0] = true;
                    boolean[] after = new boolean[word.length() + 1];
                    for (int k = 0; k < word.length(); k++) {
                        after[k + 1] |= here[k] && unit.letter() == word.charAt(k);
                        after[k] |= here[k] && unit.canBreak();
                    }
                    if (after[word.length()]) {
                        return true;
                    }
                    here = after;
                }
                for (int k = 0; k <= word.length(); k++) {
                    next[k] |= here[k];
                }
            }
            matched = next;
        }
        return false;
    }

    /**
     * Whether the word stands in the name as a word of its own: its letters in a row, with the name's start or end, or
     * a character that can stand for a space, on either side (so "Staffan" is not staff), for some choice of the ways
     * each character can be read.
     */
    private static boolean asAWord(String word, List<Set<List<Unit>>> name) {
        // 0: where a word may begin (the start, or after a character that can stand for a space); k: k of its letters
        boolean[] matched = new boolean[word.length() + 1];
        matched[0] = true;
        for (Set<List<Unit>> readings : name) {
            boolean[] next = new boolean[word.length() + 1];
            for (List<Unit> reading : readings) {
                boolean[] here = matched.clone();
                for (Unit unit : reading) {
                    if (here[word.length()] && unit.canBreak()) {
                        return true;
                    }
                    boolean[] after = new boolean[word.length() + 1];
                    for (int k = 0; k < word.length(); k++) {
                        after[k + 1] = here[k] && unit.letter() == word.charAt(k);
                    }
                    after[0] = unit.canBreak();
                    here = after;
                }
                for (int k = 0; k <= word.length(); k++) {
                    next[k] |= here[k];
                }
            }
            matched = next;
        }
        return matched[word.length()];
    }

    /**
     * The name cleaned, refused (400) when it holds an emoji ({@link #holdsEmoji}), for anyone, or when it looks like
     * an admin's and the person it is for is not an admin: for a guest's name, and a user's display name.
     */
    public static String checked(String name, boolean forAnAdmin) {
        String cleaned = clean(name);
        if (holdsEmoji(cleaned)) {
            throw Errors.badRequest("Names can't have emoji");
        }
        if (!forAnAdmin && looksLikeAdmin(cleaned)) {
            throw Errors.badRequest("Names that look like an admin's are only for admins");
        }
        return cleaned;
    }

    /**
     * Whether the name holds an emoji, or a part of one: a pictograph (Unicode's Extended_Pictographic, which takes in
     * the shield, the crown, the check mark button and signs such as the copyright sign), a character shown as an
     * emoji by default, a skin tone, a regional indicator (half a flag), the keycap that makes a digit an emoji and the
     * other enclosing marks (a circle, a square, a diamond or a screen round the character before), the selector that
     * asks for the emoji look, or a check mark or a shield drawn as text ({@link #SHIELDS}).
     */
    public static boolean holdsEmoji(@Nullable String name) {
        return name != null && name.codePoints().anyMatch(DisplayNames::isEmoji);
    }

    /**
     * The name {@linkplain #tidied tidied} without its emoji ({@link #holdsEmoji}): what is left of a name a sign-in
     * provider gave, or one stored before names could not hold them. The joiners, selectors and tags that went with
     * them go too, as {@link #tidied} keeps them only with an emoji. Empty when nothing else is left.
     */
    public static @NonNull String withoutEmoji(@Nullable String name) {
        return withoutEmoji(name, _ -> false);
    }

    /** The text {@linkplain #withoutEmoji(String) without its emoji}, but for the signs {@code kept} keeps. */
    public static @NonNull String withoutEmoji(@Nullable String text, IntPredicate kept) {
        StringBuilder left = new StringBuilder();
        tidied(text).codePoints().filter(cp -> kept.test(cp) || !isEmoji(cp)).forEach(left::appendCodePoint);
        return tidied(left.toString());
    }

    private static boolean isEmoji(int cp) {
        return Character.isExtendedPictographic(cp) || Character.isEmojiPresentation(cp)
                || Character.isEmojiModifier(cp) || cp >= 0x1F1E6 && cp <= 0x1F1FF
                || Character.getType(cp) == Character.ENCLOSING_MARK || cp == 0xFE0F || SHIELDS.contains(cp);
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

    /**
     * The name decomposed, with its accents and other marks taken off, in lower case letter by letter (as in
     * {@link #foldedByLetter}: the whole name's lower case would make a sigma before a space a final sigma).
     */
    private static String unaccented(@Nullable String name) {
        String decomposed = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKD);
        StringBuilder lower = new StringBuilder(decomposed.length());
        MARKS.matcher(decomposed).replaceAll("").codePoints()
                .forEach(cp -> lower.appendCodePoint(Character.toLowerCase(cp)));
        return lower.toString();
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
                // the sharp s, small or capital, looks like a b and is one letter, as in "Ma\u00dfsystem"
                case '\u00df' -> 'b';
                // the rest from Unicode's confusables: Lisu, Cherokee, Canadian syllabics, Latin with hooks and more
                default -> LOOKALIKES.getOrDefault(c, c);
            };
    }
}
