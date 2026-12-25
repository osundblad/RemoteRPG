package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.store.DatabaseAway;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Answers a request to the API that needs the database while it cannot be reached with 503 Service Unavailable, saying
 * so in words for the user, rather than with a server error that says nothing. Around all but {@link RequestBodyLimit},
 * as the browser's session is read before the request is handled and written after it. Only when no connection was to
 * be had: when one breaks, nobody knows whether the change was made, so that stays a server error.
 */
@Slf4j
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class DatabaseAwayAnswers extends OncePerRequestFilter {

    /** In how many seconds it is worth trying again. */
    private static final String RETRY_AFTER_S = "10";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response,
                                    @NonNull FilterChain chain) throws ServletException, IOException {
        try {
            chain.doFilter(request, response);
        } catch (ServletException | RuntimeException e) {
            if (response.isCommitted() || !DatabaseAway.gaveNoConnection(e)) {
                throw e;
            }
            log.debug("A request needs the database, which is away"); // the outage itself is logged by DatabaseWatch
            answer(response, reads(request) ? DatabaseAway.CANNOT_READ : DatabaseAway.CANNOT_SAVE);
        }
    }

    private static boolean reads(HttpServletRequest request) {
        return HttpMethod.GET.matches(request.getMethod()) || HttpMethod.HEAD.matches(request.getMethod());
    }

    private static void answer(HttpServletResponse response, String message) throws IOException {
        String body = "{\"status\":503,\"message\":\"" + message + "\"}";
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        response.resetBuffer();
        // What was said of the answer that was begun is not so of this one
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, null);
        response.setHeader(HttpHeaders.ETAG, null);
        response.setContentLength(bytes.length);
        response.setStatus(HttpStatus.SERVICE_UNAVAILABLE.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, RETRY_AFTER_S);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        try {
            response.getOutputStream().write(bytes);
        } catch (IllegalStateException e) {
            response.getWriter().write(body); // whoever began an answer took the writer, and only one may be used
        }
    }
}
