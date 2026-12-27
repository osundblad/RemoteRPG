package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.regex.Pattern;

/**
 * What people chose themselves, such as a name, inside the messages the sign-in bot sends. Telegram makes links of the
 * addresses it finds in a text, so theirs are broken up, and what is theirs is told from the bot's own words.
 */
final class TelegramTexts {

    /** The double quotation marks, and what looks like one. */
    private static final Pattern QUOTES = Pattern.compile("["
            + "\"\\x{00AB}\\x{00BB}\\x{02BA}\\x{02DD}\\x{02EE}\\x{02F5}\\x{02F6}\\x{05F4}\\x{1CD3}"
            + "\\x{201C}-\\x{201F}\\x{2033}\\x{2034}\\x{2036}\\x{2037}\\x{2057}\\x{275D}\\x{275E}\\x{2760}\\x{2E42}"
            + "\\x{3003}\\x{301D}-\\x{301F}\\x{FF02}\\x{1F676}-\\x{1F678}]");
    /**
     * Accents, with the letter or digit they stand on when there is one (group 1): over a space or a mark some look
     * like a quotation mark. The letter is part of the match, as a look back sees half of one beyond U+FFFF.
     */
    private static final Pattern ACCENTS =
            Pattern.compile("([\\p{L}\\p{N}&&[^\\p{Lm}\\x{A78B}\\x{A78C}]]\\p{M}*+)|\\p{M}+");
    private static final String MARK = "[\\p{P}\\p{Sk}\\p{Lm}\\x{275B}\\x{275C}\\x{275F}\\x{A78B}\\x{A78C}]";
    /**
     * What has no width, beside a mark (group 1 when it stands before): between two marks it would hide that they are
     * in a row. Not beside one, it is group 2 and stays: matched as a whole, so that a long row is read once.
     */
    private static final Pattern NO_WIDTH_BY_A_MARK =
            Pattern.compile("(" + MARK + ")\\p{Cf}++|\\p{Cf}++(?=" + MARK + ")|(\\p{Cf}++)");
    /**
     * Marks in a row, as two apostrophes look like a quotation mark: whatever punctuation they are, so that not each
     * kind has to be listed. Of symbols and letters that look like an apostrophe only the listed ones count.
     */
    private static final Pattern MARKS_IN_A_ROW = Pattern.compile("(" + MARK + ")" + MARK + "++");
    /** What holds an address, a mention, a tag or a command together, when something follows it at once. */
    private static final Pattern JOINTS = Pattern.compile("([.:/@#$\\\\\u3002\uFF0E\uFF61\uFF1A\uFF0F\uFF20])(?=\\S)");
    /**
     * An email that Telegram takes for one as a whole. Anything else with a dot in it, it makes a web link of: what its
     * own rule for emails refuses ({@code is_email_address} in its public library TDLib, {@code MessageEntity.cpp}),
     * and what stands before a plus that comes after the first dot, where it cuts an email in two ({@code match_urls}
     * there).
     */
    private static final Pattern PLAIN_EMAIL = Pattern.compile("([a-z0-9_-]{1,26}[+]){0,5}([a-z0-9_-]{1,26}[.]){0,5}"
            + "[a-z0-9_-]{0,34}[a-z0-9_]@([a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?[.]){1,6}[a-z]{2,8}",
            Pattern.CASE_INSENSITIVE);

    private TelegramTexts() {
    }

    /**
     * The name in quotation marks, without those of its own and without an address: a space parts it. Of marks in a
     * row the first is told, and an accent only on a letter or a digit.
     */
    static @NonNull String quoted(@Nullable String name) {
        String told = ACCENTS.matcher(VisibleText.withoutUnseen(VisibleText.cleaned(name))).replaceAll("$1");
        told = QUOTES.matcher(told).replaceAll("'");
        told = NO_WIDTH_BY_A_MARK.matcher(told).replaceAll("$1$2");
        told = MARKS_IN_A_ROW.matcher(told).replaceAll("$1");
        return '"' + JOINTS.matcher(told).replaceAll("$1 ") + '"';
    }

    /** Whether Telegram takes the email for one, and so for nothing else: others are not told in a message. */
    static boolean isPlainEmail(@Nullable String email) {
        return email != null && PLAIN_EMAIL.matcher(email).matches();
    }
}
