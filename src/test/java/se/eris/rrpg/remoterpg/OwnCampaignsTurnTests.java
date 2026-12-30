package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A change to a campaign is made in that campaign's turn alone: an id it names of a thing in another campaign is
 * answered as one that is not there, whether or not the other campaign is busy.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class OwnCampaignsTurnTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokens;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    ClockCommands clocks;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    CampaignOrder order;

    private TestCampaign river;
    private TestCampaign cave;

    @BeforeEach
    void setUp() {
        river = TestCampaign.create(sessions, snapshots, "The River");
        cave = TestCampaign.create(sessions, snapshots, "The Cave");
    }

    /** Asks for the change in the river's turn, as a request does, while somebody else has the cave's. */
    private void answered(HttpStatus expected, Runnable change) throws Exception {
        AtomicReference<Throwable> answer = new AtomicReference<>();
        Thread request = Thread.ofPlatform().daemon().unstarted(() -> {
            order.lock(river.sessionId());
            try {
                change.run();
            } catch (Throwable e) {
                answer.set(e);
            } finally {
                order.unlock(river.sessionId());
            }
        });
        order.lock(cave.sessionId());
        try {
            request.start();
            assertThat(request.join(Duration.ofSeconds(5))).as("answered while the other campaign is busy").isTrue();
        } finally {
            order.unlock(cave.sessionId());
        }
        assertThat(answer.get()).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(expected));
    }

    @Test
    void aTokenOfAnotherCampaign() throws Exception {
        UUID token = tokens.addToken(cave.gm(), cave.sessionId(), cave.mapId(), Dtos.addToken(TokenType.NPC, "Orc",
                null, 35, 35, "#00ff00", null, null)).token().id();

        answered(HttpStatus.NOT_FOUND, () -> sheets.setCurrentHp(river.gm(), river.sessionId(), token,
                new SetCurrentHpRequest(null, 1)));
        answered(HttpStatus.NOT_FOUND, () -> tokens.relight(river.gm(), river.sessionId(), token));
    }

    @Test
    void anIdThatAThingOfAnotherCampaignHas() throws Exception {
        UUID clock = UUID.randomUUID();
        clocks.add(cave.gm(), cave.sessionId(), new AddClockCommand(clock, "Doom", 4, ClockKind.DANGER, true));
        UUID handout = UUID.randomUUID();
        handouts.add(cave.gm(), cave.sessionId(), new AddHandoutCommand(handout, "Letter", null, false));

        answered(HttpStatus.BAD_REQUEST, () -> clocks.add(river.gm(), river.sessionId(),
                new AddClockCommand(clock, "Doom", 4, ClockKind.DANGER, true)));
        answered(HttpStatus.BAD_REQUEST, () -> handouts.add(river.gm(), river.sessionId(),
                new AddHandoutCommand(handout, "Letter", null, false)));
    }
}
