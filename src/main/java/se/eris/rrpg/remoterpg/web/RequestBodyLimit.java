package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.PathContainer;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.web.util.pattern.PathPattern;
import se.eris.rrpg.remoterpg.security.SignInPaths;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Caps the size of every request body other than a file upload: JSON for the API mostly, which is read whole into
 * memory. {@code rrpg.max-body} (6 MB unless set) is beyond the largest that is sent, a 5 MB table file saved as JSON.
 * A body that says it is larger is refused at once with 413 Content Too Large; one that does not say how large it is
 * stops being read at the limit. File uploads (multipart) have limits of their own ({@code spring.servlet.multipart}).
 * <p>
 * A multipart body is let through only to the routes that take a file upload (those mapped to consume
 * {@code multipart/form-data}); anywhere else it is refused with 415 Unsupported Media Type before anything reads it.
 * Spring parses a multipart body (to disk, up to 100 MB) before it chooses a handler, so otherwise anybody could make
 * the server do that on any URL, also one that needs no login. The refusal is written here rather than sent as an
 * error: the error page is dispatched through Spring again, which would parse the body after all.
 * <p>
 * The routes open to anybody, signed in or not ({@link #isOpen}: signing in, creating and joining a campaign, an
 * invite's campaign), take small bodies only, {@code rrpg.max-open-body} (16 KB unless set): their bodies are a few
 * names and codes, and anybody could otherwise make the server read, and build objects of, megabytes of JSON.
 * <p>
 * First of all, a path that escapes a letter, a digit, {@code -}, {@code .}, {@code _} or {@code ~} (as {@code %61}
 * for {@code a}) is refused with 400 Bad Request: the app never sends one, and Spring MVC and Spring Security match the
 * path decoded, so {@code /%61pi/...} would reach the API while every check of the path as sent (this filter's open
 * routes, {@link RequestsInFlight}, {@link SignInPaths}, the campaign whose turn a change takes) took it for another.
 * Spring Security's firewall refuses the other escapes that could change what a path is ({@code /}, {@code ;},
 * {@code %}...).
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestBodyLimit extends OncePerRequestFilter {

    /** The paths open to anybody besides signing in and invites (see {@link #isOpen}). */
    private static final Set<String> OPEN_PATHS =
            Set.of("/api/sessions", "/api/sessions/join", "/api/sessions/invite", "/api/me/logins",
                    "/api/me/trash", "/api/logout", "/api/me/schedules", "/api/calendar.ics",
                    "/api/notices", "/api/limits");
    /** Restoring a campaign from the trash, downloading it or deleting it for good, by the place in it; open too. */
    private static final Pattern OPEN_TRASH =
            Pattern.compile("/api/me/logins/[^/]+/campaign/(restore|for-good|trash-export)");
    /** An escaped letter, digit, {@code -}, {@code .}, {@code _} or {@code ~} (see {@link #escapesUnreserved}). */
    private static final Pattern ESCAPED_UNRESERVED =
            Pattern.compile("%(3[0-9]|[46][1-9a-f]|[57][0-9a]|2[de]|5f|7e)", Pattern.CASE_INSENSITIVE);

    private final long maxBytes;
    private final long maxOpenBytes;
    private final ObjectProvider<RequestMappingHandlerMapping> mapping;
    /** The routes that take a file upload, read from Spring's mapping when first needed. */
    private volatile List<Upload> uploads;

    public RequestBodyLimit(@Value("${rrpg.max-body:6MB}") DataSize maxBody,
                            @Value("${rrpg.max-open-body:16KB}") DataSize maxOpenBody,
                            @Qualifier("requestMappingHandlerMapping")
                            ObjectProvider<RequestMappingHandlerMapping> mapping) {
        this.maxBytes = maxBody.toBytes();
        this.maxOpenBytes = Math.min(maxOpenBody.toBytes(), maxBytes);
        this.mapping = mapping;
    }

    /** A route that takes a file upload: its methods and paths. */
    private record Upload(Set<RequestMethod> methods, Set<PathPattern> paths) {

        boolean matches(RequestMethod method, PathContainer path) {
            return methods.contains(method) && paths.stream().anyMatch(pattern -> pattern.matches(path));
        }
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (escapesUnreserved(request.getRequestURI())) {
            refuse(response, HttpStatus.BAD_REQUEST, "A letter, digit, - . _ or ~ in the path is not to be escaped");
            return;
        }
        if (Multipart.is(request)) {
            if (isUploadRoute(request)) {
                chain.doFilter(request, response);
            } else {
                refuse(response, HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Only a file upload takes a multipart body");
            }
            return;
        }
        long limit = isOpen(request) ? maxOpenBytes : maxBytes;
        if (request.getContentLengthLong() > limit) {
            response.sendError(HttpStatus.CONTENT_TOO_LARGE.value(), "A request may be at most " + size(limit));
            return;
        }
        chain.doFilter(request.getContentLengthLong() < 0 ? new Limited(request, limit) : request, response);
    }

    /**
     * Whether the request is for a route open to anybody, signed in or not (see SecurityConfig): signing in
     * ({@link SignInPaths}), creating a campaign (open while hosting needs no sign-in), joining one, the campaign of an
     * invite, the browser's logins, their planned sessions, its campaigns in the trash and the calendar
     * feeds. By the path as sent: one written otherwise (with {@code //}, {@code ;} or {@code ..}) is refused by Spring Security's firewall before its body is read, and one with a letter escaped by
     * this filter (see the class comment).
     */
    static boolean isOpen(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return SignInPaths.contains(path) || OPEN_PATHS.contains(path) || OPEN_TRASH.matcher(path).matches();
    }

    /** The size in megabytes, or in kilobytes when less than one. */
    private static @NonNull String size(long bytes) {
        DataSize size = DataSize.ofBytes(bytes);
        return size.toMegabytes() > 0 ? size.toMegabytes() + " MB" : size.toKilobytes() + " KB";
    }

    /** Whether the request is for a route that takes a file upload, by its method and path. */
    private boolean isUploadRoute(HttpServletRequest request) {
        RequestMethod method = RequestMethod.resolve(request.getMethod());
        if (method == null) {
            return false;
        }
        PathContainer path = PathContainer.parsePath(
                request.getRequestURI().substring(request.getContextPath().length()));
        return uploads().stream().anyMatch(upload -> upload.matches(method, path));
    }

    private List<Upload> uploads() {
        List<Upload> known = uploads;
        if (known == null) {
            known = mapping.getObject().getHandlerMethods().keySet().stream()
                    .filter(info -> info.getConsumesCondition().getConsumableMediaTypes()
                            .contains(MediaType.MULTIPART_FORM_DATA))
                    .map(RequestBodyLimit::upload)
                    .toList();
            uploads = known;
        }
        return known;
    }

    private static @NonNull Upload upload(RequestMappingInfo info) {
        if (info.getPathPatternsCondition() == null) {
            throw new IllegalStateException("An upload's route is not mapped with path patterns: " + info);
        }
        return new Upload(info.getMethodsCondition().getMethods(), info.getPathPatternsCondition().getPatterns());
    }

    /**
     * Whether the path escapes a character that never needs it (a letter, a digit, {@code -}, {@code .}, {@code _} or
     * {@code ~}), as {@code %61} for {@code a}, which the app never does.
     */
    static boolean escapesUnreserved(String uri) {
        return uri.indexOf('%') >= 0 && ESCAPED_UNRESERVED.matcher(uri).find();
    }

    /**
     * Answers at once, as the API's other refusals look, without an error dispatch, which would parse a multipart body
     * (see the class comment). The message has nothing JSON would have to escape.
     */
    private static void refuse(HttpServletResponse response, HttpStatus status, String message) throws IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.getWriter().write("{\"status\":" + status.value() + ",\"message\":\"" + message + "\"}");
    }

    /** Reading a body that did not say how large it was went past the limit. */
    public static final class TooLarge extends IOException {
        TooLarge(long maxBytes) {
            super("The request is larger than " + maxBytes + " bytes");
        }

        /** Answers 413 Content Too Large, as a body that says it is too large gets at once. */
        public void send(HttpServletResponse response) throws IOException {
            response.sendError(HttpStatus.CONTENT_TOO_LARGE.value(), getMessage());
        }
    }

    /** A request whose body is read only up to the limit; reading past it fails, as a broken body does. */
    private static final class Limited extends HttpServletRequestWrapper {
        private final long maxBytes;
        private ServletInputStream limited;

        Limited(HttpServletRequest request, long maxBytes) {
            super(request);
            this.maxBytes = maxBytes;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (limited == null) {
                ServletInputStream in = super.getInputStream();
                limited = new ServletInputStream() {
                    private long read;

                    @Override
                    public int read() throws IOException {
                        int b = in.read();
                        if (b >= 0) {
                            count(1);
                        }
                        return b;
                    }

                    @Override
                    public int read(byte[] buffer, int offset, int length) throws IOException {
                        int n = in.read(buffer, offset, length);
                        if (n > 0) {
                            count(n);
                        }
                        return n;
                    }

                    private void count(int n) throws IOException {
                        read += n;
                        if (read > maxBytes) {
                            throw new TooLarge(maxBytes);
                        }
                    }

                    @Override
                    public boolean isFinished() {
                        return in.isFinished();
                    }

                    @Override
                    public boolean isReady() {
                        return in.isReady();
                    }

                    @Override
                    public void setReadListener(ReadListener listener) {
                        in.setReadListener(listener);
                    }
                };
            }
            return limited;
        }
    }
}
