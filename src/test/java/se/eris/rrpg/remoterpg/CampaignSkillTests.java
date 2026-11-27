package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** The campaign's list of skills with its groups: who edits it, the checks, and renames reaching the sheets. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class CampaignSkillTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignSkills campaignSkills;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID hero;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Skills", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        UUID mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
    }

    private static CampaignSkillDto skill(String name) {
        return new CampaignSkillDto(null, name, false);
    }

    private static CampaignSkillDto group(String name) {
        return new CampaignSkillDto(null, name, true);
    }

    private List<CampaignSkillDto> save(List<CampaignSkillDto> list) {
        return campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(list)).event().skills();
    }

    @Test
    void aNewCampaignHasNoSkillsAndTheGmSavesThemWithGroupsForEverybody() {
        assertThat(snapshots.snapshot(player, sessionId).skills()).isEmpty();

        RulesUpdate update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                group("Uppfattning"), skill(" Lyssna "), skill("Upptäcka fara"), group("Tjuvfärdigheter"),
                skill("Smyga"))));

        assertThat(update.event().type()).isEqualTo(EventType.SKILLS_CHANGED);
        assertThat(filter.forPlayers(update.event())).isEqualTo(update.event());
        assertThat(update.sheets()).isEmpty();
        assertThat(snapshots.snapshot(player, sessionId).skills())
                .isEqualTo(update.event().skills())
                .extracting(CampaignSkillDto::name, CampaignSkillDto::group)
                .containsExactly(
                        tuple("Uppfattning", true),
                        tuple("Lyssna", false),
                        tuple("Upptäcka fara", false),
                        tuple("Tjuvfärdigheter", true),
                        tuple("Smyga", false));
    }

    @Test
    void keepingIdsReordersAndRemovingLeavesTheOthers() {
        List<CampaignSkillDto> saved = save(List.of(skill("Climb"), skill("Swim"), skill("Ride")));

        List<CampaignSkillDto> again = save(List.of(saved.get(2), group("Outdoors"), saved.get(0)));

        assertThat(again).extracting(CampaignSkillDto::name).containsExactly("Ride", "Outdoors", "Climb");
        assertThat(again.get(0).id()).isEqualTo(saved.get(2).id());
        assertThat(again.get(2).id()).isEqualTo(saved.get(0).id());
    }

    @Test
    void renamingASkillRenamesItOnTheSheetsButRemovingOneKeepsTheirValues() {
        List<CampaignSkillDto> saved = save(List.of(skill("Sneak"), skill("Climb")));
        Map<String, Integer> values = new LinkedHashMap<>();
        values.put("sneak", 40);
        values.put("Climb", 30);
        values.put("Swim", 20);
        sheets.replace(gm, sessionId, hero, new SheetInput(Map.of(), values, null));

        RulesUpdate update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                new CampaignSkillDto(saved.getFirst().id(), "Smyga", false))));

        assertThat(update.sheets()).hasSize(1);
        assertThat(update.sheets().getFirst().owners()).containsExactly(player.participantId());
        assertThat(sheets.get(gm, sessionId, hero).skills()).containsExactly(new CharacterSheetDto.Skill("Smyga", 40, 0),
                new CharacterSheetDto.Skill("Climb", 30, 0), new CharacterSheetDto.Skill("Swim", 20, 0));
    }

    @Test
    void aRenameOntoASkillTheSheetAlreadyHasLeavesTheSheetAlone() {
        List<CampaignSkillDto> saved = save(List.of(skill("Sneak")));
        Map<String, Integer> values = new LinkedHashMap<>();
        values.put("Sneak", 40);
        values.put("Hide", 30);
        sheets.replace(gm, sessionId, hero, new SheetInput(Map.of(), values, null));

        RulesUpdate update = campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(List.of(
                new CampaignSkillDto(saved.getFirst().id(), "hide", false))));

        assertThat(update.sheets()).isEmpty();
        assertThat(sheets.get(gm, sessionId, hero).skills()).extracting(CharacterSheetDto.Skill::name)
                .containsExactly("Sneak", "Hide");
    }

    @Test
    void onlyTheGmEditsAndBadListsAreRefused() {
        assertThatThrownBy(() -> campaignSkills.update(player, sessionId,
                new UpdateCampaignSkillsRequest(List.of(skill("Climb")))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> save(List.of(skill("Climb"), skill("climb"))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("two skills called climb");
        assertThatThrownBy(() -> save(List.of(group(" "))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("needs a name");
        assertThatThrownBy(() -> save(List.of(skill("x".repeat(CampaignSkills.MAX_NAME + 1)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most");
        assertThatThrownBy(() -> save(List.of(new CampaignSkillDto(UUID.randomUUID(), "Climb", false))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown skill");
        List<CampaignSkillDto> tooMany = new ArrayList<>();
        for (int i = 0; i <= CampaignSkills.MAX_SKILLS; i++) {
            tooMany.add(skill("Skill " + i));
        }
        assertThatThrownBy(() -> save(tooMany))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most " + CampaignSkills.MAX_SKILLS);

        save(List.of(group("Same"), skill("Climb"), group("Same")));
        assertThat(snapshots.snapshot(gm, sessionId).skills()).hasSize(3);
    }

    @Test
    void theGmTurnsTrackingExperienceOnWithTheListAndAnOlderClientLeavesItAlone() {
        assertThat(snapshots.snapshot(gm, sessionId).trackExperience()).isFalse();
        RulesUpdate update = campaignSkills.update(gm, sessionId,
                new UpdateCampaignSkillsRequest(List.of(new CampaignSkillDto(null, "Dodge", false)), true));
        assertThat(update.event().trackExperience()).isTrue();
        assertThat(filter.forPlayers(update.event()).trackExperience()).isTrue();
        assertThat(snapshots.snapshot(gm, sessionId).trackExperience()).isTrue();

        campaignSkills.update(gm, sessionId, new UpdateCampaignSkillsRequest(snapshots.snapshot(gm, sessionId).skills()));
        assertThat(snapshots.snapshot(gm, sessionId).trackExperience()).isTrue();
    }
}
