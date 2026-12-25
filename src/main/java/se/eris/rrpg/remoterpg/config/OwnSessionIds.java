package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.session.web.http.CookieSerializer;

import java.util.List;
import java.util.regex.Pattern;

/**
 * Reads a session cookie only when it holds an id as Spring Session makes them, a UUID: any other names no session, and
 * is taken for no cookie at all. One that decodes to text with a NUL would otherwise fail in the database, a server
 * error with its stack trace in the log, for anybody who sends it. Of many ids only the first {@value #MOST} are read,
 * as each is looked for; a browser sends one, or two while an old one for another path or domain has not run out.
 */
record OwnSessionIds(CookieSerializer cookies) implements CookieSerializer {

    static final int MOST = 5;
    private static final Pattern UUID = Pattern.compile("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");

    @Override
    public @NonNull List<String> readCookieValues(@NonNull HttpServletRequest request) {
        return cookies.readCookieValues(request).stream().filter(id -> UUID.matcher(id).matches())
                .limit(MOST).toList();
    }

    @Override
    public void writeCookieValue(@NonNull CookieValue value) {
        cookies.writeCookieValue(value);
    }
}
