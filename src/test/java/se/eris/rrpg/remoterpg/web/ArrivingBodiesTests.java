package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.util.unit.DataSize;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How much of the bodies being read and handled is let in, in all and for each caller, and how slowly one may come. */
class ArrivingBodiesTests {

    private static final int MB = 1024 * 1024;
    private static final int FREE = ArrivingBodies.FREE;

    private final UserAccess users = mock(UserAccess.class);
    private final AtomicLong now = new AtomicLong();
    /** Room for 32 MB: 8 of one caller, and the last 8 for those with 2 at most. */
    private final ArrivingBodies bodies = new ArrivingBodies(users, DataSize.ofMegabytes(2), DataSize.ofMegabytes(32),
            DataSize.ofKilobytes(16), Duration.ofSeconds(30), now::get);

    @BeforeEach
    void theUserIsTheHeaders() {
        when(users.currentUserId(any())).thenAnswer(call -> Optional.ofNullable(
                call.<HttpServletRequest>getArgument(0).getHeader("user")).map(UUID::fromString));
    }

    @AfterEach
    void noRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    private static MockHttpServletRequest from(UUID user) {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/x");
        if (user != null) {
            request.addHeader("user", user.toString());
        }
        return request;
    }

    /** The request's body, of so many bytes, as its handler reads it. */
    private InputStream body(MockHttpServletRequest request, int bytes) throws IOException {
        request.setContent(new byte[bytes]);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return bodies.beforeBodyRead(new ServletServerHttpRequest(request), null, null, null).getBody();
    }

    /** A request whose body, of so many bytes past the free ones, has been read. */
    private MockHttpServletRequest read(UUID user, int bytes) throws IOException {
        MockHttpServletRequest request = from(user);
        body(request, bytes + FREE).readAllBytes();
        return request;
    }

    private void done(MockHttpServletRequest request) {
        bodies.afterCompletion(request, new MockHttpServletResponse(), new Object(), null);
    }

    @Test
    void theFirstBytesOfABodyAreNotCounted() throws IOException {
        read(UUID.randomUUID(), 0);
        assertThat(bodies.underWay()).isZero();

        read(UUID.randomUUID(), 1);
        assertThat(bodies.underWay()).isEqualTo(1);
    }

    @Test
    void theBytesCountAsTheyArrive() throws IOException {
        MockHttpServletRequest request = from(UUID.randomUUID());
        InputStream body = body(request, MB);

        assertThat(body.readNBytes(FREE + 10)).hasSize(FREE + 10);
        assertThat(bodies.underWay()).isEqualTo(10);
        assertThat(body.read()).isZero();
        assertThat(bodies.underWay()).isEqualTo(11);

        done(request);
        assertThat(bodies.underWay()).isZero();
        done(request);
        assertThat(bodies.underWay()).as("given back once").isZero();
    }

    @Test
    void oneCallerHasAQuarterAndGetsItBack() throws IOException {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest first = read(ann, 4 * MB);
        read(ann, 4 * MB);

        assertThatThrownBy(() -> read(ann, 1)).isInstanceOf(ArrivingBodies.Busy.class);
        read(UUID.randomUUID(), MB); // somebody else

        done(first);
        read(ann, 4 * MB);
        assertThat(bodies.underWay()).isEqualTo(9 * MB);
    }

    @Test
    void theLastQuarterIsForThoseWithLittle() throws IOException {
        for (int i = 0; i < 3; i++) {
            read(UUID.randomUUID(), 8 * MB);
        }

        assertThatThrownBy(() -> read(UUID.randomUUID(), 3 * MB)).isInstanceOf(ArrivingBodies.Busy.class);
        long kept = bodies.underWay();
        assertThat(kept).as("what the refused one had read counts until it ends").isBetween(24L * MB, 26L * MB);
        read(UUID.randomUUID(), 2 * MB);
        read(UUID.randomUUID(), 2 * MB);
        assertThatThrownBy(() -> {
            for (int i = 0; i < 3; i++) {
                read(UUID.randomUUID(), 2 * MB);
            }
        }).as("all of it is taken").isInstanceOf(ArrivingBodies.Busy.class);
        assertThat(bodies.underWay()).isLessThanOrEqualTo(32L * MB);
    }

