package se.eris.rrpg.remoterpg;

import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Configuration;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The development backend ({@link TestRemoteRpgApplication}) listens on this machine's loopback address only, unless
 * a developer opens it to the network on purpose. Its settings are read here as Spring Boot reads them when it starts,
 * profile files and arguments alike, without starting the app itself.
 */
class DevBackendAddressTests {

    /** Nothing to start: only the settings are wanted. */
    @Configuration(proxyBeanMethods = false)
    static class NothingToStart {
    }

    @Test
    void theDevelopmentBackendListensOnThisMachinesLoopbackAddressOnly() {
        assertThat(TestRemoteRpgApplication.PROFILES).containsExactly("dev", "loopback");
        assertThat(serverAddress(TestRemoteRpgApplication.PROFILES)).isEqualTo("127.0.0.1");
    }

    @Test
    void aDeveloperMayOpenItToTheNetworkOnPurpose() {
        assertThat(serverAddress(TestRemoteRpgApplication.PROFILES, "--server.address=0.0.0.0")).isEqualTo("0.0.0.0");
    }

    /** Without the profile (the tests' servers, production) nothing sets the address: every network interface. */
    @Test
    void nothingElseIsKeptToLoopback() {
        assertThat(serverAddress(new String[] {"dev"})).isNull();
        assertThat(serverAddress(new String[] {"prod"})).isNull();
    }

    /** The server address the app would listen on with the profiles and the command line's arguments. */
    private static @Nullable String serverAddress(String[] profiles, String... args) {
        SpringApplication application = new SpringApplication(NothingToStart.class);
        application.setWebApplicationType(WebApplicationType.NONE);
        application.setBannerMode(Banner.Mode.OFF);
        application.setLogStartupInfo(false);
        application.setAdditionalProfiles(profiles);
        try (ConfigurableApplicationContext context = application.run(args)) {
            return context.getEnvironment().getProperty("server.address");
        }
    }
}
