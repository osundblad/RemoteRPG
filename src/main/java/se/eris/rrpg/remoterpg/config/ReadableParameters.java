package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.jspecify.annotations.NonNull;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Refuses to start a Google or Discord sign-in with a parameter that cannot be decoded. Spring Security's filter for
 * it reads one, and logs any failure as an error with its stack trace: here what was sent, by anybody, line breaks
 * decoded. Only for that filter's paths, since reading the parameters reads a form's body too.
 */
class ReadableParameters extends OncePerRequestFilter {

    private static final String SIGN_IN_START = "/oauth2/authorization/";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith(request.getContextPath() + SIGN_IN_START);
    }

    @Override
    protected void doFilterInternal(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response,
                                    @NonNull FilterChain chain) throws ServletException, IOException {
        try {
            request.getParameterMap();
        } catch (InvalidParameterException e) {
            response.setStatus(e.getErrorCode());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8);
            response.getWriter().write("{\"status\":" + e.getErrorCode()
                    + ",\"message\":\"A parameter could not be read\"}");
            return;
        }
        chain.doFilter(request, response);
    }
}
