package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import org.junit.jupiter.api.Nested;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetExperienceRequest;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.WeaponDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.dto.WoundDto;
import se.eris.rrpg.remoterpg.dto.WoundDto.Level;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.SheetArchive;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** The campaign's stats, and the PC/NPC sheets: who sees them, uploads, current HP, and wounds on the tokens. */
@ApplicationTest
class CharacterSheetTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    SheetArchive sheetArchive;
    @Autowired
    MapService maps;
    @Autowired
    UndoService undo;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    CharacterSheetRepository sheetRows;
    @Autowired
    PlayerFilter filter;
    @Autowired
    se.eris.rrpg.remoterpg.service.GeneratorService generator;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID mapId;
    UUID hero;
    UUID orc;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Sheets", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
        otherPlayer = made.join(members, "Bob");
        hero = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null)).token().id();
    }

    private static <V> Map<String, V> map(Object... keysAndValues) {
        Map<String, V> map = new LinkedHashMap<>();
        for (int i = 0; i < keysAndValues.length; i += 2) {
            @SuppressWarnings("unchecked") V value = (V) keysAndValues[i + 1];
            map.put((String) keysAndValues[i], value);
        }
        return map;
    }

    private static SheetInput orcSheet(int headHp) {
        return Dtos.sheetInput(map("STR", 13, "con", 14), map("Broadsword", 75, "Dodge", 30),
                new SheetInput.Hp(15, map("Head", headHp, "Chest", 6)));
    }

    private void trackHitPoints(boolean totalHpUsed, boolean hitLocationsUsed) {
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, totalHpUsed, hitLocationsUsed, 20,
                Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations()));
        sheets.refreshWounds(sessionId);
    }

    private UUID locationId(String name) {
        return Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations().stream()
                .filter(l -> l.name().equals(name)).findFirst().orElseThrow().id();
    }

    private TokenDto token(UUID tokenId) {
        return board(snapshots, gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }

    @Test
    void aNewCampaignHasTheDefaultStats() {
        assertThat(board(snapshots, player, sessionId).stats()).extracting(CampaignStatDto::abbreviation)
                .containsExactly("STR", "AGI", "CON", "SIZ", "INT", "POW", "CHA");
        assertThat(board(snapshots, gm, sessionId).stats()).extracting(CampaignStatDto::name)
                .containsExactly("Strength", "Agility", "Constitution", "Size", "Intelligence", "Power", "Charisma");
    }

    @Test
    void theGmUploadsASheetMatchingStatsAndLocationsIgnoringCase() {
        CharacterSheets.Change change = sheets.replace(gm, sessionId, orc, orcSheet(5));

        CharacterSheetDto sheet = change.sheet().sheet();
        assertThat(change.sheet().type()).isEqualTo(EventType.SHEET_CHANGED);
        assertThat(filter.forPlayers(change.sheet())).isNull();
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        assertThat(sheet.stats()).containsExactly(Dtos.sheetStatValue(stats.get(0).id(), 13),
                Dtos.sheetStatValue(stats.get(2).id(), 14));
        assertThat(sheet.skills()).extracting(CharacterSheetDto.Skill::name).containsExactly("Broadsword", "Dodge");
        assertThat(sheet.total()).isEqualTo(new CharacterSheetDto.Hp(15, 15));
        assertThat(sheet.locations()).containsExactly(
                new CharacterSheetDto.LocationHp(locationId("Chest"), 6, 6),
                new CharacterSheetDto.LocationHp(locationId("Head"), 5, 5));
        assertThat(sheet.tokenIds()).containsExactly(orc);
        assertThat(change.owners()).isEmpty();
        assertThat(sheets.get(gm, sessionId, orc)).isEqualTo(sheet);
    }

    @Test
    void playersSeeAndUploadOnlyTheSheetsOfThePcsTheyControl() {
        CharacterSheets.Change change = sheets.replace(player, sessionId, hero, orcSheet(4));
        assertThat(change.owners()).containsExactly(player.participantId());
        assertThat(sheets.get(player, sessionId, hero).total().max()).isEqualTo(15);

        refused(() -> sheets.get(otherPlayer, sessionId, hero), HttpStatus.FORBIDDEN, "PCs you control");
        refused(() -> sheets.get(player, sessionId, orc), HttpStatus.FORBIDDEN, "PCs you control");
        refused(() -> sheets.replace(otherPlayer, sessionId, hero, orcSheet(4)),
                HttpStatus.FORBIDDEN, "PCs you control");
    }

    @Test
    void theGmListsEverySheetAndPlayersThoseOfThePcsTheyControl() {
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        sheets.replace(gm, sessionId, hero, orcSheet(4));

        assertThat(sheets.visible(gm, sessionId)).extracting(CharacterSheetDto::tokenIds)
                .containsExactlyInAnyOrder(List.of(orc), List.of(hero));
        assertThat(sheets.visible(player, sessionId)).extracting(CharacterSheetDto::tokenIds)
                .containsExactly(List.of(hero));
        assertThat(sheets.visible(player, sessionId).getFirst()).isEqualTo(sheets.get(player, sessionId, hero));
        assertThat(sheets.visible(otherPlayer, sessionId)).isEmpty();
        ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        refused(() -> sheets.visible(stranger, sessionId), HttpStatus.FORBIDDEN, "Not a participant");
    }

    @Test
    void unknownNamesBadValuesAndRepeatedNamesAreLeftOut() {
        Map<String, Integer> stats = new LinkedHashMap<>();
        stats.put("STR", 1);
        stats.put("LUCK", 2);
        stats.put("CON", 1000);
        stats.put("POW", null);
        stats.put("str", 5);
        Map<String, Integer> skills = new LinkedHashMap<>();
        skills.put("Dodge", 1);
        skills.put("dodge", 2);
        skills.put(" ", 3);
        skills.put("Climb", -1);
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, orc, Dtos.sheetInput(stats, skills,
                new SheetInput.Hp(-3, map("Tail", 3, "Head", 4)))).sheet().sheet();

        UUID str = board(snapshots, gm, sessionId).stats().getFirst().id();
        assertThat(sheet.stats()).containsExactly(Dtos.sheetStatValue(str, 1));
        assertThat(sheet.skills()).containsExactly(Dtos.sheetSkill("Dodge", 1, 0));
        assertThat(sheet.total()).isNull();
        assertThat(sheet.locations()).containsExactly(new CharacterSheetDto.LocationHp(locationId("Head"), 4, 4));
    }

    @Test
    void sheetsReferToHitLocationsByNumberSoRenamingKeepsTheirHp() {
        UUID head = locationId("Head");
        int headNumber = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations().stream()
                .filter(l -> l.id().equals(head)).findFirst().orElseThrow().number();
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, orc, Dtos.sheetInput(null, null,
                new SheetInput.Hp(null, map(String.valueOf(headNumber), 5, "chest", 6, "99", 3)))).sheet().sheet();
        assertThat(sheet.locations()).containsExactlyInAnyOrder(new CharacterSheetDto.LocationHp(head, 5, 5),
                new CharacterSheetDto.LocationHp(locationId("Chest"), 6, 6));

        List<HitLocationDto> renamed = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints())

                .locations().stream()
                .map(l -> l.id().equals(head) ? new HitLocationDto(l.id(), "Skull", l.rolls(), l.box())
                        : l).toList();
        hitLocations.update(gm, sessionId, Dtos.hitPoints(false, true, true, 20, renamed));
        assertThat(sheetArchive.archived(sessionId).getFirst().locations())
                .contains(Dtos.archiveLocationHpEntry("Skull", 5, 5, headNumber));
    }

    @Test
    void currentHpIsKeptAndCappedAtTheNewMaxOnUpload() {
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(locationId("Head"), 4));
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(locationId("Chest"), -2));
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10));

        SheetInput smaller = Dtos.sheetInput(null, null,
                new SheetInput.Hp(8, map("Head", 3, "Chest", 7, "Abdomen", 5)));
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, orc, smaller).sheet().sheet();

        assertThat(sheet.total()).isEqualTo(new CharacterSheetDto.Hp(8, 8));
        assertThat(sheet.locations()).containsExactly(
                new CharacterSheetDto.LocationHp(locationId("Abdomen"), 5, 5),
                new CharacterSheetDto.LocationHp(locationId("Chest"), 7, -2),
                new CharacterSheetDto.LocationHp(locationId("Head"), 3, 3));
        refused(() -> sheets.setCurrentHp(gm, sessionId, orc,
                new SetCurrentHpRequest(locationId("Head"), 4)), HttpStatus.BAD_REQUEST, "from -999 to 3");
    }

    /** HP, experience and stat modifiers change a sheet there is: a character without one has nothing to change. */
    @Test
    void aCharacterWithoutASheetHasNoHpExperienceOrModifierToSet() {
        UUID str = board(snapshots, gm, sessionId).stats().getFirst().id();

        refused(() -> sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 4)),
                HttpStatus.BAD_REQUEST, "The character has no sheet");
        refused(() -> sheets.setExperience(gm, sessionId, orc, Dtos.setExperience("Dodge", 2)),
                HttpStatus.BAD_REQUEST, "The character has no sheet");
        refused(() -> sheets.setStatModifier(player, sessionId, hero, new SetStatModifierRequest(str, -4)),
                HttpStatus.BAD_REQUEST, "The character has no sheet");
    }

    @Test
    void statModifiersStayInRangeAndAreKeptOnUpload() {
        sheets.replace(gm, sessionId, hero, orcSheet(5));
        UUID str = board(snapshots, gm, sessionId).stats().getFirst().id();
        UUID agi = board(snapshots, gm, sessionId).stats().get(1).id();

        CharacterSheets.Change change = sheets.setStatModifier(player, sessionId, hero,
                new SetStatModifierRequest(str, -4));
        assertThat(change.sheet().sheet().stats().getFirst()).isEqualTo(new CharacterSheetDto.StatValue(str, 13, -4));
        assertThat(change.playerSheet().sheet().stats().getFirst().modifier()).isEqualTo(-4);
        refused(() -> sheets.setStatModifier(player, sessionId, hero, new SetStatModifierRequest(str, -14)),
                HttpStatus.BAD_REQUEST, "from 0 to 999");
        refused(() -> sheets.setStatModifier(player, sessionId, hero, new SetStatModifierRequest(agi, 1)),
                HttpStatus.BAD_REQUEST, "no value for that stat");
        refused(() -> sheets.setStatModifier(otherPlayer, sessionId, hero,
                new SetStatModifierRequest(str, 1)), HttpStatus.FORBIDDEN, "PCs you control");

        CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(map("STR", 3, "CON", 14), null,
                null)).sheet().sheet();
        assertThat(sheet.stats()).extracting(CharacterSheetDto.StatValue::value, CharacterSheetDto.StatValue::modifier)
                .containsExactly(tuple(3, -3), tuple(14, 0));
        assertThat(sheets.setStatModifier(gm, sessionId, hero, new SetStatModifierRequest(str, 0)).sheet().sheet()
                .stats().getFirst().modifier()).isZero();
    }

    @Nested
    class SheetFields {

        private final se.eris.rrpg.remoterpg.domain.SheetField race = new se.eris.rrpg.remoterpg.domain.SheetField(
                "ras", "Ras", List.of("Alv", "Dvärg", "Människa"));
        private final se.eris.rrpg.remoterpg.domain.SheetField title = new se.eris.rrpg.remoterpg.domain.SheetField(
                "titel", null, null);

        private BoardEvent saveFields(se.eris.rrpg.remoterpg.domain.SheetField... fields) {
            List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
            return campaignStats.update(gm, sessionId,
                    new UpdateCampaignStatsRequest(stats, null, null, null, List.of(fields)), null);
        }

        private SheetInput withFields(Map<String, String> fields) {
            SheetInput sheet = orcSheet(5);
            return new SheetInput(sheet.stats(), sheet.skills(), sheet.hp(), null, null, null, null, null, fields);
        }

        @Test
        void theGmDefinesThemWithTheStats_andEverybodyHearsOfThem() {
            BoardEvent event = saveFields(race, title);

            assertThat(event.fields()).containsExactly(race, title);
            assertThat(filter.forPlayers(event).fields()).containsExactly(race, title);
            assertThat(board(snapshots, player, sessionId).fields()).containsExactly(race, title);
            // null leaves them as they are
            campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(
                    board(snapshots, gm, sessionId).stats(), null, null, null), null);
            assertThat(board(snapshots, gm, sessionId).fields()).containsExactly(race, title);
        }

        @org.junit.jupiter.params.ParameterizedTest
        @org.junit.jupiter.params.provider.CsvSource({"1ras, is a letter", "my race, is a letter",
                "STR, has the name of a stat", "str, has the name of a stat", "abcdefghijklmnopqrstu, is a letter"})
        void aKeyIsAVariableNameThatNoStatHas(String key, String why) {
            refused(() -> saveFields(new se.eris.rrpg.remoterpg.domain.SheetField(key, null, null)),
                    HttpStatus.BAD_REQUEST, why);
        }

        @Test
        void twoFieldsOfOneKey_orAChoiceTwice_areRefused() {
            assertThatThrownBy(() -> saveFields(race, new se.eris.rrpg.remoterpg.domain.SheetField("RAS", null, null)))
                    .hasMessageContaining("two attributes called RAS");
            assertThatThrownBy(() -> saveFields(new se.eris.rrpg.remoterpg.domain.SheetField("ras", null,
                    List.of("Alv", "alv")))).hasMessageContaining("alv is a choice twice");
        }

        @Test
        void aSheetKeepsTheValuesOfTheCampaignsFields_asTheCampaignWritesThem() {
            saveFields(race, title);

            CharacterSheetDto sheet = sheets.replace(gm, sessionId, orc, withFields(map("RAS", "dvärg",
                    "titel", "  Hövding  ", "yrke", "Krigare"))).sheet().sheet();

            assertThat(sheet.fields()).isEqualTo(map("ras", "Dvärg", "titel", "Hövding"));
            // a value that is no choice, or too long, is left out
            CharacterSheetDto other = sheets.replace(gm, sessionId, orc, withFields(map("ras", "Troll",
                    "titel", "x".repeat(41)))).sheet().sheet();
            assertThat(other.fields()).isEmpty();
            // a sheet saved without fields keeps its own
            sheets.replace(gm, sessionId, orc, withFields(map("ras", "Alv")));
            assertThat(sheets.replace(gm, sessionId, orc, orcSheet(5)).sheet().sheet().fields())
                    .isEqualTo(map("ras", "Alv"));
        }

        @Test
        void aNumberIsKeptAsWritten_andWhatIsNoNumberIsLeftOut() {
            saveFields(number("syn"), number("lukt", "+1", "+2"), new se.eris.rrpg.remoterpg.domain.SheetField(
                    "hand", null, List.of("höger", "dubbelhänt")));

            assertThat(sheets.replace(gm, sessionId, orc, withFields(map("syn", "+2", "lukt", "2", "hand", "HÖGER")))
                    .sheet().sheet().fields()).isEqualTo(map("syn", "+2", "lukt", "+2", "hand", "höger"));
            assertThat(sheets.replace(gm, sessionId, orc, withFields(map("syn", "bra", "lukt", "3", "hand", "fot")))
                    .sheet().sheet().fields()).isEmpty();
            for (String odd : List.of("NaN", "1e3", "0x1", "2d", "+", "1.", "- 2")) {
                assertThat(sheets.replace(gm, sessionId, orc, withFields(map("syn", odd))).sheet().sheet().fields())
                        .as(odd).isEmpty();
            }
        }

        @Test
        void theChoicesOfANumberAreNumbers_eachOnceByValue() {
            assertThatThrownBy(() -> saveFields(number("syn", "bra")))
                    .hasMessageContaining("the choice bra is not a number");
            assertThatThrownBy(() -> saveFields(number("syn", "2", "+2")))
                    .hasMessageContaining("+2 is a choice twice");
            assertThat(saveFields(number("syn", "-1", "+1")).fields()).containsExactly(number("syn", "-1", "+1"));
        }

        @Test
        void aTextThatIsNoNumberGoesWhenItsAttributeBecomesOne_andComesBack() {
            saveFields(title);
            sheets.replace(gm, sessionId, orc, withFields(map("titel", "Hövding")));

            saveFields(number("titel"));
            sheets.refreshSheets(sessionId);
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEmpty();

            saveFields(title);
            sheets.refreshSheets(sessionId);
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEqualTo(map("titel", "Hövding"));
        }

        /** As the GM's page saves the stats: the sheets are matched to them in the same go, to be sent. */
        @Test
        void savingTheStatsWithTheSheetsMatchesEverySheetAtOnce() {
            saveFields(title);
            sheets.replace(gm, sessionId, orc, withFields(map("titel", "Hövding")));
            List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();

            RulesUpdate update = campaignStats.updateWithSheets(gm, sessionId,
                    new UpdateCampaignStatsRequest(stats, null, null, null, List.of(number("titel"))), null);

            assertThat(sheets.get(gm, sessionId, orc).fields()).isEmpty();
            assertThat(update.sheets()).isNotEmpty();
            assertThat(update.layout()).isNull(); // no stat was renamed
        }

        @Test
        void aDerivedValueInNoSectionCalculatesWithANumber_andIsSentAndFilledIn() {
            List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
            campaignStats.update(gm, sessionId, new UpdateCampaignStatsRequest(stats, null,
                    List.of(new DerivedValue("bonus", DerivedValue.NO_SECTION, "1 + ($syn ?? 0)")), null,
                    List.of(number("syn"))), null);
            SheetInput sheet = orcSheet(5);

            BoardEvent token = sheets.replace(gm, sessionId, orc, new SheetInput(sheet.stats(), sheet.skills(),
                    sheet.hp(), null, null, null, List.of(Dtos.sheetInputGear("Axe", null, null, null, null, null,
                    "1D8+{bonus}", null, null)), null, map("syn", "+2"))).tokens().getFirst();

            assertThat(sheets.get(gm, sessionId, orc).values()).containsExactly(
                    new CharacterSheetDto.Value("bonus", "none", "3", null));
            assertThat(token.token().weapons().getFirst().damage()).isEqualTo("1D8+3");
        }

        private se.eris.rrpg.remoterpg.domain.SheetField number(String key, String... choices) {
            return new se.eris.rrpg.remoterpg.domain.SheetField(key, null, List.of(choices),
                    se.eris.rrpg.remoterpg.domain.SheetField.Type.NUMBER);
        }

        @Test
        void aPlayerSetsTheFieldsOfTheirOwnPc() {
            saveFields(race);

            assertThat(sheets.replace(player, sessionId, hero, withFields(map("ras", "Alv"))).sheet().sheet().fields())
                    .isEqualTo(map("ras", "Alv"));
        }

        @Test
        void aValueComesBackWhenItsChoiceDoes_andGoesWithIt() {
            saveFields(race);
            sheets.replace(gm, sessionId, orc, withFields(map("ras", "Alv")));

            saveFields(new se.eris.rrpg.remoterpg.domain.SheetField("ras", "Ras", List.of("Dvärg")));
            sheets.refreshSheets(sessionId);
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEmpty();

            saveFields(race);
            sheets.refreshSheets(sessionId);
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEqualTo(map("ras", "Alv"));
        }

        @Test
        void derivedValuesReadTheFields_andTheFieldsTheyReadMustBeThere() {
            List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
            DerivedValue greeting = new DerivedValue("Hälsning", "stats", "'Hej ' + ($ras ?? 'främling')");
            campaignStats.update(gm, sessionId,
                    new UpdateCampaignStatsRequest(stats, null, List.of(greeting), null, List.of(race)), null);

            assertThat(sheets.replace(gm, sessionId, orc, withFields(map("ras", "Alv"))).sheet().sheet().values())
                    .extracting(CharacterSheetDto.Value::value).containsExactly("Hej Alv");
            assertThat(sheets.replace(gm, sessionId, hero, orcSheet(5)).sheet().sheet().values())
                    .extracting(CharacterSheetDto.Value::value).containsExactly("Hej främling");
            // taking the field away while a derived value reads it is refused
            assertThatThrownBy(() -> saveFields()).hasMessageContaining("there is no stat or attribute ras");
        }

        @Test
        void theSkillsAndTheFieldsAreKeptTogether_changingOneKeepsTheOther() {
            saveFields(race);
            sheets.replace(gm, sessionId, orc, withFields(map("ras", "Alv"))); // Broadsword 75, Dodge 30

            sheets.setExperience(gm, sessionId, orc, Dtos.setExperience("Dodge", 2)); // the GM's is held
            CharacterSheet row = sheetRows.findById(sheets.get(gm, sessionId, orc).characterId()).orElseThrow();
            assertThat(row.getData().fields()).isEqualTo(map("ras", "Alv"));
            assertThat(row.getData().skills()).extracting(se.eris.rrpg.remoterpg.domain.SkillValue::name,
                            se.eris.rrpg.remoterpg.domain.SkillValue::heldExperience)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple("Broadsword", 0),
                            org.assertj.core.groups.Tuple.tuple("Dodge", 2));

            sheets.replace(gm, sessionId, orc, withFields(map("ras", "Dvärg")));
            assertThat(sheets.get(gm, sessionId, orc).skills()).extracting(CharacterSheetDto.Skill::name)
                    .containsExactly("Broadsword", "Dodge");
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEqualTo(map("ras", "Dvärg"));
        }

        @Test
        void aSheetSavedBeforeFieldsHasNone() {
            sheets.replace(gm, sessionId, orc, orcSheet(5));
            CharacterSheet row = sheetRows.findBySessionId(sessionId).getFirst();
            assertThat(row.getData().fields()).isEmpty();
            assertThat(sheets.get(gm, sessionId, orc).fields()).isEmpty();
        }
    }

    @Test
    void theStatModifierStyleIsSavedWithTheStatsAndSentToEverybody() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        assertThat(board(snapshots, player, sessionId).statModifierStyle()).isEqualTo(StatModifierStyle.CHEVRON);

        BoardEvent event = campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, StatModifierStyle.STRUCK, null, null), null);
        assertThat(event.statModifierStyle()).isEqualTo(StatModifierStyle.STRUCK);
        assertThat(filter.forPlayers(event).statModifierStyle()).isEqualTo(StatModifierStyle.STRUCK);
        assertThat(board(snapshots, player, sessionId).statModifierStyle()).isEqualTo(StatModifierStyle.STRUCK);

        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, null, null), null);
        assertThat(board(snapshots, gm, sessionId).statModifierStyle()).isEqualTo(StatModifierStyle.STRUCK);
    }

    @Test
    void derivedValuesAreWorkedOutFromTheStatsAsTheSheetShowsThemNow() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        UUID str = stats.getFirst().id();
        DerivedValue bonus = new DerivedValue("Damage bonus", "weapons", "$STR + $CON > 25 ? '+1D4' : '-'");
        BoardEvent event = campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, List.of(bonus), null), null);
        assertThat(event.derivedValues()).containsExactly(bonus);
        assertThat(filter.forPlayers(event).derivedValues()).containsExactly(bonus);
        assertThat(board(snapshots, player, sessionId).derivedValues()).containsExactly(bonus);

        sheets.replace(gm, sessionId, hero, orcSheet(5)); // STR 13 + CON 14
        assertThat(sheets.get(player, sessionId, hero).values())
                .containsExactly(new CharacterSheetDto.Value("Damage bonus", "weapons", "+1D4", null));

        CharacterSheets.Change lowered = sheets.setStatModifier(player, sessionId, hero,
                new SetStatModifierRequest(str, -4));
        assertThat(lowered.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("-");
        assertThat(lowered.playerSheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("-");

        CharacterSheets.Change belted = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, null, null,
                List.of(new GearDto(null, "Belt", null, null, List.of(new GearEffects.StatChange(str, 5)), null))));
        assertThat(belted.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+1D4");
        UUID belt = belted.sheet().sheet().gear().getFirst().id();
        assertThat(sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, belt, false)).sheet().sheet()
                .values()).extracting(CharacterSheetDto.Value::value).containsExactly("-");

        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, null, null), null);
        assertThat(board(snapshots, gm, sessionId).derivedValues()).as("kept without derived values in the request")
                .containsExactly(bonus);
    }

    @Test
    void aChangedFormulaIsSentWithTheSheets() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        sheets.replace(gm, sessionId, hero, orcSheet(5));
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null,
                List.of(new DerivedValue(" Might ", "stats", " $STR * 2 ")), null), null);

        List<CharacterSheets.Change> changes = sheets.refreshSheets(sessionId);

        assertThat(changes.getFirst().sheet().sheet().values())
                .containsExactly(new CharacterSheetDto.Value("Might", "stats", "26", null));
        assertThat(board(snapshots, gm, sessionId).derivedValues())
                .containsExactly(new DerivedValue("Might", "stats", "$STR * 2"));
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(), null), null);
        assertThat(sheets.get(gm, sessionId, hero).values()).isEmpty();
    }

    @Test
    void aSheetWithoutAStatAFormulaReadsShowsTheProblem() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null,
                List.of(new DerivedValue("Wits", "skills", "$INT + 1")), null), null);
        sheets.replace(gm, sessionId, hero, orcSheet(5));

        CharacterSheetDto.Value wits = sheets.get(gm, sessionId, hero).values().getFirst();
        assertThat(wits.value()).isNull();
        assertThat(wits.error()).contains("INT");
    }

    @Test
    void changedTablesOfTheLinkedProjectGiveTheSheetsAndTheirTokenWeaponsTheNewValues() {
        String owner = "tables-" + UUID.randomUUID() + "@example.com";
        UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Rules", "", false)).id();
        UUID other = generator.create(gm, owner, new GeneratorProjectRequest("Other", "", false)).id();
        java.util.function.Function<String, Map<String, byte[]>> bonus = result -> Map.of("bonus.json5", """
                {table: {name: 'bonus', type: 'range', value: '$value', entries: [{range: '*-*', result: '%s'}]}}"""
                .formatted(result).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        generator.upload(gm, owner, project, bonus.apply("+T2"), false);
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(),
                null, List.of(new DerivedValue("sb", "weapons", "' sb: ' + $[bonus value=$STR]")), List.of(project)), owner);
        CharacterSheets.Change before = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(map("STR", 13), null,
                null, null, null, null,
                List.of(Dtos.sheetInputGear("Axe", null, null, null, null, null, "1D8{sb}", 10, null)), null));
        assertThat(before.tokens().getFirst().token().weapons()).extracting(WeaponDto::damage)
                .containsExactly("1D8 sb: +T2");

        generator.upload(gm, owner, project, bonus.apply("+T4"), true);

        assertThat(sheets.refreshForTables(other, _ -> { }, _ -> { })).isEmpty();
        assertThat(sheets.refreshForTables(project, _ -> { }, _ -> { })).singleElement().satisfies(change -> {
            assertThat(change.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                    .containsExactly(" sb: +T4");
            assertThat(change.tokens().getFirst().token().weapons()).extracting(WeaponDto::damage)
                    .containsExactly("1D8 sb: +T4");
        });
    }

    /** One campaign it fails for keeps none of the others from theirs, and only the first fills the log. */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void changedTablesReachEveryCampaign_alsoWhenOneFails(CapturedOutput output) {
        String owner = "tables-" + UUID.randomUUID() + "@example.com";
        UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Rules", "", false)).id();
        generator.upload(gm, owner, project, Map.of("bonus.json5", """
                {table: {name: 'bonus', type: 'range', value: '$value', entries: [{range: '*-*', result: '+T2'}]}}"""
                .getBytes(java.nio.charset.StandardCharsets.UTF_8)), false);
        SessionInfo second = sessions.create(new CreateSessionRequest("Second", "Greta"), null);
        ParticipantPrincipal hers = new ParticipantPrincipal(second.participantId(), second.sessionId(), Role.GM);
        List<DerivedValue> values = List.of(new DerivedValue("sb", "weapons", "$[bonus value=1]"));
        for (ParticipantPrincipal one : List.of(gm, hers)) {
            campaignStats.update(one, one.sessionId(), Dtos.updateCampaignStats(
                    board(snapshots, one, one.sessionId()).stats(), null, values, List.of(project)), owner);
        }
        UUID herMap = board(snapshots, hers, hers.sessionId()).maps().getFirst().id();
        UUID herHero = tokenCommands.addToken(hers, hers.sessionId(), herMap,
                Dtos.addToken(TokenType.PC, "Hera", null, 35, 35, "#ff0000", null, null)).token().id();
        sheets.replace(gm, sessionId, hero, orcSheet(5));
        sheets.replace(hers, hers.sessionId(), herHero, orcSheet(5));
        List<UUID> asked = new ArrayList<>();

        List<CharacterSheets.Change> sent = sheets.refreshForTables(project, change -> {
            asked.add(change.sessionId());
            if (asked.size() == 1) {
                throw new IllegalStateException("broker");
            }
        }, _ -> { });

        assertThat(asked).containsExactlyInAnyOrder(sessionId, hers.sessionId());
        assertThat(sent).hasSize(1);

        assertThat(sheets.refreshForTables(project, _ -> {
            throw new IllegalStateException("away");
        }, _ -> { })).isEmpty();

        assertThat(output.getAll().lines().filter(line -> line.contains("were not sent again"))).hasSize(3);
        assertThat(output.getAll().lines().filter("java.lang.IllegalStateException: away"::equals)).hasSize(1);
    }

    @Test
    void derivedValuesRollOnTheTablesOfTheLinkedProject() {
        String owner = "gm@example.com";
        UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Rules", "", false)).id();
        generator.upload(gm, owner, project, Map.of("bonus.json5", """
                {table: {name: 'bonus', type: 'range', value: '$value', entries: [
                  {range: '*-25', result: '-'},
                  {range: '26-*', result: '+${floor(($value - 16) / 10)}D4'},
                ]}}""".getBytes(java.nio.charset.StandardCharsets.UTF_8)), false);
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        DerivedValue bonus = new DerivedValue("Damage bonus", "weapons", "$[bonus value=$STR+$CON]");

        BoardEvent event = campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, List.of(bonus), List.of(project)), owner);

        assertThat(event.tablesProjectIds()).containsExactly(project);
        assertThat(board(snapshots, gm, sessionId).tablesProjectIds()).containsExactly(project);
        sheets.replace(gm, sessionId, hero, orcSheet(5)); // STR 13 + CON 14
        assertThat(sheets.get(player, sessionId, hero).values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+1D4");
        assertThat(sheets.setStatModifier(player, sessionId, hero, new SetStatModifierRequest(stats.getFirst().id(),
                -2)).sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("-");

        // saving the stats alone keeps the link, also for a GM who cannot read the project
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, null, null), null);
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(bonus), List.of(project)),
                "someone@else.com");
        assertThat(board(snapshots, gm, sessionId).tablesProjectIds()).containsExactly(project);

        // Unlinked while a formula rolls on it.
        refused(() -> campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, List.of(bonus), null), owner),
                HttpStatus.BAD_REQUEST, "no tables project");
        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null,
                List.of(new DerivedValue("X", "stats", "$[missing]")), List.of(project)), owner),
                HttpStatus.BAD_REQUEST, "has no table missing");

        generator.delete(gm, owner, project);
        assertThat(sheets.get(gm, sessionId, hero).values()).extracting(CharacterSheetDto.Value::error)
                .containsExactly("The tables project is gone");
    }

    @Test
    void derivedValuesRollOnTheTablesOfSeveralProjectsTheOneHighestUpWinningANameTheyShare() {
        String owner = "tables-" + UUID.randomUUID() + "@example.com";
        String table = "{table: {name: '%s', type: 'range', value: '$value', entries: [{range: '*-*', result: '%s'}]}}";
        java.util.function.BiFunction<String, Map<String, String>, UUID> project = (name, results) -> {
            UUID id = generator.create(gm, owner, new GeneratorProjectRequest(name, "", false)).id();
            Map<String, byte[]> files = new java.util.LinkedHashMap<>();
            results.forEach((tableName, result) -> files.put(tableName + ".json5",
                    table.formatted(tableName, result).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            generator.upload(gm, owner, id, files, false);
            return id;
        };
        UUID rules = project.apply("Rules", Map.of("bonus", "rules"));
        UUID house = project.apply("House rules", Map.of("bonus", "house", "extra", "extra"));
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        List<DerivedValue> values = List.of(new DerivedValue("Both", "stats", "$[bonus value=1] + ' ' + $[extra value=1]"));
        sheets.replace(gm, sessionId, hero, orcSheet(5));

        // The table extra is only in the other project.
        refused(() -> campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, values, List.of(rules)), owner),
                HttpStatus.BAD_REQUEST, "has no table extra");
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, values, List.of(house, rules)),
                owner);
        assertThat(board(snapshots, gm, sessionId).tablesProjectIds()).containsExactly(house, rules);
        assertThat(sheets.get(gm, sessionId, hero).values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("house extra");

        BoardEvent reordered = campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, values, List.of(rules, house)), owner);
        assertThat(reordered.tablesProjectIds()).containsExactly(rules, house);
        assertThat(sheets.get(gm, sessionId, hero).values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("rules extra");
        assertThat(sheets.refreshForTables(house, _ -> { }, _ -> { })).hasSize(1);

        refused(() -> campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, values, List.of(rules, house, rules)), owner),
                HttpStatus.BAD_REQUEST, "listed once");
    }

    @Test
    void onlyAProjectTheGmCanReadCanBeLinked() {
        UUID mine = generator.create(gm, "other@example.com", new GeneratorProjectRequest("Theirs", "", false)).id();
        UUID shared = generator.create(gm, "other@example.com", new GeneratorProjectRequest("Shared", "", true)).id();
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();

        refused(() -> campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, List.of(), List.of(mine)), "gm@example.com"),
                HttpStatus.BAD_REQUEST, "No such tables project");
        refused(() -> campaignStats.update(gm, sessionId,
                Dtos.updateCampaignStats(stats, null, List.of(), List.of(UUID.randomUUID())), "gm@example.com"),
                HttpStatus.BAD_REQUEST, "No such tables project");
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(), List.of(shared)),
                "gm@example.com");
        assertThat(board(snapshots, gm, sessionId).tablesProjectIds()).containsExactly(shared);
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(), null), null);
        assertThat(board(snapshots, gm, sessionId).tablesProjectIds()).isEmpty();
    }

    @Test
    void badDerivedValuesAreRefused() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();

        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null,
                List.of(new DerivedValue("Bonus", "weapons", "$STY + 1")), null), null),
                HttpStatus.BAD_REQUEST, "there is no stat STY");
        // A stat removed in the same save.
        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(
                stats.subList(1, stats.size()), null, List.of(new DerivedValue("Bonus", "weapons", "$STR")), null),
                null), HttpStatus.BAD_REQUEST, "there is no stat STR");
        refused(() -> campaignStats.update(player, sessionId, Dtos.updateCampaignStats(stats, null,
                List.of(new DerivedValue("Bonus", "weapons", "$STR")), null), null),
                HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(board(snapshots, gm, sessionId).derivedValues()).isEmpty();
    }

    @Test
    void removingOrRenamingAStatTheKeptDerivedValuesRead_isRefused() {
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        DerivedValue bonus = new DerivedValue("Bonus", "weapons", "$STR + 1");
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, List.of(bonus), null), null);
        CampaignStatDto str = stats.getFirst();
        List<CampaignStatDto> renamed = new ArrayList<>(stats);
        renamed.set(0, new CampaignStatDto(str.id(), str.name(), "STY"));

        // STR removed.
        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(
                stats.subList(1, stats.size()), null, null, null), null),
                HttpStatus.BAD_REQUEST, "there is no stat STR");
        // STR renamed.
        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(renamed, null,
                null, null), null), HttpStatus.BAD_REQUEST, "there is no stat STR");
        assertThat(board(snapshots, gm, sessionId).stats()).isEqualTo(stats);
        assertThat(board(snapshots, gm, sessionId).derivedValues()).containsExactly(bonus);
    }

    @Test
    void theSheetsAreSentAgainAsTheyReadAfterTheSettingsChange() {
        sheets.replace(gm, sessionId, hero, orcSheet(5));
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats.subList(1, stats.size()), null, null, null),
                null);
        trackHitPoints(true, false);

        List<CharacterSheets.Change> changes = sheets.refreshSheets(sessionId);

        assertThat(changes).hasSize(1);
        CharacterSheets.Change change = changes.getFirst();
        assertThat(change.owners()).containsExactly(player.participantId());
        assertThat(change.sheet().sheet().stats()).extracting(CharacterSheetDto.StatValue::statId)
                .containsExactly(stats.get(2).id()); // STR went with its stat, CON stays
        assertThat(change.sheet().sheet()).isEqualTo(sheets.get(gm, sessionId, hero));
        assertThat(change.playerSheet().sheet()).isEqualTo(sheets.get(player, sessionId, hero));
    }

    @Test
    void statsTheCampaignGetsLaterAreTakenFromTheSheetFileWithTheCurrentHpExperienceAndGearKept() {
        SheetInput file = Dtos.sheetInput(map("STR", 13, "LUCK", 15), map("Dodge", 30),
                new SheetInput.Hp(15, map("Head", 5)), null, null,
                List.of(Dtos.sheetInputGear("Charm", true, null, null, map("LUCK", 2), null)));
        sheets.replace(gm, sessionId, hero, file);
        sheets.setCurrentHp(gm, sessionId, hero, new SetCurrentHpRequest(locationId("Head"), 2));
        sheets.setExperience(player, sessionId, hero, new SetExperienceRequest("Dodge", 3, null));
        UUID str = board(snapshots, gm, sessionId).stats().getFirst().id();
        sheets.setStatModifier(gm, sessionId, hero, new SetStatModifierRequest(str, -2));
        UUID charm = sheets.get(gm, sessionId, hero).gear().getFirst().id();
        sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, charm, false, null));
        assertThat(sheets.get(gm, sessionId, hero).stats()).extracting(CharacterSheetDto.StatValue::statId)
                .containsExactly(str);

        List<CampaignStatDto> stats = new ArrayList<>(board(snapshots, gm, sessionId).stats());
        stats.add(new CampaignStatDto(null, "Luck", "LUCK"));
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, null, null), null);
        sheets.refreshSheets(sessionId);

        UUID luck = board(snapshots, gm, sessionId).stats().getLast().id();
        CharacterSheetDto sheet = sheets.get(gm, sessionId, hero);
        assertThat(sheet.stats()).containsExactly(new CharacterSheetDto.StatValue(str, 13, -2),
                Dtos.sheetStatValue(luck, 15));
        assertThat(sheet.locations()).containsExactly(new CharacterSheetDto.LocationHp(locationId("Head"), 5, 2));
        assertThat(sheet.skills()).containsExactly(Dtos.sheetSkill("Dodge", 30, 3));
        GearDto gear = sheet.gear().getFirst();
        assertThat(gear.id()).isEqualTo(charm);
        assertThat(gear.active()).isFalse();
        assertThat(gear.stats()).containsExactly(new StatChange(luck, 2));
    }

    @Test
    void withTheSettingOnDamageAndHealingAtALocationAlsoChangeTotalHp() {
        sheets.replace(gm, sessionId, hero, orcSheet(5));
        UUID head = locationId("Head");
        sheets.setCurrentHp(player, sessionId, hero, new SetCurrentHpRequest(head, 3));
        assertThat(sheets.get(gm, sessionId, hero).total()).isEqualTo(new CharacterSheetDto.Hp(15, 15));

        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20,
                Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations(), true));
        assertThat(board(snapshots, gm, sessionId).hitPoints().locationsReduceTotal()).isTrue();
        CharacterSheetDto sheet = sheets.setCurrentHp(player, sessionId, hero, new SetCurrentHpRequest(head, -1))
                .sheet().sheet();
        assertThat(sheet.total()).isEqualTo(new CharacterSheetDto.Hp(15, 11));
        sheet = sheets.setCurrentHp(gm, sessionId, hero, new SetCurrentHpRequest(head, 5)).sheet().sheet();
        assertThat(sheet.total()).isEqualTo(new CharacterSheetDto.Hp(15, 15)); // healed back, never above the max
        sheet = sheets.setCurrentHp(gm, sessionId, hero, new SetCurrentHpRequest(null, 7)).sheet().sheet();
        assertThat(sheet.locations()).contains(new CharacterSheetDto.LocationHp(head, 5, 5)); // only that way round
        refused(() -> sheets.setCurrentHp(otherPlayer, sessionId, hero, new SetCurrentHpRequest(head, 1)),
                HttpStatus.FORBIDDEN, "PCs you control");
    }

    @Test
    void hitsAtTwoLocationsAtOnceBothComeOffTotalHp() throws Exception {
        sheets.replace(gm, sessionId, orc, orcSheet(5)); // Total 15, Head 5, Chest 6
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20,
                Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations(), true));
        UUID head = locationId("Head");
        UUID chest = locationId("Chest");

        for (int round = 0; round < 5; round++) {
            sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(head, 5));
            sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(chest, 6));
            sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 15));
            java.util.concurrent.CyclicBarrier together = new java.util.concurrent.CyclicBarrier(2);
            try (var threads = java.util.concurrent.Executors.newFixedThreadPool(2)) {
                var headHit = threads.submit(() -> {
                    together.await();
                    return sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(head, 2));
                });
                var chestHit = threads.submit(() -> {
                    together.await();
                    return sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(chest, 1));
                });
                headHit.get();
                chestHit.get();
            }

            // 3 off the head and 5 off the chest.
            assertThat(sheets.get(gm, sessionId, orc).total()).as("round %d", round)
                    .isEqualTo(new CharacterSheetDto.Hp(15, 7));
        }
    }

    @Test
    void woundsShowOnEveryTokenOfTheCharacterWithoutNumbersForPlayers() {
        trackHitPoints(true, true);
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        assertThat(token(orc).wounds()).isEmpty();

        CharacterSheets.Change change = sheets.setCurrentHp(gm, sessionId, orc,
                new SetCurrentHpRequest(locationId("Head"), 0));
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(locationId("Chest"), 2));
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 9));

        assertThat(change.tokens()).extracting(BoardEvent::type).containsExactly(EventType.TOKEN_UPDATED);
        assertThat(token(orc).wounds()).containsExactly(new WoundDto("Total HP", false, 9, 15, Level.WOUNDED),
                new WoundDto("Chest", false, 2, 6, Level.HEAVY), new WoundDto("Head", true, 0, 5, Level.DOWN));
        assertThat(token(orc).redacted(true, false, _ -> false).wounds()).containsExactly(
                new WoundDto("Total HP", false, null, null, Level.WOUNDED),
                new WoundDto("Chest", false, null, null, Level.HEAVY),
                new WoundDto("Head", true, null, null, Level.DOWN));

        trackHitPoints(true, false);
        assertThat(token(orc).wounds()).extracting(WoundDto::name).containsExactly("Total HP");
        trackHitPoints(false, true);
        assertThat(token(orc).wounds()).extracting(WoundDto::name).containsExactly("Chest", "Head");
        // Saved as the GM's page saves it: with the sheets and the tokens' wounds that follow, to send them
        RulesUpdate update = hitLocations.updateWithSheets(gm, sessionId, Dtos.hitPoints(false, true, true,
                20, Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations()));
        assertThat(token(orc).wounds()).isEmpty();
        // The sheets matched again carry their tokens' wounds; the wounds put on after that find nothing more to do
        assertThat(update.sheets()).flatExtracting(CharacterSheets.Change::tokens)
                .extracting(event -> event.token().id()).contains(orc);
    }

    @Test
    void npcsAddedWithASheetEachGetTheirOwn() {
        List<UUID> orcs = new ArrayList<>();
        for (int i = 1; i <= 3; i++) {
            orcs.add(tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc " + i, null,
                    200 + i * 70, 35, "#00ff00", null, null, orcSheet(5), null)).token().id());
        }
        trackHitPoints(true, true);
        sheets.setCurrentHp(gm, sessionId, orcs.get(1), new SetCurrentHpRequest(null, 1));

        assertThat(sheets.get(gm, sessionId, orcs.get(0)).total().current()).isEqualTo(15);
        assertThat(sheets.get(gm, sessionId, orcs.get(1)).total().current()).isEqualTo(1);
        assertThat(sheets.get(gm, sessionId, orcs.get(2)).skills()).hasSize(2);
        UUID odd = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Odd", null, 35, 105,
                "#00ff00", null, null, Dtos.sheetInput(map("LUCK", 1), null, null), null)).token().id();
        assertThat(sheets.get(gm, sessionId, odd).stats()).isEmpty();
    }

    @Test
    void theSheetsDescriptionGoesOnEveryTokenOfTheCharacterOnEveryMap() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        UUID orcInCave = tokenCommands.copyTokens(gm, sessionId, cave, Dtos.copyTokens(List.of(orc), 10, 10))
                .getFirst().token().id();
        SheetInput described = Dtos.sheetInput(map("STR", 13), null, null, null, null, null, "  A **smelly** orc ");

        CharacterSheets.Change change = sheets.replace(gm, sessionId, orcInCave, described);

        assertThat(change.sheet().sheet().description()).isEqualTo("A **smelly** orc");
        assertThat(change.tokens()).extracting(e -> e.token().id()).containsExactlyInAnyOrder(orc, orcInCave);
        assertThat(token(orc).description()).isEqualTo("A **smelly** orc");
        assertThat(board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(cave)).findFirst()
                .orElseThrow().tokens().getFirst().description()).isEqualTo("A **smelly** orc");

        sheets.replace(gm, sessionId, orc, orcSheet(5));
        assertThat(sheets.get(gm, sessionId, orc).description()).isEqualTo("A **smelly** orc");
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(null, null, null, null, null, null, ""));
        assertThat(token(orc).description()).isEmpty();
    }

    /** A token of the character, on whichever map it is. */
    private TokenDto anyToken(UUID tokenId) {
        return board(snapshots, gm, sessionId).maps().stream().flatMap(m -> m.tokens().stream())
                .filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }

    @Test
    void aCopyOfAPcOnAnotherMapIsControlledByWhoeverControlsTheCharacter() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();

        UUID heroInCave = tokenCommands.copyTokens(gm, sessionId, cave, Dtos.copyTokens(List.of(hero), 10, 10))
                .getFirst().token().id();

        assertThat(anyToken(heroInCave).ownerParticipantId()).isEqualTo(player.participantId());
    }

    @Test
    void givingAPcToAnotherPlayerGivesThemTheCharacter_itsTokensOnEveryMapAndItsSheet() {
        sheets.replace(gm, sessionId, hero, orcSheet(4));
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        UUID heroInCave = tokenCommands.copyTokens(gm, sessionId, cave, Dtos.copyTokens(List.of(hero), 10, 10))
                .getFirst().token().id();

        List<BoardEvent> events = tokenCommands.assignOwner(gm, sessionId, cave,
                new AssignOwnerCommand(heroInCave, otherPlayer.participantId()));

        // Everybody learns of both tokens: the one given first, then the copy on the first map
        assertThat(events).extracting(e -> e.token().id()).containsExactly(heroInCave, hero);
        assertThat(events).extracting(e -> e.token().ownerParticipantId())
                .containsOnly(otherPlayer.participantId());
        assertThat(anyToken(hero).ownerParticipantId()).isEqualTo(otherPlayer.participantId());
        // The sheet is the new player's alone: the one who had it can no longer read or change it through the copy
        refused(() -> sheets.get(player, sessionId, hero), HttpStatus.FORBIDDEN, "PCs you control");
        refused(() -> sheets.replace(player, sessionId, hero, orcSheet(3)), HttpStatus.FORBIDDEN, "PCs you control");
        assertThat(sheets.visible(player, sessionId)).isEmpty();
        CharacterSheets.Change change = sheets.replace(otherPlayer, sessionId, hero, orcSheet(3));
        assertThat(change.owners()).containsExactly(otherPlayer.participantId());
    }

    @Test
    void givingAPcToNobodyMakesEveryTokenOfItTheGms() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        UUID heroInCave = tokenCommands.copyTokens(gm, sessionId, cave, Dtos.copyTokens(List.of(hero), 10, 10))
                .getFirst().token().id();

        tokenCommands.assignOwner(gm, sessionId, mapId, new AssignOwnerCommand(hero, null));

        assertThat(anyToken(hero).ownerParticipantId()).isNull();
        assertThat(anyToken(heroInCave).ownerParticipantId()).isNull();
        assertThat(sheets.visible(player, sessionId)).isEmpty();
    }

    @Test
    void aPcPutBackWithUndoIsControlledByWhoeverControlsTheCharacterNow() {
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        UUID heroInCave = tokenCommands.copyTokens(gm, sessionId, cave, Dtos.copyTokens(List.of(hero), 10, 10))
                .getFirst().token().id();
        UUID undoId = UUID.randomUUID();
        tokenCommands.removeToken(gm, sessionId, cave, new RemoveTokenCommand(heroInCave, undoId));
        tokenCommands.assignOwner(gm, sessionId, mapId, new AssignOwnerCommand(hero, otherPlayer.participantId()));

        undo.restore(gm, sessionId, new RestoreCommand(undoId));

        assertThat(anyToken(heroInCave).ownerParticipantId()).isEqualTo(otherPlayer.participantId());
    }

    @Test
    void theSheetGoesWithTheCharactersLastToken() {
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        UUID orcCharacter = token(orc).characterId();
        assertThat(sheetRows.existsById(orcCharacter)).isTrue();

        tokenCommands.removeToken(gm, sessionId, mapId, Dtos.removeToken(orc));

        assertThat(sheetRows.existsById(orcCharacter)).isFalse();
    }

    @Test
    void renamingAStatKeepsItsValuesAndDeletingOneDeletesThem() {
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        List<CampaignStatDto> stats = board(snapshots, gm, sessionId).stats();
        assertThat(campaignStats.withCounts(gm, sessionId).sheetCounts())
                .containsExactlyInAnyOrderEntriesOf(Map.of(stats.get(0).id(), 1L, stats.get(2).id(), 1L));

        List<CampaignStatDto> edited = new ArrayList<>(stats);
        edited.set(0, new CampaignStatDto(stats.get(0).id(), "Might", "MIG"));
        edited.remove(2);
        BoardEvent event = campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(edited, null, null, null),
                null);

        assertThat(event.type()).isEqualTo(EventType.STATS_CHANGED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(sheets.get(gm, sessionId, orc).stats())
                .containsExactly(Dtos.sheetStatValue(stats.get(0).id(), 13));
        refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(List.of(
                new CampaignStatDto(null, "Luck", "LCK"), new CampaignStatDto(null, "Lore", "lck")), null, null, null),
                null), HttpStatus.BAD_REQUEST, "abbreviation");
        refused(() -> campaignStats.update(player, sessionId, Dtos.updateCampaignStats(edited, null, null, null), null),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void deletingAHitLocationDeletesItsHp() {
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        List<HitLocationDto> kept = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints())
                .locations().stream()
                .filter(l -> !l.name().equals("Head")).toList();
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20, kept));

        assertThat(sheets.get(gm, sessionId, orc).locations())
                .extracting(CharacterSheetDto.LocationHp::locationId).containsExactly(locationId("Chest"));
    }

    /** Adds a table "Beast" after the humanoid one: hind legs (1) and head (2) on a d6; returns its id. */
    private UUID addBeastTable() {
        HitLocationTableDto beast = new HitLocationTableDto(null, "Beast", HitRoll.only(6), List.of(
                new HitLocationDto(null, "Hind legs", RollRange.only(1, 3), null, 1),
                new HitLocationDto(null, "Head", RollRange.only(4, 6), null, 2)),
                null);
        return hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, List.of(
                Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()), beast), false, false))
                .hitPoints().tables().getLast().id();
    }

    @Test
    void aSheetUsesTheTableItNamesAndKeepsTheHpOfTheOtherForWhenItSwitchesBack() {
        UUID beast = addBeastTable();
        sheets.replace(gm, sessionId, orc, orcSheet(5));
        CharacterSheetDto humanoid = sheets.get(gm, sessionId, orc);
        assertThat(humanoid.tableId()).isEqualTo(Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).id());

        CharacterSheetDto asBeast = sheets.replace(gm, sessionId, orc, Dtos.sheetInput(map(), map(),
                new SheetInput.Hp(15, map("1", 7, "2", 3), null, null, " beast "))).sheetFor(gm);
        assertThat(asBeast.tableId()).isEqualTo(beast);
        assertThat(asBeast.locations()).extracting(CharacterSheetDto.LocationHp::max).containsExactly(7, 3);

        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(asBeast.locations().getLast().locationId(),
                1));
        assertThat(token(orc).wounds()).extracting(WoundDto::name).containsExactly("Head");

        CharacterSheetDto back = sheets.replace(gm, sessionId, orc, Dtos.sheetInput(map(), map(),
                new SheetInput.Hp(15, map("1", 4), null, null, "Humanoid"))).sheetFor(gm);
        assertThat(back.tableId()).isEqualTo(humanoid.tableId());
        assertThat(back.locations()).extracting(CharacterSheetDto.LocationHp::locationId)
                .containsExactly(locationId("Right leg"));
        assertThat(token(orc).wounds()).isEmpty();

        CharacterSheetDto again = sheets.replace(gm, sessionId, orc, Dtos.sheetInput(map(), map(),
                new SheetInput.Hp(15, map("1", 7, "2", 3), null, null, "Beast"))).sheetFor(gm);
        assertThat(again.locations()).extracting(CharacterSheetDto.LocationHp::current).containsExactly(7, 1);
    }

    @Test
    void aSheetOnARemovedTableGoesOverToTheFirst() {
        UUID beast = addBeastTable();
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(map(), map(),
                new SheetInput.Hp(15, map("1", 7), null, null, "Beast")));
        assertThat(sheets.get(gm, sessionId, orc).tableId()).isEqualTo(beast);

        HitPointsDto hp = board(snapshots, gm, sessionId).hitPoints();
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, List.of(Dtos.defaultTable(hp)), false,
                false));
        CharacterSheetDto sheet = sheets.get(gm, sessionId, orc);
        assertThat(sheet.tableId()).isEqualTo(Dtos.defaultTable(hp).id());
        assertThat(sheet.locations()).isEmpty();
        assertThat(sheetRows.findById(token(orc).characterId()).orElseThrow().getHitLocationTableId()).isNull();
    }

    @Test
    void experienceInSkillsComesFromTheFileAndChangesFromZeroUp() {
        sheets.replace(player, sessionId, hero, Dtos.sheetInput(map(), map("Broadsword", 75, "Dodge", 30), null,
                map("dodge", 2, "Swim", 4, "Broadsword", -1)));
        assertThat(sheets.get(player, sessionId, hero).skills()).containsExactly(
                Dtos.sheetSkill("Broadsword", 75, 0), Dtos.sheetSkill("Dodge", 30, 2));

        CharacterSheets.Change change = sheets.setExperience(player, sessionId, hero,
                Dtos.setExperience("broadsword", 5));
        assertThat(change.sheet().type()).isEqualTo(EventType.SHEET_CHANGED);
        assertThat(change.sheetFor(player).skills().getFirst().experience()).isEqualTo(5);
        assertThat(sheets.get(player, sessionId, hero).skills().getFirst().experience()).isEqualTo(5);

        refused(() -> sheets.setExperience(player, sessionId, hero, Dtos.setExperience("Dodge", -1)),
                HttpStatus.BAD_REQUEST, "below 0");
        refused(() -> sheets.setExperience(player, sessionId, hero, Dtos.setExperience("Swim", 1)),
                HttpStatus.BAD_REQUEST, "no skill Swim");
        refused(() -> sheets.setExperience(otherPlayer, sessionId, hero,
                Dtos.setExperience("Dodge", 1)), HttpStatus.FORBIDDEN, "PCs you control");

        sheets.setExperience(player, sessionId, hero, new SetExperienceRequest("Dodge", null, 1));
        assertThat(sheets.get(player, sessionId, hero).skills().getLast().experience()).isEqualTo(3);
        sheets.setExperience(player, sessionId, hero, new SetExperienceRequest("Dodge", null, -5));
        assertThat(sheets.get(player, sessionId, hero).skills().getLast().experience()).isEqualTo(0);
        refused(() -> sheets.setExperience(player, sessionId, hero, new SetExperienceRequest("Dodge", 1, 1)),
                HttpStatus.BAD_REQUEST, "either");

        sheets.replace(player, sessionId, hero, Dtos.sheetInput(map(), map("Broadsword", 75), null));
        assertThat(sheets.get(player, sessionId, hero).skills()).containsExactly(
                Dtos.sheetSkill("Broadsword", 75, 0));
    }

    @Test
    void experienceTheGmGivesIsHeldFromThePlayersUntilGranted() {
        sheets.replace(player, sessionId, hero, Dtos.sheetInput(map(), map("Broadsword", 75, "Dodge", 30), null,
                map("Dodge", 2), map("Dodge", 9)));
        assertThat(sheets.get(gm, sessionId, hero).skills().getLast().heldExperience()).isNull();

        sheets.setExperience(gm, sessionId, hero, new SetExperienceRequest("Dodge", null, 1));
        CharacterSheets.Change change = sheets.setExperience(gm, sessionId, hero,
                new SetExperienceRequest("dodge", null, 1));
        assertThat(change.sheetFor(gm).skills().getLast()).isEqualTo(new CharacterSheetDto.Skill("Dodge", 30, 2, 2));
        assertThat(change.sheetFor(player).skills().getLast()).isEqualTo(Dtos.sheetSkill("Dodge", 30, 2));
        assertThat(change.playerSheet().sheet().skills().getLast().heldExperience()).isNull();
        assertThat(sheets.get(player, sessionId, hero).skills().getLast().heldExperience()).isNull();
        assertThat(sheets.visible(player, sessionId).getFirst().skills().getLast().heldExperience()).isNull();
        assertThat(sheets.visible(gm, sessionId).stream().filter(s -> s.tokenIds().contains(hero)).findFirst()
                .orElseThrow().skills().getLast().heldExperience()).isEqualTo(2);

        // A player's upload keeps what is held; the GM's sets it.
        sheets.replace(player, sessionId, hero, Dtos.sheetInput(map(), map("Dodge", 31), null, map("Dodge", 4)));
        assertThat(sheets.get(gm, sessionId, hero).skills()).containsExactly(
                new CharacterSheetDto.Skill("Dodge", 31, 4, 2));
        sheets.setExperience(player, sessionId, hero, new SetExperienceRequest("Dodge", null, 1));
        assertThat(sheets.get(gm, sessionId, hero).skills()).containsExactly(
                new CharacterSheetDto.Skill("Dodge", 31, 5, 2));

        refused(() -> sheets.grantAllHeldExperience(player, sessionId), HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(sheets.grantAllHeldExperience(gm, sessionId)).hasSize(1);
        assertThat(sheets.get(player, sessionId, hero).skills()).containsExactly(
                Dtos.sheetSkill("Dodge", 31, 7));

        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(map(), map("Dodge", 20), null, null, map("Dodge", 3)));
        sheets.setExperience(gm, sessionId, hero, Dtos.setExperience("Dodge", 1));
        assertThat(sheets.grantAllHeldExperience(gm, sessionId)).hasSize(2);
        assertThat(sheets.get(gm, sessionId, orc).skills()).containsExactly(Dtos.sheetSkill("Dodge", 20, 3));
        assertThat(sheets.get(gm, sessionId, hero).skills()).containsExactly(Dtos.sheetSkill("Dodge", 31, 8));
        assertThat(sheets.grantAllHeldExperience(gm, sessionId)).isEmpty();
    }

    /**
     * A sheet file with more of anything than a sheet could hold, or names longer than any, is refused before it is
     * applied or kept: the file is stored as it came, to be matched again later.
     */
    @Test
    void aSheetFileOfAnySizeIsRefused() {
        Map<String, Integer> manySkills = new LinkedHashMap<>();
        for (int i = 0; i < 301; i++) {
            manySkills.put("Skill " + i, 10);
        }
        SheetInput tooManySkills = Dtos.sheetInput(Map.of(), manySkills, new SheetInput.Hp(10, Map.of()));
        SheetInput longName = Dtos.sheetInput(Map.of("x".repeat(101), 10), Map.of(), new SheetInput.Hp(10, Map.of()));
        SheetInput manyWeapons = Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(10, Map.of()), null, null, null,
                Collections.nCopies(301, Dtos.sheetInputGear("Dagger", true, null, null, null, null, "1T4",
                        10, null)), null);
        SheetInput longDescription = Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(10, Map.of()), null, null,
                null, "d".repeat(4001));

        refused(() -> sheets.replace(gm, sessionId, orc, tooManySkills), HttpStatus.BAD_REQUEST, "at most 300 skills");
        refused(() -> sheets.replace(gm, sessionId, orc, longName), HttpStatus.BAD_REQUEST, "at most 100 characters");
        refused(() -> sheets.replace(gm, sessionId, orc, manyWeapons), HttpStatus.BAD_REQUEST,
                "at most 300 pieces of gear");
        refused(() -> sheets.replace(gm, sessionId, orc, longDescription), HttpStatus.BAD_REQUEST,
                "at most 4000 characters");
        // A sheet of a sensible size still goes on
        sheets.replace(gm, sessionId, orc, orcSheet(5));
    }
}
