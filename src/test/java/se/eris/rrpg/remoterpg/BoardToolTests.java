package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.UserSettings;
import se.eris.rrpg.remoterpg.domain.UserSettingsColumn;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.store.JsonColumn;
import tools.jackson.databind.json.JsonMapper;

import java.util.Arrays;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The tools of the board as they are named, stored and sent. */
class BoardToolTests {

    @Test
    void namesOfNoToolAreLeftOut() {
        assertThat(BoardTool.named(Arrays.asList("SHEET", "sheet", null, "DRAW", "SHEET"))).containsExactly(
                BoardTool.DRAW, BoardTool.SHEET);
        assertThat(BoardTool.named(null)).isNull();
        assertThat(BoardTool.named(List.of())).isEmpty();
    }

    @Test
    void setsAreInTheToolsOrderAndUnmodifiable() {
        Set<BoardTool> set = BoardTool.setOf(List.of(BoardTool.OBJECTS, BoardTool.DRAW), BoardTool.WHEN_UNSAID);

        assertThat(set).containsExactly(BoardTool.DRAW, BoardTool.OBJECTS);
        assertThatThrownBy(() -> set.add(BoardTool.SHEET)).isInstanceOf(UnsupportedOperationException.class);
        assertThat(BoardTool.setOf(null, BoardTool.FIRST_DEFAULTS)).isSameAs(BoardTool.FIRST_DEFAULTS);
    }

    /** A campaign stored before campaigns could go without tools has every one of that time, and none in beta. */
    @Test
    void aCampaignFromBeforeHasEveryToolButTravelMaps() {
        assertThat(BoardTool.WHEN_UNSAID).hasSize(BoardTool.values().length - 1).doesNotContain(BoardTool.TRAVEL);
        assertThat(BoardTool.FIRST_DEFAULTS).doesNotContain(BoardTool.TRAVEL);
        assertThat(JsonColumn.RULES.read("{}").tools()).isEqualTo(BoardTool.WHEN_UNSAID);
        assertThat(CampaignRules.DEFAULT.tools()).isEqualTo(BoardTool.WHEN_UNSAID);
    }

    @Test
    void aCampaignsToolsAreStoredAndReadBack() {
        CampaignRules rules = CampaignRules.DEFAULT.withTools(Set.of(BoardTool.SHEET, BoardTool.DRAW));

        CampaignRules read = JsonColumn.RULES.read(JsonColumn.RULES.write(rules));

        assertThat(read.tools()).containsExactly(BoardTool.DRAW, BoardTool.SHEET);
        assertThat(read.has(BoardTool.SHEET)).isTrue();
        assertThat(read.has(BoardTool.WALLS)).isFalse();
    }

    @Test
    void noToolsStoredStayNone() {
        CampaignRules rules = CampaignRules.DEFAULT.withTools(Set.of());

        assertThat(JsonColumn.RULES.read(JsonColumn.RULES.write(rules)).tools()).isEmpty();
    }

    @Test
    void turningToolsOnKeepsThoseTheCampaignHas() {
        CampaignRules rules = CampaignRules.DEFAULT.withTools(Set.of(BoardTool.DRAW));

        assertThat(rules.withToolsOn(Set.of(BoardTool.WALLS)).tools()).containsExactly(BoardTool.DRAW,
                BoardTool.WALLS);
        assertThat(rules.withToolsOn(Set.of(BoardTool.DRAW))).isSameAs(rules);
        assertThat(rules.withToolsOn(Set.of())).isSameAs(rules);
    }

    /** An older client that sends no tools, or a newer one with a tool unknown here, is understood. */
    @Test
    void settingsReadFromAClientKeepTheToolsKnownHere() {
        JsonMapper json = JsonMapper.builder().build();

        String rules = "\"playersMoveAnyPc\": true, \"playersAddTokens\": true, \"playersDraw\": true";
        SessionSettings older = json.readValue("{" + rules + "}", SessionSettings.class);
        SessionSettings newer = json.readValue("{" + rules + ", \"tools\": [\"NOTES\", \"JUKEBOX\"]}",
                SessionSettings.class);

        assertThat(older.tools()).isEqualTo(BoardTool.WHEN_UNSAID);
        assertThat(newer.tools()).containsExactly(BoardTool.NOTES);
    }

    @Test
    void theUsersSettingsColumnHoldsNothingUntilChosen() {
        UserSettingsColumn column = new UserSettingsColumn();

        assertThat(column.convertToDatabaseColumn(UserSettings.NONE)).isNull();
        assertThat(column.convertToDatabaseColumn(null)).isNull();
        assertThat(column.convertToEntityAttribute(null)).isEqualTo(UserSettings.NONE);
    }

    @Test
    void theUsersSettingsColumnReadsBackWhatItWrote() {
        UserSettingsColumn column = new UserSettingsColumn();
        UserSettings settings = UserSettings.NONE.withNewCampaignTools(Set.of(BoardTool.WALLS, BoardTool.CLOCKS));

        String stored = column.convertToDatabaseColumn(settings);

        assertThat(stored).isEqualTo("{\"newCampaignTools\":[\"WALLS\",\"CLOCKS\"],\"outageMessages\":null}");
        assertThat(column.convertToEntityAttribute(stored)).isEqualTo(settings);
        assertThat(column.convertToEntityAttribute("{\"newCampaignTools\":[]}").newCampaignTools()).isEmpty();
    }

    /** Settings stored before there was a choice: the messages about the database are on until turned off. */
    @Test
    void theMessagesAboutTheDatabaseAreOnUntilTurnedOff() {
        UserSettingsColumn column = new UserSettingsColumn();

        assertThat(column.convertToEntityAttribute("{\"newCampaignTools\":[]}").wantsOutageMessages()).isTrue();
        UserSettings off = UserSettings.NONE.withOutageMessages(false);
        assertThat(column.convertToEntityAttribute(column.convertToDatabaseColumn(off))).isEqualTo(off);
        assertThat(off.wantsOutageMessages()).isFalse();
    }

    /** After a rollback, say: saving one setting must not lose the others. */
    @Test
    void aToolThisVersionDoesNotKnowIsLeftOut_andTheOtherSettingsStay() {
        UserSettings read = new UserSettingsColumn().convertToEntityAttribute(
                "{\"newCampaignTools\":[\"WALLS\",\"LASER\"],\"outageMessages\":false}");

        assertThat(read.newCampaignTools()).containsExactly(BoardTool.WALLS);
        assertThat(read.wantsOutageMessages()).isFalse();
    }

    /** Settings that no longer read lock nobody out: they are taken as none. */
    @Test
    void theUsersSettingsColumnReadsWhatItCannotUnderstandAsNone() {
        UserSettingsColumn column = new UserSettingsColumn();

        assertThat(column.convertToEntityAttribute("not json")).isEqualTo(UserSettings.NONE);
        assertThat(column.convertToEntityAttribute("{\"newCampaignTools\":7}")).isEqualTo(UserSettings.NONE);
        assertThat(column.convertToEntityAttribute("{\"other\":1}")).isEqualTo(UserSettings.NONE);
    }
}
