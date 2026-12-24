package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.server.PathContainer;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;
import se.eris.rrpg.remoterpg.ApplicationTest;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The app's own pictures through Spring MVC and Spring Security's filters, as a browser asks for them: it may keep
 * one for an hour and is then told whether its copy still stands, by what the picture holds; the app's pages and the
 * API's answers are kept by nobody, as before. The files asked for are the tests' own
 * ({@code src/test/resources/static}).
 */
@ApplicationTest
class OwnPicturesHttpTests {

    private static final String PICTURE = "/for-the-tests.svg";

    @Autowired
    MockMvc mvc;

    private MockHttpServletResponse get(String path, String... header) throws Exception {
        var request = MockMvcRequestBuilders.get(path);
        if (header.length == 2) {
            request.header(header[0], header[1]);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    @ParameterizedTest
    @CsvSource({
            PICTURE + ", 'A picture of the app,'",
            "/help/for-the-tests.svg, A picture of the help page",
            "/statue-parts/for-the-tests.svg, A statue part"})
    void aBrowserMayKeepAnOwnPictureForAnHour_andIsGivenItsHashToAskWith(String path, String title)
            throws Exception {
        MockHttpServletResponse sent = get(path);

        assertThat(sent.getStatus()).isEqualTo(200);
        // The file of that folder, not one of the same name elsewhere
        assertThat(sent.getContentAsString()).startsWith("<svg").contains("<title>" + title);
        assertThat(sent.getHeader(HttpHeaders.CACHE_CONTROL)).isEqualTo("max-age=3600, private");
        assertThat(sent.getHeader(HttpHeaders.ETAG)).matches("\"[0-9a-f]{32}\"");
        // Nothing of Spring Security's "keep nothing", and no date to ask by
        assertThat(sent.getHeader(HttpHeaders.PRAGMA)).isNull();
        assertThat(sent.getHeader(HttpHeaders.EXPIRES)).isNull();
        assertThat(sent.getHeader(HttpHeaders.LAST_MODIFIED)).isNull();
    }

    /** A folder's pattern serves that folder only: nothing above it, and none of the app's other files. */
    @ParameterizedTest
    @ValueSource(strings = {"/help/for-the-tests.html", "/help/static/for-the-tests.svg",
            "/statue-parts/help/for-the-tests.svg", "/help/%2e%2e/for-the-tests.html", "/help/../for-the-tests.html"})
    void aFolderOfOwnPicturesServesNothingFromOutsideIt(String path) throws Exception {
        MockHttpServletResponse sent = mvc.perform(MockMvcRequestBuilders.get(java.net.URI.create(path)))
                .andReturn().getResponse();

        assertThat(sent.getStatus()).isIn(400, 404);
        assertThat(sent.getHeader(HttpHeaders.ETAG)).isNull();
    }

    @Test
    void picturesThatHoldDifferentThingsHaveDifferentHashes() throws Exception {
        assertThat(get(PICTURE).getHeader(HttpHeaders.ETAG))
                .isNotEqualTo(get("/help/for-the-tests.svg").getHeader(HttpHeaders.ETAG));
    }

    @Test
    void aBrowserWhoseCopyStillStandsIsToldSo_withoutThePicture() throws Exception {
        String etag = get(PICTURE).getHeader(HttpHeaders.ETAG);

        MockHttpServletResponse asked = get(PICTURE, HttpHeaders.IF_NONE_MATCH, etag);

        assertThat(asked.getStatus()).isEqualTo(304);
        assertThat(asked.getContentAsByteArray()).isEmpty();
        assertThat(asked.getHeader(HttpHeaders.CACHE_CONTROL)).isEqualTo("max-age=3600, private");
    }

    @Test
    void aBrowserWithACopyOfAnotherVersionIsSentThePicture() throws Exception {
        MockHttpServletResponse asked = get(PICTURE, HttpHeaders.IF_NONE_MATCH, "\"00000000000000000000000000000000\"");

        assertThat(asked.getStatus()).isEqualTo(200);
        assertThat(asked.getContentAsString()).contains("<svg");
    }

    /** Every file in the jar has the same date, so a copy's date would call a picture changed by a deploy unchanged. */
    @Test
    void theDateOfABrowsersCopySaysNothing() throws Exception {
        MockHttpServletResponse asked = get(PICTURE, HttpHeaders.IF_MODIFIED_SINCE,
                DateTimeFormatter.RFC_1123_DATE_TIME.format(
                        Instant.now().plus(Duration.ofDays(1)).atZone(ZoneOffset.UTC)));

        assertThat(asked.getStatus()).isEqualTo(200);
        assertThat(asked.getContentAsString()).contains("<svg");
    }

    @Test
    void aPageOfTheAppIsKeptByNobody() throws Exception {
        MockHttpServletResponse sent = get("/for-the-tests.html");

        assertThat(sent.getStatus()).isEqualTo(200);
        assertThat(sent.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/notices", "/api/for-the-tests.svg", "/api/help/for-the-tests.svg"})
    void anAnswerOfTheApiIsKeptByNobody_whateverItsPathEndsWith(String path) throws Exception {
        MockHttpServletResponse sent = get(path);

        assertThat(sent.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        assertThat(sent.getHeader(HttpHeaders.ETAG)).isNull();
    }

    @Test
    void aPictureThatIsNotThereIsNotFound_andKeptByNobody() throws Exception {
        MockHttpServletResponse sent = get("/help/no-such-picture.jpg");

        assertThat(sent.getStatus()).isEqualTo(404);
        assertThat(sent.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
    }

    /** A picture added to the frontend's public folder is one of them, or this says so. */
    @Test
    void everyPictureOfTheFrontendsPublicFolderIsAnOwnPicture() throws IOException {
        PathPatternParser parser = new PathPatternParser();
        List<PathPattern> patterns = Stream.concat(Arrays.stream(WebMvcConfig.OWN_PICTURES),
                        Arrays.stream(WebMvcConfig.OWN_PICTURE_FOLDERS).map(name -> "/" + name + "/**"))
                .map(parser::parse).toList();
        Path folder = Path.of("frontend", "public");
        List<String> files;
        try (Stream<Path> all = Files.walk(folder)) {
            files = all.filter(Files::isRegularFile)
                    .map(file -> "/" + folder.relativize(file).toString().replace('\\', '/'))
                    .toList();
        }

        // The Telegram sign-in's page and script, which are no pictures
        assertThat(files).filteredOn(file -> patterns.stream()
                        .noneMatch(pattern -> pattern.matches(PathContainer.parsePath(file))))
                .containsExactlyInAnyOrder("/telegram-login.html", "/telegram-login.js");
        assertThat(files).contains("/join-hero.jpg", "/logo.svg", "/favicon.ico", "/apple-touch-icon.png");
    }
}
