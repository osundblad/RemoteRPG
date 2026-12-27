package se.eris.rrpg.remoterpg.web;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.PlanSessionRequest;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CalendarFeeds;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionSchedule;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Who may ask for what of a campaign's planned sessions, and when it is asked. */
class ScheduleControllerTests {

    private final Memberships memberships = mock(Memberships.class);
    private final CalendarFeeds feeds = mock(CalendarFeeds.class);
    private final SessionSchedule schedule = mock(SessionSchedule.class);
    private final CampaignOrder order = new CampaignOrder();
    private final LetIn letIn = mock(LetIn.class);
    private final ScheduleController controller = new ScheduleController(mock(SessionLogin.class),
            mock(UserAccess.class), memberships, schedule, feeds, order, letIn);
    private final MockHttpServletRequest request = new MockHttpServletRequest();

    /** Whether the request still counts is asked once it has the campaign's turn, for which it may have waited. */
    @Test
    void aRequestThatNoLongerCountsPlansNothing() {
        UUID place = UUID.randomUUID();
        when(memberships.of(any(), any(), any())).thenReturn(new Memberships.Member(place, UUID.randomUUID(),
                Role.GM, UUID.randomUUID(), "Olle"));
        doAnswer(_ -> {
            assertThat(order.remembered()).as("in the campaign's turn").isOne();
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }).when(letIn).require(request, place);
        PlanSessionRequest plan = new PlanSessionRequest(Instant.now(), 60, "UTC", null, false);

        for (ThrowingCallable ask : List.<ThrowingCallable>of(() -> controller.plan(place, plan, request),
                () -> controller.change(place, UUID.randomUUID(), plan, request),
                () -> controller.cancel(place, UUID.randomUUID(), false, request))) {
            assertThatThrownBy(ask).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        }
        verifyNoInteractions(schedule);
        assertThat(order.remembered()).isZero();
    }

    /** A calendar address is its person's own: a superadmin's switch to their place neither gets nor renews it. */
    @Test
    void aSwitchToAPlaceGetsNoCalendarAddressOfIt() {
        UUID place = UUID.randomUUID();
        when(memberships.of(any(), any(), any())).thenReturn(new Memberships.Member(place, UUID.randomUUID(),
                Role.GM, null, "Guest GM", false, true, null));

        assertThatThrownBy(() -> controller.feed(place, request)).isInstanceOfSatisfying(
                ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> controller.newFeed(place, request)).isInstanceOfSatisfying(
                ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        verifyNoInteractions(feeds);
    }
}
