package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.CampaignDeletionPreview;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.io.IOException;
import java.util.UUID;

/**
 * What the owner of a campaign does with the whole of it from its row on the home page, without entering it: download
 * it and delete it. The home page is in no campaign, so the campaign is named by the caller's place in it, one the
 * browser is logged in to or one of the signed-in user's (404 for any other), as its planned sessions are
 * ({@link ScheduleController}).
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

    public OwnCampaignController(SessionLogin login, UserAccess users, Memberships memberships,
                                 CampaignDeletion deletion, ArchiveService archives, ExportDownloads exports,
                                 ParticipantSockets sockets) {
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

    /** Deletes the campaign with everything in it; everybody in it is cut off at once, and told that it is gone. */
    @DeleteMapping
    public void delete(@PathVariable UUID participantId, HttpServletRequest request) {
        deletion.delete(member(participantId, request))
                .forEach(id -> sockets.close(id, ParticipantSockets.CAMPAIGN_DELETED));
    }

    /** Downloads the campaign as a ZIP archive, as {@link AdminSessionController} does. */
    @GetMapping("/export")
    public void export(@PathVariable UUID participantId, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        Memberships.Member member = requireMayDownload(participantId, request);
        exports.send(request, response, ArchiveService.fileName(archives.exportName(member.sessionId())),
                out -> archives.export(member.sessionId(), out),
                // Still theirs: a campaign handed to another owner since is not sent on
                () -> requireMayDownload(participantId, request));
    }

    private Memberships.Member requireMayDownload(UUID participantId, HttpServletRequest request) {
        Memberships.Member member = member(participantId, request);
        deletion.requireMayDelete(member);
        return member;
    }

    private Memberships.Member member(UUID participantId, HttpServletRequest request) {
        return memberships.of(login.all(request), users.currentUserId(request).orElse(null), participantId);
    }
}
