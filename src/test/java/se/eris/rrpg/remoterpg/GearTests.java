package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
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

/** Armor points on the sheets, and gear: the campaign's library and the copies on sheets that are turned on and off. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Gear", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        UUID mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        SessionInfo q = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Bob", null)).info();
        otherPlayer = new ParticipantPrincipal(q.participantId(), sessionId, Role.PLAYER);
        hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        cha = snapshots.snapshot(gm, sessionId).stats().stream().filter(s -> s.abbreviation().equals("CHA"))
                .findFirst().orElseThrow().id();
    }

    private GearDto dragonskin() {
        return new GearDto(null, "Dragonskin", null, List.of(new ArmorChange(null, 6)), List.of(new StatChange(cha, -4)),
                List.of());
    }

    @Test
    void armorIsOnlyOnWithHitPoints() {
        HitLocationTableDto hp = snapshots.snapshot(gm, sessionId).hitPoints().defaultTable();
        BoardEvent off = hitLocations.update(gm, sessionId, new HitPointsDto(false, true, true, hp.die(),
                hp.locations(), false, null, true));
        assertThat(off.hitPoints().armorEnabled()).isFalse();

        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, hp.die(), hp.locations(), false, null,
                true));
        assertThat(snapshots.snapshot(player, sessionId).hitPoints().armorEnabled()).isTrue();
    }

    @Test
    void sheetsHaveBaseArmorPointsFromTheFileAtTotalHpAndTheLocations() {
        int head = snapshots.snapshot(gm, sessionId).hitPoints().defaultTable().locations().stream()
                .filter(l -> l.name().equals("Head")).findFirst().orElseThrow().number();
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, new SheetInput(null, null,
                new SheetInput.Hp(12, Map.of("Head", 4, "Chest", 6), 2, Map.of(String.valueOf(head), 3, "chest", -1)),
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
        assertThat(snapshots.snapshot(player, sessionId).gear()).extracting(GearDto::name, GearDto::armor)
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
        assertThatThrownBy(() -> gear.update(player, sessionId, new UpdateCampaignGearRequest(List.of())))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(),
                new GearDto(null, "dragonskin", null, null, null, null)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("two pieces of gear");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Cursed", null, null, List.of(new StatChange(UUID.randomUUID(), 1)), null)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("unknown stat");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Plate", null, List.of(new ArmorChange(null, 1000)), null, null)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from -999 to 999");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Plate", null, List.of(new ArmorChange(3, 1), new ArmorChange(3, 2)), null, null)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("each once");
    }

    @Test
    void playersPutCopiesOfLibraryGearOnTheirSheetsAndTurnThemOnAndOff() {
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin())))
                .gear().getFirst();

        CharacterSheets.Change added = sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(template.id(), null, null));
        sheets.setGear(player, sessionId, hero, new SheetGearRequest(template.id(), null, null));
        List<GearDto> onSheet = sheets.get(player, sessionId, hero).gear();
        assertThat(added.owners()).containsExactly(player.participantId());
        assertThat(onSheet).extracting(GearDto::name, GearDto::active, GearDto::armor)
                .containsExactly(tuple("Dragonskin", true, List.of(new ArmorChange(null, 6))),
                        tuple("Dragonskin 2", true, List.of(new ArmorChange(null, 6))));
        assertThat(onSheet.getFirst().stats()).containsExactly(new StatChange(cha, -4));

        List<GearDto> toggled = sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(null, onSheet.getFirst().id(), false)).sheet().sheet().gear();
        assertThat(toggled).extracting(GearDto::active).containsExactly(false, true);

        gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of()));
        assertThat(sheets.get(gm, sessionId, hero).gear()).hasSize(2);
        assertThatThrownBy(() -> sheets.setGear(otherPlayer, sessionId, hero,
                new SheetGearRequest(null, onSheet.getFirst().id(), true))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(template.id(), null, null))).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Unknown gear");
    }

    @Test
    void sheetFilesGiveTheGearByStatAbbreviationAndWithoutGearKeepTheSheets() {
        CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, new SheetInput(null, Map.of("Dodge", 30),
                null, null, null, List.of(
                        new SheetInput.Gear("Strength stone", null, null, null, Map.of("str", 2, "LUCK", 1), null),
                        new SheetInput.Gear("Boots", false, 1, Map.of(9, 2, 0, 3, 4, 0), null, Map.of("Dodge", -5)),
                        new SheetInput.Gear("boots", true, 1, null, null, null)))).sheet().sheet();

        UUID str = snapshots.snapshot(gm, sessionId).stats().getFirst().id();
        assertThat(sheet.gear()).extracting(GearDto::name, GearDto::active, GearDto::armor)
                .containsExactly(tuple("Strength stone", true, List.of()),
                        tuple("Boots", false, List.of(new ArmorChange(null, 1), new ArmorChange(9, 2))));
        assertThat(sheet.gear().getFirst().stats()).containsExactly(new StatChange(str, 2));
        assertThat(sheet.gear().get(1).skills()).containsExactly(new SkillChange("Dodge", -5));

        CharacterSheetDto kept = sheets.replace(gm, sessionId, hero, new SheetInput(null, Map.of("Dodge", 35), null))
                .sheet().sheet();
        assertThat(kept.gear()).extracting(GearDto::name).containsExactly("Strength stone", "Boots");
    }

    @Test
    void playersAddGearOfTheirOwn() {
        CharacterSheets.Change added = sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, null, null,
                List.of(dragonskin(), new GearDto(null, " Lucky charm ", false, null, null,
                        List.of(new SkillChange("Dodge", 5))))));
        sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, null, null, List.of(dragonskin())));

        assertThat(added.owners()).containsExactly(player.participantId());
        assertThat(sheets.get(player, sessionId, hero).gear()).extracting(GearDto::name, GearDto::active)
                .containsExactly(tuple("Dragonskin", true), tuple("Lucky charm", false), tuple("Dragonskin 2", true));
        assertThatThrownBy(() -> sheets.setGear(otherPlayer, sessionId, hero,
                new SheetGearRequest(null, null, null, List.of(dragonskin())))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, null, null,
                List.of(new GearDto(null, "", null, null, null, null))))).hasMessageContaining("needs a name");
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, null, null,
                List.of(dragonskin(), dragonskin())))).hasMessageContaining("two pieces of gear");
    }

    private static SheetInput.Gear weapon(String name, Boolean on, String damage, Integer durability) {
        return new SheetInput.Gear(name, on, null, null, null, null, damage, durability, null);
    }

    private CharacterSheets.Change replaceWeapons(SheetInput.Gear... weapons) {
        return sheets.replace(gm, sessionId, hero,
                new SheetInput(null, null, null, null, null, null, List.of(weapons), null));
    }

    @Test
    void sheetFilesGiveWeaponsWhichTheTokensShowWhileOnWithoutDamageOrDurabilityForPlayers() {
        sheets.replace(gm, sessionId, hero, new SheetInput(null, null, null, null, null,
                List.of(new SheetInput.Gear("Boots", null, 1, null, null, null))));
        CharacterSheets.Change change = replaceWeapons(weapon("Sword", null, " 1D8 ", 12),
                weapon("Dagger", false, "1D4", 8), weapon("boots", null, "1D2", 1));

        assertThat(change.sheet().sheet().gear())
                .extracting(GearDto::name, GearDto::weapon, GearDto::active, GearDto::damage, GearDto::durability,
                        GearDto::durabilityMax)
                .containsExactly(tuple("Boots", false, true, null, null, null),
                        tuple("Sword", true, true, "1D8", 12, 12), tuple("Dagger", true, false, "1D4", 8, 8));
        BoardEvent tokenEvent = change.tokens().getFirst();
        assertThat(tokenEvent.token().weapons()).containsExactly(new WeaponDto("Sword", "1D8", 12, 12));
        assertThat(filter.forPlayers(tokenEvent).token().weapons())
                .containsExactly(new WeaponDto("Sword", null, null, null));

        UUID dagger = change.sheet().sheet().gear().get(2).id();
        CharacterSheets.Change drawn = sheets.setGear(player, sessionId, hero, new SheetGearRequest(null, dagger, true));
        assertThat(drawn.tokens().getFirst().token().weapons()).extracting(WeaponDto::name)
                .containsExactly("Sword", "Dagger");
    }

    @Test
    void tokensShowWeaponsWithTheDerivedValuesTheyReferenceFilledInWhileTheSheetKeepsTheReferences() {
        campaignStats.update(gm, sessionId, new UpdateCampaignStatsRequest(snapshots.snapshot(gm, sessionId).stats(),
                null, List.of(new DerivedValue("Bonus", "weapons", "$CHA > 12 ? '+1T6+1T6+1T6' : ''")), null));
        String longName = "x".repeat(32) + "{bonus}";

        CharacterSheets.Change change = sheets.replace(gm, sessionId, hero, new SheetInput(Map.of("CHA", 14), null,
                null, null, null, null, List.of(weapon("Axe {Bonus}", null, "1T8{ bonus }", 10),
                weapon(longName, null, "1T4{unknown}", 5)), null));

        assertThat(change.sheet().sheet().gear()).extracting(GearDto::name, GearDto::damage)
                .containsExactly(tuple("Axe {Bonus}", "1T8{ bonus }"), tuple(longName, "1T4{unknown}"));
        assertThat(change.tokens().getFirst().token().weapons()).containsExactly(
                new WeaponDto("Axe +1T6+1T6+1T6", "1T8+1T6+1T6+1T6", 10, 10),
                new WeaponDto(("x".repeat(32) + "+1T6+1T6+1T6").substring(0, 40), "1T4{unknown}", 5, 5));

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
        assertThat(sheets.replace(gm, sessionId, hero, new SheetInput(null, Map.of("Dodge", 30), null)).sheet()
                .sheet().gear()).extracting(GearDto::name).containsExactly("Sword");

        sheets.replace(gm, sessionId, hero, new SheetInput(null, null, null, null, null,
                List.of(new SheetInput.Gear("Boots", null, 1, null, null, null))));
        UUID boots = sheets.get(gm, sessionId, hero).gear().getFirst().id();
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(null, boots, null, null, 3))).hasMessageContaining("no durability");
        assertThatThrownBy(() -> sheets.setGear(player, sessionId, hero,
                new SheetGearRequest(null, boots, true, null, 3))).hasMessageContaining("Give either");
    }

    @Test
    void theLibraryHasWeaponsWhoseCopiesStartAtFullDurability() {
        GearDto axe = new GearDto(null, "Axe", null, null, List.of(new StatChange(cha, 1)), null, true, "2D6", 5, 20);
        GearDto template = gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(), axe)))
                .gear().get(1);
        assertThat(template).extracting(GearDto::weapon, GearDto::damage, GearDto::durability,
                GearDto::durabilityMax).containsExactly(true, "2D6", null, 20);

        GearDto copy = sheets.setGear(player, sessionId, hero, new SheetGearRequest(template.id(), null, null))
                .sheet().sheet().gear().getFirst();
        assertThat(copy).extracting(GearDto::name, GearDto::weapon, GearDto::active, GearDto::durability,
                GearDto::durabilityMax).containsExactly("Axe", true, true, 20, 20);

        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Axe", null, null, null, null, true, "x".repeat(41), null, null)))))
                .hasMessageContaining("damage");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(
                new GearDto(null, "Axe", null, null, null, null, true, null, null, 1000)))))
                .hasMessageContaining("from 0 to 999");
        assertThatThrownBy(() -> gear.update(gm, sessionId, new UpdateCampaignGearRequest(List.of(dragonskin(),
                new GearDto(null, "Dragonskin", null, null, null, null, true, null, null, null)))))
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
        GearDto copy = sheets.setGear(player, sessionId, hero, new SheetGearRequest(template.id(), null, null))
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
    void archivesFromBeforeArmorPerLocationGiveTheArmorAtEachOfTheirLocations() {
        assertThat(SheetArchive.gearInput(new GearEntry("Byrnie", true, 5, null, List.of(3, 4), null, null)))
                .isEqualTo(new SheetInput.Gear("Byrnie", true, null, Map.of(3, 5, 4, 5), null, null));
        assertThat(SheetArchive.gearInput(new GearEntry("Cloak", null, 1, null, List.of(), null, null)).ap())
                .isEqualTo(1);
    }
}
