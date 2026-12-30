package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.Ports;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

@Tag(TestTags.DOCKER)
class SharedPostgresTests {

    @Test
    void theTestsDatabaseIsReachedFromThisComputerOnly() {
        Ports.Binding[] bindings = SharedPostgres.container().getContainerInfo().getNetworkSettings().getPorts()
                .getBindings().get(ExposedPort.tcp(DevContainersConfiguration.POSTGRES_PORT));

        assertThat(bindings).isNotEmpty().extracting(Ports.Binding::getHostIp).containsOnly("127.0.0.1");
    }
}
