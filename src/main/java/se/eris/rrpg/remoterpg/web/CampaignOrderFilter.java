package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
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
 * enforces before this one. Reading takes no turn, and nor does a file upload here: a large picture on a slow line
 * would hold up the whole table. An upload takes it once it has arrived ({@link UploadTurnInterceptor}).
 * <p>
 * The bodies held in memory at once, by every request together, are at most {@code rrpg.max-buffered} (256 MB unless
 * set): each request counts its body's length (or the largest body, when it does not say) from before it is read until
 * it has been handled, and one that would go past is refused with 503 Service Unavailable at once. Without that, many
 * changes waiting for a busy campaign's turn could hold more than the server has.
 */
@Component
public class CampaignOrderFilter extends OncePerRequestFilter {

    private final CampaignOrder order;
    private final long maxBody;
    /** The bytes of request bodies that may still be held; a permit is a byte. */
    private final Semaphore buffered;

    public CampaignOrderFilter(CampaignOrder order, @Value("${rrpg.max-body:6MB}") DataSize maxBody,
                               @Value("${rrpg.max-buffered:256MB}") DataSize maxBuffered) {
        if (maxBuffered.toBytes() > Integer.MAX_VALUE || maxBuffered.toBytes() < maxBody.toBytes()) {
            throw new IllegalArgumentException("rrpg.max-buffered must be at least rrpg.max-body and below 2 GB");
        }
        this.order = order;
        this.maxBody = maxBody.toBytes();
        this.buffered = new Semaphore((int) maxBuffered.toBytes());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        UUID campaign = TurnTaking.of(request) == TurnTaking.ONCE_THE_BODY_IS_READ
                ? CampaignOrder.campaignOf(request.getRequestURI()) : null;
        if (campaign == null || !TurnTaking.mayChange(request, campaign)) {
            chain.doFilter(request, response);
            return;
        }
        int bytes = (int) Math.min(request.getContentLengthLong() < 0 ? maxBody : request.getContentLengthLong(),
                maxBody);
        if (!buffered.tryAcquire(bytes)) {
            refuseBusy(response);
            return;
        }
        try {
            HttpServletRequest whole;
            try {
                whole = readWhole(request);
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
        } finally {
            buffered.release(bytes);
        }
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
     * The request with its body already read. A form's fields are read by the servlet container itself, from its own
     * stream, so they are asked for (which reads them) and the request goes on as it is; any other body is kept in
     * memory and handed out again.
     */
    private static HttpServletRequest readWhole(HttpServletRequest request) throws IOException {
        String type = request.getContentType();
        if (type != null && type.toLowerCase(Locale.ROOT).startsWith("application/x-www-form-urlencoded")) {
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
