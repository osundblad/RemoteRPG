package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

/**
 * Handles each change to a campaign made over HTTP (a sheet, the campaign's stats, its members...) in the campaign's
 * turn (see {@link CampaignOrder}), as the commands sent over the WebSocket are: the turn is taken before the request is
 * handled and ended after, once its events have been sent.
 * <p>
 * The request's body is read whole before the turn is taken, so a client that is slow to send it holds up only its own
 * request, not every other change to the campaign (nor, through the commands waiting for that turn, the threads that
 * handle every campaign's WebSocket commands). The body is at most {@link RequestBodyLimit}'s size, which that filter
 * enforces before this one. Reading takes no turn, and nor does a file upload here: a large picture on a slow line
 * would hold up the whole table. An upload takes it once it has arrived ({@link UploadTurnInterceptor}).
 */
@Component
public class CampaignOrderFilter extends OncePerRequestFilter {

    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");

    private final CampaignOrder order;

    public CampaignOrderFilter(CampaignOrder order) {
        this.order = order;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String type = request.getContentType();
        String lowerType = type == null ? "" : type.toLowerCase(Locale.ROOT);
        boolean upload = lowerType.startsWith("multipart/");
        UUID campaign = READING.contains(request.getMethod()) || upload ? null
                : CampaignOrder.campaignOf(request.getRequestURI());
        if (campaign == null) {
            chain.doFilter(request, response);
            return;
        }
        HttpServletRequest whole;
        try {
            whole = readWhole(request, lowerType);
        } catch (RequestBodyLimit.TooLarge tooLarge) {
            tooLarge.send(response);
            return;
        }
        order.lock(campaign);
        try {
            chain.doFilter(whole, response);
        } finally {
            order.unlock(campaign);
        }
    }

    /**
     * The request with its body already read. A form's fields are read by the servlet container itself, from its own
     * stream, so they are asked for (which reads them) and the request goes on as it is; any other body is kept in
     * memory and handed out again.
     */
    private static HttpServletRequest readWhole(HttpServletRequest request, String lowerType) throws IOException {
        if (lowerType.startsWith("application/x-www-form-urlencoded")) {
            request.getParameterMap();
            return request;
        }
        return new Buffered(request, request.getInputStream().readAllBytes());
    }

    /** A request whose body has been read into memory: it is read from there, as often as asked. */
    private static final class Buffered extends HttpServletRequestWrapper {
        private final byte[] body;

        Buffered(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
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
        public BufferedReader getReader() {
            String encoding = getCharacterEncoding();
            Charset charset = encoding == null ? StandardCharsets.UTF_8 : Charset.forName(encoding);
            return new BufferedReader(new InputStreamReader(getInputStream(), charset));
        }

        @Override
        public int getContentLength() {
            return body.length;
        }

        @Override
        public long getContentLengthLong() {
            return body.length;
        }
    }
}
