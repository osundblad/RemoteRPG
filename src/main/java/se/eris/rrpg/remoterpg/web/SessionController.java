package se.eris.rrpg.remoterpg.web;

import se.eris.rrpg.remoterpg.service.ObjectImportService;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.dto.AddMemberRequest;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.DisplayNameRequest;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatsDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetExperienceRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.SheetLayoutRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.FromLibraryRequest;
import se.eris.rrpg.remoterpg.dto.ImageUploaded;
import se.eris.rrpg.remoterpg.dto.InviteInfo;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.dto.SetMapRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.VttDocument;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CampaignSkills;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetLayouts;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Thumbnails;
import se.eris.rrpg.remoterpg.service.VttExportService;
import se.eris.rrpg.remoterpg.service.VttImportService;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.ArrayList;
import java.util.HashSet;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class SessionController {

    private final SessionService sessions;
    private final BoardSnapshots snapshots;
    private final MapService maps;
    private final ImageService images;
    private final SessionLogin login;
    private final BoardEventPublisher publisher;
    private final Thumbnails thumbnails;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CharacterSheets characterSheets;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;

    private final GeneratorOwner owners;
    private final JoinThrottle joinThrottle;
    private final UserAccess users;
    private final Users userService;
    private final ObjectImportService objectImports;
    private final VttImportService vttImports;
    private final MapFileService mapFiles;
    private final VttExportService vttExports;
    private final LibraryService library;
    private final ParticipantSockets sockets;
    private final ConnectionCheck connections;
    private final SheetLayouts sheetLayouts;
    private final FloorCommands floorCommands;

    public SessionController(SessionService sessions, BoardSnapshots snapshots, MapService maps, ImageService images, SessionLogin login,
                             BoardEventPublisher publisher, Thumbnails thumbnails, CampaignStates campaignStates,
                             HitLocations hitLocations, CampaignStats campaignStats,
                             CharacterSheets characterSheets, CampaignSkills campaignSkills,
                             CampaignGears campaignGears, GeneratorOwner owners, JoinThrottle joinThrottle,
                             UserAccess users, Users userService, ObjectImportService objectImports,
                             VttImportService vttImports, MapFileService mapFiles,
                             VttExportService vttExports, LibraryService library, ParticipantSockets sockets, ConnectionCheck connections,
                             SheetLayouts sheetLayouts, FloorCommands floorCommands) {
        this.sheetLayouts = sheetLayouts;
        this.floorCommands = floorCommands;
        this.sockets = sockets;
        this.connections = connections;
        this.objectImports = objectImports;
        this.vttImports = vttImports;
        this.mapFiles = mapFiles;
        this.vttExports = vttExports;
        this.library = library;
        this.owners = owners;
        this.users = users;
        this.userService = userService;
        this.joinThrottle = joinThrottle;
        this.campaignGears = campaignGears;
        this.campaignSkills = campaignSkills;
        this.campaignStates = campaignStates;
        this.campaignStats = campaignStats;
        this.characterSheets = characterSheets;
        this.hitLocations = hitLocations;
        this.sessions = sessions;
        this.snapshots = snapshots;
        this.maps = maps;
        this.images = images;
        this.login = login;
        this.publisher = publisher;
        this.thumbnails = thumbnails;
    }

    /**
     * Creates a session; the caller becomes its game master and is logged in. A signed-in user owns it (see
     * AccessControl.md).
     */
    @PostMapping("/sessions")
    public SessionInfo create(@Valid @RequestBody CreateSessionRequest request, HttpServletRequest httpRequest) {
        SessionInfo info = sessions.create(request, users.currentUserId(httpRequest).orElse(null));
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()), httpRequest);
        return info;
    }

    /**
     * Joins a session as a player using the GM's join code. Wrong codes are counted, against guessing (see
     * {@link JoinThrottle}).
     */
    @PostMapping("/sessions/join")
    public SessionInfo join(@Valid @RequestBody JoinSessionRequest request, HttpServletRequest httpRequest) {
        JoinThrottle.Attempt attempt = joinThrottle.attempt(browserOf(httpRequest), httpRequest.getRemoteAddr());
        SessionService.JoinResult result;
        try {
            result = sessions.join(request, users.currentUserId(httpRequest).orElse(null));
        } catch (ResponseStatusException e) {
            if (e.getStatusCode() != HttpStatus.NOT_FOUND) {
                attempt.cleared(); // only a wrong code counts
            }
            throw e;
        } catch (RuntimeException e) {
            attempt.cleared();
            throw e;
        }
        attempt.cleared();
        SessionInfo info = result.info();
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()), httpRequest);
        publisher.publish(info.sessionId(), BoardEvent.participantJoined(result.participant()));
        return info;
    }

    /**
     * The name of the campaign an invite link's join code is for, shown before joining; open to everybody, like
     * joining. A code no campaign has counts as a wrong code, as when joining (see {@link JoinThrottle}), so this
     * cannot be used to guess codes either.
     */
    @GetMapping("/sessions/invite/{joinCode}")
    public InviteInfo invite(@PathVariable String joinCode, HttpServletRequest httpRequest) {
        JoinThrottle.Attempt attempt = joinThrottle.attempt(browserOf(httpRequest), httpRequest.getRemoteAddr());
        if (joinCode.length() > 16) { // as long as a join code may be when joining
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No session with that join code");
        }
        InviteInfo invite;
        try {
            invite = sessions.invite(joinCode);
        } catch (ResponseStatusException e) {
            if (e.getStatusCode() != HttpStatus.NOT_FOUND) {
                attempt.cleared(); // only a wrong code counts
            }
            throw e;
        } catch (RuntimeException e) {
            attempt.cleared();
            throw e;
        }
        attempt.cleared();
        return invite;
    }

    /**
     * What tells this browser apart for the join throttle: its CSRF cookie, which it sends with every join. Null when
     * it sent none.
     */
    private static String browserOf(HttpServletRequest request) {
        if (request.getCookies() == null) {
            return null;
        }
        for (Cookie cookie : request.getCookies()) {
            if (cookie.getName().equals("XSRF-TOKEN")) {
                return cookie.getValue();
            }
        }
        return null;
    }

    /** Who am I? Lets the SPA resume after a page reload. */
    @GetMapping("/me")
    public SessionInfo me(Principal principal) {
        return sessions.me(Principals.from(principal));
    }

    /**
     * Every campaign this browser is logged in to, the latest first, then the other campaigns of the user signed in
     * (from any device), for choosing one in a new tab. Open one with {@link #enter}.
     */
    @GetMapping("/me/logins")
    public List<SessionInfo> logins(HttpServletRequest request) {
        List<SessionInfo> infos = new ArrayList<>();
        Set<UUID> listed = new HashSet<>();
        for (ParticipantPrincipal principal : login.all(request)) {
            if (connections.now(principal) == ConnectionCheck.Verdict.GONE) {
                continue; // removed, or a blocked user's: as the campaign logins filter has it
            }
            try {
                infos.add(sessions.me(principal));
                listed.add(principal.participantId());
            } catch (ResponseStatusException gone) {
                // the campaign or the participant was deleted
            }
        }
        users.currentUserId(request).ifPresent(userId -> sessions.campaignsOf(userId).stream()
                .filter(info -> !listed.contains(info.participantId()))
                .forEach(infos::add));
        return infos;
    }

    /**
     * Changes the signed-in user's own display name (see AccessControl.md); their name in every campaign they are in
     * changes too, and its players see it at once.
     */
    @PutMapping("/me/display-name")
    public Map<String, String> setDisplayName(@Valid @RequestBody DisplayNameRequest body, HttpServletRequest request) {
        AppUser me = users.currentUser(request)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
        Users.ServerRole role = UserAccess.signIn(request).flatMap(users::roleOf).orElse(Users.ServerRole.PENDING);
        AppUser renamed = userService.setDisplayName(new Users.Actor(role, me.getId()), me.getId(),
                body.displayName());
        sessions.renameMember(renamed.getId(), renamed.getDisplayName())
                .forEach(change -> publisher.publish(change.sessionId(), change.event()));
        return Map.of("displayName", renamed.getDisplayName());
    }

    /**
     * Logs this browser in as one of the campaigns of {@link #logins}: one it is logged in to already, or one of the
     * signed-in user's own (404 for any other).
     */
    @PostMapping("/me/logins/{participantId}")
    public SessionInfo enter(@PathVariable UUID participantId,
                             @RequestParam(defaultValue = "false") boolean asPlayer, HttpServletRequest request) {
        ParticipantPrincipal known = login.all(request).stream()
                .filter(p -> p.participantId().equals(participantId))
                .findFirst()
                .orElseGet(() -> sessions.ownParticipant(users.currentUserId(request).orElse(null), participantId));
        // The role is checked again on every request; asPlayer makes a GM act as a player (see AccessControl.md).
        ParticipantPrincipal principal = new ParticipantPrincipal(known.participantId(), known.sessionId(),
                known.role(), asPlayer);
        SessionInfo info = sessions.me(principal);
        login.login(principal, request);
        return info;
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

    /** Logs the tab's campaign login out; the browser's other campaigns stay logged in. */
    @PostMapping("/logout")
    public void logout(Principal principal, HttpServletRequest request) {
        UUID participantId = Principals.from(principal).participantId();
        login.logout(participantId, request);
        // The tab's connection ends with its login; the participant's other devices reconnect by themselves
        sockets.close(participantId, ParticipantSockets.ROLE_CHANGED);
    }

    /** The board; with {@code view=players} as the players get it, for the GM with {@code map} too if that is hidden. */
    @GetMapping("/sessions/{sessionId}/board")
    public BoardSnapshot board(@PathVariable UUID sessionId,
                               @RequestParam(name = "view", required = false) String view,
                               @RequestParam(name = "map", required = false) UUID map,
                               Principal principal) {
        return snapshots.snapshot(Principals.from(principal), sessionId, "players".equals(view), map);
    }

    /**
     * The link secret for a participant, with the join code, so a rejoin link can be built. A participant may ask for
     * their own; the game master may ask for any participant's (to hand a player a link that restores their identity).
     */
    @GetMapping("/sessions/{sessionId}/participants/{participantId}/rejoin-key")
    public RejoinKeyResponse rejoinKey(@PathVariable UUID sessionId, @PathVariable UUID participantId,
                                       Principal principal) {
        return sessions.rejoinKeyOf(Principals.from(principal), sessionId, participantId);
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

    /** The sheets the viewer may see: the GM every one, a player those of the PCs they control. */
    @GetMapping("/sessions/{sessionId}/sheets")
    public List<CharacterSheetDto> sheets(@PathVariable UUID sessionId, Principal principal) {
        return characterSheets.visible(Principals.from(principal), sessionId);
    }

    /** The sheet of a token's character: the GM may see any, a player those of the PCs they control. */
    @GetMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet")
    public CharacterSheetDto sheet(@PathVariable UUID sessionId, @PathVariable UUID tokenId, Principal principal) {
        return characterSheets.get(Principals.from(principal), sessionId, tokenId);
    }

    /** Replaces the sheet of a token's character with the one from a sheet file; returns it as stored. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet")
    public CharacterSheetDto uploadSheet(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                         @RequestBody SheetInput request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.replace(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Sets the current HP of a token's character at a hit location, or its Total HP; returns the sheet. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/hp")
    public CharacterSheetDto setCurrentHp(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                          @RequestBody SetCurrentHpRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setCurrentHp(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /**
     * Sets the experience a token's character has collected in one of its skills; returns the sheet. The GM's changes
     * are held until granted.
     */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/experience")
    public CharacterSheetDto setExperience(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                           @RequestBody SetExperienceRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setExperience(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Sets the temporary modifier of one of a token's character's stats; returns the sheet. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/stat-modifier")
    public CharacterSheetDto setStatModifier(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                             @RequestBody SetStatModifierRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setStatModifier(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Puts a copy of the campaign's gear on a token's character's sheet, or turns its gear on or off. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/gear")
    public CharacterSheetDto setGear(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                     @RequestBody SheetGearRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setGear(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** GM: grants the experience held in the skills of every character in the campaign; returns how many had some. */
    @PostMapping("/sessions/{sessionId}/experience/grant")
    public int grantAllHeldExperience(@PathVariable UUID sessionId, Principal principal) {
        List<CharacterSheets.Change> changes =
                characterSheets.grantAllHeldExperience(Principals.from(principal), sessionId);
        changes.forEach(publisher::publishSheet);
        return changes.size();
    }

    @PutMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void setMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                            @Valid @RequestBody SetMapRequest request, Principal principal) {
        BoardEvent event = maps.setImage(Principals.from(principal), sessionId, mapId, request.imageId(),
                request.width(), request.height());
        publisher.publish(sessionId, event);
    }

    @DeleteMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void clearMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId, Principal principal) {
        publisher.publish(sessionId, maps.clearImage(Principals.from(principal), sessionId, mapId));
    }

    @PostMapping(value = "/sessions/{sessionId}/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImageUploaded upload(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                @RequestParam(value = "type", defaultValue = "TOKEN") ImageType type,
                                Principal principal) {
        return new ImageUploaded(images.store(Principals.from(principal), sessionId, file, type));
    }

    /** GM only: the campaign's picture of a floor texture that comes with the app; see {@link ImageService#storeBuiltin}. */
    @PostMapping(value = "/sessions/{sessionId}/images/floor-texture", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImageUploaded uploadFloorTexture(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                            @RequestParam("builtin") String builtin, Principal principal) {
        return new ImageUploaded(images.storeBuiltin(Principals.from(principal), sessionId, file, builtin));
    }

    /** GM only: deletes one of the campaign's own floor textures, when no floor has it; see {@link FloorCommands#deleteTexture}. */
    @DeleteMapping("/sessions/{sessionId}/floor-textures/{imageId}")
    public void deleteFloorTexture(@PathVariable UUID sessionId, @PathVariable UUID imageId, Principal principal) {
        floorCommands.deleteTexture(Principals.from(principal), sessionId, imageId);
    }

    /**
     * GM only: a map as the players would get it with one more PC at ({@code x}, {@code y}) in board pixels,
     * for the GM's player view. Nothing is saved; the players get nothing new.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/preview")
    public MapBoardDto previewMap(@PathVariable UUID sessionId, @PathVariable UUID mapId, @RequestParam double x,
                                  @RequestParam double y, Principal principal) {
        return snapshots.previewMap(Principals.from(principal), sessionId, mapId, x, y);
    }

    /**
     * GM only: puts the objects of an archive from the object generator page on the map, hidden, around
     * ({@code x}, {@code y}) in board pixels, or from there as the block's top left corner ({@code fromCorner}: the
     * map's objects placement area), with their images in the image library. Returns how
     * many were added; everybody gets them as they would one added on the board.
     */
    @PostMapping(value = "/sessions/{sessionId}/maps/{mapId}/objects/import",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Integer> importObjects(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                              @RequestParam("file") MultipartFile file,
                                              @RequestParam(value = "x", defaultValue = "0") double x,
                                              @RequestParam(value = "y", defaultValue = "0") double y,
                                              @RequestParam(value = "fromCorner", defaultValue = "false")
                                              boolean fromCorner,
                                              Principal principal) throws IOException {
        List<BoardEvent> events;
        try (InputStream in = file.getInputStream()) {
            events = objectImports.importObjects(Principals.from(principal), sessionId, mapId,
                    file.getOriginalFilename(), in, x, y, fromCorner);
        }
        events.forEach(publisher.to(sessionId));
        // The walls that come with the objects have events of their own.
        return Map.of("added", (int) events.stream().filter(e -> e.type() == EventType.OBJECT_ADDED).count());
    }

    /**
     * GM only: makes the map what a Universal VTT file ({@code .dd2vtt}, or a ZIP archive with one in it) holds: its
     * picture, board size, walls, doors and windows, the walls drawn in {@code color}. {@code obstacles} says whether what blocks
     * the view without being a wall (pillars, furniture) comes too, as locked objects, and {@code keepWalls} whether the walls
     * and such objects already on the map stay; {@code lights} and {@code keepLights} likewise for its lights;
     * the map's floors go without {@code keepFloors}, to be put back with {@code undoId}. Returns what was added; everybody gets it as they would changes made on the board.
     */
    @PostMapping(value = "/sessions/{sessionId}/maps/{mapId}/vtt/import",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public VttImported importVtt(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                 @RequestParam("file") MultipartFile file,
                                 @RequestParam(value = "obstacles", defaultValue = "true") boolean obstacles,
                                 @RequestParam(value = "keepWalls", defaultValue = "false") boolean keepWalls,
                                 @RequestParam(value = "color", required = false) String color,
                                 @RequestParam(value = "lights", defaultValue = "true") boolean lights,
                                 @RequestParam(value = "keepLights", defaultValue = "false") boolean keepLights,
                                 @RequestParam(value = "keepFloors", defaultValue = "true") boolean keepFloors,
                                 @RequestParam(value = "undoId", required = false) UUID undoId,
                                 Principal principal) throws IOException {
        VttImportService.Result result;
        try (InputStream in = file.getInputStream()) {
            result = vttImports.importMap(Principals.from(principal), sessionId, mapId, file.getOriginalFilename(), in,
                    new VttImportService.Options(obstacles, keepWalls, color, lights, keepLights, keepFloors, undoId));
        }
        result.events().forEach(publisher.to(sessionId));
        return result.imported();
    }

    /**
     * GM only: downloads the map as a ZIP archive, with its NPCs and its PCs (without their sheets) as asked for; see
     * {@link MapFileService}.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/export")
    public void exportMap(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                          @RequestParam(value = "npcs", defaultValue = "false") boolean npcs,
                          @RequestParam(value = "pcs", defaultValue = "false") boolean pcs, Principal principal,
                          HttpServletResponse response) throws IOException {
        ParticipantPrincipal actor = Principals.from(principal);
        String name = mapFiles.exportName(actor, sessionId, mapId);
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(MapFileService.fileName(name), StandardCharsets.UTF_8)
                .build()
                .toString());
        mapFiles.export(actor, sessionId, mapId, npcs, pcs, response.getOutputStream());
    }

    /**
     * GM only: the map for a Universal VTT file, but for its picture, which the client paints; with what belongs to hidden
     * objects if asked for.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/vtt/export")
    public VttDocument exportVtt(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                 @RequestParam(value = "hidden", defaultValue = "false") boolean hidden,
                                 Principal principal) {
        return vttExports.export(Principals.from(principal), sessionId, mapId, hidden);
    }

    /** GM only: adds the map of an exported file to the campaign, hidden from the players; returns its id. */
    @PostMapping(value = "/sessions/{sessionId}/maps/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, UUID> importMap(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                       Principal principal) throws IOException {
        BoardEvent event;
        try (InputStream in = file.getInputStream()) {
            event = mapFiles.importMap(Principals.from(principal), sessionId, in);
        }
        publisher.publish(sessionId, event);
        return Map.of("mapId", event.mapId());
    }

    /**
     * Uses a picture from the image library in the campaign, for an object, a token or a background: the campaign's
     * copy of it, made the first time. A player may only use one for a token.
     */
    @PostMapping("/sessions/{sessionId}/images/from-library")
    public ImageUploaded fromLibrary(@PathVariable UUID sessionId, @Valid @RequestBody FromLibraryRequest body,
                                     Principal principal) {
        return new ImageUploaded(library.copyToCampaign(Principals.from(principal), sessionId,
                body.libraryImageId(), body.type()));
    }

    /** The campaign's images of one type, for a game master reusing an existing background or token picture. */
    @GetMapping("/sessions/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId,
                                 @RequestParam(value = "type", defaultValue = "BACKGROUND") ImageType type,
                                 Principal principal) {
        return images.listByType(Principals.from(principal), sessionId, type);
    }

    /** An image's bytes; with {@code size}, a small copy for lists (its shorter side about that many pixels). */
    @GetMapping("/sessions/{sessionId}/images/{imageId}")
    public ResponseEntity<byte[]> image(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                        @RequestParam(required = false) Integer size, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        return ImageResponses.of(imageId, images.contentType(actor, sessionId, imageId),
                () -> images.get(actor, sessionId, imageId).getData(), size, thumbnails);
    }
}
