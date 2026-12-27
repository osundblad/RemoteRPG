package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.core.annotation.Order;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Runs what a request leaves to be done once its HTTP session is saved, which Spring Session does as the request ends:
 * this is the filter around Spring Session's own. The connections of a campaign login that ends close then: one opened
 * after that finds the login gone ({@link BrowserLogins}), and one opened before is among those closed. The request
 * holds no campaign's turn any more either, so nobody waits for the closing.
 */
@Slf4j
@Component
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
public class AfterSessionSaved extends OncePerRequestFilter {

    /** The request attribute that holds what is left to be done, in order. */
    private static final String ATTRIBUTE = AfterSessionSaved.class.getName() + ".left";

    /** What is left to be done after one request. */
    private static final class Left {
        private final List<Runnable> actions = new ArrayList<>();
    }

    /**
     * Does {@code action} once the request's session is saved, or could not be; at once for a request that did not
     * come through this filter.
     */
    static void run(HttpServletRequest request, Runnable action) {
        if (!later(request, action)) {
            action.run();
        }
    }

    /**
     * Does {@code action} once the request's session is saved, or could not be; false, and it is never done, for a
     * request that did not come through this filter: for what must not be done before that.
     */
    static boolean later(HttpServletRequest request, Runnable action) {
        return request.getAttribute(ATTRIBUTE) instanceof Left left && left.actions.add(action);
    }

    @Override
    protected void doFilterInternal(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response,
                                    @NonNull FilterChain chain) throws ServletException, IOException {
        Left left = new Left();
        request.setAttribute(ATTRIBUTE, left);
        try {
            chain.doFilter(request, response);
        } finally {
            request.removeAttribute(ATTRIBUTE);
            left.actions.forEach(AfterSessionSaved::runLogged);
        }
    }

    /** The request itself is done: one that fails changes nothing of its answer, and keeps none of the others. */
    private static void runLogged(Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            log.warn("What a request left for after its session was saved failed", e);
        }
    }
}
