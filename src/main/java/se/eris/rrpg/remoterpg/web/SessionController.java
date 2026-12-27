package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DisplayNameRequest;
import se.eris.rrpg.remoterpg.dto.InviteInfo;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TrashedCampaign;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Campaign logins: creating a campaign, joining one (with its join code or an invite), the browser's logins and
 * switching between them, the caller's name, rejoin keys, and logging out. The campaign's settings, sheets, map files
 * and pictures have controllers of their own.
 */
@RestController
@RequestMapping("/api")
public class SessionController {

    private final SessionService sessions;
    private final CampaignMembers members;
    private final SessionLogin login;
    private final BoardEventPublisher publisher;
    private final JoinThrottle joinThrottle;
    private final UserAccess users;
    private final Users userService;
    private final ParticipantSockets sockets;
    private final CampaignPicture campaignPicture;
    private final ImageResponses imageResponses;
    private final CampaignTrash trash;

    public SessionController(SessionService sessions, CampaignMembers members, SessionLogin login,
                             BoardEventPublisher publisher, JoinThrottle joinThrottle, UserAccess users,
                             Users userService, ParticipantSockets sockets, CampaignPicture campaignPicture,
                             ImageResponses imageResponses, CampaignTrash trash) {
        this.trash = trash;
        this.campaignPicture = campaignPicture;
        this.imageResponses = imageResponses;
        this.sessions = sessions;
        this.members = members;
        this.login = login;
        this.publisher = publisher;
        this.joinThrottle = joinThrottle;
        this.users = users;
        this.userService = userService;
        this.sockets = sockets;
    }

    /**
     * Creates a session; the caller becomes its game master and is logged in. A signed-in user owns it (see
     * AccessControl.md).
     */
    @PostMapping("/sessions")
    public SessionInfo create(@Valid @RequestBody CreateSessionRequest request, HttpServletRequest httpRequest) {
        login.requireNotMoved(httpRequest);
        SessionInfo info = sessions.create(request, users.currentUserId(httpRequest).orElse(null));
        logIn(info, httpRequest);
        return info;
    }

    /**
     * Joins a session as a player using the GM's join code. Wrong codes are counted, against guessing (see
     * {@link JoinThrottle}). The campaign is told in its turn, as the join is made (this path names no campaign, so
     * the request takes no turn of its own).
     */
    @PostMapping("/sessions/join")
    public SessionInfo join(@Valid @RequestBody JoinSessionRequest request, HttpServletRequest httpRequest) {
        login.requireNotMoved(httpRequest);
        UUID userId = users.currentUserId(httpRequest).orElse(null);
        CampaignMembers.JoinResult joined = joinThrottle.guard(httpRequest, () -> members.join(request, userId,
                made -> publisher.publish(made.info().sessionId(), BoardEvent.participantJoined(made.participant()))));
        SessionInfo info = joined.info();
        if (joined.takenOver()) {
            // The place was a guest's until now: its connections from then (as its logins) work no more. Closed first,
            // so that they are also when this browser cannot be logged in
            sockets.close(info.participantId(), ParticipantSockets.ROLE_CHANGED);
        }
        logIn(info, httpRequest);
        return info;
    }

    /**
     * The name of the campaign an invite link's join code is for, shown before joining; open to everybody, like
     * joining. A code no campaign has counts as a wrong code, as when joining (see {@link JoinThrottle}), so this
     * cannot be used to guess codes either. The code is a query parameter, not part of the path, so the access log
     * leaves it out as it does every {@code code} parameter (see the Caddyfile): it lets anybody in.
     */
    @GetMapping("/sessions/invite")
    public InviteInfo invite(@RequestParam("code") String joinCode, HttpServletRequest httpRequest) {
        return joinThrottle.guard(httpRequest, () -> {
            if (joinCode.length() > JoinSessionRequest.MAX_JOIN_CODE) { // as long as one may be when joining
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
            }
            return members.invite(joinCode);
        });
    }

