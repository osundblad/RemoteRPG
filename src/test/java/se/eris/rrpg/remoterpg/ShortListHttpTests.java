package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.test.web.server.LocalServerPort;

import static org.assertj.core.api.Assertions.assertThat;

/** A long list with nothing in it is refused as fast as a short one. */
@ApplicationTest
class ShortListHttpTests {

    @LocalServerPort
    int port;

    @ParameterizedTest
    @CsvSource({"trash,ids", "restore,ids", "delete,ids", "labels,imageIds"})
    @Timeout(value = 20, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void aLongListOfNothingIsRefusedAtOnce(String route, String list) throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        browser.post("/api/sessions", "{\"sessionName\":\"Lists\",\"displayName\":\"GM\"}");

        assertThat(browser.post("/api/library/images/" + route, "{\"add\":[],\"remove\":[],\"" + list + "\":["
                + "null,".repeat(100_000) + "null]}").statusCode()).isEqualTo(400);
    }
}
