package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.util.unit.DataSize;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Bounds what the bodies read for a handler's {@code @RequestBody} take in memory, all requests together, as {@link
 * CampaignOrderFilter} does for the changes of a campaign, which it reads itself and which are not counted here: the
 * two have room of their own, so that nobody holds up play with other bodies.
 * <p>
 * All such bodies may be {@code rrpg.bodies.at-once} (128 MB unless set) together, and one caller's a quarter of that:
 * a signed-in user, whatever browsers they use, or the guests of one campaign. The last quarter is for callers whose
 * bodies take a sixteenth at most, so that a few cannot keep everybody else out. The bytes count as they arrive, from
 * the first past {@link #FREE} of a body, until its handler is done; one whose bytes would go past is refused with 503
 * Service Unavailable. A body must come at least at a set pace, {@code rrpg.bodies.pace} (16 KB a second unless set),
 * once {@code rrpg.bodies.start} (30 s) has gone, or is refused with 408 Request Timeout: it would otherwise keep its
 * room for as long as its sender liked.
 * <p>
 * Only game masters use table projects: anybody else is refused before their body, up to megabytes of a table, is read.
 */
@ControllerAdvice
public class ArrivingBodies extends RequestBodyAdviceAdapter implements HandlerInterceptor, ResponseBodyAdvice<Object> {

    /** The first bytes of each body, which are not counted: all of nearly every one. */
    static final int FREE = 64 * 1024;
    /** The request attribute that holds what its body takes. */
    private static final String TAKEN = ArrivingBodies.class.getName() + ".taken";

    private final UserAccess users;
    private final long inAll;
    private final long minPerSecond;
    private final long startNanos;
    private final LongSupplier nanos;
    /** The bytes each caller's bodies take; one with none is not there. */
    private final Map<String, Long> taken = new HashMap<>();
    /** The bytes all bodies take. */
    private long total;

    @Autowired
    public ArrivingBodies(UserAccess users, @Value("${rrpg.max-body:6MB}") DataSize maxBody,
                          @Value("${rrpg.bodies.at-once:128MB}") DataSize atOnce,
                          @Value("${rrpg.bodies.pace:16KB}") DataSize minPerSecond,
                          @Value("${rrpg.bodies.start:30s}") Duration start) {
        this(users, maxBody, atOnce, minPerSecond, start, System::nanoTime);
    }

    ArrivingBodies(UserAccess users, DataSize maxBody, DataSize atOnce, DataSize minPerSecond, Duration start,
                   LongSupplier nanos) {
        if (atOnce.toBytes() / 16 < maxBody.toBytes()) {
            throw new IllegalArgumentException("rrpg.bodies.at-once must be at least 16 times rrpg.max-body");
        }
        this.users = users;
        this.inAll = atOnce.toBytes();
        this.minPerSecond = minPerSecond.toBytes();
        this.startNanos = start.toNanos();
        this.nanos = nanos;
    }

    /** There is no room for more of a body now. */
    static final class Busy extends IOException {
        Busy() {
            super("The server is busy; try again in a moment");
        }
    }

    /** A body came more slowly than it must. */
    static final class TooSlow extends IOException {
        TooSlow() {
            super("The request came too slowly");
        }
    }

    /** What one request's body takes; given back once. */
    private final class Taken {

        private final String who;
        private long bytes;

        private Taken(String who) {
            this.who = who;
        }

        private void more(long count) throws Busy {
            synchronized (taken) {
                long theirs = taken.getOrDefault(who, 0L) + count;
                long most = theirs > inAll / 16 ? inAll / 4 * 3 : inAll;
                if (total + count > most || theirs > inAll / 4) {
                    throw new Busy();
                }
                taken.put(who, theirs);
                total += count;
                bytes += count;
            }
        }

        private void giveBack() {
            synchronized (taken) {
                taken.computeIfPresent(who, (_, theirs) -> theirs == bytes ? null : theirs - bytes);
                total -= bytes;
                bytes = 0;
            }
        }
    }

    /**
     * Refuses who may not use table projects before their body is read, and counts a form's body, which the servlet
     * container reads whole itself, by what it says it holds.
     */
    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws IOException {
        if (handler instanceof HandlerMethod method && method.getBeanType() == GeneratorController.class) {
            Authorization.requireGm(Principals.from(request.getUserPrincipal()));
        }
        if (!CampaignOrderFilter.bodyRead(request) && CampaignOrderFilter.isForm(request.getContentType())
                && request.getContentLengthLong() > FREE) {
            taken(request).more(request.getContentLengthLong() - FREE);
        }
        return true;
    }

    @Override
    public boolean supports(MethodParameter parameter, Type targetType,
                            Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    /** The body, counted and timed as it is read. */
    @Override
    public HttpInputMessage beforeBodyRead(HttpInputMessage input, MethodParameter parameter, Type targetType,
                                           Class<? extends HttpMessageConverter<?>> converterType) throws IOException {
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes())
                .getRequest();
        if (CampaignOrderFilter.bodyRead(request)) {
            return input;
        }
        InputStream body = new Counted(input.getBody(), request);
        return new HttpInputMessage() {
            @Override
            public @NonNull InputStream getBody() {
                return body;
            }

            @Override
            public @NonNull HttpHeaders getHeaders() {
                return input.getHeaders();
            }
        };
    }

    private Taken taken(HttpServletRequest request) {
        if (request.getAttribute(TAKEN) instanceof Taken known) {
            return known;
        }
        Taken room = new Taken(callerOf(request));
        request.setAttribute(TAKEN, room);
        return room;
    }

    /** Who the body counts for: the signed-in user, else all guests of the campaign, else the address. */
    private String callerOf(HttpServletRequest request) {
        return users.currentUserId(request).map(user -> "user:" + user)
                .or(() -> Principals.find(request.getUserPrincipal()).map(login -> "campaign:" + login.sessionId()))
                .orElseGet(() -> "address:" + request.getRemoteAddr());
    }

    /** A request's body, whose bytes past the first {@link #FREE} count, and which must keep the pace. */
    private final class Counted extends FilterInputStream {

        private final HttpServletRequest request;
        private final long started = nanos.getAsLong();
        private long read;

        private Counted(InputStream body, HttpServletRequest request) {
            super(body);
            this.request = request;
        }

        @Override
        public int read() throws IOException {
            int b = super.read();
            if (b >= 0) {
                came(1);
            }
            return b;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int count = super.read(buffer, offset, length);
            if (count > 0) {
                came(count);
            }
            return count;
        }

        private void came(int count) throws IOException {
            long counted = Math.max(0, read + count - FREE) - Math.max(0, read - FREE);
            read += count;
            if (counted > 0) {
                taken(request).more(counted);
            }
            long gone = nanos.getAsLong() - started;
            if (gone > startNanos && read < minPerSecond * (gone / 1_000_000_000L)) {
                throw new TooSlow();
            }
        }
    }

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    /** The handler is done with the body: its room is given back before the answer is sent, however slow that is. */
    @Override
    public @Nullable Object beforeBodyWrite(@Nullable Object body, MethodParameter returnType, MediaType contentType,
                                            Class<? extends HttpMessageConverter<?>> converterType,
                                            ServerHttpRequest request, ServerHttpResponse response) {
        if (request instanceof ServletServerHttpRequest servlet) {
            giveBack(servlet.getServletRequest());
        }
        return body;
    }

    /** After a request that failed, or one that answers nothing; the others gave theirs back before. */
    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                @Nullable Exception e) {
        giveBack(request);
    }

    private static void giveBack(HttpServletRequest request) {
        if (request.getAttribute(TAKEN) instanceof Taken room) {
            request.removeAttribute(TAKEN);
            room.giveBack();
        }
    }

    /** The bytes that bodies take now. */
    long underWay() {
        synchronized (taken) {
            return total;
        }
    }
}
