package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.AddHitLocationTablesRequest;
import se.eris.rrpg.remoterpg.dto.AddMemberRequest;
import se.eris.rrpg.remoterpg.dto.AddedHitLocationTablesDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignPictureRequest;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatsDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.InitiativeRequest;
import se.eris.rrpg.remoterpg.dto.DistancesRequest;
import se.eris.rrpg.remoterpg.dto.TestsRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.dto.SheetLayoutRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignTests;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * GM: a campaign's settings: its name, members and join code, and its rules (states, hit points, stats, skills, how
 * sheets are laid out, the library of gear, initiative). Each change is sent to the campaign as an event.
 */
@RestController
@RequestMapping("/api")
public class CampaignSettingsController {

    private final SessionService sessions;
    private final CampaignMembers members;
    private final BoardEventPublisher publisher;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final UserAccess users;
    private final SheetLayouts sheetLayouts;
    private final CampaignInitiative campaignInitiative;
    private final CampaignTests campaignTests;
    private final CampaignPicture campaignPicture;
    private final BoardSettings boardSettings;

    public CampaignSettingsController(SessionService sessions, CampaignMembers members,
                                      BoardEventPublisher publisher,
                                      CampaignStates campaignStates, HitLocations hitLocations,
                                      CampaignStats campaignStats, CampaignSkills campaignSkills,
                                      CampaignGears campaignGears, UserAccess users, SheetLayouts sheetLayouts,
                                      CampaignInitiative campaignInitiative, CampaignPicture campaignPicture,
                                      CampaignTests campaignTests, BoardSettings boardSettings) {
        this.campaignTests = campaignTests;
        this.boardSettings = boardSettings;
        this.campaignPicture = campaignPicture;
        this.campaignInitiative = campaignInitiative;
        this.sessions = sessions;
        this.members = members;
        this.publisher = publisher;
        this.campaignStates = campaignStates;
        this.hitLocations = hitLocations;
        this.campaignStats = campaignStats;
        this.campaignSkills = campaignSkills;
        this.campaignGears = campaignGears;
        this.users = users;
        this.sheetLayouts = sheetLayouts;
    }

    /** GM: adds a user who has signed in, by email, as a player; the campaign is then in their list. */
    @PostMapping("/sessions/{sessionId}/members")
    public void addMember(@PathVariable UUID sessionId, @Valid @RequestBody AddMemberRequest body,
                          ParticipantPrincipal actor, HttpServletRequest request) {
        publisher.publish(sessionId, members.addMember(actor, users.currentUserId(request).orElse(null), sessionId,
                body.email()));
    }

    /** GM: a new join code; the old one no longer lets anyone join. */
    @PostMapping("/sessions/{sessionId}/join-code")
    public @NonNull Map<String, String> newJoinCode(@PathVariable UUID sessionId, ParticipantPrincipal actor,
                                                    HttpServletRequest request) {
        return Map.of("joinCode",
                sessions.newJoinCode(actor, users.currentUserId(request).orElse(null), sessionId));
    }

    /** GM: renames the campaign for everybody in it and returns the name as stored. */
    @PutMapping("/sessions/{sessionId}/name")
    public @NonNull SessionNameDto rename(@PathVariable UUID sessionId, @RequestBody SessionNameDto request,
                                          ParticipantPrincipal actor) {
        BoardEvent event = sessions.rename(actor, sessionId, request.name());
        publisher.publish(sessionId, event);
        return new SessionNameDto(event.sessionName());
    }

    /** GM: saves the campaign's list of PC/NPC states and returns it as stored. */
    @PutMapping("/sessions/{sessionId}/states")
    public List<CampaignStateDto> updateStates(@PathVariable UUID sessionId,
                                               @RequestBody UpdateCampaignStatesRequest request,
                                               ParticipantPrincipal actor) {
        List<BoardEvent> events = campaignStates.update(actor, sessionId, request);
        events.forEach(publisher.to(sessionId));
        return events.getFirst().states();
    }

    /** GM: saves the campaign's hit point settings and returns them as stored; the sheets are sent again. */
    @PutMapping("/sessions/{sessionId}/hit-points")
    public HitPointsDto updateHitPoints(@PathVariable UUID sessionId, @RequestBody HitPointsDto request,
                                        ParticipantPrincipal actor) {
        RulesUpdate update = hitLocations.updateWithSheets(actor, sessionId, request);
        publisher.publishRules(sessionId, update);
        return update.event().hitPoints();
    }

    /**
     * GM: copies hit location tables into the campaign, as a table project's library of bodies gives them, adding only
     * those whose names it lacks (see {@link HitLocations#addTables}), and says which were added and which left out
     * as the campaign was full; everybody gets the settings again when any was added.
     */
    @PostMapping("/sessions/{sessionId}/hit-points/tables")
    public AddedHitLocationTablesDto addHitLocationTables(@PathVariable UUID sessionId,
                                                          @RequestBody AddHitLocationTablesRequest request,
                                                          ParticipantPrincipal actor) {
        HitLocations.Added added = hitLocations.addTables(actor, sessionId, request.tables());
        if (added.event() != null) {
            publisher.publish(sessionId, added.event());
        }
        return added.result();
    }

