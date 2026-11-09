package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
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
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.HitLocations;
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
    BoardService board;
    @Autowired
    CampaignGears gear;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    PlayerFilter filter;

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
        UUID mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        SessionInfo q = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Bob", null)).info();
        otherPlayer = new ParticipantPrincipal(q.participantId(), sessionId, Role.PLAYER);
        hero = board.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        cha = sessions.snapshot(gm, sessionId).stats().stream().filter(s -> s.abbreviation().equals("CHA"))
                .findFirst().orElseThrow().id();
    }

    private GearDto dragonskin() {
        return new GearDto(null, "Dragonskin", null, List.of(new ArmorChange(null, 6)), List.of(new StatChange(cha, -4)),
                List.of());
    }

    @Test
    void armorIsOnlyOnWithHitPoints() {
        HitLocationTableDto hp = sessions.snapshot(gm, sessionId).hitPoints().defaultTable();
        BoardEvent off = hitLocations.update(gm, sessionId, new HitPointsDto(false, true, true, hp.die(),
                hp.locations(), false, null, true));
        assertThat(off.hitPoints().armorEnabled()).isFalse();

        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, hp.die(), hp.locations(), false, null,
                true));
        assertThat(sessions.snapshot(player, sessionId).hitPoints().armorEnabled()).isTrue();
    }

    @Test
    void sheetsHaveBaseArmorPointsFromTheFileAtTotalHpAndTheLocations() {
        int head = sessions.snapshot(gm, sessionId).hitPoints().defaultTable().locations().stream()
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
        assertThat(sessions.snapshot(player, sessionId).gear()).extracting(GearDto::name, GearDto::armor)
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

        UUID str = sessions.snapshot(gm, sessionId).stats().getFirst().id();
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

    @Test
    void archivesFromBeforeArmorPerLocationGiveTheArmorAtEachOfTheirLocations() {
        assertThat(CharacterSheets.gearInput(new GearEntry("Byrnie", true, 5, null, List.of(3, 4), null, null)))
                .isEqualTo(new SheetInput.Gear("Byrnie", true, null, Map.of(3, 5, 4, 5), null, null));
        assertThat(CharacterSheets.gearInput(new GearEntry("Cloak", null, 1, null, List.of(), null, null)).ap())
                .isEqualTo(1);
    }
}
