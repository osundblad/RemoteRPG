package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.security.autoconfigure.web.servlet.SecurityFilterProperties;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.security.SignInPaths;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * Lets each caller have at most {@code rrpg.requests-in-flight} (16 unless set) requests handled at once. Each request
 * has a virtual thread of its own, so nothing else bounds them: one browser could otherwise send enough at once to take
 * every database connection (each reads its piece of a picture while it holds one) or fill the memory with bodies
 * waiting for a campaign's turn. A request past the limit waits for one of the caller's others to end, up to
 * {@code rrpg.requests-in-flight-wait} (10 s unless set), so a board loading many pictures at once over HTTP/2 still
 * gets them all; one that waits longer is refused with 429 Too Many Requests.
 * <p>
 * A caller is its HTTP session, or, without one, its address. An address that stands for many people
 * ({@code rrpg.join.shared-addresses}, such as Docker Desktop's gateway, see {@link JoinThrottle}) is not counted on
 * its own, or one person could hold up everybody who has no session yet. Only the API, the WebSocket's handshake and
 * signing in are counted, after Spring Security has let them through: the app's files are quick to send, and finding
 * their session would read it from the database. Reading the notices ({@value #NOTICES}) is not counted either: every
 * open page asks for them each minute without its cookies, so by address, and slow requests of somebody else at that
 * address must not hold them back; they are answered from memory, and quickly.
 */
@Component
@Order(SecurityFilterProperties.DEFAULT_FILTER_ORDER + 1)
public class RequestsInFlight extends OncePerRequestFilter {

    /** Where everybody reads the notices (see {@link SiteNoticesController#shown}). */
    private static final String NOTICES = "/api/notices";
    /** The request attribute that tells that the request waited for one of its caller's others to end. */
    private static final String WAITED = RequestsInFlight.class.getName() + ".waited";

    private final int perCaller;
    private final Duration wait;
    private final Set<String> sharedAddresses;
    /** The callers with requests under way or waiting, by their key; a caller is forgotten once they have none. */
    private final Map<String, Caller> callers = new ConcurrentHashMap<>();

    @Autowired
    public RequestsInFlight(@Value("${rrpg.requests-in-flight:16}") int perCaller,
                            @Value("${rrpg.requests-in-flight-wait:10s}") Duration wait,
                            @Value("${rrpg.join.shared-addresses:}") Set<String> sharedAddresses) {
        this.perCaller = perCaller;
        this.wait = wait;
        this.sharedAddresses = sharedAddresses.stream().map(String::strip).filter(a -> !a.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
    }

    /** A caller: the requests they may still have handled, and how many of their requests hold this entry. */
    private final class Caller {
        private final Semaphore permits = new Semaphore(perCaller, true);
        /** Changed only in the map's own atomic steps for the caller's key. */
        private int holders;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.equals(NOTICES) && request.getMethod().equals("GET")) {
            return true;
        }
        return !(path.startsWith("/api/") || path.equals("/ws") || path.startsWith("/ws/")
                || SignInPaths.contains(path));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String key = callerOf(request);
        if (key == null) {
            chain.doFilter(request, response);
            return;
        }
        Caller caller = callers.compute(key, (_, known) -> {
            Caller held = known == null ? new Caller() : known;
            held.holders++;
            return held;
        });
        try {
            if (!caller.permits.tryAcquire(0, TimeUnit.MILLISECONDS)) { // in turn, as the semaphore is fair
                if (!caller.permits.tryAcquire(wait.toMillis(), TimeUnit.MILLISECONDS)) {
                    refuse(response);
                    return;
                }
                // Let in before it waited: checked again before its handler (BodyArrivedCheck)
                request.setAttribute(WAITED, Boolean.TRUE);
            }
            try {
                chain.doFilter(request, response);
            } finally {
                caller.permits.release();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            refuse(response);
        } finally {
            callers.computeIfPresent(key, (_, held) -> --held.holders == 0 ? null : held);
        }
    }

    /** Whether the request waited here for one of its caller's others to end. */
    static boolean waited(HttpServletRequest request) {
        return request.getAttribute(WAITED) != null;
    }

    /** The caller's key: their session's id, else their address; null for an address that stands for many people. */
    private @Nullable String callerOf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            return "s:" + session.getId();
        }
        String address = request.getRemoteAddr();
        return address == null || sharedAddresses.contains(address) ? null : "a:" + address;
    }

    /** Answers 429 at once, as the API's other refusals look. */
    private static void refuse(HttpServletResponse response) throws IOException {
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, "5");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.getWriter().write("{\"status\":429,\"message\":\"Too many requests at once; try again in a moment\"}");
    }

    /** How many callers have requests under way or waiting. */
    int callers() {
        return callers.size();
    }

    /** Whether the caller of the key ("s:" and a session's id, or "a:" and an address) has requests under way. */
    boolean hasCaller(String key) {
        return callers.containsKey(key);
    }

    /** About how many requests wait for one of their caller's others to end. */
    int waiting() {
        return callers.values().stream().mapToInt(caller -> caller.permits.getQueueLength()).sum();
    }
}
