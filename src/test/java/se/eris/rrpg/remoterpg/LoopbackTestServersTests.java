package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Configuration;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A test class with a context of its own, rather than {@link ApplicationTest}'s, has its server on the loopback address
 * too (see {@link LoopbackTestServers}); {@link TestServerAddressHttpTests} tries a server.
 */
@Tag(TestTags.SPRING)
@SpringBootTest(classes = LoopbackTestServersTests.NothingToStart.class,
        webEnvironment = SpringBootTest.WebEnvironment.NONE)
class LoopbackTestServersTests {

    /** Only the settings are wanted. */
    @Configuration(proxyBeanMethods = false)
    static class NothingToStart {
    }

    @Test
    void everyTestClassHasItsServerOnTheLoopbackAddress(@Value("${server.address:}") String address) {
        assertThat(address).isEqualTo("127.0.0.1");
    }
}
