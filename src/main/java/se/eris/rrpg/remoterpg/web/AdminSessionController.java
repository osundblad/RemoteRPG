package se.eris.rrpg.remoterpg.web;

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
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetOwnerRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Administration of campaigns: every campaign for a server administrator, who need not be in a campaign themselves,
 * and only their own for any other game master (see {@link AdminAccess}).
 */
@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {

    private final SessionService sessions;
    private final ImageService images;
    private final ArchiveService archives;
    private final Thumbnails thumbnails;
    private final AdminAccess access;
    private final UserAccess users;
    private final Users userService;
    private final SessionLogin login;
    private final BoardEventPublisher publisher;
    private final ParticipantSockets sockets;

    public AdminSessionController(SessionService sessions, ImageService images, ArchiveService archives,
                                  Thumbnails thumbnails, AdminAccess access, UserAccess users, Users userService,
                                  SessionLogin login, BoardEventPublisher publisher, ParticipantSockets sockets) {
        this.login = login;
        this.publisher = publisher;
        this.sockets = sockets;
        this.access = access;
        this.userService = userService;
        this.users = users;
        this.sessions = sessions;
        this.images = images;
        this.archives = archives;
        this.thumbnails = thumbnails;
    }

    /** The campaigns the caller manages, each saying whether they may switch to it and download it. */
    @GetMapping
    public List<AdminSessionDto> list(Principal principal, HttpServletRequest request) {
        List<AdminSessionDto> all = sessions.listAll();
        Optional<ParticipantPrincipal> login = login(principal);
        Optional<UUID> user = users.currentUserId(request);
        if (!access.serverAdmin(principal)) {
            // A game master sees their own campaign; a player manages nothing.
            ParticipantPrincipal actor = Principals.from(principal);
            all = actor.isGm()
                    ? all.stream().filter(session -> session.id().equals(actor.sessionId())).toList()
                    : List.of();
        }
        return all.stream()
                .map(session -> session.withCanOpen(canOpen(principal, login, user, session.id())))
                .toList();
    }

    @DeleteMapping("/{sessionId}")
    public void delete(@PathVariable UUID sessionId, Principal principal) {
        // Only the owner deletes a campaign, or an admin (see AccessControl.md).
        if (!access.serverAdmin(principal)
                && !login(principal).map(actor -> sessions.ownsOrRuns(actor, sessionId)).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Only the campaign's owner or an admin can delete it");
        }
        // Everybody in it is cut off at once; their apps say the campaign is gone
        sessions.deleteCampaign(sessionId).forEach(sockets::close);
    }

    /**
     * Switches this browser to the campaign as a game master, for its owner or a superadmin (see AccessControl.md).
     * The owner comes in as their own participant, made one of its GMs when they are not (see
     * {@link SessionService#ownersGameMaster(UUID)}). A superadmin comes in as the campaign's game master (its owner's
     * participant, or the first GM), changing nothing about them: they do not rename the owner or take over a guest
     * game master, as joining with their key would. In a campaign nobody owns, a GM comes in as themselves.
     */
    @PostMapping("/{sessionId}/enter")
    public SessionInfo enter(@PathVariable UUID sessionId, Principal principal, HttpServletRequest request) {
        requireCanOpen(principal, request, sessionId);
        SessionInfo gm;
        if (access.superadmin(principal)) {
            gm = sessions.gameMasterOf(sessionId);
        } else if (sessions.ownerOf(sessionId) != null) {
            gm = apply(sessionId, sessions.ownersGameMaster(sessionId));
        } else {
            gm = sessions.me(login(principal).orElseThrow()); // canOpen: a GM of this very campaign
        }
        login.login(new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM), request);
        return gm;
    }

    /**
     * Admin: gives the campaign to the approved user with the email, who becomes one of its game masters (see
     * AccessControl.md). Its players see the change at once; a player made GM reconnects as one.
     */
    @PutMapping("/{sessionId}/owner")
    public void setOwner(@PathVariable UUID sessionId, @Valid @RequestBody SetOwnerRequest body,
                         Principal principal) {
        access.requireServerAdmin(principal);
        apply(sessionId, sessions.setOwner(sessionId, userService.approvedUserWithEmail(body.email()).getId()));
    }

    /** Tells the campaign what changed, and sends a player made GM back in as one. */
    private SessionInfo apply(UUID sessionId, SessionService.OwnerChange change) {
        change.events().forEach(event -> publisher.publish(sessionId, event));
        if (change.promoted() != null) {
            sockets.close(change.promoted(), ParticipantSockets.ROLE_CHANGED);
        }
        return change.gameMaster();
    }

    /** Downloads the campaign as a ZIP archive: a campaign.json and every image. */
    @GetMapping("/{sessionId}/export")
    public void export(@PathVariable UUID sessionId, Principal principal, HttpServletRequest request,
                       HttpServletResponse response) throws IOException {
        requireCanOpen(principal, request, sessionId);
        String name = archives.exportName(sessionId);
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(ArchiveService.fileName(name), StandardCharsets.UTF_8)
                .build()
                .toString());
        archives.export(sessionId, response.getOutputStream());
    }

    /**
     * Creates a new campaign from an exported archive, with the caller as its game master: named as in their campaign
     * login, or as their Google account when they have none. Like creating a campaign, this needs an approved user
     * when the hosting gate is on.
     */
    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public SessionInfo importArchive(@RequestParam("file") MultipartFile file, Principal principal,
                                     HttpServletRequest request) throws IOException {
        access.requireHost(principal);
        String gmName = login(principal)
                .map(actor -> sessions.me(actor).displayName())
                .or(() -> UserAccess.signIn(request).flatMap(UserAccess::accountOf)
                        .map(account -> account.name() == null || account.name().isBlank()
                                ? account.email()
                                : account.name())
                        .filter(name -> !name.isBlank()))
                .orElse("Game Master");
        try (InputStream in = file.getInputStream()) {
            return archives.importArchive(in, gmName.length() > 50 ? gmName.substring(0, 50) : gmName,
                    users.currentUserId(request).orElse(null));
        }
    }

    @GetMapping("/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId, Principal principal) {
        access.requireAdminOf(principal, login(principal).orElse(null), sessionId);
        return images.list(sessionId);
    }

    /** Adds every image in a ZIP archive to the campaign, keeping the archive's folders as the images' folders. */
    @PostMapping(value = "/{sessionId}/images/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImageImportResult importImages(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                          @RequestParam(defaultValue = "TOKEN") ImageType type, Principal principal)
            throws IOException {
        access.requireAdminOf(principal, login(principal).orElse(null), sessionId);
        try (InputStream in = file.getInputStream()) {
            return images.importLibrary(sessionId, in, type);
        }
    }

    @PatchMapping("/{sessionId}/images/{imageId}")
    public ImageDto renameImage(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                @Valid @RequestBody RenameImageRequest request, Principal principal) {
        access.requireAdminOf(principal, login(principal).orElse(null), sessionId);
        return images.rename(sessionId, imageId, request.name());
    }

    @GetMapping("/{sessionId}/images/{imageId}/data")
    public ResponseEntity<byte[]> imageData(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                            @RequestParam(required = false) Integer size, Principal principal) {
        access.requireAdminOf(principal, login(principal).orElse(null), sessionId);
        return ImageResponses.of(imageId, images.contentTypeForAdmin(sessionId, imageId),
                () -> images.getForAdmin(sessionId, imageId).getData(), size, thumbnails);
    }

    /**
     * Whether the caller may switch to the campaign and download it (see AccessControl.md): a superadmin, or its
     * owner (the user signed in with Google on this browser). A campaign nobody owns is its own GMs'. Without the
     * Google sign-in gate every game master may, as nobody signs in.
     */
    private boolean canOpen(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                            UUID sessionId) {
        if (access.superadmin(principal)) {
            return true;
        }
        UUID owner = sessions.ownerOf(sessionId);
        if (owner == null) {
            return login.map(actor -> actor.isGm() && actor.sessionId().equals(sessionId)).orElse(false);
        }
        return user.map(owner::equals).orElse(false);
    }

    private void requireCanOpen(Principal principal, HttpServletRequest request, UUID sessionId) {
        if (!canOpen(principal, login(principal), users.currentUserId(request), sessionId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Only the campaign's owner or a superadmin can switch to it or download it");
        }
    }

    /** The caller's campaign login; empty for an admin who came here signed in with Google but in no campaign. */
    private static Optional<ParticipantPrincipal> login(Principal principal) {
        try {
            return Optional.of(Principals.from(principal));
        } catch (ResponseStatusException none) {
            return Optional.empty();
        }
    }
}
