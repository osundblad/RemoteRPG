package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Full-size pictures are sent whole and unchanged, read from the database a piece at a time. */
@ApplicationTest
class PictureSendingHttpTests {

    /** Many pieces, and more than the connection's buffers hold. */
    private static final int LARGE = 24 * 1024 * 1024 + 123;
    /** How many bytes are read at a time (PictureStream's piece). */
    private static final int PIECE = 256 * 1024;

    @LocalServerPort
    int port;
    @Autowired
    ImageService images;
    @Autowired
    StoredImageRepository storedImages;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    LibraryImageRepository library;
    @Autowired
    MapService maps;
    @Autowired
    CountedSql.Counter sql;

    private final List<UUID> inLibrary = new ArrayList<>();
    private HttpTestClient gm;
    private UUID campaign;
    private ParticipantPrincipal gmLogin;
    private String joinCode;

    @BeforeEach
    void aCampaign() throws Exception {
        gm = new HttpTestClient(port);
        JsonNode created = HttpTestClient.json(gm.post("/api/sessions",
                "{\"sessionName\":\"Pictures\",\"displayName\":\"GM\"}"));
        campaign = UUID.fromString(created.get("sessionId").asString());
        joinCode = created.get("joinCode").asString();
        gmLogin = new ParticipantPrincipal(UUID.fromString(created.get("participantId").asString()), campaign,
                Role.GM);
    }

    @AfterEach
    void deleteLibraryPictures() {
        library.deleteAllById(inLibrary);
    }

