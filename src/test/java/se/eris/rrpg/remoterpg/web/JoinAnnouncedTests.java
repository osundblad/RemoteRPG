package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.StoreProbe;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

/**
 * A join is announced to the campaign in the campaign's turn, as the join is made, so it goes out in the order of the
 * campaign's changes: joining names no campaign in its path, so the request takes no turn of its own.
 */
@ApplicationTest
class JoinAnnouncedTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    CampaignMembers members;
    @Autowired
    SessionLogin logins;
    @Autowired
    JoinThrottle throttle;
    @Autowired
    UserAccess users;
    @Autowired
    Users userService;
    @Autowired
    ParticipantSockets sockets;
    @Autowired
    CampaignOrder order;

    /** An event published, with whether its campaign's turn was taken while it was. */
    private record Published(UUID campaign, BoardEvent event, boolean inTurn) {
    }

    @Test
    void aJoinIsAnnouncedInTheCampaignsTurn() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Announced");
        BoardEventPublisher publisher = mock(BoardEventPublisher.class);
        List<Published> published = new ArrayList<>();
        doAnswer(invocation -> {
            UUID sessionId = invocation.getArgument(0);
            published.add(new Published(sessionId, invocation.getArgument(1), StoreProbe.turnTaken(order, sessionId)));
            return null;
        }).when(publisher).publish(any(UUID.class), any(BoardEvent.class));
        SessionController controller = new SessionController(sessions, members, logins, publisher, throttle, users,
                userService, sockets, null, null, null);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions/join");

        SessionInfo joined = controller.join(new JoinSessionRequest(campaign.joinCode(), "Pat", null), request);

        assertThat(published).singleElement().satisfies(sent -> {
            assertThat(sent.campaign()).isEqualTo(campaign.sessionId());
            assertThat(sent.event().type()).isEqualTo(EventType.PARTICIPANT_JOINED);
            assertThat(sent.inTurn()).as("in the campaign's turn").isTrue();
        });
        assertThat(StoreProbe.turnTaken(order, campaign.sessionId())).as("given back").isFalse();
        assertThat(logins.all(request)).extracting(ParticipantPrincipal::participantId)
                .containsExactly(joined.participantId());
    }
}
