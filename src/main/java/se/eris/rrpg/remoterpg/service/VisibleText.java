package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/**
 * Names as people see them: without what shows as nothing or changes how the text around it is shown. Decided per code
 * point, so that emoji, flags and letters with their accents stay whole.
 * <ul>
 *     <li>Left out anywhere: NUL and the other control characters (a tab or a line break, and a line or paragraph
 *     separator, becomes a space, so that the words on either side stay apart), the characters that change the
 *     direction of text (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), which can make a name read in
 *     another order or turn the text after it around, and the other characters Unicode says to show as nothing
 *     (default ignorable: the soft hyphen, the zero-width space, the word joiner, the combining grapheme joiner, the
 *     byte order mark and the like), so that two names that look the same are the same.</li>
 *     <li>Kept inside a name, as they take part in what is shown: the joiners (U+200D in emoji, U+200C in Persian
 *     words), the variation selectors (which pick how an emoji or a letter looks), the tag characters (which make a
 *     flag such as England's) and the Hangul fillers in old Korean syllables.</li>
 *     <li>Left out at the ends: blanks (Unicode's spaces too), the fillers that look blank (U+115F, U+1160, U+3164,
 *     U+FFA0, U+2800), format characters, and the characters kept inside a name when they take part in nothing there:
 *     tag characters at the end that do not end a flag, and a variation selector that follows no emoji.</li>
 * </ul>
 * So a name of nothing that shows is empty, and a name cleaned again stays as it is.
 */
public final class VisibleText {

    /** The black flag, which the tag characters after it make a flag of a region (England, Scotland, Wales). */
    private static final int BLACK_FLAG = 0x1F3F4;

    private VisibleText() {
    }

    /** The text without what is never shown and without what shows as nothing at its ends; empty for null. */
    public static @NonNull String cleaned(@Nullable String text) {
        if (text == null) {
            return "";
        }
        StringBuilder kept = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            if (isLineOrTab(cp)) {
                kept.append(' ');
            } else if (!isLeftOut(cp)) {
                kept.appendCodePoint(cp);
            }
        });
        int start = 0;
        while (start < kept.length()) {
            int cp = kept.codePointAt(start);
            if (!isBlank(cp) && !isFormatOrIgnorable(cp)) {
                break;
            }
            start += Character.charCount(cp);
        }
        int end = kept.length();
        while (end > start) {
            int cp = kept.codePointBefore(end);
            int before = end - Character.charCount(cp);
            if (isTag(cp)) {
                int tags = before;
                while (tags > start && isTag(kept.codePointBefore(tags))) {
                    tags -= Character.charCount(kept.codePointBefore(tags));
                }
                if (tags > start && kept.codePointBefore(tags) == BLACK_FLAG) {
                    break; // a flag of a region
                }
                end = tags;
            } else if (isVariationSelector(cp)) {
                if (before > start && Character.isExtendedPictographic(kept.codePointBefore(before))) {
                    break; // how an emoji looks
                }
                end = before;
            } else if (isBlank(cp) || isFormatOrIgnorable(cp)) {
                end = before;
            } else {
                break;
            }
        }
        return kept.substring(start, end);
    }

    /**
     * Never kept: control characters, line and paragraph separators, direction controls, half of a pair of UTF-16
     * surrogates without the other (which could make a character with the half on the other side of one left out), and
     * what Unicode says to show as nothing but for what is kept inside a name (see the class comment).
     */
    static boolean isLeftOut(int cp) {
        int type = Character.getType(cp);
        return type == Character.CONTROL || type == Character.LINE_SEPARATOR || type == Character.PARAGRAPH_SEPARATOR
                || type == Character.SURROGATE || isDirectionControl(cp)
                || isDefaultIgnorable(cp) && !isJoiner(cp) && !isVariationSelector(cp) && !isTag(cp) && !isFiller(cp);
    }

    /** A control character or separator that parts words: tab, line feed, carriage return and the like. */
    private static boolean isLineOrTab(int cp) {
        int type = Character.getType(cp);
        return type == Character.LINE_SEPARATOR || type == Character.PARAGRAPH_SEPARATOR
                || type == Character.CONTROL && Character.isWhitespace(cp) || cp == 0x0085;
    }

    private static boolean isDirectionControl(int cp) {
        return cp == 0x061C || cp == 0x200E || cp == 0x200F || cp >= 0x202A && cp <= 0x202E
                || cp >= 0x2066 && cp <= 0x2069;
    }

    /**
     * Unicode's Default_Ignorable_Code_Point (DerivedCoreProperties), which Java's regular expressions do not know:
     * what is shown as nothing unless it takes part in something else.
     */
    static boolean isDefaultIgnorable(int cp) {
        return cp == 0x00AD || cp == 0x034F || cp == 0x061C || cp == 0x115F || cp == 0x1160
                || cp == 0x17B4 || cp == 0x17B5 || cp >= 0x180B && cp <= 0x180F || cp >= 0x200B && cp <= 0x200F
                || cp >= 0x202A && cp <= 0x202E || cp >= 0x2060 && cp <= 0x206F || cp == 0x3164
                || cp >= 0xFE00 && cp <= 0xFE0F || cp == 0xFEFF || cp == 0xFFA0 || cp >= 0xFFF0 && cp <= 0xFFF8
                || cp >= 0x1BCA0 && cp <= 0x1BCA3 || cp >= 0x1D173 && cp <= 0x1D17A || cp >= 0xE0000 && cp <= 0xE0FFF;
    }

    /** Shows as nothing at the ends of a name: a format character, or one Unicode says to show as nothing. */
    private static boolean isFormatOrIgnorable(int cp) {
        return Character.getType(cp) == Character.FORMAT || isDefaultIgnorable(cp);
    }

    private static boolean isBlank(int cp) {
        return Character.isWhitespace(cp) || Character.isSpaceChar(cp) || isFiller(cp);
    }

    /** Letters and signs that look blank: the Hangul fillers and the empty braille pattern. */
    private static boolean isFiller(int cp) {
        return cp == 0x115F || cp == 0x1160 || cp == 0x3164 || cp == 0xFFA0 || cp == 0x2800;
    }

    /** The zero-width joiner and non-joiner, which join emoji and shape letters. */
    private static boolean isJoiner(int cp) {
        return cp == 0x200C || cp == 0x200D;
    }

    /** The variation selectors, the Mongolian ones among them. */
    private static boolean isVariationSelector(int cp) {
        return cp >= 0xFE00 && cp <= 0xFE0F || cp >= 0xE0100 && cp <= 0xE01EF || cp >= 0x180B && cp <= 0x180D
                || cp == 0x180F;
    }

    private static boolean isTag(int cp) {
        return cp >= 0xE0020 && cp <= 0xE007F;
    }
}
