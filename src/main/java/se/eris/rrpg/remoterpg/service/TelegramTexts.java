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
            + "\\x{201C}-\\x{201F}\\x{2033}\\x{2034}\\x{2036}\\x{2037}\\x{2057}\\x{275D}\\x{275E}\\x{2E42}"
            + "\\x{3003}\\x{301D}-\\x{301F}\\x{FF02}\\x{1F676}-\\x{1F678}]");
    /** What a letter's accents are added to a space with, as nothing but them would show. */
    private static final Pattern LOOSE_ACCENTS = Pattern.compile("(?<=^|\\s)\\p{M}+");
    private static final String MARK = "[\\p{P}\\p{Sk}\\p{Lm}\\x{A78B}\\x{A78C}]";
    /**
     * Marks in a row, whatever accents are between them: two apostrophes of any alphabet look like a quotation mark,
     * and Telegram leaves some accents out. The first alone is kept, so no list of what looks like one is needed.
     */
    private static final Pattern MARKS_IN_A_ROW = Pattern.compile("(" + MARK + ")(?:\\p{M}*+" + MARK + ")++");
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
     * The name in quotation marks, which it holds none of itself, and without an address: a space parts it. Of marks
     * in a row the first is told.
     */
    static @NonNull String quoted(@Nullable String name) {
        String told = LOOSE_ACCENTS.matcher(VisibleText.cleaned(name)).replaceAll("");
        told = QUOTES.matcher(told).replaceAll("'");
        told = MARKS_IN_A_ROW.matcher(told).replaceAll("$1");
        return '"' + JOINTS.matcher(told).replaceAll("$1 ") + '"';
    }

    /** Whether Telegram takes the email for one, and so for nothing else: others are not told in a message. */
    static boolean isPlainEmail(@Nullable String email) {
        return email != null && PLAIN_EMAIL.matcher(email).matches();
    }
}
