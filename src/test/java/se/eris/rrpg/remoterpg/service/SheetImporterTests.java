package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.SheetInput;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A sheet file is put on a sheet against the campaign given, with nothing read or saved: the stats and hit locations
 * it names are matched, what the campaign does not have is left out, and current HP is kept within the new max.
 */
class SheetImporterTests {

    private final GameSession session = new GameSession("Campaign", "CODE1234");
    private final UUID sessionId = session.getId();
    private final CampaignStat str = new CampaignStat(sessionId, "Strength", "STR", 0);
    private final CampaignStat dex = new CampaignStat(sessionId, "Dexterity", "DEX", 1);
    private final HitLocationTable humanoid = new HitLocationTable(sessionId, "Humanoid", 20, 0);
    private final HitLocation head = new HitLocation(sessionId, humanoid.getId(), 1, "Head", 19, 20, 0);
    private final HitLocation chest = new HitLocation(sessionId, humanoid.getId(), 2, "Chest", 12, 18, 1);
    private final SheetCampaign campaign = new SheetCampaign(session, List.of(str, dex),
            new SheetCampaign.Tables(List.of(humanoid), Map.of(humanoid.getId(), List.of(head, chest))));

    private static Map<String, Integer> map(Object... pairs) {
        Map<String, Integer> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], (Integer) pairs[i + 1]);
        }
        return map;
    }

    @Test
    void matchesTheCampaignsStatsAndHitLocations_andLeavesOutTheRest() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetInput input = Dtos.sheetInput(map("str", 14, "DEX", 1000, "POW", 9), map("Swords", 55),
                Dtos.sheetInputHp(12, map("1", 4, "2", 6, "9", 3), 2, null), null, null, null, null, null);

        SheetImporter.apply(campaign, sheet, input, true);

        assertThat(sheet.getStats()).singleElement().satisfies(s -> {
            assertThat(s.getStatId()).isEqualTo(str.getId());
            assertThat(s.getValue()).isEqualTo(14);
        }); // DEX is out of range, POW is no stat of the campaign
        assertThat(sheet.getSkills()).singleElement().satisfies(s -> assertThat(s.value()).isEqualTo(55));
        assertThat(sheet.getLocations()).extracting(CharacterSheet.LocationHp::getLocationId)
                .containsExactly(head.getId(), chest.getId());
        assertThat(sheet.getTotalHpMax()).isEqualTo(12);
        assertThat(sheet.getTotalAp()).isEqualTo(2);
    }

    @Test
    void keepsCurrentHpWithinTheNewMax() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetImporter.apply(campaign, sheet, Dtos.sheetInput(null, null, Dtos.sheetInputHp(12, map("1", 5), null, null),
                null, null, null, null, null), true);
        sheet.setTotalHpCurrent(3);

        SheetImporter.apply(campaign, sheet, Dtos.sheetInput(null, null, Dtos.sheetInputHp(2, map("1", 5), null, null),
                null, null, null, null, null), true);

        assertThat(sheet.getTotalHpCurrent()).isEqualTo(2);
    }

    @Test
    void refusesASheetFileOfAnySize() {
        Map<String, Integer> stats = new LinkedHashMap<>();
        for (int i = 0; i <= SheetImporter.MAX_SHEET_ENTRIES; i++) {
            stats.put("S" + i, 1);
        }
        assertThatThrownBy(() -> SheetImporter.apply(campaign, new CharacterSheet(UUID.randomUUID(), sessionId),
                Dtos.sheetInput(stats, null, null, null, null, null, null, null), true))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most");
    }
}
