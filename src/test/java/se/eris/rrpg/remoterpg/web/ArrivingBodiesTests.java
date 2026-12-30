package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpInputMessage;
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
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.IntUnaryOperator;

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
        when(users.currentSignIn(any())).thenAnswer(call -> {
            HttpServletRequest request = call.getArgument(0);
            return Optional.ofNullable(request.getHeader("user")).map(id -> {
                AppUser user = mock(AppUser.class);
                when(user.getId()).thenReturn(UUID.fromString(id));
                return new UserAccess.SignedIn(null, user,
                        request.getHeader("pending") == null ? ServerRole.USER : ServerRole.PENDING);
            });
        });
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

    /** A parameter of some method of the controller. */
    private static MethodParameter parameter(Class<?> controller) {
        return new MethodParameter(Arrays.stream(controller.getDeclaredMethods())
                .filter(method -> method.getParameterCount() > 0).findFirst().orElseThrow(), 0)
                .withContainingClass(controller);
    }

    /** The request's body, of so many bytes, as its handler is given it. */
    private byte[] whole(MockHttpServletRequest request, int bytes, MethodParameter parameter) throws IOException {
        request.setContent(new byte[bytes]);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return bodies.beforeBodyRead(new ServletServerHttpRequest(request), parameter, null, null).getBody()
                .readAllBytes();
    }

    private byte[] whole(MockHttpServletRequest request, int bytes) throws IOException {
        return whole(request, bytes, parameter(GeneratorController.class));
    }

    /** Has a body come {@code piece} bytes at a time at most, each half a second after the one before. */
    private byte[] trickled(int bytes, int piece) throws IOException {
        return trickled(bytes, _ -> piece);
    }

    /** As {@link #trickled(int, int)}, the most of a piece by how many bytes have come; 0: all at once. */
    private byte[] trickled(int bytes, IntUnaryOperator piece) throws IOException {
        MockHttpServletRequest request = from(UUID.randomUUID());
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        HttpInputMessage input = mock(HttpInputMessage.class);
        when(input.getBody()).thenReturn(new ByteArrayInputStream(new byte[bytes]) {
            @Override
            public synchronized int read(byte[] buffer, int offset, int length) {
                int most = piece.applyAsInt(pos);
                if (most == 0) {
                    return super.read(buffer, offset, length);
                }
                now.addAndGet(Duration.ofMillis(500).toNanos());
                return super.read(buffer, offset, Math.min(length, most));
            }
        });
        return bodies.beforeBodyRead(input, parameter(GeneratorController.class), null, null).getBody()
                .readAllBytes();
    }

    /** A request that holds so many bytes past the free ones. */
    private MockHttpServletRequest read(UUID user, int bytes) throws IOException {
        return read(from(user), bytes);
    }

    /** Has the request hold so many bytes past the free ones, read a megabyte at a time: no body is larger than two. */
    private MockHttpServletRequest read(MockHttpServletRequest request, int bytes) throws IOException {
        int left = bytes;
        do {
            int piece = Math.min(left, MB);
            whole(request, piece + FREE);
            left -= piece;
        } while (left > 0);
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
    void aBodyCountsUntilItsRequestIsDone() throws IOException {
        MockHttpServletRequest request = read(UUID.randomUUID(), 10);
        assertThat(bodies.underWay()).isEqualTo(10);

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

    /** However many accounts somebody makes: those of others have half the room for themselves. */
    @Test
    void whoIsNotApprovedHasASixteenth_andTogetherHalf() throws IOException {
        UUID pending = UUID.randomUUID();
        read(pending(pending), 2 * MB);
        assertThatThrownBy(() -> read(pending(pending), 1)).isInstanceOf(ArrivingBodies.Busy.class);
        for (int i = 0; i < 7; i++) {
            read(pending(UUID.randomUUID()), 2 * MB);
        }

        assertThat(bodies.underWay()).isEqualTo(16L * MB);
        assertThatThrownBy(() -> read(pending(UUID.randomUUID()), 1)).isInstanceOf(ArrivingBodies.Busy.class);
        assertThatThrownBy(() -> read(from(null), 1)).isInstanceOf(ArrivingBodies.Busy.class);
        read(UUID.randomUUID(), 8 * MB);
    }

    private static MockHttpServletRequest pending(UUID user) {
        MockHttpServletRequest request = from(user);
        request.addHeader("pending", "yes");
        return request;
    }

    /** The sign-ins of an account just deleted have no user until they are ended. */
    @Test
    void aSignInWithoutItsUserCountsForTheAddress() throws IOException {
        MockHttpServletRequest request = from(null);
        when(users.currentSignIn(request))
                .thenReturn(Optional.of(new UserAccess.SignedIn(null, null, ServerRole.USER)));

        read(request, MB);

        assertThat(bodies.underWay()).isPositive();
        done(request);
        assertThat(bodies.underWay()).isZero();
    }

    @Test
    void theGuestsOfACampaignCountTogether() throws IOException {
        UUID campaign = UUID.randomUUID();
        for (int i = 0; i < 2; i++) {
            guest(campaign, 4 * MB);
        }

        assertThatThrownBy(() -> guest(campaign, 1)).isInstanceOf(ArrivingBodies.Busy.class);
        guest(UUID.randomUUID(), 1);
        read(from(null), 1); // nobody known: the address
    }

    private void guest(UUID campaign, int bytes) throws IOException {
        MockHttpServletRequest request = from(null);
        request.setUserPrincipal(login(campaign, Role.PLAYER));
        read(request, bytes);
    }

    private static Authentication login(UUID campaign, Role role) {
        return new UsernamePasswordAuthenticationToken(
                new ParticipantPrincipal(UUID.randomUUID(), campaign, role), null, List.of());
    }

    @Test
    void aBodyMustComeAtAPace() {
        assertThatThrownBy(() -> trickled(MB, 1000)).isInstanceOf(ArrivingBodies.TooSlow.class);
        assertThat(now.get()).as("not before the start has gone").isEqualTo(Duration.ofMillis(30_500).toNanos());
    }

    /** What came fast at first does not make up for it. */
    @Test
    void aBodyThatSlowsDownIsRefusedWithinAMinuteOfThat() {
        assertThatThrownBy(() -> trickled(2 * MB, read -> read < MB ? 0 : 1))
                .isInstanceOf(ArrivingBodies.TooSlow.class);
        assertThat(now.get()).isLessThanOrEqualTo(Duration.ofSeconds(62).toNanos());
    }

    @Test
    void aBodyThatKeepsThePaceIsReadHoweverLongItTakes() throws IOException {
        assertThat(trickled(2 * MB, 16 * 1024)).hasSize(2 * MB);
        assertThat(now.get()).isGreaterThan(Duration.ofSeconds(60).toNanos());
    }

    /** A campaign's change was read whole and counted before ({@link CampaignOrderFilter}). */
    @Test
    void aBodyReadWholeBeforeIsNotCountedAgain() throws IOException {
        MockHttpServletRequest request = from(UUID.randomUUID());
        request.setAttribute(CampaignOrderFilter.class.getName() + ".bodyRead", true);

        assertThat(whole(request, MB)).hasSize(MB);

        assertThat(bodies.underWay()).isZero();
    }

    /** The length a request says is nobody's word for what comes: it takes nothing. */
    @Test
    void whatARequestSaysItWillSendIsNotCounted() {
        MockHttpServletRequest form = from(UUID.randomUUID());
        form.setContentType("application/x-www-form-urlencoded");
        form.setContent(new byte[MB]);

        assertThat(bodies.preHandle(form, new MockHttpServletResponse(), new Object())).isTrue();

        assertThat(bodies.underWay()).isZero();
    }

    @Test
    void onlyTheRoutesForTablesTakeALargeBody() throws Exception {
        MethodParameter small = parameter(UserSettingsController.class);
        assertThat(whole(from(UUID.randomUUID()), ArrivingBodies.SMALL, small)).hasSize(ArrivingBodies.SMALL);

        assertThatThrownBy(() -> whole(from(UUID.randomUUID()), ArrivingBodies.SMALL + 1, small))
                .isInstanceOf(RequestBodyLimit.TooLarge.class);
        MockHttpServletRequest chunked = new MockHttpServletRequest("PUT", "/api/x") {
            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        assertThatThrownBy(() -> whole(chunked, ArrivingBodies.SMALL + 1, small))
                .isInstanceOf(RequestBodyLimit.TooLarge.class);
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
