package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;
import org.springframework.web.util.WebUtils;
import se.eris.rrpg.remoterpg.security.LetIn;

import java.lang.reflect.Type;
import java.util.Locale;

/**
 * Checks a request again once its body has arrived, that it still counts as it was let in ({@link LetIn}): the filters
 * let it in as it arrived, and its body may come long after. A body read before the handler is chosen is checked
 * before the handler: a change of a campaign, which {@link CampaignOrderFilter} reads whole and which is checked here
 * in the campaign's turn, an upload, which Spring reads whole first, and a form posted, which the servlet container
 * reads here for its fields. A body read for the handler's {@code @RequestBody} is checked once it has been read, an
 * empty one too, unless it was read whole before. A request that waited for its caller's others
 * ({@link RequestsInFlight}) is checked before the handler too, body or none. The dispatch that sends the result of a
 * handler that answers later is not checked again: the handler has done its work.
 */
@ControllerAdvice
public class BodyArrivedCheck extends RequestBodyAdviceAdapter implements HandlerInterceptor {

    /** The request attribute that tells that the request was checked with its body, read whole before the handler. */
    private static final String CHECKED = BodyArrivedCheck.class.getName() + ".checked";

    private final LetIn letIn;

    public BodyArrivedCheck(LetIn letIn) {
        this.letIn = letIn;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (request.getDispatcherType() == DispatcherType.ASYNC) {
            return true;
        }
        if (readWhole(request)) {
            letIn.require(request);
            request.setAttribute(CHECKED, Boolean.TRUE);
        } else if (formPosted(request) || RequestsInFlight.waited(request)) {
            letIn.require(request);
        }
        return true;
    }

    /** Whether the request's body was read whole before the handler: a change of a campaign's, or an upload's. */
    private static boolean readWhole(HttpServletRequest request) {
        return CampaignOrderFilter.bodyRead(request)
                || WebUtils.getNativeRequest(request, MultipartHttpServletRequest.class) != null;
    }

    /**
     * Whether the request is a form posted, reading its body now for its fields, as the servlet container reads one
     * then: a POST whose type, up to any parameters, is a form's, as the container tells one (whatever the parameters
     * are, also ones nothing else can make sense of). A body of any other type is read, if at all, for the handler's
     * {@code @RequestBody}, and checked then. A form that does not say how large it is, sent in chunks (or over HTTP/2),
     * is refused: the container would read it past {@link RequestBodyLimit}'s limit, which counts the bytes read for
     * the app. One with neither has no body (HTTP/1), and nothing to refuse.
     */
    private static boolean formPosted(HttpServletRequest request) {
        String type = request.getContentType();
        if (!"POST".equals(request.getMethod()) || type == null) {
            return false;
        }
        int parameters = type.indexOf(';');
        String mediaType = (parameters < 0 ? type : type.substring(0, parameters)).trim().toLowerCase(Locale.ENGLISH);
        if (!mediaType.equals(MediaType.APPLICATION_FORM_URLENCODED_VALUE)) {
            return false;
        }
        if (request.getContentLengthLong() < 0 && (request.getHeader(HttpHeaders.TRANSFER_ENCODING) != null
                || !request.getProtocol().startsWith("HTTP/1"))) {
            throw new ResponseStatusException(HttpStatus.LENGTH_REQUIRED, "A form must say how large it is");
        }
        request.getParameterMap();
        return true;
    }

    @Override
    public boolean supports(MethodParameter parameter, Type targetType,
                            Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    @Override
    public Object afterBodyRead(Object body, HttpInputMessage input, MethodParameter parameter, Type targetType,
                                Class<? extends HttpMessageConverter<?>> converterType) {
        checkOnce();
        return body;
    }

    @Override
    public Object handleEmptyBody(Object body, HttpInputMessage input, MethodParameter parameter, Type targetType,
                                  Class<? extends HttpMessageConverter<?>> converterType) {
        checkOnce();
        return body;
    }

    /** Checks the request now that its body has been read for the handler, unless it was read whole before. */
    private void checkOnce() {
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes())
                .getRequest();
        if (request.getAttribute(CHECKED) == null) {
            letIn.require(request);
        }
    }
}
