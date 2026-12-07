package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WeaponType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.dto.WeaponDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.SheetArchive;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Armor points on the sheets, and gear: the campaign's library and the copies on sheets that are turned on and off. */
@ApplicationTest
class GearTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignGears gear;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    PlayerFilter filter;

    @Autowired
    CampaignStats campaignStats;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID hero;
    UUID cha;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Gear", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        player = made.player();
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        otherPlayer = made.join(members, "Bob");
        hero = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        cha = board(snapshots, gm, sessionId).stats().stream().filter(s -> s.abbreviation().equals("CHA"))
                .findFirst().orElseThrow().id();
    }

    private GearDto dragonskin() {
        return new GearDto(null, "Dragonskin", null, List.of(new ArmorChange(null, 6)), List.of(new StatChange(cha, -4)),
                List.of());
    }

    @Test
    void armorIsOnlyOnWithHitPoints() {
        HitLocationTableDto hp = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints());
        BoardEvent off = hitLocations.update(gm, sessionId, Dtos.hitPoints(false, true, true, Dtos.die(hp),
                hp.locations(), false, null, true));
        assertThat(off.hitPoints().armorEnabled()).isFalse();

        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, Dtos.die(hp), hp.locations(), false, null,
                true));
        assertThat(board(snapshots, player, sessionId).hitPoints().armorEnabled()).isTrue();
    }

    @Test
    void sheetsHaveBaseArmorPointsFromTheFileAtTotalHpAndTheLocations() {
        int head = Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations().stream()
                .filter(l -> l.name().equals("Head")).findFirst().orElseThrow().number();
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, null,
                Dtos.sheetInputHp(12, Map.of("Head", 4, "Chest", 6), 2, Map.of(String.valueOf(head), 3, "chest", -1)),
                null, null)).sheet().sheet();

        assertThat(sheet.totalAp()).isEqualTo(2);
        assertThat(sheet.locations()).extracting(CharacterSheetDto.LocationHp::max, CharacterSheetDto.LocationHp::ap)
                .containsExactlyInAnyOrder(tuple(4, 3), tuple(6, 0));
    }

    @Test
    void theGmKeepsALibraryOfGearThatEverybodyIsSent() {
        BoardEvent event = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(),
                new GearDto(null, "Chain byrnie", null, List.of(new ArmorChange(3, 5), new ArmorChange(4, 6)),
                        List.of(), List.of()))));

        assertThat(event.type()).isEqualTo(EventType.GEAR_CHANGED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(board(snapshots, player, sessionId).gear()).extracting(GearDto::name, GearDto::armor)
                .containsExactly(tuple("Dragonskin", List.of(new ArmorChange(null, 6))),
                        tuple("Chain byrnie", List.of(new ArmorChange(3, 5), new ArmorChange(4, 6))));

        GearDto kept = event.gear().get(1);
        List<GearDto> renamed = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(kept.id(), "Byrnie", null, kept.armor(), List.of(), List.of())))).gear();
        assertThat(renamed).extracting(GearDto::id, GearDto::name, GearDto::armor)
                .containsExactly(tuple(kept.id(), "Byrnie", kept.armor()));
    }

    @Test
    void invalidGearIsRejected() {
        refused(() -> gear.update(player, sessionId, new UpdateCampaignGearRequest(List.of())),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(),
                new GearDto(null, "dragonskin", null, null, null, null)))),
                HttpStatus.BAD_REQUEST, "two pieces of gear");
        refused(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Cursed", null, null, List.of(new StatChange(UUID.randomUUID(), 1)), null)))),
                HttpStatus.BAD_REQUEST, "unknown stat");
        refused(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Plate", null, List.of(new ArmorChange(null, 1000)), null, null)))),
                HttpStatus.BAD_REQUEST, "from -999 to 999");
        refused(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Plate", null, List.of(new ArmorChange(3, 1), new ArmorChange(3, 2)), null, null)))),
                HttpStatus.BAD_REQUEST, "each once");
    }

    @Test
    void playersPutCopiesOfLibraryGearOnTheirSheetsAndTurnThemOnAndOff() {
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin())))
                .gear().getFirst();

        CharacterSheets.Change added = sheets.setGear(player, sessionId, hero,
                Dtos.sheetGear(template.id(), null, null));
        sheets.setGear(player, sessionId, hero, Dtos.sheetGear(template.id(), null, null));
        List<GearDto> onSheet = sheets.get(player, sessionId, hero).gear();
        assertThat(added.owners()).containsExactly(player.participantId());
        assertThat(onSheet).extracting(GearDto::name, GearDto::active, GearDto::armor)
                .containsExactly(tuple("Dragonskin", true, List.of(new ArmorChange(null, 6))),
                        tuple("Dragonskin 2", true, List.of(new ArmorChange(null, 6))));
        assertThat(onSheet.getFirst().stats()).containsExactly(new StatChange(cha, -4));

        List<GearDto> toggled = sheets.setGear(player, sessionId, hero,
                Dtos.sheetGear(null, onSheet.getFirst().id(), false)).sheet().sheet().gear();
        assertThat(toggled).extracting(GearDto::active).containsExactly(false, true);

        gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of()));
        assertThat(sheets.get(gm, sessionId, hero).gear()).hasSize(2);
        refused(() -> sheets.setGear(otherPlayer, sessionId, hero,
                Dtos.sheetGear(null, onSheet.getFirst().id(), true)), HttpStatus.FORBIDDEN, "PCs you control");
        refused(() -> sheets.setGear(player, sessionId, hero,
                Dtos.sheetGear(template.id(), null, null)), HttpStatus.BAD_REQUEST, "Unknown gear");
    }

    @Test
    void sheetFilesGiveTheGearByStatAbbreviationAndWithoutGearKeepTheSheets() {
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, Map.of("Dodge", 30),
                null, null, null, List.of(
                        Dtos.sheetInputGear("Strength stone", null, null, null, Map.of("str", 2, "LUCK", 1), null),
                        Dtos.sheetInputGear("Boots", false, 1, Map.of(9, 2, 0, 3, 4, 0), null, Map.of("Dodge", -5)),
                        Dtos.sheetInputGear("boots", true, 1, null, null, null)))).sheet().sheet();

        UUID str = board(snapshots, gm, sessionId).stats().getFirst().id();
        assertThat(sheet.gear()).extracting(GearDto::name, GearDto::active, GearDto::armor)
                .containsExactly(tuple("Strength stone", true, List.of()),
                        tuple("Boots", false, List.of(new ArmorChange(null, 1), new ArmorChange(9, 2))));
        assertThat(sheet.gear().getFirst().stats()).containsExactly(new StatChange(str, 2));
        assertThat(sheet.gear().get(1).skills()).containsExactly(new SkillChange("Dodge", -5));

        CharacterSheetDto kept = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, Map.of("Dodge", 35), null))
                .sheet().sheet();
        assertThat(kept.gear()).extracting(GearDto::name).containsExactly("Strength stone", "Boots");
    }

    @Test
    void playersAddGearOfTheirOwn() {
        CharacterSheets.Change added = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, null, null,
                List.of(dragonskin(), new GearDto(null, " Lucky charm ", false, null, null,
                        List.of(new SkillChange("Dodge", 5))))));
        sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, null, null, List.of(dragonskin())));

        assertThat(added.owners()).containsExactly(player.participantId());
        assertThat(sheets.get(player, sessionId, hero).gear()).extracting(GearDto::name, GearDto::active)
                .containsExactly(tuple("Dragonskin", true), tuple("Lucky charm", false), tuple("Dragonskin 2", true));
        refused(() -> sheets.setGear(otherPlayer, sessionId, hero,
                Dtos.sheetGear(null, null, null, List.of(dragonskin()))), HttpStatus.FORBIDDEN, "PCs you control");
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, null, null,
                List.of(new GearDto(null, "", null, null, null, null))))).hasMessageContaining("needs a name");
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, null, null,
                List.of(dragonskin(), dragonskin())))).hasMessageContaining("two pieces of gear");
    }

    private static SheetInput.Gear weapon(String name, Boolean on, String damage, Integer durability) {
        return Dtos.sheetInputGear(name, on, null, null, null, null, damage, durability, null);
    }

    private CharacterSheets.Change replaceWeapons(SheetInput.Gear... weapons) {
        return sheets.replace(gm, sessionId, hero,
                Dtos.sheetInput(null, null, null, null, null, null, List.of(weapons), null));
    }

    @Test
    void sheetFilesGiveWeaponsWhichTheTokensShowWhileOnWithoutDamageOrDurabilityForPlayers() {
        sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, null, null, null, null,
                List.of(Dtos.sheetInputGear("Boots", null, 1, null, null, null))));
        CharacterSheets.Change change = replaceWeapons(weapon("Sword", null, " 1D8 ", 12),
                weapon("Dagger", false, "1D4", 8), weapon("boots", null, "1D2", 1));

        assertThat(change.sheet().sheet().gear())
                .extracting(GearDto::name, GearDto::weapon, GearDto::active, GearDto::damage, GearDto::durability,
                        GearDto::durabilityMax)
                .containsExactly(tuple("Boots", false, true, null, null, null),
                        tuple("Sword", true, true, "1D8", 12, 12), tuple("Dagger", true, false, "1D4", 8, 8));
        BoardEvent tokenEvent = change.tokens().getFirst();
        assertThat(tokenEvent.token().weapons()).containsExactly(new WeaponDto("Sword", "1D8", 12, 12, null));
        assertThat(filter.forPlayers(tokenEvent).token().weapons())
                .containsExactly(new WeaponDto("Sword", null, null, null, null));

        UUID dagger = change.sheet().sheet().gear().get(2).id();
        CharacterSheets.Change drawn = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(null, dagger, true));
        assertThat(drawn.tokens().getFirst().token().weapons()).extracting(WeaponDto::name)
                .containsExactly("Sword", "Dagger");
    }

    @Test
    void tokensShowWeaponsWithTheDerivedValuesTheyReferenceFilledInWhileTheSheetKeepsTheReferences() {
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(),
                null, List.of(new DerivedValue("Bonus", "weapons", "$CHA > 12 ? '+1T6+1T6+1T6' : ''")), null), null);
        String longName = "x".repeat(32) + "{bonus}";

        CharacterSheets.Change change = sheets.replace(gm, sessionId, hero, Dtos.sheetInput(Map.of("CHA", 14), null,
                null, null, null, null, List.of(weapon("Axe {Bonus}", null, "1T8{ bonus }", 10),
                weapon(longName, null, "1T4{unknown}", 5)), null));

        assertThat(change.sheet().sheet().gear()).extracting(GearDto::name, GearDto::damage)
                .containsExactly(tuple("Axe {Bonus}", "1T8{ bonus }"), tuple(longName, "1T4{unknown}"));
        assertThat(change.tokens().getFirst().token().weapons()).containsExactly(
                new WeaponDto("Axe +1T6+1T6+1T6", "1T8+1T6+1T6+1T6", 10, 10, null),
                new WeaponDto(("x".repeat(32) + "+1T6+1T6+1T6").substring(0, 40), "1T4{unknown}", 5, 5, null));

        CharacterSheets.Change lowered = sheets.setStatModifier(player, sessionId, hero,
                new SetStatModifierRequest(cha, -4));
        assertThat(lowered.tokens().getFirst().token().weapons()).extracting(WeaponDto::name, WeaponDto::damage)
                .containsExactly(tuple("Axe ", "1T8"), tuple("x".repeat(32), "1T4{unknown}"));
        assertThat(filter.forPlayers(lowered.tokens().getFirst()).token().weapons()).extracting(WeaponDto::damage)
                .containsOnlyNulls();
    }

    @Test
    void weaponsWearDownWithinTheirDurabilityAndKeepItWhenTheFileIsReadAgain() {
        UUID sword = replaceWeapons(weapon("Sword", null, "1D8", 12)).sheet().sheet().gear().getFirst().id();

        assertThat(sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, sword, null, null, 5))
                .sheet().sheet().gear().getFirst().durability()).isEqualTo(5);
        assertThat(sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, sword, null, null, -3))
                .sheet().sheet().gear().getFirst().durability()).isZero();
        sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, sword, null, null, 7));

        assertThat(replaceWeapons(weapon("sword", null, "1D8", 10)).sheet().sheet().gear().getFirst())
                .extracting(GearDto::durability, GearDto::durabilityMax).containsExactly(7, 10);
        assertThat(replaceWeapons(weapon("Sword", null, "1D8", 4)).sheet().sheet().gear().getFirst().durability())
                .isEqualTo(4);
        assertThat(sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, Map.of("Dodge", 30), null)).sheet()
                .sheet().gear()).extracting(GearDto::name).containsExactly("Sword");

        sheets.replace(gm, sessionId, hero, Dtos.sheetInput(null, null, null, null, null,
                List.of(Dtos.sheetInputGear("Boots", null, 1, null, null, null))));
        UUID boots = sheets.get(gm, sessionId, hero).gear().getFirst().id();
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(null, boots, null, null, 3))).hasMessageContaining("no durability");
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(null, boots, true, null, 3))).hasMessageContaining("Give either");
    }

    @Test
    void theLibraryHasWeaponsWhoseCopiesStartAtFullDurability() {
        GearDto axe = Dtos.gear(null, "Axe", null, null, List.of(new StatChange(cha, 1)), null, true, "2D6", 5, 20);
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(), axe)))
                .gear().get(1);
        assertThat(template).extracting(GearDto::weapon, GearDto::damage, GearDto::durability,
                GearDto::durabilityMax).containsExactly(true, "2D6", null, 20);

        GearDto copy = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(template.id(), null, null))
                .sheet().sheet().gear().getFirst();
        assertThat(copy).extracting(GearDto::name, GearDto::weapon, GearDto::active, GearDto::durability,
                GearDto::durabilityMax).containsExactly("Axe", true, true, 20, 20);

        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                Dtos.gear(null, "Axe", null, null, null, null, true, "x".repeat(41), null, null)))))
                .hasMessageContaining("damage");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                Dtos.gear(null, "Axe", null, null, null, null, true, null, null, 1000)))))
                .hasMessageContaining("from 0 to 999");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(),
                Dtos.gear(null, "Dragonskin", null, null, null, null, true, null, null, null)))))
                .hasMessageContaining("two pieces of gear");
    }

    @Test
    void weaponsNameTheSkillTheyAreUsedWithOnSheetsInTheLibraryAndInArchives() {
        GearDto sword = replaceWeapons(new SheetInput.Gear("Sword", null, null, null, null, null, "1D8", 12, null,
                " Swords ")).sheet().sheet().gear().getFirst();
        assertThat(sword.skill()).isEqualTo("Swords");
        assertThat(replaceWeapons(new SheetInput.Gear("Sword", null, null, null, null, null, "1D8", 12, null,
                "x".repeat(41))).sheet().sheet().gear().getFirst().skill()).isNull();

        GearDto axe = new GearDto(null, "Axe", null, null, null, null, true, "2D6", null, 20, "Axes");
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(axe))).gear().getFirst();
        assertThat(template.skill()).isEqualTo("Axes");
        GearDto copy = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(template.id(), null, null))
                .sheet().sheet().gear().getLast();
        assertThat(copy.skill()).isEqualTo("Axes");
        assertThat(new GearDto(null, "Boots", null, null, null, null, false, null, null, null, "Kicks").skill())
                .isNull();

        GearEntry entry = SheetArchive.gearEntry(CampaignGears.toFile("Axe", true, copy.effects(), Map.of(),
                copy.weaponStats()));
        assertThat(entry.skill()).isEqualTo("Axes");
        assertThat(SheetArchive.gearInput(entry).skill()).isEqualTo("Axes");

        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Axe", null, null, null, null, true, null, null, null, "x".repeat(41))))))
                .hasMessageContaining("skill");
    }

    @Test
    void weaponsKeepTheirTypeInTheLibraryOnSheetsInArchivesAndOnTokens() {
        GearDto bow = new GearDto(null, "Bow", null, null, null, null, true, "1D6", null, null, "Bows",
                WeaponType.RANGED);
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(bow))).gear().getFirst();
        assertThat(template.weaponType()).isEqualTo(WeaponType.RANGED);
        GearDto copy = sheets.setGear(player, sessionId, hero, Dtos.sheetGear(template.id(), null, null))
                .sheet().sheet().gear().getLast();
        assertThat(copy.weaponType()).isEqualTo(WeaponType.RANGED);

        GearEntry entry = SheetArchive.gearEntry(CampaignGears.toFile("Bow", true, copy.effects(), Map.of(),
                copy.weaponStats()));
        assertThat(entry.type()).isEqualTo("ranged");
        assertThat(SheetArchive.gearInput(entry).type()).isEqualTo("ranged");

        CharacterSheets.Change thrown = replaceWeapons(new SheetInput.Gear("Spear", null, null, null, null, null,
                "1D10", null, null, null, "THROWN"));
        assertThat(thrown.sheet().sheet().gear().getFirst().weaponType()).isEqualTo(WeaponType.THROWN);
        // The token's weapon tells its type to the players too, as its name
        BoardEvent tokenEvent = thrown.tokens().getFirst();
        assertThat(tokenEvent.token().weapons()).containsExactly(new WeaponDto("Spear", "1D10", null, null,
                WeaponType.THROWN));
        assertThat(filter.forPlayers(tokenEvent).token().weapons())
                .containsExactly(new WeaponDto("Spear", null, null, null, WeaponType.THROWN));
        assertThat(new GearDto(null, "Boots", null, null, null, null, false, null, null, null, null,
                WeaponType.MELEE).weaponType()).isNull();
    }

    @Test
    void archivesFromBeforeArmorPerLocationGiveTheArmorAtEachOfTheirLocations() {
        assertThat(SheetArchive.gearInput(Dtos.archiveGearEntry("Byrnie", true, 5, null, List.of(3, 4), null, null)))
                .isEqualTo(Dtos.sheetInputGear("Byrnie", true, null, Map.of(3, 5, 4, 5), null, null));
        assertThat(SheetArchive.gearInput(Dtos.archiveGearEntry("Cloak", null, 1, null, List.of(), null, null)).ap())
                .isEqualTo(1);
    }
}
