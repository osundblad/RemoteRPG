package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetLayoutStore;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.block;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.group;

/**
 * How a campaign's sheets are laid out: the GM saves it for everybody, the checks, a renamed skill group keeping its
 * place, and that none of it reaches the database while the layouts are kept in memory.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class SheetLayoutTests {

    @Autowired
    SessionService sessions;
    @Autowired
    SheetLayouts sheetLayouts;
    @Autowired
    SheetLayoutStore store;
    @Autowired
    CampaignSkills campaignSkills;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    PlayerFilter filter;
    @Autowired
    EntityManagerFactory factory;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Layout", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = sessions.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                new CampaignSkillDto(null, "Combat", true), new CampaignSkillDto(null, "Sword", false),
                new CampaignSkillDto(null, "Lore", true), new CampaignSkillDto(null, "History", false))));
    }

    private static SheetLayoutNode column(SheetLayoutNode... children) {
        return group(SheetLayoutNode.COLUMN, null, List.of(children));
    }

    private static SheetLayoutNode row(SheetLayoutNode... children) {
        return group(SheetLayoutNode.ROW, null, List.of(children));
    }

    /** Stats in two columns beside the combat skills, then weapons, hit points and gear. */
    private static SheetLayoutNode layout() {
        return column(
                row(block("stats", 2, new Size(Size.SHARE, 2)), block("skills:Combat", null, new Size(Size.FIXED, 240))),
                block("weapons", null, null),
                row(block("hp", null, new Size(Size.AUTO, null)), block("gear", null, null)));
    }

    @Test
    void aNewCampaignHasTheDefaultLayout_andTheGmSavesOneForEverybody() {
        assertThat(sessions.snapshot(player, sessionId).sheetLayout()).isNull();

        BoardEvent event = sheetLayouts.update(gm, sessionId, layout());

        assertThat(event.type()).isEqualTo(EventType.SHEET_LAYOUT_CHANGED);
        assertThat(event.sheetLayout()).isEqualTo(layout());
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(sessions.snapshot(player, sessionId).sheetLayout()).isEqualTo(layout());

        assertThat(sheetLayouts.update(gm, sessionId, null).sheetLayout()).isNull();
        assertThat(sessions.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void playersCannotChangeTheLayout() {
        assertThatThrownBy(() -> sheetLayouts.update(player, sessionId, layout()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(sessions.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void whatDoesNotMatterIsLeftOut_soEqualLayoutsAreStoredAlike() {
        SheetLayoutNode saved = sheetLayouts.update(gm, sessionId, group(SheetLayoutNode.COLUMN,
                new Size(Size.FIXED, 300), List.of(
                        block("stats", 0, new Size(Size.FIXED, 300)),
                        row(block("hp", null, new Size(Size.SHARE, 1)), block("gear", 3, new Size(Size.AUTO, 7))))))
                .sheetLayout();

        assertThat(saved).isEqualTo(column(block("stats", null, null),
                row(block("hp", null, null), block("gear", 3, new Size(Size.AUTO, null)))));
    }

    static Stream<Arguments> badLayouts() {
        List<SheetLayoutNode> many = new ArrayList<>(Collections.nCopies(60, row(block("hp", null, null))));
        return Stream.of(
                Arguments.of(row(block("stats", null, null)), "a column"),
                Arguments.of(column(block("portrait", null, null)), "no part portrait"),
                Arguments.of(column(block("skills:Magic", null, null)), "no part skills:Magic"),
                Arguments.of(column(block("stats", null, null), row(block("stats", null, null))), "stats twice"),
                Arguments.of(column(block("stats", 7, null)), "1 to 6 columns"),
                Arguments.of(column(row(block("stats", null, new Size(Size.SHARE, 13)))), "share"),
                Arguments.of(column(row(block("stats", null, new Size(Size.FIXED, 40)))), "fixed width"),
                Arguments.of(column(row(block("stats", null, new Size("wide", null)))), "not wide"),
                Arguments.of(column(row()), "needs something"),
                Arguments.of(column(row(column(row(column(block("stats", null, null)))))), "4 deep"),
                Arguments.of(group(SheetLayoutNode.COLUMN, null, many), "at most 60"),
                Arguments.of(column(new SheetLayoutNode("grid", null, null, null, null, null)), "not grid"));
    }

    @ParameterizedTest
    @MethodSource("badLayouts")
    void aLayoutThatIsNotRightIsRefused(SheetLayoutNode layout, String why) {
        assertThatThrownBy(() -> sheetLayouts.update(gm, sessionId, layout))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400").hasMessageContaining(why);
        assertThat(sessions.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void aRenamedSkillGroupKeepsItsPlace() {
        sheetLayouts.update(gm, sessionId, layout());
        List<CampaignSkillDto> list = new ArrayList<>(sessions.snapshot(gm, sessionId).skills());
        CampaignSkillDto combat = list.getFirst();
        list.set(0, new CampaignSkillDto(combat.id(), "Fighting", true));

        CampaignSkills.Update update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list));

        SheetLayoutNode expected = column(
                row(block("stats", 2, new Size(Size.SHARE, 2)),
                        block("skills:Fighting", null, new Size(Size.FIXED, 240))),
                block("weapons", null, null),
                row(block("hp", null, new Size(Size.AUTO, null)), block("gear", null, null)));
        assertThat(update.layout().sheetLayout()).isEqualTo(expected);
        assertThat(sessions.snapshot(player, sessionId).sheetLayout()).isEqualTo(expected);

        // A group the layout does not place changes nothing in it.
        list.set(2, new CampaignSkillDto(list.get(2).id(), "Learning", true));
        assertThat(campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list)).layout()).isNull();
    }

    @Test
    void theStatsBlockKeepsItsOrderOfTheStats_asTheCampaignSpellsThem_withoutStatsItNoLongerHas() {
        List<String> abbreviations = sessions.snapshot(gm, sessionId).stats().stream()
                .map(CampaignStatDto::abbreviation).toList();
        String first = abbreviations.getFirst();
        String last = abbreviations.getLast();

        SheetLayoutNode saved = sheetLayouts.update(gm, sessionId, column(
                block("stats", 2, null, List.of(last.toLowerCase(), "LCK", first, last)),
                block("hp", null, null, List.of(first)))).sheetLayout();

        assertThat(saved).isEqualTo(column(block("stats", 2, null, List.of(last, first)), block("hp", null, null)));
        // The campaign's own order needs no order of the block's.
        assertThat(sheetLayouts.update(gm, sessionId,
                column(block("stats", null, null, abbreviations.subList(0, 2)))).sheetLayout())
                .isEqualTo(column(block("stats", null, null)));
    }

    @Test
    void aStatWhoseAbbreviationChangesKeepsItsPlaceInTheStatsBlock() {
        List<CampaignStatDto> before = sessions.snapshot(gm, sessionId).stats();
        CampaignStatDto last = before.getLast();
        sheetLayouts.update(gm, sessionId, column(block("stats", null, null, List.of(last.abbreviation()))));
        List<CampaignStatDto> renamed = new ArrayList<>(before);
        renamed.set(renamed.size() - 1, new CampaignStatDto(last.id(), last.name(), "LUK"));
        List<CampaignStatDto> after = campaignStats.update(gm, sessionId,
                new UpdateCampaignStatsRequest(renamed, null, null, null)).stats();

        BoardEvent event = sheetLayouts.statsRenamed(sessionId, before, after);

        assertThat(event.sheetLayout()).isEqualTo(column(block("stats", null, null, List.of("LUK"))));
        assertThat(sessions.snapshot(player, sessionId).sheetLayout()).isEqualTo(event.sheetLayout());
        assertThat(sheetLayouts.statsRenamed(sessionId, after, after)).isNull();
    }

    @Test
    void aDeletedCampaignsLayoutIsForgotten() {
        sheetLayouts.update(gm, sessionId, layout());

        sessions.deleteCampaign(sessionId);

        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void savingALayoutWritesNothingToTheDatabase() {
        Statistics statistics = factory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();

        sheetLayouts.update(gm, sessionId, layout());

        assertThat(statistics.getEntityInsertCount()).isZero();
        assertThat(statistics.getEntityUpdateCount()).isZero();
        assertThat(statistics.getEntityDeleteCount()).isZero();
    }
}
