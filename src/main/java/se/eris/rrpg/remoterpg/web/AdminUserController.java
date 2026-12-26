package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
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
    private final CampaignMembers members;
    private final ParticipantSockets sockets;
    private final BoardEventPublisher publisher;
    private final Authorization authorization;
    private final AccountDeletion deletion;
    private final SignInSessions signIns;

    public AdminUserController(Users users, UserAccess access, CampaignMembers members, ParticipantSockets sockets,
                               BoardEventPublisher publisher,
                               Authorization authorization, AccountDeletion deletion, SignInSessions signIns) {
        this.deletion = deletion;
        this.signIns = signIns;
        this.users = users;
        this.access = access;
        this.members = members;
        this.sockets = sockets;
        this.publisher = publisher;
        this.authorization = authorization;
    }

    @GetMapping
    public List<AdminUserDto> list(Authentication authentication, HttpServletRequest request) {
        return users.list(actor(authentication, request));
    }

    /**
     * Changes the user. Blocking also ends their open connections in every campaign at once and signs them out on every
     * browser signed in as them, as deleting the account does. Every sign-in, campaign login and calendar address of
     * theirs made before the block stops counting for good, those this cannot end too (one made at that moment, a
     * campaign login on a browser signed in as somebody else), as each keeps how many times they had been blocked: see
     * {@link se.eris.rrpg.remoterpg.security.UserAccess} and {@link se.eris.rrpg.remoterpg.service.CalendarFeeds}. The
     * block keeps only their first way to sign in ({@link Users#update}); the browsers signed in with any are signed out.
     */
    @PatchMapping("/{userId}")
    public AdminUserDto update(@PathVariable UUID userId, @RequestBody UpdateUserRequest body,
                               Authentication authentication, HttpServletRequest request) {
        // Read before the block removes all but the first: the browsers signed in with each are signed out
        List<UserIdentity> ways = body.status() == UserStatus.BLOCKED ? users.identitiesOf(userId) : List.of();
        AdminUserDto updated = users.update(actor(authentication, request), userId, body);
        if (body.status() == UserStatus.BLOCKED) {
            // Only when this blocks them: a change of anything else leaves their browsers be
            // The block is saved, so they are cut off whatever fails from here on: first the connections open as them,
            // which takes no database, then any other of their places, and their sign-ins also when that fails
            try {
                sockets.closeUser(userId);
                members.participantIdsOf(userId).forEach(sockets::close);
            } finally {
                signIns.endAll(ways);
            }
        }
        if (body.displayName() != null) {
            // Their name in every campaign they are in changes too, and its players see it at once.
            members.renameMember(userId, updated.displayName(), publisher::publish);
        } else if (body.admin() != null || body.status() != null) {
            // Whether they are an admin may have changed (made or unmade one, approved, blocked or let back in): the
            // shield by their name in every campaign they are in shows it at once. A rename above sends the same.
            members.refreshMember(userId, publisher::publish);
        }
        return updated;
    }

    /** What deleting the user's account would take with it, for the dialog that asks to confirm it. */
    @GetMapping("/{userId}/deletion")
    public AccountDeletionPreview deletion(@PathVariable UUID userId, Authentication authentication,
                                           HttpServletRequest request) {
        return deletion.preview(actor(authentication, request), userId, false);
    }

    /**
     * Deletes the user's account and what belongs to it (see {@link AccountDeletion}): never a superadmin's or the
     * caller's own, and an admin's only by a superadmin. Everybody in the campaigns deleted with it, and the user
     * wherever they are, is cut off at once. {@code shared} as for {@link AccountController#delete}.
     */
    @DeleteMapping("/{userId}")
    public void delete(@PathVariable UUID userId, @RequestParam(required = false) @Nullable SharedCampaigns shared,
                       Authentication authentication, HttpServletRequest request) {
        deletion.delete(actor(authentication, request), userId, false, shared, publisher::publish,
                publisher::publishSheet, sockets::closeUser, sockets::close);
    }

    /** The caller's role, from what the request was authenticated with this time, and their own user id. */
    private Users.@NonNull Actor actor(Authentication authentication, HttpServletRequest request) {
        return new Users.Actor(authorization.administratorRole(authentication),
                access.currentUserId(request).orElse(null));
    }

}
