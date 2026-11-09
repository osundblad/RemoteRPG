package se.eris.rrpg.remoterpg;

import org.springframework.boot.SpringApplication;

public class TestRemoteRpgApplication {

    static void main(String[] args) {
        SpringApplication.from(RemoteRpgApplication::main)
                .with(TestcontainersConfiguration.class)
                .withAdditionalProfiles("dev")
                .run(args);
    }

}
