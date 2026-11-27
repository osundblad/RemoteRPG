package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetLayoutStore;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * How a campaign's sheets are laid out: the GM saves it for everybody, the checks, renamed skill groups and stats
 * keeping their places, and the layouts stored with the campaign.
 */
@Import({TestcontainersConfiguration.class, CountedSql.class})
@SpringBootTest
class SheetLayoutTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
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
    CountedSql.Counter sql;
    @Autowired
    GameSessionRepository sessionRepository;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Layout", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                new CampaignSkillDto(null, "Combat", true), new CampaignSkillDto(null, "Sword", false),
                new CampaignSkillDto(null, "Lore", true), new CampaignSkillDto(null, "History", false))));
    }

    /** Saves the full sheet's layout, the panel following it. */
    private BoardEvent saveFull(ParticipantPrincipal actor, UUID session, SheetLayoutNode layout) {
        return sheetLayouts.update(actor, session, layout, null);
    }

    private static SheetLayoutNode column(String id, SheetLayoutNode... children) {
        return SheetLayoutNode.box(id, SheetLayoutNode.COLUMN, List.of(children));
    }

    private static SheetLayoutNode row(String id, SheetLayoutNode... children) {
        return SheetLayoutNode.box(id, SheetLayoutNode.ROW, List.of(children));
    }

    private static SheetLayoutNode part(String id, String part) {
        return SheetLayoutNode.part(id, part);
    }

    private static SheetLayoutNode text(String id, String text) {
        return SheetLayoutNode.builder().id(id).kind(SheetLayoutNode.TEXT).text(text).build();
    }

    /**
     * A framed box of stats in two columns (weight 2) beside the combat skills (240 px), then a heading, the weapons
     * 200 px high, a spacer, and a stat, a derived value and a hit location of their own.
     */
    private static SheetLayoutNode layout() {
        return column("sheet",
                row("top", part("st", "stats").toBuilder().columns(2).weight(2).build(),
                        part("cb", "skills:Combat").toBuilder().width(new Size(Size.FIXED, 240)).build())
                        .toBuilder().name("Top").title("Body").frame("line").build(),
                text("h1", "Arms").toBuilder().style("heading").build(),
                part("wp", "weapons").toBuilder().height(new Size(Size.FIXED, 200)).build(),
                SheetLayoutNode.builder().id("sp").kind(SheetLayoutNode.SPACER).build(),
                part("str", "stat:STR"),
                part("bonus", "value:Damage bonus"),
                part("head", "hp:Head"));
    }

    @Test
    void aNewCampaignHasTheDefaultLayout_andTheGmSavesOneForEverybody() {
        assertThat(snapshots.snapshot(player, sessionId).sheetLayout()).isNull();

        BoardEvent event = saveFull(gm, sessionId, layout());

        assertThat(event.type()).isEqualTo(EventType.SHEET_LAYOUT_CHANGED);
        assertThat(event.sheetLayout()).isEqualTo(layout());
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(snapshots.snapshot(player, sessionId).sheetLayout()).isEqualTo(layout());

        assertThat(saveFull(gm, sessionId, null).sheetLayout()).isNull();
        assertThat(snapshots.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void playersCannotChangeTheLayout() {
        assertThatThrownBy(() -> saveFull(player, sessionId, layout()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(snapshots.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void whatDoesNotMatterIsLeftOut_soEqualLayoutsAreStoredAlike() {
        SheetLayoutNode saved = saveFull(gm, sessionId, column("sheet",
                part("st", "stats").toBuilder().columns(0).weight(3).minWidth(100).width(new Size(Size.FILL, null))
                        .height(new Size(Size.CONTENT, 9)).build(),
                row("r", part("hp", "hp").toBuilder().weight(1).build(),
                        part("gear", "gear").toBuilder().columns(3).width(new Size(Size.CONTENT, 7)).weight(2).build(),
                        part("wp", "weapons").toBuilder().columns(2).order(List.of("STR")).hideTitle(false).build())
                        .toBuilder().name("  ").frame("none").gap("normal").align("start").wrap(true).build(),
                row("named", part("de", "description")).toBuilder().name("  Story  ").build(),
                part("stat", "stat:str"),
                text("t", "  Notes  ").toBuilder().children(List.of()).title("x").name("x").build())
                .toBuilder().width(new Size(Size.FIXED, 300)).build()).sheetLayout();

        assertThat(saved).isEqualTo(column("sheet",
                part("st", "stats"),
                row("r", part("hp", "hp"),
                        part("gear", "gear").toBuilder().columns(3).width(new Size(Size.CONTENT, null)).build(),
                        part("wp", "weapons")),
                row("named", part("de", "description")).toBuilder().name("Story").build(),
                part("stat", "stat:STR"),
                text("t", "Notes").toBuilder().style("label").build()));
    }

    @Test
    void aDerivedValueOrAttributeOnItsOwnHasADisplayNameAndAlignment_otherPartsHaveNeither() {
        SheetLayoutNode saved = saveFull(gm, sessionId, column("sheet",
                part("ras", "field:ras").toBuilder().label("  Race  ").valueAlign("left").build(),
                part("bonus", "value:Damage bonus").toBuilder().label(" ").valueAlign("below").build(),
                part("move", "value:Move").toBuilder().label("x".repeat(40)).valueAlign("right").build(),
                part("st", "stats").toBuilder().label("Abilities").valueAlign("left").build(),
                part("str", "stat:STR").toBuilder().label("x".repeat(41)).valueAlign("up").build())).sheetLayout();

        assertThat(saved).isEqualTo(column("sheet",
                part("ras", "field:ras").toBuilder().label("Race").valueAlign("left").build(),
                part("bonus", "value:Damage bonus").toBuilder().valueAlign("below").build(),
                part("move", "value:Move").toBuilder().label("x".repeat(40)).build(),
                part("st", "stats"),
                part("str", "stat:STR")));
        assertThat(snapshots.snapshot(player, sessionId).sheetLayout()).isEqualTo(saved);
    }

    @Test
    void renamingAGroupOrAStatKeepsTheDisplayNamesAndAlignments() {
        SheetLayoutNode race = part("ras", "field:ras").toBuilder().label("Race").valueAlign("left").build();
        List<CampaignStatDto> before = snapshots.snapshot(gm, sessionId).stats();
        saveFull(gm, sessionId, column("sheet", race, part("cb", "skills:Combat"),
                part("one", "stat:" + before.getLast().abbreviation())));

        List<CampaignSkillDto> list = new ArrayList<>(snapshots.snapshot(gm, sessionId).skills());
        list.set(0, new CampaignSkillDto(list.getFirst().id(), "Fighting", true));
        BoardEvent groups = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list)).layout();
        assertThat(groups.sheetLayout().children().getFirst()).isEqualTo(race);

        List<CampaignStatDto> renamed = new ArrayList<>(before);
        renamed.set(renamed.size() - 1, new CampaignStatDto(before.getLast().id(), before.getLast().name(), "LUK"));
        BoardEvent stats = sheetLayouts.statsRenamed(sessionId, before, campaignStats.update(gm, sessionId,
                new UpdateCampaignStatsRequest(renamed, null, null, null)).stats());
        assertThat(stats.sheetLayout().children().getFirst()).isEqualTo(race);
    }

    @Test
    void aComponentWithoutAnIdGetsOne() {
        SheetLayoutNode saved = saveFull(gm, sessionId, column(null, part(null, "stats"))).sheetLayout();

        assertThat(saved.id()).matches("[A-Za-z0-9_-]{1,12}");
        assertThat(saved.children().getFirst().id()).matches("[A-Za-z0-9_-]{1,12}").isNotEqualTo(saved.id());
    }

    static Stream<Arguments> badLayouts() {
        SheetLayoutNode[] many = IntStream.range(0, 150).mapToObj(i -> SheetLayoutNode.builder().id("s" + i)
                .kind(SheetLayoutNode.SPACER).build()).toArray(SheetLayoutNode[]::new);
        return Stream.of(
                Arguments.of(part("p", "stats"), "a box"),
                Arguments.of(column("c", part("p", "portrait")), "no part portrait"),
                Arguments.of(column("c", part("p", "skills:Magic")), "no part skills:Magic"),
                Arguments.of(column("c", part("p", "stat:LCK")), "no part stat:LCK"),
                Arguments.of(column("c", part("p", "value:")), "no part value:"),
                Arguments.of(column("c", part("p", "hp:" + "x".repeat(41))), "no part hp:"),
                Arguments.of(column("c", part("a", "stats"), row("r", part("b", "stats"))), "stats twice"),
                Arguments.of(column("c", part("a", "stat:STR"), part("b", "stat:str")), "twice"),
                Arguments.of(column("c", part("a", "stats"), part("a", "hp")), "two components with the id a"),
                Arguments.of(column("c", part("bad id", "stats")), "ids are up to 12"),
                Arguments.of(column("c", part("thirteen-long", "stats")), "ids are up to 12"),
                Arguments.of(column("c", part("p", "stats").toBuilder().columns(7).build()), "1 to 6 columns"),
                Arguments.of(column("c", row("r", part("p", "stats").toBuilder().weight(13).build())), "weight"),
                Arguments.of(column("c", part("p", "stats").toBuilder().width(new Size(Size.FIXED, 30)).build()),
                        "fixed width"),
                Arguments.of(column("c", part("p", "stats").toBuilder().height(new Size(Size.FIXED, 3000)).build()),
                        "fixed height"),
                Arguments.of(column("c", part("p", "stats").toBuilder().width(new Size("wide", null)).build()),
                        "not wide"),
                Arguments.of(column("c", part("p", "stats").toBuilder().height(new Size("tall", null)).build()),
                        "not tall"),
                Arguments.of(column("c", row("r", part("p", "stats").toBuilder().minWidth(-1).build())),
                        "minimum width"),
                Arguments.of(column("c", row("r")), "needs something"),
                Arguments.of(column("c", row("r", part("p", "stats")).toBuilder().frame("glow").build()),
                        "not glow"),
                Arguments.of(column("c", row("r", part("p", "stats")).toBuilder().gap("huge").build()), "not huge"),
                Arguments.of(column("c", row("r", part("p", "stats")).toBuilder().align("left").build()), "not left"),
                Arguments.of(column("c", row("r", part("p", "stats")).toBuilder().title("t".repeat(201)).build()),
                        "title"),
                Arguments.of(column("c", row("r", part("p", "stats")).toBuilder().name("n".repeat(41)).build()),
                        "name can be at most 40"),
                Arguments.of(column("c", part("p", "field:ras").toBuilder().label("x".repeat(41)).build()),
                        "display name can be at most 40"),
                Arguments.of(column("c", part("p", "value:Move").toBuilder().valueAlign("up").build()), "not up"),
                Arguments.of(SheetLayoutNode.box("c", "diagonal", List.of()), "not diagonal"),
                Arguments.of(column("c", text("t", " ")), "something to say"),
                Arguments.of(column("c", text("t", "x".repeat(201))), "at most 200"),
                Arguments.of(column("c", text("t", "Hi").toBuilder().style("shout").build()), "not shout"),
                Arguments.of(column("a", column("b", column("c", column("d", column("e", column("f",
                        column("g", part("p", "stats")))))))), "6 deep"),
                Arguments.of(column("c", many), "at most 150"),
                Arguments.of(column("c", SheetLayoutNode.builder().id("x").kind("grid").build()), "not grid"));
    }

    @ParameterizedTest
    @MethodSource("badLayouts")
    void aLayoutThatIsNotRightIsRefused(SheetLayoutNode layout, String why) {
        assertThatThrownBy(() -> saveFull(gm, sessionId, layout))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400").hasMessageContaining(why);
        assertThat(snapshots.snapshot(gm, sessionId).sheetLayout()).isNull();
    }

    @Test
    void aRenamedSkillGroupKeepsItsPlace() {
        saveFull(gm, sessionId, layout());
        List<CampaignSkillDto> list = new ArrayList<>(snapshots.snapshot(gm, sessionId).skills());
        CampaignSkillDto combat = list.getFirst();
        list.set(0, new CampaignSkillDto(combat.id(), "Fighting", true));

        RulesUpdate update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list));

        SheetLayoutNode moved = update.layout().sheetLayout().children().getFirst().children().get(1);
        assertThat(moved.id()).isEqualTo("cb");
        assertThat(moved.part()).isEqualTo("skills:Fighting");
        assertThat(moved.width()).isEqualTo(new Size(Size.FIXED, 240));
        assertThat(snapshots.snapshot(player, sessionId).sheetLayout()).isEqualTo(update.layout().sheetLayout());

        // A group the layout does not place changes nothing in it.
        list.set(2, new CampaignSkillDto(list.get(2).id(), "Learning", true));
        assertThat(campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list)).layout()).isNull();
    }

    @Test
    void theStatsKeepTheirOrder_asTheCampaignSpellsThem_withoutStatsItNoLongerHas() {
        List<String> abbreviations = snapshots.snapshot(gm, sessionId).stats().stream()
                .map(CampaignStatDto::abbreviation).toList();
        String first = abbreviations.getFirst();
        String last = abbreviations.getLast();

        SheetLayoutNode saved = saveFull(gm, sessionId, column("c",
                part("st", "stats").toBuilder().order(List.of(last.toLowerCase(), "LCK", first, last)).build(),
                part("hp", "hp").toBuilder().order(List.of(first)).build())).sheetLayout();

        assertThat(saved).isEqualTo(column("c", part("st", "stats").toBuilder().order(List.of(last, first)).build(),
                part("hp", "hp")));
        // The campaign's own order needs no order of the part's.
        assertThat(saveFull(gm, sessionId, column("c",
                part("st", "stats").toBuilder().order(abbreviations.subList(0, 2)).build())).sheetLayout())
                .isEqualTo(column("c", part("st", "stats")));
    }

    @Test
    void aStatWhoseAbbreviationChangesKeepsItsPlace_inTheOrderAndOnItsOwn() {
        List<CampaignStatDto> before = snapshots.snapshot(gm, sessionId).stats();
        CampaignStatDto last = before.getLast();
        saveFull(gm, sessionId, column("c",
                part("st", "stats").toBuilder().order(List.of(last.abbreviation())).build(),
                part("one", "stat:" + last.abbreviation())));
        List<CampaignStatDto> renamed = new ArrayList<>(before);
        renamed.set(renamed.size() - 1, new CampaignStatDto(last.id(), last.name(), "LUK"));
        List<CampaignStatDto> after = campaignStats.update(gm, sessionId,
                new UpdateCampaignStatsRequest(renamed, null, null, null)).stats();

        BoardEvent event = sheetLayouts.statsRenamed(sessionId, before, after);

        assertThat(event.sheetLayout()).isEqualTo(column("c",
                part("st", "stats").toBuilder().order(List.of("LUK")).build(), part("one", "stat:LUK")));
        assertThat(snapshots.snapshot(player, sessionId).sheetLayout()).isEqualTo(event.sheetLayout());
        assertThat(sheetLayouts.statsRenamed(sessionId, after, after)).isNull();
    }

    @Test
    void thePanelHasALayoutOfItsOwn_checkedOnItsOwn_andRenamesReachBoth() {
        SheetLayoutNode panel = column("p", row("r", part("hp", "hp"), part("str", "stat:STR")),
                part("cb", "skills:Combat"));

        BoardEvent event = sheetLayouts.update(gm, sessionId, layout(), panel);

        assertThat(event.sheetLayout()).isEqualTo(layout());
        assertThat(event.sheetPanelLayout()).isEqualTo(panel);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(snapshots.snapshot(player, sessionId).sheetPanelLayout()).isEqualTo(panel);
        // Each places its parts once, on its own; the panel needs no sections it leaves out.
        assertThatThrownBy(() -> sheetLayouts.update(gm, sessionId, null,
                column("p", part("a", "hp"), part("b", "hp"))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("hp twice");

        List<CampaignSkillDto> list = new ArrayList<>(snapshots.snapshot(gm, sessionId).skills());
        list.set(0, new CampaignSkillDto(list.getFirst().id(), "Fighting", true));
        RulesUpdate update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list));
        assertThat(update.layout().sheetPanelLayout().children().get(1).part()).isEqualTo("skills:Fighting");
        assertThat(update.layout().sheetLayout().children().getFirst().children().get(1).part())
                .isEqualTo("skills:Fighting");

        List<CampaignStatDto> before = snapshots.snapshot(gm, sessionId).stats();
        List<CampaignStatDto> renamed = new ArrayList<>(before);
        renamed.set(0, new CampaignStatDto(before.getFirst().id(), before.getFirst().name(), "MIG"));
        BoardEvent stats = sheetLayouts.statsRenamed(sessionId, before, campaignStats.update(gm, sessionId,
                new UpdateCampaignStatsRequest(renamed, null, null, null)).stats());
        assertThat(stats.sheetPanelLayout().children().getFirst().children().get(1).part()).isEqualTo("stat:MIG");
        assertThat(stats.sheetLayout().children().get(4).part()).isEqualTo("stat:MIG");
    }

    @Test
    void aPanelThatFollowsTheFullSheetIsNull() {
        assertThat(sheetLayouts.update(gm, sessionId, layout(), null).sheetPanelLayout()).isNull();
        assertThat(snapshots.snapshot(gm, sessionId).sheetPanelLayout()).isNull();
        assertThat(sheetLayouts.update(gm, sessionId, null, null).sheetLayout()).isNull();
        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void aDeletedCampaignsLayoutIsForgotten() {
        saveFull(gm, sessionId, layout());

        sessions.deleteCampaign(sessionId);

        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void aLayoutPlacesTheSheetFields_togetherOrOneByOne() {
        SheetLayoutNode saved = saveFull(gm, sessionId, column("sheet", part("f", "fields"), part("r", "field:ras")))
                .sheetLayout();

        assertThat(saved.children()).extracting(SheetLayoutNode::part).containsExactly("fields", "field:ras");
        assertThatThrownBy(() -> saveFull(gm, sessionId, column("sheet", part("r", "field:"))))
                .hasMessageContaining("no part field:");
    }

    @Test
    void theLayoutsAreStoredWithTheCampaign_andGoWithIt() {
        SheetLayoutNode panel = column("p", part("hp", "hp"));
        sheetLayouts.update(gm, sessionId, layout(), panel);

        GameSession stored = sessionRepository.findById(sessionId).orElseThrow();
        assertThat(stored.getSheetLayout()).isEqualTo(layout());
        assertThat(stored.getSheetPanelLayout()).isEqualTo(panel);
        // Read back from the database, not from memory.
        assertThat(store.find(sessionId)).contains(new SheetLayoutStore.Layouts(layout(), panel));

        sheetLayouts.update(gm, sessionId, null, null);
        assertThat(sessionRepository.findById(sessionId).orElseThrow().getSheetLayout()).isNull();
        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void savingTheLayoutsChangesNothingElseOfTheCampaign() {
        GameSession before = sessionRepository.findById(sessionId).orElseThrow();
        sql.clear();

        sheetLayouts.update(gm, sessionId, layout(), null);

        // The campaign's row, written once: nothing else.
        assertThat(sql.statements()).singleElement().asString().startsWith("insert into game_session ");
        GameSession after = sessionRepository.findById(sessionId).orElseThrow();
        assertThat(after.getRules()).isEqualTo(before.getRules());
        assertThat(after.getName()).isEqualTo(before.getName());
    }
}
