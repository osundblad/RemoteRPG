package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.ConversionNotSupportedException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.servlet.mvc.support.DefaultHandlerExceptionResolver;

/**
 * Answers a request that cannot be handled as Spring does, but logs only a failure of the server's own, such as an
 * answer it could not write. Spring logs every request it refuses too, with the value refused: anybody could fill the
 * log, which keeps only so much, with what they like. The caller is told what was wrong, and Caddy's access log has
 * the request.
 */
class RefusedRequestsUnlogged extends DefaultHandlerExceptionResolver {

    @Override
    protected void logException(Exception e, HttpServletRequest request) {
        if (!refusal(e)) {
            super.logException(e, request);
        }
    }

    /** Whether the request was at fault: answered with a 4xx status, as Spring's own resolver decides it. */
    private static boolean refusal(Exception e) {
        return switch (e) {
            case ErrorResponse answer -> answer.getStatusCode().is4xxClientError();
            case HttpMessageNotReadableException _ -> true;
            case ConversionNotSupportedException _ -> false;
            case TypeMismatchException _ -> true;
            default -> false;
        };
    }
}
