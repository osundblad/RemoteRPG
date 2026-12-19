package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/**
 * Names as people see them: without what shows as nothing or changes how the text around it is shown. Decided per code
 * point, so that emoji, flags and letters with their accents stay whole.
 * <ul>
 *     <li>Left out anywhere: NUL and the other control characters (a tab or a line break, and a line or paragraph
 *     separator, becomes a space, so that the words on either side stay apart), and the characters that change the
 *     direction of text (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), which
 *     can make a name read in another order or turn the text after it around.</li>
 *     <li>Left out at the ends: blanks (Unicode's spaces too), format characters that show as nothing (U+200B, U+2060,
 *     U+FEFF and the like) and fillers that look blank (U+115F, U+1160, U+3164, U+FFA0, U+2800), so that a name of
 *     nothing else is empty. Not the tag characters at the end, which end a flag such as England's, nor a variation
 *     selector after the first character, which picks how an emoji looks.</li>
 * </ul>
 * Inside a name the joiners stay (U+200D in emoji, U+200C in Persian words).
 */
public final class VisibleText {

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
            if (!isBlankAtTheStart(cp)) {
                break;
            }
            start += Character.charCount(cp);
        }
        int end = kept.length();
        while (end > start) {
            int cp = kept.codePointBefore(end);
            if (!isBlankAtTheEnd(cp)) {
                break;
            }
            end -= Character.charCount(cp);
        }
        return kept.substring(start, end);
    }

    /** Never kept: control characters, line and paragraph separators, direction controls. */
    static boolean isLeftOut(int cp) {
        int type = Character.getType(cp);
        return type == Character.CONTROL || type == Character.LINE_SEPARATOR || type == Character.PARAGRAPH_SEPARATOR
                || isDirectionControl(cp);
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

    /** Shows as nothing at the start of a name: a blank, a format character, a filler, a variation selector, a tag. */
    private static boolean isBlankAtTheStart(int cp) {
        return isBlank(cp) || Character.getType(cp) == Character.FORMAT || isVariationSelector(cp);
    }

    /** Shows as nothing at the end of a name, apart from a tag character that ends a flag. */
    private static boolean isBlankAtTheEnd(int cp) {
        return isBlank(cp) || Character.getType(cp) == Character.FORMAT && !isTag(cp);
    }

    private static boolean isBlank(int cp) {
        return Character.isWhitespace(cp) || Character.isSpaceChar(cp) || isFiller(cp);
    }

    /** Letters and signs that look blank: the Hangul fillers and the empty braille pattern. */
    private static boolean isFiller(int cp) {
        return cp == 0x115F || cp == 0x1160 || cp == 0x3164 || cp == 0xFFA0 || cp == 0x2800;
    }

    private static boolean isVariationSelector(int cp) {
        return cp >= 0xFE00 && cp <= 0xFE0F || cp >= 0xE0100 && cp <= 0xE01EF;
    }

    private static boolean isTag(int cp) {
        return cp >= 0xE0020 && cp <= 0xE007F;
    }
}
