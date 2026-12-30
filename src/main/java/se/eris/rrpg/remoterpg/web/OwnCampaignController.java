package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.CampaignDeletionPreview;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BiFunction;
import java.util.function.Consumer;

/**
 * What somebody does with a whole campaign from its row on the home page, without entering it: its game masters rename
 * it, its owner downloads, deletes and restores it, a GM it is offered to takes it or not, any other member leaves it,
 * and anyone archives it for themselves.
 * The home page is in no campaign, so the campaign is named by the caller's place in it, one the browser is logged in to
 * or one of the signed-in user's (404 for any other), as its planned sessions are ({@link ScheduleController}).
 * <p>
 * As the path does not name the campaign, {@link CampaignOrderFilter} takes no turn for these: each change takes it here
 * and is checked again once it has it ({@link #inTurn}).
 */
@RestController
@RequestMapping("/api/me/logins/{participantId}/campaign")
public class OwnCampaignController {

    private final SessionLogin login;
    private final UserAccess users;
    private final Memberships memberships;
    private final CampaignDeletion deletion;
    private final ArchiveService archives;
    private final ExportDownloads exports;
    private final ParticipantSockets sockets;
    private final CampaignTrash trash;
    private final CampaignMembers members;
    private final BoardEventPublisher publisher;
    private final LeaveThrottle leaving;
    private final CampaignOrder order;
    private final LetIn letIn;
    private final SessionService sessions;

    public OwnCampaignController(SessionLogin login, UserAccess users, Memberships memberships,
                                 CampaignDeletion deletion, ArchiveService archives, ExportDownloads exports,
                                 ParticipantSockets sockets, CampaignTrash trash, CampaignMembers members,
                                 BoardEventPublisher publisher, LeaveThrottle leaving, CampaignOrder order,
                                 LetIn letIn, SessionService sessions) {
        this.sessions = sessions;
        this.leaving = leaving;
        this.order = order;
        this.letIn = letIn;
        this.trash = trash;
        this.members = members;
        this.publisher = publisher;
        this.login = login;
        this.users = users;
        this.memberships = memberships;
        this.deletion = deletion;
        this.archives = archives;
        this.exports = exports;
        this.sockets = sockets;
    }

    /** What deleting the campaign would take with it, for the dialog that asks to confirm it. */
    @GetMapping("/deletion")
    public CampaignDeletionPreview deletion(@PathVariable UUID participantId, HttpServletRequest request) {
        return deletion.preview(member(participantId, request));
    }

