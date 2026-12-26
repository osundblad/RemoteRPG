package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SamplePictures;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** The download of several library pictures as one archive, before its first byte. */
class LibraryControllerTests {

    private final LibraryService library = mock(LibraryService.class);
    private final UserAccess users = mock(UserAccess.class);
    private final LibraryController controller = new LibraryController(library, mock(Authorization.class), users,
            mock(ImageResponses.class), mock(SamplePictures.class),
            new LibraryDownloads(4, Duration.ofMinutes(20), DataSize.ofKilobytes(64), System::nanoTime),
            mock(LetIn.class));

    @Test
    void aStopBeforeTheFirstByte_leavesNotTheArchivesSizeForTheErrorThatAnswers() {
        UUID id = UUID.randomUUID();
        when(users.currentUserId(any())).thenReturn(Optional.of(UUID.randomUUID()));
        LibraryService.Download.Entry entry = new LibraryService.Download.Entry(id, null, "map.png", 100_000);
        when(library.download(any(), any(), anyBoolean())).thenReturn(new LibraryService.Download(List.of(entry),
                new byte[10]));
        when(library.downloadData(entry, false)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Image not found"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThatThrownBy(() -> controller.download(List.of(id), null, null, new MockHttpServletRequest("GET", "/"),
                response)).isInstanceOf(ResponseStatusException.class).hasMessageContaining("Image not found");

        assertThat(response.isCommitted()).isFalse();
        // -1: none (Tomcat sends no Content-Length then), where it was the archive's 100,000 bytes and more
        assertThat(response.getContentLengthLong()).isEqualTo(-1);
    }

    @Test
    void head_isRefused_andReadsNoPicture() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThatThrownBy(() -> controller.download(List.of(UUID.randomUUID()), null, null,
                new MockHttpServletRequest("HEAD", "/"), response))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.METHOD_NOT_ALLOWED));

        assertThat(response.getHeader(HttpHeaders.ALLOW)).isEqualTo("GET");
        verifyNoInteractions(library);
    }
}
