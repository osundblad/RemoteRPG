package se.eris.rrpg.remoterpg.web;

import org.apache.catalina.connector.ClientAbortException;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.apache.tomcat.util.http.fileupload.FileUploadException;
import org.apache.tomcat.util.http.fileupload.MultipartStream;
import org.apache.tomcat.util.http.fileupload.impl.IOFileUploadException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.web.multipart.MultipartException;

import java.io.EOFException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.SocketTimeoutException;
import java.nio.charset.MalformedInputException;
import java.util.stream.Stream;
import se.eris.rrpg.remoterpg.service.TestLimits;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What was sent and what the server failed at are told apart, wrapped as Tomcat and Spring wrap them. */
class ServerFaultTests {

    private static MultipartException upload(Throwable cause) {
        return new MultipartException("Failed to parse multipart servlet request", cause);
    }

    /** As Tomcat wraps whatever stops it from reading the parts. */
    private static MultipartException parts(IOException cause) {
        return upload(new IOFileUploadException("Processing of multipart/form-data request failed", cause));
    }

    static Stream<Exception> sent() {
        return Stream.of(
                new MultipartException("Current request is not a multipart request"),
                upload(new FileUploadException("no multipart boundary was found")),
                upload(new IllegalArgumentException("Invalid content disposition format")),
                parts(new MultipartStream.MalformedStreamException("Stream ended unexpectedly")),
                parts(new EOFException()),
                upload(new FileUploadException("The length of a boundary token cannot be changed",
                        new MultipartStream.IllegalBoundaryException())),
                parts(new ClientAbortException(new SocketTimeoutException())),
                new InvalidParameterException("Invalid chunk"),
                new InvalidParameterException("Not decoded", new MalformedInputException(1)));
    }

    @ParameterizedTest
    @MethodSource("sent")
    void whatWasSentIsNoFaultOfTheServers(Exception e) {
        assertThat(ServerFault.in(e)).isFalse();
    }

    static Stream<Exception> failed() {
        return Stream.of(
                parts(new IOException("No space left on device")),
                upload(new IOException("The temporary upload location is not valid")),
                upload(new UncheckedIOException(new IOException("No such file or directory"))),
                upload(new OutOfMemoryError()),
                new InvalidParameterException(new IOException("The temporary upload location is not valid")));
    }

    @ParameterizedTest
    @MethodSource("failed")
    void whatTheServerFailedAtIsItsFault(Exception e) {
        assertThat(ServerFault.in(e)).isTrue();
    }

    @Test
    void anUploadTheServerFailedToKeepIsNotAnsweredAsARefusal() {
        MultipartException full = parts(new IOException("No space left on device"));

        assertThatThrownBy(() -> new ApiErrors(TestLimits.asBuilt()).notParts(full)).isSameAs(full);
    }
}
