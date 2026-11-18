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
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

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

    public AdminUserController(Users users, UserAccess access) {
        this.users = users;
        this.access = access;
    }

    @GetMapping
    public List<AdminUserDto> list(Authentication authentication, HttpServletRequest request) {
        return users.list(actor(authentication, request));
    }

    @PatchMapping("/{userId}")
    public AdminUserDto update(@PathVariable UUID userId, @RequestBody UpdateUserRequest body,
                               Authentication authentication, HttpServletRequest request) {
        return users.update(actor(authentication, request), userId, body);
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
