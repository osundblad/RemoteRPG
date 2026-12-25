package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.DefaultCookieSerializer;

import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** Which of a request's session cookies are looked for as sessions. */
class OwnSessionIdsTests {

    private final CookieSerializer cookies = new OwnSessionIds(serializer());

    private static DefaultCookieSerializer serializer() {
        DefaultCookieSerializer serializer = new DefaultCookieSerializer();
        serializer.setUseBase64Encoding(false);
        return serializer;
    }

    private List<String> read(Stream<String> values) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(values.map(value -> new Cookie("SESSION", value)).toArray(Cookie[]::new));
        return cookies.readCookieValues(request);
    }

    @Test
    void anIdIsReadAsItIs_andAnythingElseIsNoSession() {
        String id = UUID.randomUUID().toString();

        assertThat(read(Stream.of("not-an-id", id))).containsExactly(id);
    }

    @Test
    void ofManyIdsTheFirstFewAreRead_countingOnlyIds() {
        List<String> ids = IntStream.range(0, 100).mapToObj(_ -> UUID.randomUUID().toString()).toList();

        assertThat(read(Stream.concat(Stream.of("a", "b", "c", "d", "e", "f"), ids.stream())))
                .isEqualTo(ids.subList(0, OwnSessionIds.MOST));
    }
}
