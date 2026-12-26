package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.dto.CampaignArchive;
import se.eris.rrpg.remoterpg.dto.VttImported;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/** Which tools of the board what a campaign is made with needs, so that the campaign has them. */
class BoardToolContentTests {

    /** Reads only what a test gives of a campaign file, the rest left at nothing. */
    private static final JsonMapper JSON = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES).build();

    private static CampaignArchive archive(String json) {
        return JSON.readValue(json, CampaignArchive.class);
    }

    @Test
    void aCampaignFilesContentNeedsTheToolsOfWhatItHas() {
        CampaignArchive file = archive("""
                {"maps": [
                   {"walls": [{"x1": 0}], "notes": [], "objects": null},
                   {"floors": [{}], "objects": [{}]},
                   null],
                 "handouts": [{}], "clocks": [], "sheets": [{}]}
                """);

        assertThat(ArchiveService.contentTools(file)).containsExactly(BoardTool.WALLS, BoardTool.FLOORS,
                BoardTool.HANDOUTS, BoardTool.SHEET, BoardTool.OBJECTS);
    }

    @Test
    void anEmptyCampaignFileNeedsNone() {
        assertThat(ArchiveService.contentTools(archive("{\"maps\": [{}]}"))).isEmpty();
        assertThat(ArchiveService.contentTools(archive("{}"))).isEmpty();
    }

    @Test
    void aTravelMapNeedsTravelMaps() {
        assertThat(ArchiveService.contentTools(archive("{\"maps\": [{\"travel\": {}}]}")))
                .containsExactly(BoardTool.TRAVEL);
    }

    @Test
    void notesAndClocksNeedTheirTools() {
        assertThat(ArchiveService.contentTools(archive("{\"maps\": [{\"notes\": [{}]}], \"clocks\": [{}]}")))
                .containsExactly(BoardTool.NOTES, BoardTool.CLOCKS);
    }

    @ParameterizedTest
    @CsvSource({
            "0, 0, 0, 0, ''",
            "3, 0, 0, 0, WALLS",
            "0, 0, 1, 0, WALLS",
            "0, 0, 0, 2, WALLS",
            "0, 4, 0, 0, OBJECTS",
            "1, 1, 1, 1, WALLS OBJECTS",
    })
    void aUniversalVttFilesContentNeedsWallsAndObjects(int walls, int obstacles, int doors, int windows,
                                                       String needed) {
        VttImported imported = new VttImported(walls, obstacles, doors, windows, 5, 0);

        assertThat(VttCampaigns.toolsFor(imported)).map(Enum::name)
                .containsExactly(needed.isEmpty() ? new String[0] : needed.split(" "));
    }
}
