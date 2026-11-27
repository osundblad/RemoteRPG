package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.WebUtils;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DisplayNameRequest;
import se.eris.rrpg.remoterpg.dto.InviteInfo;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.security.Principal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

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
    private final ConnectionCheck connections;

    public SessionController(SessionService sessions, CampaignMembers members, SessionLogin login,
                             BoardEventPublisher publisher, JoinThrottle joinThrottle, UserAccess users,
                             Users userService, ParticipantSockets sockets, ConnectionCheck connections) {

        this.sessions = sessions;
        this.members = members;
        this.login = login;
        this.publisher = publisher;
        this.joinThrottle = joinThrottle;
        this.users = users;
        this.userService = userService;
        this.sockets = sockets;
        this.connections = connections;
    }

    /**
     * Creates a session; the caller becomes its game master and is logged in. A signed-in user owns it (see
     * AccessControl.md).
     */
    @PostMapping("/sessions")
    public SessionInfo create(@Valid @RequestBody CreateSessionRequest request, HttpServletRequest httpRequest) {
        SessionInfo info = sessions.create(request, users.currentUserId(httpRequest).orElse(null));
        logIn(info, httpRequest);
        return info;
    }

    /**
     * Joins a session as a player using the GM's join code. Wrong codes are counted, against guessing (see
     * {@link JoinThrottle}).
     */
    @PostMapping("/sessions/join")
    public SessionInfo join(@Valid @RequestBody JoinSessionRequest request, HttpServletRequest httpRequest) {
        CampaignMembers.JoinResult result = throttled(httpRequest,
                () -> members.join(request, users.currentUserId(httpRequest).orElse(null)));
        SessionInfo info = result.info();
        logIn(info, httpRequest);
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
        return throttled(httpRequest, () -> {
            if (joinCode.length() > JoinSessionRequest.MAX_JOIN_CODE) { // as long as one may be when joining
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No session with that join code");
            }
            return members.invite(joinCode);
        });
    }

    /**
     * Does what is asked with a join code as one attempt of the join throttle (see {@link JoinThrottle}): only a wrong
     * code (a 404) counts, not a right one nor a request that failed for another reason.
     */
    private <T> T throttled(HttpServletRequest request, Supplier<T> withCode) {
        JoinThrottle.Attempt attempt = joinThrottle.attempt(browserOf(request), request.getRemoteAddr());
        T result;
        try {
            result = withCode.get();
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
        return result;
    }

    /**
     * What tells this browser apart for the join throttle: its CSRF cookie, which it sends with every join. Null when
     * it sent none.
     */
    private static String browserOf(HttpServletRequest request) {
        Cookie cookie = WebUtils.getCookie(request, "XSRF-TOKEN");
        return cookie == null ? null : cookie.getValue();
    }

    /** Logs this browser in to the campaign it just created or joined, in the role it has there. */
    private void logIn(SessionInfo info, HttpServletRequest request) {
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()), request);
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
        users.currentUserId(request).ifPresent(userId -> members.campaignsOf(userId).stream()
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
        publisher.publishEach(members.renameMember(renamed.getId(), renamed.getDisplayName()));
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
                .orElseGet(() -> members.ownParticipant(users.currentUserId(request).orElse(null), participantId));
        // The role is checked again on every request; asPlayer makes a GM act as a player (see AccessControl.md).
        ParticipantPrincipal principal = new ParticipantPrincipal(known.participantId(), known.sessionId(),
                known.role(), asPlayer);
        SessionInfo info = sessions.me(principal);
        login.login(principal, request);
        return info;
    }

    /** Logs the tab's campaign login out; the browser's other campaigns stay logged in. */
    @PostMapping("/logout")
    public void logout(Principal principal, HttpServletRequest request) {
        UUID participantId = Principals.from(principal).participantId();
        login.logout(participantId, request);
        // The tab's connection ends with its login; the participant's other devices reconnect by themselves
        sockets.close(participantId, ParticipantSockets.ROLE_CHANGED);
    }

    /**
     * The link secret for a participant, with the join code, so a rejoin link can be built. A participant may ask for
     * their own; the game master may ask for any participant's (to hand a player a link that restores their identity).
     */
    @GetMapping("/sessions/{sessionId}/participants/{participantId}/rejoin-key")
    public RejoinKeyResponse rejoinKey(@PathVariable UUID sessionId, @PathVariable UUID participantId,
                                       Principal principal) {
        return members.rejoinKeyOf(Principals.from(principal), sessionId, participantId);
    }
}
