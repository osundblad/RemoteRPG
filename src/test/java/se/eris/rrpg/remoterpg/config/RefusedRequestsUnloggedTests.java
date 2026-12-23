package se.eris.rrpg.remoterpg.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.apache.tomcat.util.http.fileupload.impl.IOFileUploadException;
import org.apache.tomcat.util.http.fileupload.impl.SizeLimitExceededException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.ConversionNotSupportedException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.converter.HttpMessageNotWritableException;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.context.request.async.AsyncRequestTimeoutException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.socket.server.HandshakeFailureException;

import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** Requests refused leave no line in the log; failures of the server's own do. Each is answered as before. */
@ExtendWith(OutputCaptureExtension.class)
class RefusedRequestsUnloggedTests {

    private static final String SENT = "sent-by-a-stranger";

    private static int answer(Exception e) {
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(new RefusedRequestsUnlogged().resolveException(new MockHttpServletRequest(), response, null, e))
                .isNotNull();
        return response.getStatus();
    }

    static Stream<Arguments> refusals() {
        return Stream.of(
                Arguments.of(400, new HttpMessageNotReadableException(SENT, new MockHttpInputMessage(new byte[0]))),
                Arguments.of(400, new TypeMismatchException(SENT, UUID.class)),
                Arguments.of(400, new MissingServletRequestParameterException(SENT, "String")),
                Arguments.of(406, new HttpMediaTypeNotAcceptableException(List.of())),
                Arguments.of(400, new InvalidParameterException(SENT)),
                Arguments.of(413, new InvalidParameterException(SENT, 413)),
                Arguments.of(400, new HandshakeFailureException(SENT, new InvalidParameterException(SENT))),
                Arguments.of(413, new HandshakeFailureException(SENT, new InvalidParameterException(SENT, 413))),
                Arguments.of(400, new MultipartException(SENT)),
                Arguments.of(413, new MaxUploadSizeExceededException(1)),
                Arguments.of(413, new MaxUploadSizeExceededException(1, new SizeLimitExceededException(SENT, 2, 1))));
    }

    @ParameterizedTest
    @MethodSource("refusals")
    void aRequestRefusedLeavesNoLine(int status, Exception e, CapturedOutput output) {
        assertThat(answer(e)).isEqualTo(status);
        assertThat(output.getAll()).doesNotContain("Resolved [").doesNotContain(SENT);
    }

    /** For whoever looks into why something is refused. */
    @Test
    void atDebugTheReasonIsLogged(CapturedOutput output) {
        Logger logger = (Logger) LoggerFactory.getLogger(RefusedRequestsUnlogged.class);
        Level before = logger.getLevel();
        logger.setLevel(Level.DEBUG);
        try {
            answer(new MultipartException(SENT));
        } finally {
            logger.setLevel(before);
        }
        assertThat(output.getAll()).contains("DEBUG").contains(SENT);
    }

    /** Left to Tomcat, which answers 500 and logs it: nobody would learn that the disk is full otherwise. */
    @Test
    void anUploadTheServerFailedToKeepIsNotTakenForARefusal() {
        IOException full = new IOException("No space left on device");
        MultipartException upload = new MultipartException("Failed to parse multipart servlet request",
                new IOFileUploadException("Processing of multipart/form-data request failed", full));

        assertThat(new RefusedRequestsUnlogged().resolveException(new MockHttpServletRequest(),
                new MockHttpServletResponse(), null, upload)).isNull();
        assertThat(new RefusedRequestsUnlogged().resolveException(new MockHttpServletRequest(),
                new MockHttpServletResponse(), null, new InvalidParameterException(full))).isNull();
    }

    /** Whatever the exception is: the headers are fine, or there are none. */
    @Test
    void aHandshakeTheServerFailedIsNotTakenForARefusal() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Origin", "https://rpg.example.com:8443");
        request.addHeader("Sec-WebSocket-Extensions", "permessage-deflate; client_max_window_bits");
        for (Exception cause : List.of(new IllegalStateException(), new IllegalArgumentException(),
                new IndexOutOfBoundsException(), new IOException(),
                new InvalidParameterException(new IOException()))) {
            HandshakeFailureException failed = new HandshakeFailureException("failed", cause);

            assertThat(new RefusedRequestsUnlogged().resolveException(request, new MockHttpServletResponse(), null,
                    failed)).isNull();
            assertThat(new RefusedRequestsUnlogged().resolveException(new MockHttpServletRequest(),
                    new MockHttpServletResponse(), null, failed)).isNull();
        }
    }

    /** Spring takes any failure whose text speaks of a size for an upload past the limit. */
    @Test
    void anUploadTooLargeForTheServersDiskIsNotTakenForOnePastTheLimit() {
        MaxUploadSizeExceededException disk = new MaxUploadSizeExceededException(-1,
                new IOFileUploadException("Processing of multipart/form-data request failed",
                        new IOException("File too large")));

        assertThat(new RefusedRequestsUnlogged().resolveException(new MockHttpServletRequest(),
                new MockHttpServletResponse(), null, disk)).isNull();
    }

    static Stream<Arguments> failures() {
        return Stream.of(
                Arguments.of(500, new HttpMessageNotWritableException("no JSON for it")),
                Arguments.of(500, new ConversionNotSupportedException("x", UUID.class, null)),
                Arguments.of(503, new AsyncRequestTimeoutException()));
    }

    @ParameterizedTest
    @MethodSource("failures")
    void aFailureOfTheServersOwnIsLogged(int status, Exception e, CapturedOutput output) {
        assertThat(answer(e)).isEqualTo(status);
        assertThat(output.getAll()).contains("Resolved [" + e.getClass().getName());
    }
}