    /**
     * Deletes the campaign, which puts it in the trash ({@link CampaignTrash}); everybody in it is cut off at once, and
     * told that it was deleted.
     */
    @DeleteMapping
    public void delete(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::member, member -> deletion.delete(member)
                .forEach(id -> sockets.close(id, ParticipantSockets.CAMPAIGN_DELETED)));
    }

    /** Renames the campaign for everybody in it, for any of its game masters, and returns the name as stored. */
    @PutMapping("/name")
    public SessionNameDto rename(@PathVariable UUID participantId, @RequestBody SessionNameDto body,
                                 HttpServletRequest request) {
        AtomicReference<String> stored = new AtomicReference<>();
        inTurn(participantId, request, this::member, member -> stored.set(
                sessions.rename(member, body.name(), publisher.to(member.sessionId()))));
        return new SessionNameDto(stored.get());
    }

    /** Downloads the campaign as a ZIP archive, as {@link AdminSessionController} does. */
    @GetMapping("/export")
    public void export(@PathVariable UUID participantId, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        Memberships.Member member = requireMayDownload(participantId, request);
        exports.send(request, response, ArchiveService.fileName(archives.exportName(member.sessionId())),
                out -> archives.export(member.sessionId(), out),
                // Still theirs, and not logged out of: a campaign handed to another owner since is not sent on
                () -> {
                    letIn.require(request, participantId);
                    requireMayDownload(participantId, request);
                });
    }

    /** Restores the campaign from the trash, with everything and everybody in it. */
    @PostMapping("/restore")
    public void restore(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::memberInTrash, trash::restore);
    }

    /** Downloads the campaign from the trash, before it is deleted for good. */
    @GetMapping("/trash-export")
    public void exportFromTrash(@PathVariable UUID participantId, HttpServletRequest request,
                                HttpServletResponse response) throws IOException {
        Memberships.Member member = memberInTrash(participantId, request);
        exports.send(request, response, ArchiveService.fileName(trash.requireMayDownload(member)),
                out -> trash.export(member.sessionId(), out),
                () -> {
                    letIn.require(request, participantId);
                    trash.requireMayDownload(memberInTrash(participantId, request));
                });
    }

    /** Deletes the campaign, in the trash already, for good with everything in it. */
    @DeleteMapping("/for-good")
    public void deleteForGood(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::memberInTrash, trash::deleteForGood);
        login.logout(participantId, request);
    }

    /** Moves the campaign out of the way on the caller's own home page ({@code archived}), or back; for any member. */
    @PutMapping("/archived")
    public void archive(@PathVariable UUID participantId, @RequestParam boolean archived, HttpServletRequest request) {
        inTurn(participantId, request, this::member, member -> members.archive(member, archived));
    }

    /** Takes the campaign its owner offers the caller, a GM of it: it is theirs from now on. */
    @PostMapping("/offer")
    public void acceptOffer(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::member,
                member -> members.acceptOffer(member, publisher.to(member.sessionId())));
    }

    /** Says no to the campaign its owner offers the caller. */
    @DeleteMapping("/offer")
    public void declineOffer(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::member,
                member -> members.declineOffer(member, publisher.to(member.sessionId())));
    }

    /**
     * Leaves the campaign, for any member but its owner (see {@link CampaignMembers#leave}): the others are told, the
     * caller's connections closed, and this browser logged out of it. Refused with 429 when many who had just joined
     * have left it lately, to one who has just joined too ({@link LeaveThrottle}).
     */
    @PostMapping("/leave")
    public void leave(@PathVariable UUID participantId, HttpServletRequest request) {
        inTurn(participantId, request, this::member, member -> {
            leaving.require(member.sessionId(), member.joinedAt());
            try {
                members.leave(member, publisher.to(member.sessionId()));
            } catch (ResponseStatusException refused) {
                throw refused;
            } catch (RuntimeException e) {
                // Closed even if announcing it failed: they have left, and an open connection would go on (one that has
                // not left is let in again)
                sockets.close(participantId, ParticipantSockets.LEFT);
                throw e;
            }
            leaving.left(member.sessionId(), member.joinedAt());
            sockets.close(participantId, ParticipantSockets.LEFT);
        });
        login.logout(participantId, request);
    }

    /**
     * Makes the change in the campaign's turn, once the request is found to count still: it may have waited for the turn
     * while its sender was blocked, signed out or lost the place. {@code find} gives the caller's place, before the turn
     * (which campaign it is) and again in it.
     */
    private void inTurn(UUID participantId, HttpServletRequest request,
                        BiFunction<UUID, HttpServletRequest, Memberships.Member> find,
                        Consumer<Memberships.Member> change) {
        UUID sessionId = find.apply(participantId, request).sessionId();
        order.lockOnly(sessionId);
        try {
            letIn.require(request, participantId);
            change.accept(find.apply(participantId, request));
        } finally {
            order.unlock(sessionId);
        }
    }

    private Memberships.Member memberInTrash(UUID participantId, HttpServletRequest request) {
        return memberships.inTrash(login.inTrash(request), users.currentUserId(request).orElse(null), participantId);
    }

    private Memberships.Member requireMayDownload(UUID participantId, HttpServletRequest request) {
        Memberships.Member member = member(participantId, request);
        deletion.requireMayDownload(member);
        return member;
    }

    private Memberships.Member member(UUID participantId, HttpServletRequest request) {
        return memberships.of(login.all(request), users.currentUserId(request).orElse(null), participantId);
    }
}