    @Test
    void theGuestsOfACampaignCountTogether() throws IOException {
        UUID campaign = UUID.randomUUID();
        for (int i = 0; i < 2; i++) {
            guest(campaign, 4 * MB);
        }

        assertThatThrownBy(() -> guest(campaign, 1)).isInstanceOf(ArrivingBodies.Busy.class);
        guest(UUID.randomUUID(), 1);
        read(null, 1); // nobody known: the address
    }

    private void guest(UUID campaign, int bytes) throws IOException {
        MockHttpServletRequest request = from(null);
        request.setUserPrincipal(login(campaign, Role.PLAYER));
        body(request, bytes + FREE).readAllBytes();
    }

    private static Authentication login(UUID campaign, Role role) {
        return new UsernamePasswordAuthenticationToken(
                new ParticipantPrincipal(UUID.randomUUID(), campaign, role), null, List.of());
    }

    @Test
    void aBodyMustComeAtAPace() throws IOException {
        InputStream body = body(from(UUID.randomUUID()), MB);
        body.readNBytes(1000);
        now.set(Duration.ofSeconds(30).toNanos());
        body.readNBytes(1000); // still within the start

        now.set(Duration.ofSeconds(40).toNanos());
        assertThatThrownBy(() -> body.readNBytes(1000)).isInstanceOf(ArrivingBodies.TooSlow.class);
    }

    @Test
    void aBodyThatKeepsThePaceIsReadHoweverLongItTakes() throws IOException {
        InputStream body = body(from(UUID.randomUUID()), 2 * MB);
        int read = 0;
        for (int second = 1; second <= 100; second++) {
            now.set(Duration.ofSeconds(second).toNanos());
            read += body.readNBytes(16 * 1024).length;
        }
        assertThat(read).isEqualTo(100 * 16 * 1024);
    }

    /** A campaign's change was read whole and counted before ({@link CampaignOrderFilter}). */
    @Test
    void aBodyReadWholeBeforeIsNotCountedAgain() throws IOException {
        MockHttpServletRequest request = from(UUID.randomUUID());
        request.setAttribute(CampaignOrderFilter.class.getName() + ".bodyRead", true);

        assertThat(body(request, MB).readAllBytes()).hasSize(MB);

        assertThat(bodies.underWay()).isZero();
    }

    @Test
    void aFormCountsByWhatItSaysItHolds() throws IOException {
        MockHttpServletRequest form = from(UUID.randomUUID());
        form.setContentType("application/x-www-form-urlencoded");
        form.setContent(new byte[MB + FREE]);

        assertThat(bodies.preHandle(form, new MockHttpServletResponse(), new Object())).isTrue();

        assertThat(bodies.underWay()).isEqualTo(MB);
        done(form);
        assertThat(bodies.underWay()).isZero();
    }

    @Test
    void onlyAGameMasterGetsToATableProjectsRoutes() throws Exception {
        HandlerMethod route = new HandlerMethod(mock(GeneratorController.class),
                GeneratorController.class.getMethod("tables", UUID.class, GeneratorUser.class));
        MockHttpServletRequest request = from(null);
        assertThatThrownBy(() -> bodies.preHandle(request, new MockHttpServletResponse(), route))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        request.setUserPrincipal(login(UUID.randomUUID(), Role.PLAYER));
        assertThatThrownBy(() -> bodies.preHandle(request, new MockHttpServletResponse(), route))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        request.setUserPrincipal(login(UUID.randomUUID(), Role.GM));
        assertThat(bodies.preHandle(request, new MockHttpServletResponse(), route)).isTrue();
    }

    @Test
    void thereMustBeRoomForTheLargestBody() {
        assertThatThrownBy(() -> new ArrivingBodies(users, DataSize.ofMegabytes(6), DataSize.ofMegabytes(95),
                DataSize.ofKilobytes(16), Duration.ofSeconds(30))).isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("rrpg.bodies.at-once");
    }
}
