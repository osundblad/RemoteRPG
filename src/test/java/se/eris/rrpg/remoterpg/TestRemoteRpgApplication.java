package se.eris.rrpg.remoterpg;

import org.springframework.boot.SpringApplication;

/**
 * The development backend ({@code ./mvnw spring-boot:test-run}): the app with Postgres from Testcontainers
 * ({@link DevContainersConfiguration}) and the made-up users' sign-in where its profile turns it on
 * ({@link DevSignInConfiguration}).
 */
public class TestRemoteRpgApplication {

    /**
     * The profiles it always runs with: {@code dev} (src/main/resources/application-dev.yaml) and {@code loopback}
     * (src/test/resources/application-loopback.yaml), which keeps it to this machine's loopback address, so that other
     * devices on the network cannot reach it unless a developer opens it on purpose (see docs/develop.md).
     */
    static final String[] PROFILES = {"dev", "loopback"};

    static void main(String[] args) {
        SpringApplication.from(RemoteRpgApplication::main)
                .with(DevContainersConfiguration.class, DevSignInConfiguration.class)
                .withAdditionalProfiles(PROFILES)
                .run(args);
    }

}
