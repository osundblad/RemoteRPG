package se.eris.rrpg.remoterpg;

import jakarta.servlet.http.Cookie;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.Arrays;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * A MockMvc request's CSRF token, sent as the app sends it: the XSRF-TOKEN cookie and the same value in the
 * X-XSRF-TOKEN header, which the app's filters check as they check a browser's. Spring Security's own
 * {@code csrf()} would instead replace the filters' token repository with one that keeps the token in the session, for
 * every later request to the context's server too (see {@link ApplicationTest}).
 */
public final class MockMvcCsrf {

    private static final String COOKIE = "XSRF-TOKEN";
    private static final String HEADER = "X-XSRF-TOKEN";

    private MockMvcCsrf() {
    }

    /** A new token in the cookie, in place of any the request has, and in the header. */
    public static RequestPostProcessor xsrfToken() {
        return request -> {
            String token = UUID.randomUUID().toString();
            Cookie[] others = request.getCookies() == null ? new Cookie[0] : request.getCookies();
            request.setCookies(Stream.concat(Arrays.stream(others).filter(c -> !c.getName().equals(COOKIE)),
                    Stream.of(new Cookie(COOKIE, token))).toArray(Cookie[]::new));
            request.addHeader(HEADER, token);
            return request;
        };
    }
}
