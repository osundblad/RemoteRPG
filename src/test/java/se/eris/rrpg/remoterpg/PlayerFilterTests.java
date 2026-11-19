package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/**
 * What the players get of an event about the campaign as a whole, which has no map: the filter decides without
 * looking up a map, so no such event can fail on its way to the players after the GM got it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class PlayerFilterTests {

    @Autowired
    PlayerFilter filter;
    @Autowired
    BoardEventPublisher publisher;

    private static ParticipantDto participant() {
        return new ParticipantDto(UUID.randomUUID(), "Robin", Role.GM, Presence.CONNECTED, false, false, false);
    }

    @Test
    void aChangedParticipantReachesThePlayers_andPublishingItDoesNotFail() {
        BoardEvent changed = BoardEvent.participantUpdated(participant());

        assertThat(filter.forPlayers(changed)).isEqualTo(changed);
        assertThatCode(() -> publisher.publish(UUID.randomUUID(), changed)).doesNotThrowAnyException();
    }

    /** Every kind of event, without a map: decided without failing (those that need their payload are left out). */
    @ParameterizedTest
    @EnumSource(value = EventType.class, mode = EnumSource.Mode.EXCLUDE, names = {"MAP_ADDED", "MAP_UPDATED", "ROLLED"})
    void anEventWithoutAMapIsDecidedWithoutFailing(EventType type) {
        BoardEvent event = BoardEvent.builder().type(type).participant(participant()).build();

        assertThatCode(() -> filter.forPlayers(event)).doesNotThrowAnyException();
    }
}
