package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.ConversionNotSupportedException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.mvc.support.DefaultHandlerExceptionResolver;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.server.HandshakeFailureException;
import org.springframework.web.util.UriComponentsBuilder;
import se.eris.rrpg.remoterpg.web.ServerFault;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * Answers a request that cannot be handled as Spring does, but logs only a failure of the server's own, such as an
 * answer it could not write. Spring logs every request it refuses too, with the value refused: anybody could fill the
 * log, which keeps only so much, with what they like. The caller is told what was wrong, and Caddy's access log has
 * the request; with this class's logger at debug, the log has the reason too, and with it what was sent, which can be
 * an invite's code or a calendar's key.
 * <p>
 * Three that Spring leaves unanswered are refused here as well, since Tomcat would log them with their stack trace: a
 * parameter that cannot be decoded, a WebSocket's handshake with a header or parameter that cannot be read, and an
 * upload that cannot be read as parts (read before there is a handler, so ApiErrors never hears of it). One that
 * failed on the server's side, on a full disk say, is left to Tomcat, which logs it (see {@link ServerFault}).
 */
class RefusedRequestsUnlogged extends DefaultHandlerExceptionResolver {

    @Override
    protected @Nullable ModelAndView doResolveException(HttpServletRequest request, HttpServletResponse response,
                                                        @Nullable Object handler, Exception e) {
        InvalidParameterException parameter = unreadableParameter(e);
        if ((parameter != null || e instanceof MultipartException) && ServerFault.in(e)) {
            return null;
        }
        if (parameter != null) {
            return refuse(response, parameter.getErrorCode(), "A parameter could not be read");
        }
        if (e instanceof MultipartException && !(e instanceof ErrorResponse)) {
            return refuse(response, HttpStatus.BAD_REQUEST.value(), "The upload could not be read");
        }
        if (malformedHandshake(e, request)) {
            return refuse(response, HttpStatus.BAD_REQUEST.value(), "The WebSocket handshake could not be read");
        }
        return super.doResolveException(request, response, handler, e);
    }

    /** Why the parameters could not be read, by itself or as why a WebSocket's handshake failed; null if they could. */
    private static @Nullable InvalidParameterException unreadableParameter(Exception e) {
        if (e instanceof InvalidParameterException parameter) {
            return parameter;
        }
        return e instanceof HandshakeFailureException && e.getCause() instanceof InvalidParameterException parameter
                ? parameter : null;
    }

    /**
     * Whether a WebSocket's handshake failed on a header Spring cannot read: an Origin that is no address or whose port
     * is no number, or an empty extension. The headers tell, as a failure of the server's own may be of the same kind.
     */
    private static boolean malformedHandshake(Exception e, HttpServletRequest request) {
        if (!(e instanceof HandshakeFailureException)) {
            return false;
        }
        try {
            String origin = request.getHeader(HttpHeaders.ORIGIN);
            if (origin != null) {
                UriComponentsBuilder.fromUriString(origin).build().getPort();
            }
            Collections.list(request.getHeaders(WebSocketHttpHeaders.SEC_WEBSOCKET_EXTENSIONS))
                    .forEach(WebSocketExtension::parseExtensions);
            return false;
        } catch (IllegalArgumentException | IllegalStateException | IndexOutOfBoundsException _) {
            return true;
        }
    }

    /** Answers at once, without an error dispatch, which would read the parameters or the upload again. */
    private static ModelAndView refuse(HttpServletResponse response, int status, String message) {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        try {
            response.getWriter().write("{\"status\":" + status + ",\"message\":\"" + message + "\"}");
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return new ModelAndView();
    }

    @Override
    protected void logException(Exception e, HttpServletRequest request) {
        if (!refusal(e, request)) {
            super.logException(e, request);
        } else if (logger.isDebugEnabled()) {
            logger.debug(buildLogMessage(e, request));
        }
    }

    /** Whether the request was at fault: answered with a 4xx status, here or as Spring's own resolver decides it. */
    private static boolean refusal(Exception e, HttpServletRequest request) {
        return switch (e) {
            case ErrorResponse answer -> answer.getStatusCode().is4xxClientError();
            case HttpMessageNotReadableException _, InvalidParameterException _, MultipartException _ -> true;
            case HandshakeFailureException _ -> unreadableParameter(e) != null || malformedHandshake(e, request);
            case ConversionNotSupportedException _ -> false;
            case TypeMismatchException _ -> true;
            default -> false;
        };
    }
}
