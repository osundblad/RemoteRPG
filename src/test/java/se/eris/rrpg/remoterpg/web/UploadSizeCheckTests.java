package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.mock.web.MockMultipartHttpServletRequest;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import se.eris.rrpg.remoterpg.service.Limit;
import se.eris.rrpg.remoterpg.service.Limits;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The largest file an upload may hold now, whichever of its files it is. */
class UploadSizeCheckTests {

    private final Limits limits = mock(Limits.class);
    private final UploadSizeCheck check = new UploadSizeCheck(limits);

    @BeforeEach
    void takeTenBytes() {
        when(limits.of(Limit.UPLOAD_BYTES)).thenReturn(10L);
    }

    private boolean let(MockHttpServletRequest request) {
        return check.preHandle(request, new MockHttpServletResponse(), new Object());
    }

    private static MockMultipartHttpServletRequest upload(int... sizes) {
        MockMultipartHttpServletRequest upload = new MockMultipartHttpServletRequest();
        for (int size : sizes) {
            upload.addFile(new MockMultipartFile("files", new byte[size]));
        }
        return upload;
    }

    @Test
    void filesOfUpToTheLimitAreTaken() {
        assertThat(let(upload(10, 10))).isTrue();
        assertThat(let(new MockHttpServletRequest())).as("no upload").isTrue();
    }

    @Test
    void oneLargerRefusesTheUpload() {
        MockMultipartHttpServletRequest upload = upload(1, 11);

        assertThatThrownBy(() -> let(upload)).isInstanceOf(MaxUploadSizeExceededException.class);
    }
}
