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
    /** Several single ones in a row, which look like a double one. */
    private static final Pattern APOSTROPHES = Pattern.compile("["
            + "'`\\x{00B4}\\x{02B9}\\x{02BB}\\x{02BC}\\x{02C8}\\x{02CA}\\x{02CB}\\x{05F3}"
            + "\\x{2018}-\\x{201B}\\x{2032}\\x{2035}\\x{275B}\\x{275C}\\x{A78C}\\x{FF07}]{2,}");
    /** What holds an address, a mention, a tag or a command together, when something follows it at once. */
    private static final Pattern JOINTS = Pattern.compile("([.:/@#$\\\\\u3002\uFF0E\uFF61\uFF1A\uFF0F\uFF20])(?=\\S)");
    /**
     * What Telegram takes for an email, or somewhat less: anything else with a dot in it, it makes a web link of. Its
     * own rule is {@code is_email_address} in its public library (TDLib, {@code MessageEntity.cpp}).
     */
    private static final Pattern PLAIN_EMAIL = Pattern.compile("([a-z0-9_-]{1,26}[.+]){0,10}[a-z0-9_-]{0,34}[a-z0-9_]"
            + "@([a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?\\.){1,6}[a-z]{2,8}", Pattern.CASE_INSENSITIVE);

    private TelegramTexts() {
    }

    /** The name in quotation marks, which it holds none of itself, and without an address: a space parts it. */
    static @NonNull String quoted(@Nullable String name) {
        String told = QUOTES.matcher(VisibleText.cleaned(name)).replaceAll("'");
        told = APOSTROPHES.matcher(told).replaceAll("'");
        return '"' + JOINTS.matcher(told).replaceAll("$1 ") + '"';
    }

    /** Whether Telegram takes the email for one, and so for nothing else: others are not told in a message. */
    static boolean isPlainEmail(@Nullable String email) {
        return email != null && PLAIN_EMAIL.matcher(email).matches();
    }
}
