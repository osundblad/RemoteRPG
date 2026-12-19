package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;

/**
 * Handles each change to a campaign made over HTTP (a sheet, the campaign's stats, its members...) in the campaign's
 * turn (see {@link CampaignOrder}), as the commands sent over the WebSocket are: the turn is taken before the request
 * is handled and ended after, once its events have been sent. Only a request that may change the campaign takes it
 * (see {@link TurnTaking#mayChange}); any other is refused by its handler without waiting.
 * <p>
 * The request's body is read whole before the turn is taken, so a client that is slow to send it holds up only its own
 * request, not every other change to the campaign (nor, through the commands waiting for that turn, the threads that
 * handle every campaign's WebSocket commands). The body is at most {@link RequestBodyLimit}'s size, which that filter
 * enforces before this one. A form's fields are read from it here too, as the servlet container would: from a POST's
 * body of at most {@code server.tomcat.max-http-form-post-size}, and no more fields than
 * {@code server.tomcat.max-parameter-count} (from query and body together). Reading takes no turn, and nor does a
 * file upload here: a large picture on a slow line would hold up the whole table. An upload takes it once it has
 * arrived ({@link UploadTurnInterceptor}). Once the turn is taken, the request is checked again, that it still counts
 * as it was let in ({@link BodyArrivedCheck}).
 * <p>
 * The bodies held in memory at once, by every request together, are at most {@code rrpg.max-buffered} (256 MB unless
 * set): each request counts its body's bytes as they arrive, until it has been handled, and one whose bytes would go
 * past is refused with 503 Service Unavailable at once. Without that, many changes waiting for a busy campaign's turn
 * could hold more than the server has. The bytes are counted as they arrive, not as the request says it will send, so
 * clients that are slow to send their bodies hold only what they have sent.
 */
@Component
public class CampaignOrderFilter extends OncePerRequestFilter {

    /** The most bytes of a body read at once. */
    private static final int CHUNK = 64 * 1024;
    /** The request attribute that tells that the request's body was read whole here. */
    private static final String BODY_READ = CampaignOrderFilter.class.getName() + ".bodyRead";

    private final CampaignOrder order;
    private final UserAccess users;
    /** The bytes of request bodies that may still be held; a permit is a byte. */
    private final Semaphore buffered;
    /** The largest body whose form fields are read, as the servlet container's. */
    private final long maxForm;
    /** The most fields of a form, query and body together, as the servlet container's. */
    private final int maxFields;

    /** The filter, with the servlet container's defaults for forms (as the app sets them). */
    public CampaignOrderFilter(CampaignOrder order, UserAccess users, DataSize maxBody, DataSize maxBuffered) {
        this(order, users, maxBody, maxBuffered, DataSize.ofKilobytes(64), 1000);
    }

    @Autowired
    public CampaignOrderFilter(CampaignOrder order, UserAccess users, @Value("${rrpg.max-body:6MB}") DataSize maxBody,
                               @Value("${rrpg.max-buffered:256MB}") DataSize maxBuffered,
                               @Value("${server.tomcat.max-http-form-post-size:2MB}") DataSize maxForm,
                               @Value("${server.tomcat.max-parameter-count:1000}") int maxFields) {
        if (maxBuffered.toBytes() > Integer.MAX_VALUE || maxBuffered.toBytes() < maxBody.toBytes()) {
            throw new IllegalArgumentException("rrpg.max-buffered must be at least rrpg.max-body and below 2 GB");
        }
        this.order = order;
        this.users = users;
        this.buffered = new Semaphore((int) maxBuffered.toBytes());
        this.maxForm = maxForm.toBytes();
        this.maxFields = maxFields;
    }

    /** The bytes one request has counted as held. */
    private static final class Held {
        private long bytes;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        UUID campaign = TurnTaking.of(request) == TurnTaking.ONCE_THE_BODY_IS_READ
                ? CampaignOrder.campaignOf(request.getRequestURI()) : null;
        if (campaign == null || !TurnTaking.mayChange(request, campaign, users)) {
            chain.doFilter(request, response);
            return;
        }
        Held held = new Held();
        try {
            HttpServletRequest whole;
            try {
                whole = readWhole(request, held);
            } catch (RequestBodyLimit.TooLarge tooLarge) {
                tooLarge.send(response);
                return;
            }
            if (whole == null) {
                refuseBusy(response);
                return;
            }
            whole.setAttribute(BODY_READ, Boolean.TRUE);
            order.lock(campaign);
            try {
                chain.doFilter(whole, response);
            } finally {
                order.unlock(campaign);
            }
        } finally {
            buffered.release((int) held.bytes);
        }
    }

    /** Whether the request's body was read whole here, before its campaign's turn was taken. */
    static boolean bodyRead(HttpServletRequest request) {
        return request.getAttribute(BODY_READ) != null;
    }

    /** Answers 503 at once: too many bodies are held already. The app's request may be tried again in a moment. */
    private static void refuseBusy(HttpServletResponse response) throws IOException {
        response.setStatus(HttpStatus.SERVICE_UNAVAILABLE.value());
        response.setHeader(HttpHeaders.RETRY_AFTER, "5");
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.getWriter().write("{\"status\":503,\"message\":\"The server is busy; try again in a moment\"}");
    }