    /** With a size too: the picture cannot be decoded, so there is no small copy of it. */
    @ParameterizedTest
    @ValueSource(strings = {"", "?size=64"})
    void aLargePictureOfACampaignComesWhole(String size) throws Exception {
        byte[] picture = picture(2 * 1024 * 1024 + 7);

        cameWhole(get("/api/sessions/" + campaign + "/images/" + stored(picture) + size), picture);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "?size=64"})
    void aLargePictureOfTheLibraryComesWhole(String size) throws Exception {
        byte[] picture = picture(1024 * 1024 + 7);
        UUID id = library.save(new LibraryImage("cave", "image/png", picture, 10, 10, null)).getId();
        inLibrary.add(id);

        cameWhole(get("/api/library/images/" + id + size), picture);
    }

    /** A part asked for is answered with the whole picture. */
    @Test
    void aRangeIsNotTakenNoteOf() throws Exception {
        byte[] picture = picture(1000);
        HttpRequest part = gm.request("/api/sessions/" + campaign + "/images/" + stored(picture))
                .header("Range", "bytes=0-9,20-29").build();

        cameWhole(gm.send(part, HttpResponse.BodyHandlers.ofByteArray()), picture);
    }

    /** The connection ends too, so a browser sees at once that the picture failed. */
    @Test
    void aPictureDeletedWhileItIsSent_stopsComing() throws Exception {
        UUID picture = stored(picture(LARGE));
        try (Socket socket = start("/api/sessions/" + campaign + "/images/" + picture)) {
            InputStream in = socket.getInputStream();
            assertThat(new String(in.readNBytes(12), StandardCharsets.US_ASCII)).isEqualTo("HTTP/1.1 200");

            UUID bytes = storedImages.findById(picture).orElseThrow().getDataId();
            storedImages.deleteById(picture);
            imageData.deleteById(bytes);

            assertThat(readToItsEnd(in)).as("bytes that came after the picture was deleted").isLessThan(LARGE / 2);
        }
    }

    /** Each piece is read on its own, and none of the reads takes all of the picture. */
    @Test
    void eachPieceReadsOnlyItself() throws Exception {
        byte[] ofCampaign = picture(2 * PIECE + 5);
        UUID id = stored(ofCampaign);
        byte[] ofLibrary = picture(PIECE + 9);
        UUID libraryId = library.save(new LibraryImage("cave", "image/png", ofLibrary, 10, 10, null)).getId();
        inLibrary.add(libraryId);

        sql.clear();
        cameWhole(get("/api/sessions/" + campaign + "/images/" + id), ofCampaign);
        readInPieces(3, "image_data");

        sql.clear();
        cameWhole(get("/api/library/images/" + libraryId), ofLibrary);
        readInPieces(2, "library_image");
    }

    /** The headers alone, without the picture's bytes read from the database. */
    @Test
    void aHeadRequestReadsNoneOfThePicture() throws Exception {
        byte[] picture = picture(LARGE);
        UUID id = stored(picture);

        sql.clear();
        HttpResponse<Void> head = gm.send(gm.request("/api/sessions/" + campaign + "/images/" + id)
                .method("HEAD", HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.discarding());

        assertThat(head.statusCode()).isEqualTo(200);
        assertThat(head.headers().firstValueAsLong("Content-Length")).hasValue(LARGE);
        assertThat(sql.statements()).noneMatch(statement -> statement.contains("substring(data")
                || statement.matches("(?s).*\\.data\\b.*"));
    }

    /**
     * A map's picture reaches the players once they are shown the map, and not before: neither whole nor as a small
     * copy, whose check is the only one before it is sent.
     */
    @ParameterizedTest
    @ValueSource(strings = {"", "?size=64"})
    void aHiddenMapsPictureIsNotServedToPlayers(String size) throws Exception {
        UUID picture = images.store(gmLogin, campaign, new MockMultipartFile("file", "map.png", "image/png",
                TestImages.pngOfSize(300, 200)), ImageType.BACKGROUND);
        UUID hidden = maps.addMap(gmLogin, campaign, new AddMapCommand("Crypt")).map().id();
        maps.setImage(gmLogin, campaign, hidden, picture, 300, 200);
        HttpTestClient player = new HttpTestClient(port);
        assertThat(player.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Eve\"}").statusCode()).isEqualTo(200);
        String path = "/api/sessions/" + campaign + "/images/" + picture + size;

        assertThat(player.get(path).statusCode()).as("hidden").isEqualTo(404);
        assertThat(headStatus(player, path)).as("hidden, its headers alone").isEqualTo(404);
        assertThat(gm.get(path).statusCode()).as("to the game master").isEqualTo(200);

        maps.setRevealed(gmLogin, campaign, hidden, new RevealMapCommand(true));
        assertThat(player.get(path).statusCode()).as("revealed").isEqualTo(200);
        assertThat(headStatus(player, path)).as("revealed, its headers alone").isEqualTo(200);
    }

    private static int headStatus(HttpTestClient browser, String path) throws Exception {
        return browser.send(browser.request(path).method("HEAD", HttpRequest.BodyPublishers.noBody()).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /**
     * The statements of the last request that read pictures' bytes: {@code pieces} reads of a piece from the table,
     * and none that reads a picture's bytes whole (a column named {@code data}).
     */
    private void readInPieces(int pieces, String table) {
        List<String> statements = sql.statements();
        assertThat(statements).filteredOn(statement -> statement.startsWith("select substring(data from ")
                && statement.contains(" from " + table + " ")).hasSize(pieces);
        assertThat(statements).noneMatch(statement -> statement.matches("(?s).*\\.data\\b.*"));
    }

    private UUID stored(byte[] picture) {
        return images.store(gmLogin, campaign, new MockMultipartFile("file", "map.png", "image/png", picture),
                ImageType.BACKGROUND);
    }

    private HttpResponse<byte[]> get(String path) throws Exception {
        return gm.send(gm.request(path).build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private static void cameWhole(HttpResponse<byte[]> response, byte[] picture) {
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type")).contains("image/png");
        assertThat(response.headers().firstValueAsLong("Content-Length")).hasValue(picture.length);
        assertThat(response.body()).isEqualTo(picture);
    }

    /** Asks for the path on a connection of its own, which reads only what it is asked to. */
    private Socket start(String path) throws IOException {
        Socket socket = new Socket();
        socket.setReceiveBufferSize(4096);
        socket.connect(new InetSocketAddress("localhost", port));
        socket.setSoTimeout(5_000);
        OutputStream out = socket.getOutputStream();
        out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nX-Participant-Id: "
                + gmLogin.participantId() + "\r\nCookie: " + gm.cookieHeader() + "\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        out.flush();
        return socket;
    }

    /** How many bytes come until the server ends the connection. */
    private static long readToItsEnd(InputStream in) {
        long count = 0;
        byte[] buffer = new byte[64 * 1024];
        try {
            for (int n = in.read(buffer); n != -1; n = in.read(buffer)) {
                count += n;
            }
        } catch (SocketTimeoutException e) {
            throw new AssertionError("the server neither sent more nor ended the connection", e);
        } catch (IOException e) {
            return count; // ended abruptly
        }
        return count;
    }

    /** A PNG's header, then random bytes, which nothing makes smaller. */
    private static byte[] picture(int size) {
        byte[] bytes = new byte[size];
        new Random(size).nextBytes(bytes);
        byte[] header = TestImages.pngOfSize(100, 100);
        System.arraycopy(header, 0, bytes, 0, header.length);
        return bytes;
    }
}
