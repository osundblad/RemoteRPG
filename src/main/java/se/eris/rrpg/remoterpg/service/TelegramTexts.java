package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.regex.Pattern;

/**
 * What people chose themselves, such as a name, inside the messages the sign-in bot sends. Telegram makes links of the
 * addresses it finds in a text, so theirs are broken up, and what is theirs is told from the bot's own words.
 */
final class TelegramTexts {

    private static final Pattern QUOTES =
            Pattern.compile("[\"\u00AB\u00BB\u2033\u301D\u301E\u301F\uFF02\u201C-\u201F]");
    /** What holds an address, a mention, a tag or a command together, when something follows it at once. */
    private static final Pattern JOINTS = Pattern.compile("([.:/@#\\\\\u3002\uFF0E\uFF61\uFF1A\uFF0F\uFF20])(?=\\S)");
    private static final Pattern PLAIN_EMAIL = Pattern.compile("[a-z0-9._%+-]+@[a-z0-9.-]+", Pattern.CASE_INSENSITIVE);

    private TelegramTexts() {
    }

    /** The name in quotation marks, which it holds none of itself, and without an address: a space parts it. */
    static @NonNull String quoted(@Nullable String name) {
        String told = QUOTES.matcher(VisibleText.cleaned(name)).replaceAll("'");
        return '"' + JOINTS.matcher(told).replaceAll("$1 ") + '"';
    }

    /** Whether the email is an ordinary one, that holds nothing else to read: others are not told in a message. */
    static boolean isPlainEmail(@Nullable String email) {
        return email != null && PLAIN_EMAIL.matcher(email).matches();
    }
}
