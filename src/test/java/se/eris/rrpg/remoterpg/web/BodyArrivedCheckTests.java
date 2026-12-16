package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.DispatcherType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.LetIn;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/** When {@link BodyArrivedCheck} checks a request: once its body has arrived, once. */
class BodyArrivedCheckTests {

    private final LetIn letIn = mock(LetIn.class);
    private final BodyArrivedCheck check = new BodyArrivedCheck(letIn);
    private final MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/library/images");

    @AfterEach
    void forgetRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    /**
     * A form posted is read for its fields before the handler, and checked then. A form as the servlet container tells
     * one: by its type up to any parameters, in any case, whatever the parameters, also ones Spring cannot parse.
     */
    @ParameterizedTest
    @ValueSource(strings = {"application/x-www-form-urlencoded", "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
            "application/x-www-form-urlencoded; x=@", "application/x-www-form-urlencoded; v=",
            "application/x-www-form-urlencoded;charset=no-such-charset",
            " APPLICATION/X-WWW-FORM-URLENCODED\t;\"a;b\"=c"})
    void aFormPostedIsCheckedBeforeItsHandler(String type) {
        request.setContentType(type);
        request.setContent("name=late".getBytes());

        assertThat(check.preHandle(request, new MockHttpServletResponse(), new Object())).isTrue();

        verify(letIn).require(request);
    }

    /**
     * A body the servlet container does not read for fields (another type, or a method but POST) is not taken for
     * one that has arrived: it is checked once read for the handler.
     */
    @ParameterizedTest
    @ValueSource(strings = {"POST application/x-www-form-urlencoded+json", "POST Application/X-WWW-Form-Urlencoded+json",
            "POST application/json", "POST not a type", "PUT application/x-www-form-urlencoded",
            "PATCH application/x-www-form-urlencoded+json", "POST application/json; is=application/x-www-form-urlencoded",
            "POST application/x-www-form-urlencoded-not"})
    void aBodyNotReadForFieldsIsCheckedOnceReadForTheHandler(String methodAndType) {
        MockHttpServletRequest sent = new MockHttpServletRequest(methodAndType.substring(0, methodAndType.indexOf(' ')),
                "/api/admin/users/x");
        sent.setContentType(methodAndType.substring(methodAndType.indexOf(' ') + 1));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(sent));

        check.preHandle(sent, new MockHttpServletResponse(), new Object());
        verify(letIn, never()).require(sent);

        check.afterBodyRead("body", null, null, String.class, null);
        verify(letIn).require(sent);
    }

    /** A form posted is checked again should a body be read for the handler too. */
    @Test
    void aFormPostedIsCheckedAgainOnceABodyIsReadForTheHandler() {
        request.setContentType("application/x-www-form-urlencoded");
        request.setContent("name=late".getBytes());
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        check.preHandle(request, new MockHttpServletResponse(), new Object());
        check.afterBodyRead("body", null, null, String.class, null);

        verify(letIn, times(2)).require(request);
    }

    /**
     * A form that does not say how large it is, sent in chunks or over HTTP/2, is refused before it is read: the
     * servlet container would read it past the limit on bodies, which counts the bytes read for the app.
     */
    @ParameterizedTest
    @ValueSource(strings = {"HTTP/1.1 chunked", "HTTP/2.0"})
    void aFormThatDoesNotSayHowLargeItIsIsRefused(String sent) {
        request.setContentType("application/x-www-form-urlencoded");
        request.setProtocol(sent.split(" ")[0]);
        if (sent.endsWith("chunked")) {
            request.addHeader("Transfer-Encoding", "chunked");
        }

        assertThatThrownBy(() -> check.preHandle(request, new MockHttpServletResponse(), new Object()))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.LENGTH_REQUIRED));
        verify(letIn, never()).require(request);
    }

    /** A form with no length and not sent in chunks has no body (HTTP/1): it is let through, and checked. */
    @Test
    void aFormWithNoBodyIsCheckedBeforeItsHandler() {
        request.setContentType("application/x-www-form-urlencoded");

        assertThat(check.preHandle(request, new MockHttpServletResponse(), new Object())).isTrue();

        verify(letIn).require(request);
    }

    /** An upload, read whole before the handler, is checked then, and only then. */
    @Test
    void anUploadIsCheckedOnceBeforeItsHandler() {
        MockMultipartHttpServletRequest upload = new MockMultipartHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(upload));

        check.preHandle(upload, new MockHttpServletResponse(), new Object());
        check.afterBodyRead("body", null, null, String.class, null);
        check.handleEmptyBody(null, null, null, String.class, null);

        verify(letIn, times(1)).require(upload);
    }

    /** The dispatch that sends a later answer is not checked again: the handler has done its work. */
    @Test
    void theDispatchOfALaterAnswerIsNotChecked() {
        MockMultipartHttpServletRequest upload = new MockMultipartHttpServletRequest();
        upload.setDispatcherType(DispatcherType.ASYNC);

        assertThat(check.preHandle(upload, new MockHttpServletResponse(), new Object())).isTrue();

        verify(letIn, never()).require(upload);
    }

    /** A request that waited for its caller's others is checked before its handler, body or none. */
    @Test
    void aRequestThatWaitedIsCheckedBeforeItsHandler() {
        MockHttpServletRequest waited = new MockHttpServletRequest("DELETE", "/api/admin/users/x");
        waited.setAttribute(RequestsInFlight.class.getName() + ".waited", Boolean.TRUE);

        check.preHandle(waited, new MockHttpServletResponse(), new Object());

        verify(letIn).require(waited);
    }

    /** A body read for the handler's {@code @RequestBody} is checked once it has been read, not before. */
    @Test
    void aBodyReadForTheHandlerIsCheckedOnceRead() {
        request.setContentType("application/json");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        check.preHandle(request, new MockHttpServletResponse(), new Object());
        verify(letIn, never()).require(request);

        assertThat(check.afterBodyRead("body", null, null, String.class, null)).isEqualTo("body");
        verify(letIn).require(request);
    }

    @Test
    void anEmptyBodyIsCheckedToo() {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

        assertThat(check.handleEmptyBody(null, null, null, String.class, null)).isNull();

        verify(letIn).require(request);
    }

    @Test
    void aRequestThatNoLongerCountsIsRefused() {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        doThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED)).when(letIn).require(request);

        assertThatThrownBy(() -> check.afterBodyRead("body", null, null, String.class, null))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(check.supports(null, String.class, null)).isTrue();
    }
}
