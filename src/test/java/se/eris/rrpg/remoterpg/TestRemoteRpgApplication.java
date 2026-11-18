package se.eris.rrpg.remoterpg;

import org.springframework.boot.SpringApplication;

public class TestRemoteRpgApplication {

    static void main(String[] args) {
        SpringApplication.from(RemoteRpgApplication::main)
                .with(DevContainersConfiguration.class, DevSignInConfiguration.class)
                .withAdditionalProfiles("dev")
                .run(args);
    }

}
