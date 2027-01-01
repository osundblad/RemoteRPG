package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class TravelPartyDtoTests {

    @Test
    void isReadFromAFileMadeWhileAMapHadOneParty() {
        TravelPartyDto party = JsonMapper.shared().readValue("""
                {"hex": 4, "name": "The Few", "imageId": null}""", TravelPartyDto.class);

        assertThat(party).isEqualTo(new TravelPartyDto(null, null, 4, "The Few", null, null, null, null));
    }

    @Test
    void tellsThePlayersOfNobodyInAPartyOfNpcs() {
        UUID character = UUID.randomUUID();
        Map<UUID, UUID> known = Map.of(character, UUID.randomUUID());
        TravelParty party = new TravelParty(UUID.randomUUID(), TravelPartyKind.NPC, 4, "Riders", null, false, 0,
                List.of(character));

        TravelPartyDto told = TravelPartyDto.forPlayers(party, known, known);

        assertThat(told.players()).isEmpty();
        assertThat(told.tokens()).isEmpty();
    }
}
