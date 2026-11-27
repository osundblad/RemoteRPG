package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.AddMemberRequest;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatsDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetLayoutRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * GM: a campaign's settings: its name, members and join code, and its rules (states, hit points, stats, skills, how
 * sheets are laid out, the library of gear). Each change is sent to the campaign as an event.
 */
@RestController
@RequestMapping("/api")
public class CampaignSettingsController {

    private final SessionService sessions;
    private final BoardEventPublisher publisher;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CharacterSheets characterSheets;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final GeneratorOwner owners;
    private final UserAccess users;
    private final SheetLayouts sheetLayouts;

    public CampaignSettingsController(SessionService sessions, BoardEventPublisher publisher,
                                      CampaignStates campaignStates, HitLocations hitLocations,
                                      CampaignStats campaignStats, CharacterSheets characterSheets,
                                      CampaignSkills campaignSkills, CampaignGears campaignGears, GeneratorOwner owners,
                                      UserAccess users, SheetLayouts sheetLayouts) {
        this.sessions = sessions;
        this.publisher = publisher;
        this.campaignStates = campaignStates;
        this.hitLocations = hitLocations;
        this.campaignStats = campaignStats;
        this.characterSheets = characterSheets;
        this.campaignSkills = campaignSkills;
        this.campaignGears = campaignGears;
        this.owners = owners;
        this.users = users;
        this.sheetLayouts = sheetLayouts;
    }

    /** GM: adds a user who has signed in, by email, as a player; the campaign is then in their list. */
    @PostMapping("/sessions/{sessionId}/members")
    public void addMember(@PathVariable UUID sessionId, @Valid @RequestBody AddMemberRequest body,
                          Principal principal) {
        publisher.publish(sessionId, sessions.addMember(Principals.from(principal), sessionId, body.email()));
    }

    /** GM: a new join code; the old one no longer lets anyone join. */
    @PostMapping("/sessions/{sessionId}/join-code")
    public Map<String, String> newJoinCode(@PathVariable UUID sessionId, Principal principal) {
        return Map.of("joinCode", sessions.newJoinCode(Principals.from(principal), sessionId));
    }

    /** GM: renames the campaign for everybody in it and returns the name as stored. */
    @PutMapping("/sessions/{sessionId}/name")
    public SessionNameDto rename(@PathVariable UUID sessionId, @RequestBody SessionNameDto request,
                                 Principal principal) {
        BoardEvent event = sessions.rename(Principals.from(principal), sessionId, request.name());
        publisher.publish(sessionId, event);
        return new SessionNameDto(event.sessionName());
    }

    /** GM: saves the campaign's list of PC/NPC states and returns it as stored. */
    @PutMapping("/sessions/{sessionId}/states")
    public List<CampaignStateDto> updateStates(@PathVariable UUID sessionId,
                                               @RequestBody UpdateCampaignStatesRequest request, Principal principal) {
        List<BoardEvent> events = campaignStates.update(Principals.from(principal), sessionId, request);
        events.forEach(publisher.to(sessionId));
        return events.getFirst().states();
    }

    /** GM: saves the campaign's hit point settings and returns them as stored; the sheets are sent again. */
    @PutMapping("/sessions/{sessionId}/hit-points")
    public HitPointsDto updateHitPoints(@PathVariable UUID sessionId, @RequestBody HitPointsDto request,
                                        Principal principal) {
        BoardEvent event = hitLocations.update(Principals.from(principal), sessionId, request);
        publisher.publish(sessionId, event);
        characterSheets.refreshSheets(sessionId).forEach(publisher::publishSheet);
        characterSheets.refreshWounds(sessionId).forEach(publisher.to(sessionId));
        return event.hitPoints();
    }

    /** GM: the campaign's stats, with how many sheets have a value for each. */
    @GetMapping("/sessions/{sessionId}/stats")
    public CampaignStatsDto stats(@PathVariable UUID sessionId, Principal principal) {
        return campaignStats.withCounts(Principals.from(principal), sessionId);
    }

    /** GM: saves the campaign's list of stats and returns it as stored; the sheets are sent again. */
    @PutMapping("/sessions/{sessionId}/stats")
    public List<CampaignStatDto> updateStats(@PathVariable UUID sessionId,
                                             @RequestBody UpdateCampaignStatsRequest request, Principal principal,
                                             HttpServletRequest http) {
        List<CampaignStatDto> before = campaignStats.list(sessionId);
        BoardEvent event = campaignStats.update(Principals.from(principal), sessionId, request, owners.of(http));
        publisher.publish(sessionId, event);
        BoardEvent layout = sheetLayouts.statsRenamed(sessionId, before, event.stats());
        if (layout != null) {
            publisher.publish(sessionId, layout);
        }
        characterSheets.refreshSheets(sessionId).forEach(publisher::publishSheet);
        return event.stats();
    }

    /** GM: saves the campaign's list of skills and returns it as stored; renamed skills are renamed on the sheets. */
    @PutMapping("/sessions/{sessionId}/skills")
    public List<CampaignSkillDto> updateSkills(@PathVariable UUID sessionId,
                                               @RequestBody UpdateCampaignSkillsRequest request, Principal principal) {
        CampaignSkills.Update update = campaignSkills.update(Principals.from(principal), sessionId, request);
        publisher.publish(sessionId, update.event());
        update.sheets().forEach(publisher::publishSheet);
        if (update.layout() != null) {
            publisher.publish(sessionId, update.layout());
        }
        return update.event().skills();
    }

    /**
     * GM: the layouts of the signed-in user's other campaigns they are a GM of, to copy one into this campaign; none for
     * a GM without an account.
     */
    @GetMapping("/sessions/{sessionId}/sheet-layout/others")
    public List<SheetLayouts.Source> otherSheetLayouts(@PathVariable UUID sessionId, Principal principal,
                                                       HttpServletRequest request) {
        List<SessionInfo> campaigns = users.currentUserId(request).map(sessions::campaignsOf).orElse(List.of());
        return sheetLayouts.others(Principals.from(principal), sessionId, campaigns);
    }

    /**
     * GM: saves how the campaign's sheets are laid out, the full sheet (null: the default layout) and the Sheet panel
     * (null: as the full sheet), and returns them as stored.
     */
    @PutMapping("/sessions/{sessionId}/sheet-layout")
    public SheetLayoutRequest updateSheetLayout(@PathVariable UUID sessionId, @RequestBody SheetLayoutRequest request,
                                                Principal principal) {
        BoardEvent event = sheetLayouts.update(Principals.from(principal), sessionId,
                request.layout(), request.panelLayout());
        publisher.publish(sessionId, event);
        return new SheetLayoutRequest(event.sheetLayout(), event.sheetPanelLayout());
    }

    /** GM: saves the campaign's library of gear and returns it as stored; sheets keep their copies. */
    @PutMapping("/sessions/{sessionId}/gear")
    public List<GearDto> updateGear(@PathVariable UUID sessionId, @RequestBody UpdateCampaignGearRequest request,
                                    Principal principal) {
        BoardEvent event = campaignGears.update(Principals.from(principal), sessionId, request);
        publisher.publish(sessionId, event);
        return event.gear();
    }
}
