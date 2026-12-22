package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

/** A ZIP download is saved under its name, whatever characters it has; a file upload is told by its content type. */
class ZipDownloadsTests {

    @Test
    void aZipIsSavedUnderItsName_inUtf8Too() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        ZipDownloads.attach(response, "Åsa's map.zip");

        assertThat(response.getContentType()).isEqualTo("application/zip");
        assertThat(response.getHeader(HttpHeaders.CONTENT_DISPOSITION))
                .startsWith("attachment; filename=")
                .contains("filename*=UTF-8''%C3%85sa%27s%20map.zip");
    }

    @Test
    void theConnectionEndsWithTheArchive() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        ZipDownloads.attach(response, "a.zip");

        assertThat(response.getHeader(HttpHeaders.CONNECTION)).isEqualTo("close");
    }

    @Test
    void anUploadIsAMultipartBody_inAnyCase() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/library/images");
        assertThat(Multipart.is(request)).as("no content type").isFalse();

        request.setContentType("Multipart/Form-Data; boundary=x");
        assertThat(Multipart.is(request)).isTrue();

        request.setContentType("application/json");
        assertThat(Multipart.is(request)).isFalse();
    }
}
