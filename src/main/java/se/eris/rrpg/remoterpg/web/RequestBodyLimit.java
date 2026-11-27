package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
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

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;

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
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestBodyLimit extends OncePerRequestFilter {

    private final long maxBytes;
    private final ObjectProvider<RequestMappingHandlerMapping> mapping;
    /** The routes that take a file upload, read from Spring's mapping when first needed. */
    private volatile List<Upload> uploads;

    public RequestBodyLimit(@Value("${rrpg.max-body:6MB}") DataSize maxBody,
                            @Qualifier("requestMappingHandlerMapping")
                            ObjectProvider<RequestMappingHandlerMapping> mapping) {
        this.maxBytes = maxBody.toBytes();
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
        if (Multipart.is(request)) {
            if (isUploadRoute(request)) {
                chain.doFilter(request, response);
            } else {
                refuseUpload(response);
            }
            return;
        }
        if (request.getContentLengthLong() > maxBytes) {
            response.sendError(HttpStatus.CONTENT_TOO_LARGE.value(),
                    "A request may be at most " + DataSize.ofBytes(maxBytes).toMegabytes() + " MB");
            return;
        }
        chain.doFilter(request.getContentLengthLong() < 0 ? new Limited(request, maxBytes) : request, response);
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

    private static Upload upload(RequestMappingInfo info) {
        if (info.getPathPatternsCondition() == null) {
            throw new IllegalStateException("An upload's route is not mapped with path patterns: " + info);
        }
        return new Upload(info.getMethodsCondition().getMethods(), info.getPathPatternsCondition().getPatterns());
    }

    /** Answers 415 at once, without an error dispatch, which would parse the body (see the class comment). */
    private static void refuseUpload(HttpServletResponse response) throws IOException {
        response.setStatus(HttpStatus.UNSUPPORTED_MEDIA_TYPE.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.getWriter().write("{\"status\":415,\"message\":\"Only a file upload takes a multipart body\"}");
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