    /**
     * The request with its body already read, each piece counted in {@code held} as it arrives; null, with what was
     * read counted until the request ends, once a piece would go past the bodies that may be held at once. A form's
     * fields are read from the body too, as the servlet container would have, besides those of the query.
     */
    private @Nullable HttpServletRequest readWhole(HttpServletRequest request, Held held) throws IOException {
        InputStream in = request.getInputStream();
        long declared = request.getContentLengthLong();
        byte[] chunk = new byte[(int) (declared < 0 ? CHUNK : Math.min(CHUNK, Math.max(declared, 1)))];
        ByteArrayOutputStream body = new ByteArrayOutputStream(chunk.length);
        for (int read = in.read(chunk); read >= 0; read = in.read(chunk)) {
            if (!buffered.tryAcquire(read)) {
                return null;
            }
            held.bytes += read;
            body.write(chunk, 0, read);
        }
        boolean form = isForm(request.getContentType());
        return new Buffered(request, body.toByteArray(), form ? new FormLimits(maxForm, maxFields) : null);
    }

    /**
     * Whether the content type is a form's ({@code application/x-www-form-urlencoded}), its parameters aside: the
     * media type as a whole, in any case, as Tomcat takes it when it reads a form's fields.
     */
    static boolean isForm(@Nullable String contentType) {
        if (contentType == null) {
            return false;
        }
        int parameters = contentType.indexOf(';');
        String mediaType = parameters < 0 ? contentType : contentType.substring(0, parameters);
        return mediaType.trim().equalsIgnoreCase(MediaType.APPLICATION_FORM_URLENCODED_VALUE);
    }

    /** The largest body whose fields are read, and the most fields, query and body together. */
    private record FormLimits(long bytes, int fields) {
    }

    /** A request whose body has been read into memory: it is read from there, as often as asked. */
    private static final class Buffered extends HttpServletRequestWrapper {
        private final byte[] body;
        /** A form's fields, from the query and the body; null for a body that is no form. */
        private final @Nullable Map<String, String[]> fields;

        Buffered(HttpServletRequest request, byte[] body, FormLimits form) {
            super(request);
            this.body = body;
            this.fields = form != null
                    ? Collections.unmodifiableMap(fields(request, body, charsetOf(request), form)) : null;
        }

        /**
         * The query's fields (and those of the body that a filter before this one read, as Spring's for a PUT form),
         * then the body's, as the servlet container gives them: of a POST only, as it reads no other method's. A field
         * that cannot be decoded is left out, though it counts; so are the body's fields when it is larger than a form
         * may be, and every field past the most there may be.
         */
        private static Map<String, String[]> fields(HttpServletRequest request, byte[] body, Charset charset,
                                                    FormLimits limits) {
            Map<String, List<String>> fields = new LinkedHashMap<>();
            int count = 0;
            for (Map.Entry<String, String[]> field : request.getParameterMap().entrySet()) {
                fields.put(field.getKey(), new ArrayList<>(Arrays.asList(field.getValue())));
                count += field.getValue().length;
            }
            if ("POST".equals(request.getMethod()) && body.length <= limits.bytes()) {
                for (String pair : new String(body, charset).split("&")) {
                    if (pair.isEmpty() || pair.startsWith("=")) {
                        continue;
                    }
                    // Counted before it is decoded, so that fields that cannot be decoded count too
                    if (++count > limits.fields()) {
                        break;
                    }
                    int equals = pair.indexOf('=');
                    try {
                        String name = URLDecoder.decode(equals < 0 ? pair : pair.substring(0, equals), charset);
                        String value = equals < 0 ? "" : URLDecoder.decode(pair.substring(equals + 1), charset);
                        fields.computeIfAbsent(name, _ -> new ArrayList<>()).add(value);
                    } catch (IllegalArgumentException malformed) {
                        // Left out, as the servlet container leaves out a field it cannot decode
                    }
                }
            }
            Map<String, String[]> read = new LinkedHashMap<>();
            fields.forEach((name, values) -> read.put(name, values.toArray(String[]::new)));
            return read;
        }

        /** The request's encoding, or UTF-8 (JSON's encoding) when it does not say. */
        private static Charset charsetOf(HttpServletRequest request) {
            String encoding = request.getCharacterEncoding();
            return encoding == null ? StandardCharsets.UTF_8 : Charset.forName(encoding);
        }

        @Override
        public @NonNull ServletInputStream getInputStream() {
            ByteArrayInputStream in = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override
                public int read() {
                    return in.read();
                }

                @Override
                public int read(byte[] buffer, int offset, int length) {
                    return in.read(buffer, offset, length);
                }

                @Override
                public boolean isFinished() {
                    return in.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                /** All of it is there already: the listener hears so at once. */
                @Override
                public void setReadListener(ReadListener listener) {
                    try {
                        if (in.available() > 0) {
                            listener.onDataAvailable();
                        }
                        listener.onAllDataRead();
                    } catch (IOException e) {
                        listener.onError(e);
                    }
                }
            };
        }

        /** Decoded as the request says, or as UTF-8 (JSON's encoding) when it does not. */
        @Override
        public @NonNull BufferedReader getReader() {
            return new BufferedReader(new InputStreamReader(getInputStream(), charsetOf(this)));
        }

        @Override
        public int getContentLength() {
            return body.length;
        }

        @Override
        public long getContentLengthLong() {
            return body.length;
        }

        @Override
        public @Nullable String getParameter(String name) {
            if (fields == null) {
                return super.getParameter(name);
            }
            String[] values = fields.get(name);
            return values == null ? null : values[0];
        }

        @Override
        public Map<String, String[]> getParameterMap() {
            return fields == null ? super.getParameterMap() : fields;
        }

        @Override
        public Enumeration<String> getParameterNames() {
            return fields == null ? super.getParameterNames() : Collections.enumeration(fields.keySet());
        }

        @Override
        public String @Nullable [] getParameterValues(String name) {
            if (fields == null) {
                return super.getParameterValues(name);
            }
            String[] values = fields.get(name);
            return values == null ? null : values.clone();
        }
    }
}
