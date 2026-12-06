package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** What a campaign made from a Universal VTT file is called: the file's name, without its folders and extension. */
class VttCampaignNamesTests {

    @ParameterizedTest
    @CsvSource({
            "Cellar.dd2vtt, Cellar",
            "maps/Old Mill.uvtt, Old Mill",
            "C:\\maps\\Crypt.df2vtt, Crypt",
            "Tower.zip, Tower",
            "Lair, Lair"
    })
    void isTheFilesName(String filename, String name) {
        assertThat(VttCampaigns.campaignName(filename)).isEqualTo(name);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = " ")
    void isImportedMap_forAFileWithoutAName(String filename) {
        assertThat(VttCampaigns.campaignName(filename)).isEqualTo("Imported map");
    }

    @ParameterizedTest
    @ValueSource(ints = {100, 101, 250})
    void isCutToTheLengthOfACampaignName(int length) {
        String name = VttCampaigns.campaignName("x".repeat(length) + ".dd2vtt");

        assertThat(name).isEqualTo("x".repeat(Math.min(length, SessionService.MAX_NAME_LENGTH)));
    }
}