    /**
     * GM: saves whether the campaign uses initiative, and how (null: it does not), and returns it as stored; everybody
     * gets the settings again.
     */
    @PutMapping("/sessions/{sessionId}/initiative")
    public @NonNull InitiativeRequest updateInitiative(@PathVariable UUID sessionId,
                                                       @RequestBody InitiativeRequest request,
                                                       ParticipantPrincipal actor) {
        BoardEvent event = campaignInitiative.update(actor, sessionId, request == null ? null : request.initiative());
        publisher.publish(sessionId, event);
        return new InitiativeRequest(event.settings().initiative());
    }

    /**
     * GM: saves how long a square is and how its diagonals count (null: the defaults), and returns them as stored;
     * everybody gets the settings again.
     */
    @PutMapping("/sessions/{sessionId}/distances")
    public @NonNull DistancesRequest updateDistances(@PathVariable UUID sessionId,
                                                     @RequestBody DistancesRequest request,
                                                     ParticipantPrincipal actor) {
        BoardEvent event = boardSettings.updateDistances(actor, sessionId,
                request == null ? null : request.distances());
        publisher.publish(sessionId, event);
        return new DistancesRequest(event.settings().distances());
    }

    /**
     * GM: saves how the tests rolled from the sheets are rolled and judged (null: the defaults), and returns them as
     * stored; everybody gets the settings again.
     */
    @PutMapping("/sessions/{sessionId}/tests")
    public @NonNull TestsRequest updateTests(@PathVariable UUID sessionId, @RequestBody TestsRequest request,
                                             ParticipantPrincipal actor) {
        BoardEvent event = campaignTests.update(actor, sessionId, request == null ? null : request.tests());
        publisher.publish(sessionId, event);
        return new TestsRequest(event.settings().tests());
    }

    /**
     * GM: makes one of the campaign's images its picture, shown with it on the home page of everybody in it (null
     * {@code imageId}: none), and returns it as stored; everybody gets the settings again.
     */
    @PutMapping("/sessions/{sessionId}/picture")
    public @NonNull CampaignPictureRequest updatePicture(@PathVariable UUID sessionId,
                                                         @RequestBody CampaignPictureRequest request,
                                                         ParticipantPrincipal actor) {
        BoardEvent event = campaignPicture.update(actor, sessionId, request == null ? null : request.imageId());
        publisher.publish(sessionId, event);
        return new CampaignPictureRequest(event.settings().campaignImageId());
    }

    /** GM: the campaign's stats, with how many sheets have a value for each. */
    @GetMapping("/sessions/{sessionId}/stats")
    public CampaignStatsDto stats(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return campaignStats.withCounts(actor, sessionId);
    }

    /**
     * GM: saves the campaign's list of stats and returns it as stored; the sheets are sent again. Its derived values
     * may roll on the table projects of the user who saves them.
     */
    @PutMapping("/sessions/{sessionId}/stats")
    public List<CampaignStatDto> updateStats(@PathVariable UUID sessionId,
                                             @RequestBody UpdateCampaignStatsRequest request, GeneratorUser user) {
        RulesUpdate update = campaignStats.updateWithSheets(user.actor(), sessionId, request, user.owner());
        publisher.publishRules(sessionId, update);
        return update.event().stats();
    }

    /** GM: saves the campaign's list of skills and returns it as stored; renamed skills are renamed on the sheets. */
    @PutMapping("/sessions/{sessionId}/skills")
    public List<CampaignSkillDto> updateSkills(@PathVariable UUID sessionId,
                                               @RequestBody UpdateCampaignSkillsRequest request,
                                               ParticipantPrincipal actor) {
        RulesUpdate update = campaignSkills.update(actor, sessionId, request);
        publisher.publishRules(sessionId, update);
        return update.event().skills();
    }

    /**
     * GM: the layouts of the signed-in user's other campaigns they are a GM of, to copy one into this campaign; none
     * for a GM without an account.
     */
    @GetMapping("/sessions/{sessionId}/sheet-layout/others")
    public List<SheetLayouts.Source> otherSheetLayouts(@PathVariable UUID sessionId, ParticipantPrincipal actor,
                                                       HttpServletRequest request) {
        List<SessionInfo> campaigns = users.currentUserId(request).map(members::campaignsOf).orElse(List.of());
        return sheetLayouts.others(actor, sessionId, campaigns);
    }

    /**
     * GM: saves how the campaign's sheets are laid out, the full sheet (null: the default layout) and the Sheet panel
     * (null: as the full sheet), and returns them as stored.
     */
    @PutMapping("/sessions/{sessionId}/sheet-layout")
    public @NonNull SheetLayoutRequest updateSheetLayout(@PathVariable UUID sessionId,
                                                         @RequestBody SheetLayoutRequest request,
                                                         ParticipantPrincipal actor) {
        BoardEvent event = sheetLayouts.update(actor, sessionId,
                request.layout(), request.panelLayout());
        publisher.publish(sessionId, event);
        return new SheetLayoutRequest(event.sheetLayout(), event.sheetPanelLayout());
    }

    /** GM: saves the campaign's library of gear and returns it as stored; sheets keep their copies. */
    @PutMapping("/sessions/{sessionId}/gear")
    public List<GearDto> updateGear(@PathVariable UUID sessionId, @RequestBody UpdateCampaignGearRequest request,
                                    ParticipantPrincipal actor) {
        BoardEvent event = campaignGears.update(actor, sessionId, request);
        publisher.publish(sessionId, event);
        return event.gear();
    }
}
