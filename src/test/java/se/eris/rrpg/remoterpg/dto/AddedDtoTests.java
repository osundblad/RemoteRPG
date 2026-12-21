package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class AddedDtoTests {

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();

    @Test
    void theTokensAndObjectsAddedAreNamedWithWhereTheyLanded_inOrder_andNothingElse() {
        Token orc = new Token(sessionId, mapId, TokenType.NPC, "Orc", 105, 140, "#ff0000", null, null);
        MapObject crate = new MapObject(sessionId, mapId, "Crate", null, 300, 310, 1, 1, 0);
        UUID request = UUID.randomUUID();

        AddedDto added = AddedDto.of(request, List.of(
                BoardEvent.tokenAdded(mapId, TokenDto.from(orc, null)),
                BoardEvent.wallRemoved(mapId, UUID.randomUUID()),
                BoardEvent.objectAdded(mapId, MapObjectDto.from(crate))));

        assertThat(added.requestId()).isEqualTo(request);
        assertThat(added.things()).containsExactly(
                new AddedDto.Thing(orc.getId(), 105, 140),
                new AddedDto.Thing(crate.getId(), 300, 310));
    }

    @Test
    void withoutAddsNothingIsNamed() {
        assertThat(AddedDto.of(UUID.randomUUID(), List.of(BoardEvent.tokenRemoved(mapId, UUID.randomUUID())))
                .things()).isEmpty();
    }
}
