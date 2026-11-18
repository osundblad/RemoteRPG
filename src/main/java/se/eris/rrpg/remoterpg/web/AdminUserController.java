package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;
import java.util.UUID;

/**
 * The users, for admins and superadmins (see AccessControl.md): approve, block and unblock them, and (superadmins)
 * make admins. The security configuration lets only admins in; {@link Users} checks the rest.
 */
@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {

    private final Users users;
    private final UserAccess access;
    private final SessionService sessions;
    private final ParticipantSockets sockets;
    private final BoardEventPublisher publisher;

    public AdminUserController(Users users, UserAccess access, SessionService sessions, ParticipantSockets sockets,
                               BoardEventPublisher publisher) {
        this.users = users;
        this.access = access;
        this.sessions = sessions;
        this.sockets = sockets;
        this.publisher = publisher;
    }

    @GetMapping
    public List<AdminUserDto> list(Authentication authentication, HttpServletRequest request) {
        return users.list(actor(authentication, request));
    }

    /**
     * Changes the user. Blocking also ends their open connections in every campaign at once; their logins stop working
     * on their next request (see {@link se.eris.rrpg.remoterpg.security.CampaignLoginFilter}).
     */
    @PatchMapping("/{userId}")
    public AdminUserDto update(@PathVariable UUID userId, @RequestBody UpdateUserRequest body,
                               Authentication authentication, HttpServletRequest request) {
        AdminUserDto updated = users.update(actor(authentication, request), userId, body);
        if (updated.status() == UserStatus.BLOCKED) {
            sessions.participantIdsOf(userId).forEach(sockets::close);
        }
        if (body.displayName() != null) {
            // Their name in every campaign they are in changes too, and its players see it at once.
            sessions.renameMember(userId, updated.displayName())
                    .forEach(change -> publisher.publish(change.sessionId(), change.event()));
        }
        return updated;
    }

    /** The caller's role, from what the request was authenticated with this time, and their own user id. */
    private Users.Actor actor(Authentication authentication, HttpServletRequest request) {
        Users.ServerRole role = has(authentication, RrpgAuthProperties.SUPERADMIN_ROLE) ? Users.ServerRole.SUPERADMIN
                : has(authentication, RrpgAuthProperties.ADMIN_ROLE) ? Users.ServerRole.ADMIN
                : null;
        return new Users.Actor(role, access.currentUserId(request).orElse(null));
    }

    private static boolean has(Authentication authentication, String role) {
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_" + role));
    }
}
