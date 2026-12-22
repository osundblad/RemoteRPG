package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketException;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** The tests' server listens on the machine's own address only (see {@link LoopbackTestServers}). */
@ApplicationTest
class TestServerAddressHttpTests {

    @LocalServerPort
    int port;

    @Test
    void theServerAnswersOnTheMachinesOwnAddress() throws IOException {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("localhost", port), 5_000);

            assertThat(socket.isConnected()).isTrue();
        }
    }

    @Test
    void andNotOnTheNetworks() throws SocketException {
        Optional<InetAddress> network = networkAddress();
        assumeTrue(network.isPresent(), "the machine has no network address");

        assertThatThrownBy(() -> {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(network.get(), port), 5_000);
            }
        }).isInstanceOf(IOException.class);
    }

    /** An IPv4 address of the machine on a network that is up, other than its own (loopback). */
    private static Optional<InetAddress> networkAddress() throws SocketException {
        return NetworkInterface.networkInterfaces()
                .filter(TestServerAddressHttpTests::isUp)
                .flatMap(NetworkInterface::inetAddresses)
                .filter(a -> a instanceof Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress())
                .findFirst();
    }

    private static boolean isUp(NetworkInterface network) {
        try {
            return network.isUp() && !network.isLoopback();
        } catch (SocketException e) {
            return false;
        }
    }
}