    /**
     * Logs this browser in to the campaign it just created or joined, in the role it has there. The place is the
     * signed-in user's (see {@link CampaignMembers#join}), or a guest's when nobody is: kept with that user and how
     * many times they had been blocked when they signed in, as it was checked when the request came in.
     */
    private void logIn(SessionInfo info, HttpServletRequest request) {
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()), request,
                users.keptWithSignIn(request)
                        .orElse(UserAccess.KeptWith.GUEST));
    }

    /** Who am I? Lets the SPA resume after a page reload. */
    @GetMapping("/me")
    public SessionInfo me(ParticipantPrincipal actor) {
        return sessions.me(actor);
    }

    /**
     * Every campaign this browser is logged in to, the latest first, then the other campaigns of the user signed in
     * (from any device), for choosing one in a new tab. Open one with {@link #enter}.
     */
    @GetMapping("/me/logins")
    public List<SessionInfo> logins(HttpServletRequest request) {
        // As committed: a browser's logins, which may be many, are not read into memory for a list
        return members.loginsOf(login.all(request), users.currentUserId(request).orElse(null));
    }

    /**
     * The deleted campaigns of {@link #logins} that wait in the trash, for whoever may delete them: open to everybody
     * as that is, a guest's too.
     */
    @GetMapping("/me/trash")
    public List<TrashedCampaign> trash(HttpServletRequest request) {
        return trash.of(login.inTrash(request), users.currentUserId(request).orElse(null));
    }

    /**
     * The picture of one of the campaigns of {@link #logins} (see {@link CampaignPicture#of}); with {@code size}, a
     * small copy (its shorter side about that many pixels). For the home page, which is in none of them.
     */
    @GetMapping("/me/logins/{participantId}/picture")
    public ResponseEntity<InputStreamResource> picture(@PathVariable UUID participantId,
                                                       @RequestParam(required = false) Integer size,
                                                       HttpServletRequest request) {
        CampaignPicture.Picture picture = campaignPicture.of(login.all(request),
                users.currentUserId(request).orElse(null), participantId);
        return imageResponses.ofCampaign(picture.sessionId(), picture.imageId(), picture.contentType(),
                () -> campaignPicture.data(picture), size);
    }

    /**
     * Changes the signed-in user's own display name (see AccessControl.md); their name in every campaign they are in
     * changes too, and its players see it at once.
     */
    @PutMapping("/me/display-name")
    public @NonNull Map<String, String> setDisplayName(@Valid @RequestBody DisplayNameRequest body,
                                                       HttpServletRequest request) {
        AppUser me = users.currentUser(request)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
        // Their own name: no role is needed for that, only for renaming someone else
        AppUser renamed = userService.setDisplayName(new Users.Actor(null, me.getId()), me.getId(),
                body.displayName());
        members.renameMember(renamed.getId(), publisher::publish);
        return Map.of("displayName", renamed.getDisplayName());
    }

    /**
     * Logs this browser in as one of the campaigns of {@link #logins}: one it is logged in to already, or one of the
     * signed-in user's own (404 for any other).
     */
    @PostMapping("/me/logins/{participantId}")
    public SessionInfo enter(@PathVariable UUID participantId,
                             @RequestParam(defaultValue = "false") boolean asPlayer, HttpServletRequest request) {
        login.requireNotMoved(request);
        Optional<ParticipantPrincipal> logged = login.all(request).stream()
                .filter(p -> p.participantId().equals(participantId))
                .findFirst();
        ParticipantPrincipal known = logged
                .orElseGet(() -> members.ownParticipant(users.currentUserId(request).orElse(null), participantId));
        // The login keeps what let this request in was made with: the browser's login of the place, or its sign-in
        // as the place's user
        UserAccess.KeptWith letInWith = (logged.isPresent() ? login.keptWith(request, participantId)
                : users.keptWithSignIn(request))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Not your campaign"));
        // The role is checked again on every request; asPlayer makes a GM act as a player (see AccessControl.md).
        ParticipantPrincipal principal = new ParticipantPrincipal(known.participantId(), known.sessionId(),
                known.role(), asPlayer, known.visiting());
        SessionInfo info = sessions.me(principal);
        login.login(principal, request, letInWith);
        return info;
    }

    /**
     * Logs the tab's campaign login out, and closes the browser's connections as that participant; the browser's other
     * campaigns stay logged in, and the participant's other devices connected. One that lets the browser in
     * nowhere now goes too, as it could again: to a campaign in the trash, which may be restored. 409 when somebody
     * signed in on the browser at that moment, which kept the login.
     */
    @PostMapping("/logout")
    public void logout(HttpServletRequest request) {
        if (!login.logout(request)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Somebody signed in here at the same moment. Log out again.");
        }
    }

    /**
     * The link secret for a participant, with the join code, so a rejoin link can be built. A participant may ask for
     * their own; the game master may ask for any participant's (to hand a player a link that restores their identity).
     * A POST, as the key is made anew and the one before stops working: a GET could be made by a link on another site
     * (the browser sends its cookies with a link followed), voiding someone's rejoin link.
     */
    @PostMapping("/sessions/{sessionId}/participants/{participantId}/rejoin-key")
    public RejoinKeyResponse rejoinKey(@PathVariable UUID sessionId, @PathVariable UUID participantId,
                                       ParticipantPrincipal actor, HttpServletRequest request) {
        return members.rejoinKeyOf(actor, users.currentUserId(request).orElse(null), sessionId, participantId);
    }
}
