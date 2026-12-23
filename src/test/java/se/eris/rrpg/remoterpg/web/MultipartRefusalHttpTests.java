package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.HttpTestClient;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;

/**
 * A file upload (a multipart body) that is refused is refused before the server reads it: a body sent only in part
 * is answered at once. Were it parsed (Spring parses a multipart body before it chooses a handler, and Tomcat when a
 * parameter is asked for), the server would wait for the rest, which never comes, and nothing would be answered. The
 * request expects "100 Continue", as a client may, so that Tomcat does not wait for the rest of a body it refused
 * either: it would read up to 2 MB of it before answering a browser.
 */
@ApplicationTest
@ExtendWith(OutputCaptureExtension.class)
class MultipartRefusalHttpTests {

    private static final String BOUNDARY = "b0undary";
    /** What the body says it holds: far more than is sent. */
    private static final long SAID_LENGTH = 50L * 1024 * 1024;

    @LocalServerPort
    int port;

    private HttpTestClient browser;
    /** The join code of the campaign {@link #newCampaign} made last. */
    private String joinCode;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    @Test
    void anUploadToAPathThatTakesNone_isRefusedUnread() throws Exception {
        String xsrf = browser.xsrf();

        assertThat(statusOf("/", browser.cookieHeader(), xsrf)).isEqualTo(415);
        assertThat(statusOf("/api/sessions/join", browser.cookieHeader(), xsrf)).isEqualTo(415);
        assertThat(statusOf("/api/sessions/" + newCampaign() + "/name", browser.cookieHeader(), xsrf))
                .isEqualTo(415);
    }

    /** Spring Security reads the token from the header only, not from a parameter of the body. */
    @Test
    void anUploadWithoutTheCsrfHeader_isRefusedUnread() throws Exception {
        String images = "/api/sessions/" + newCampaign() + "/images";

        assertThat(statusOf(images, browser.cookieHeader(), null)).isEqualTo(403);
    }

    /** A login whose role may not use the route: refused without the error page reading the body either. */
    @Test
    void anUploadTheLoginMayNotMake_isRefusedUnread() throws Exception {
        String campaign = newCampaign();
        HttpTestClient player = new HttpTestClient(port);
        assertThat(player.post("/api/sessions/join", "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Pat\"}")
                .statusCode()).isEqualTo(200);

        assertThat(statusOf("/api/admin/sessions/" + campaign + "/images/import", player.cookieHeader(),
                player.xsrf())).isEqualTo(403);
    }

    @Test
    void anUploadWithoutALogin_isRefusedUnread() throws Exception {
        String xsrf = browser.xsrf();

        assertThat(statusOf("/api/library/images", browser.cookieHeader(), xsrf)).isEqualTo(401);
    }

    /** An upload to a route that takes one, but with no boundary between its parts: told so, with nothing in the log. */
    @Test
    void anUploadThatCannotBeReadAsParts_isRefused_withoutALineInTheLog(CapturedOutput output) throws Exception {
        String images = "/api/sessions/" + newCampaign() + "/images";

        HttpResponse<String> refused = browser.send(browser.request(images)
                        .header("Content-Type", "multipart/form-data")
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString("no parts")).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(refused.statusCode()).isEqualTo(400);
        assertThat(HttpTestClient.json(refused).get("message").asString()).isEqualTo("The upload could not be read");
        assertThat(output.getAll()).doesNotContain("MultipartException").doesNotContain("FileUploadException");
    }

    /** Parts within a part, whose boundary has another length than the outer one: Tomcat reads no such upload. */
    @Test
    void anUploadWithAnInnerBoundaryOfAnotherLength_isRefused_withoutALineInTheLog(CapturedOutput output)
            throws Exception {
        String images = "/api/sessions/" + newCampaign() + "/images";
        String body = "--outer\r\nContent-Disposition: form-data; name=\"file\"\r\n"
                + "Content-Type: multipart/mixed; boundary=another-length\r\n\r\n--another-length--\r\n--outer--\r\n";

        HttpResponse<String> refused = browser.send(browser.request(images)
                        .header("Content-Type", "multipart/form-data; boundary=outer")
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(refused.statusCode()).isEqualTo(400);
        assertThat(output.getAll()).doesNotContain("IllegalBoundaryException").doesNotContain("Servlet.service()");
    }

    /** Creates a campaign, logged in as its game master, and returns its id (and keeps its join code). */
    private String newCampaign() throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions",
                "{\"sessionName\":\"Uploads\",\"displayName\":\"Morgan\"}");
        assertThat(created.statusCode()).as(created.body()).isEqualTo(200);
        joinCode = HttpTestClient.json(created).get("joinCode").asString();
        return HttpTestClient.json(created).get("sessionId").asString();
    }

    /**
     * Posts the start of a picture's upload to the path, with the cookies and the CSRF header (none when null), and
     * the status the server answers before the rest of it comes.
     */
    private int statusOf(String path, String cookies, String xsrf) throws Exception {
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5_000);
            String head = "POST " + path + " HTTP/1.1\r\n"
                    + "Host: localhost:" + port + "\r\n"
                    + "Content-Type: multipart/form-data; boundary=" + BOUNDARY + "\r\n"
                    + "Content-Length: " + SAID_LENGTH + "\r\n"
                    + "Expect: 100-continue\r\n"
                    + (cookies.isEmpty() ? "" : "Cookie: " + cookies + "\r\n")
                    + (xsrf == null ? "" : "X-XSRF-TOKEN: " + xsrf + "\r\n")
                    + "\r\n"
                    + "--" + BOUNDARY + "\r\n"
                    + "Content-Disposition: form-data; name=\"file\"; filename=\"orc.png\"\r\n"
                    + "Content-Type: image/png\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(head.getBytes(StandardCharsets.US_ASCII));
            out.write(new byte[4096]);
            out.flush();
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(),
                    StandardCharsets.US_ASCII));
            String status = in.readLine();
            while (status != null && (status.startsWith("HTTP/1.1 100") || status.isEmpty())) {
                status = in.readLine(); // "go on", which a refusal follows
            }
            assertThat(status).as("the status line").startsWith("HTTP/1.1 ");
            return Integer.parseInt(status.substring("HTTP/1.1 ".length(), "HTTP/1.1 ".length() + 3));
        } catch (SocketTimeoutException e) {
            return fail("No answer to " + path + ": the server waited for the rest of the body");
        }
    }
}
