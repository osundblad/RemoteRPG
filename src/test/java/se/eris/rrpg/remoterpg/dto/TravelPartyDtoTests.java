package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

class TravelPartyDtoTests {

    @Test
    void isReadFromAFileMadeWhileAMapHadOneParty() {
        TravelPartyDto party = JsonMapper.shared().readValue("""
                {"hex": 4, "name": "The Few", "imageId": null}""", TravelPartyDto.class);

        assertThat(party).isEqualTo(new TravelPartyDto(null, null, 4, "The Few", null, null, null, null, null));
    }
}
