package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.core.io.InputStreamResource;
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
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.AdminTrashedCampaign;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignDeletionPreview;
import se.eris.rrpg.remoterpg.dto.CampaignPicturesDto;
import se.eris.rrpg.remoterpg.dto.DeleteImagesRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.ImagesDeleted;
import se.eris.rrpg.remoterpg.dto.ImageMadeSmaller;
import se.eris.rrpg.remoterpg.dto.ImagesMerged;
import se.eris.rrpg.remoterpg.dto.NewOwnerChoices;
import se.eris.rrpg.remoterpg.dto.OwnerlessCampaigns;
import se.eris.rrpg.remoterpg.dto.PicturesSummary;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.dto.SetOwnerRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPictures;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.VttCampaigns;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.io.IOException;
import java.io.InputStream;
import java.security.Principal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Predicate;

/**
 * Administration of campaigns: every campaign for a server administrator, who need not be in a campaign themselves,
 * and only their own for any other game master (see {@link Authorization}). Each handler gets the caller's roles
 * ({@code principal}) and their campaign login ({@code login}), which an administrator signed in but in no campaign
 * does not have.
 */
@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {

    private final SessionService sessions;
    private final CampaignMembers members;
    private final ImageService images;
    private final CampaignPictures pictures;
    private final ArchiveService archives;
    private final VttCampaigns vttCampaigns;
    private final ImageResponses imageResponses;
    private final Authorization authorization;
    private final UserAccess users;
    private final Users userService;
    private final SessionLogin logins;
    private final BoardEventPublisher publisher;
    private final ParticipantSockets sockets;
    private final ExportDownloads exports;
    private final CampaignDeletion deletion;
    private final CampaignTrash trash;

    public AdminSessionController(SessionService sessions, CampaignMembers members, ImageService images,
                                  CampaignPictures pictures, ArchiveService archives, VttCampaigns vttCampaigns,
                                  ImageResponses imageResponses, Authorization authorization, UserAccess users,
                                  Users userService, SessionLogin logins, BoardEventPublisher publisher,
                                  ParticipantSockets sockets, ExportDownloads exports, CampaignDeletion deletion,
                                  CampaignTrash trash) {
        this.trash = trash;
        this.deletion = deletion;
        this.exports = exports;
        this.members = members;
        this.pictures = pictures;
        this.logins = logins;
        this.publisher = publisher;
        this.sockets = sockets;
        this.authorization = authorization;
        this.userService = userService;
        this.users = users;
        this.sessions = sessions;
        this.images = images;
        this.archives = archives;
        this.vttCampaigns = vttCampaigns;
        this.imageResponses = imageResponses;
    }

    /** The campaigns the caller manages, each saying whether they may switch to it and download it. */
    @GetMapping
    public @NonNull List<AdminSessionDto> list(Principal principal, Optional<ParticipantPrincipal> login,
                                               HttpServletRequest request) {
        Optional<UUID> user = users.currentUserId(request);
        Predicate<UUID> managed = authorization.managedBy(principal);
        // Whether each may be opened is told from its owner as listed: no campaign is read into memory for it.
        return sessions.listAll(user.orElse(null),
                        (id, owner) -> authorization.canOpen(principal, login, user, owner, id),
                        (id, owner) -> authorization.canDownload(principal, login, user, owner, id))
                .stream()
                .filter(session -> managed.test(session.id()))
                .toList();
    }

    /** Admin: how many campaigns have no owner, for the link to this page on the home page. */
    @GetMapping("/ownerless")
    public OwnerlessCampaigns ownerless(Principal principal) {
        authorization.requireServerAdmin(principal);
        return new OwnerlessCampaigns(sessions.countOwnerless());
    }

    /** Deletes a campaign, which puts it in the trash (see {@link CampaignTrash}). */
    @DeleteMapping("/{sessionId}")
    public void delete(@PathVariable UUID sessionId, Principal principal, HttpServletRequest request) {
        // Only the owner deletes a campaign, or an admin (see AccessControl.md).
        Predicate<ParticipantPrincipal> ownsOrRuns = actor -> sessions.ownsOrRuns(actor, sessionId);
        Optional<UUID> user = users.currentUserId(request);
        UUID owner = ownerOnceAllowed(sessionId, known -> authorization.requireMayDelete(principal, ownsOrRuns, user,
                known));
        boolean byAdmin = authorization.deletesAsAdmin(principal, user, owner);
        // Everybody in it is cut off at once; their apps say the campaign was deleted
        deletion.delete(sessionId, byAdmin)
                .forEach(id -> sockets.close(id, ParticipantSockets.CAMPAIGN_DELETED));
    }

    /** Admin: the campaigns in the trash, whoever deleted them. */
    @GetMapping("/trash")
    public List<AdminTrashedCampaign> trash(Principal principal) {
        authorization.requireServerAdmin(principal);
        return trash.all();
    }

    /** Admin: restores a campaign from the trash, one an admin deleted too. */
    @PostMapping("/{sessionId}/restore")
    public void restore(@PathVariable UUID sessionId, Principal principal) {
        authorization.requireServerAdmin(principal);
        trash.restore(sessionId);
    }

    /** Admin: deletes a campaign in the trash for good. */
    @DeleteMapping("/{sessionId}/for-good")
    public void deleteForGood(@PathVariable UUID sessionId, Principal principal) {
        authorization.requireServerAdmin(principal);
        trash.deleteForGood(sessionId);
    }

    /** What deleting the campaign would take with it, for the dialog that asks to confirm it. */
    @GetMapping("/{sessionId}/deletion")
    public CampaignDeletionPreview deletion(@PathVariable UUID sessionId, Principal principal,
                                            HttpServletRequest request) {
        UUID user = users.currentUserId(request).orElse(null);
        ownerOnceAllowed(sessionId, known -> authorization.requireMayDelete(principal,
                actor -> sessions.ownsOrRuns(actor, sessionId), Optional.ofNullable(user), known));
        UUID login = Principals.find(principal).map(ParticipantPrincipal::participantId).orElse(null);
        return deletion.preview(sessionId, member -> member.getId().equals(login)
                || user != null && user.equals(member.getUserId()));
    }

    /**
     * Switches this browser to the campaign as a game master, for its owner while they are approved or a superadmin
     * (see AccessControl.md). The owner comes in as their own participant, made one of its GMs when they are not (see
     * {@link SessionService#ownersGameMaster(GameSession)}). A superadmin comes in as the campaign's game master (its
     * owner's participant, or the first GM), changing nothing about them: they do not rename the owner or take over a
     * guest game master, as joining with their key would; without a GM only one who owns it comes in, as its owner. In
     * a campaign nobody owns, a GM comes in as themselves (see {@link SessionService#gameMasterToEnter}). Anyone but a
     * superadmin comes in only as their own place, and is refused another's.
     */
    @PostMapping("/{sessionId}/enter")
    public SessionInfo enter(@PathVariable UUID sessionId, Principal principal, Optional<ParticipantPrincipal> login,
                             HttpServletRequest request) {
        requireCanOpen(principal, login, request, sessionId);
        SessionInfo gm = apply(sessionId, sessions.gameMasterToEnter(sessionId, authorization.superadmin(principal),
                users.currentUserId(request).orElse(null), login));
        // The place of the request's own login (a GM in a campaign nobody owns) is kept with what that login was kept
        // with, the signed-in user's own place with the sign-in as it let this request in, another's (a superadmin's
        // switch only) as the place is now
        UserAccess.KeptWith place = users.keptWithFor(gm.participantId());
        UserAccess.KeptWith letInWith = login.filter(own -> own.participantId().equals(gm.participantId()))
                .flatMap(own -> logins.keptWith(request, own.participantId()))
                .or(() -> users.keptWithSignIn(request).filter(me -> me.userId().equals(place.userId())))
                .or(() -> Optional.of(place).filter(_ -> authorization.superadmin(principal)))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Only the campaign's owner or a superadmin can switch to it"));
        // Another's place, unless it is the signed-in user's or the browser is logged in to it as its own already
        boolean own = users.currentUserId(request).filter(me -> me.equals(place.userId())).isPresent()
                || logins.all(request).stream()
                .anyMatch(kept -> kept.participantId().equals(gm.participantId()) && !kept.visiting());
        logins.login(new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM, false, !own), request,
                letInWith);
        return gm;
    }

    /**
     * Admin: who the campaign can be given to ({@link #setOwner}): the approved users but its owner, those in it first.
     */
    @GetMapping("/{sessionId}/new-owners")
    public NewOwnerChoices newOwners(@PathVariable UUID sessionId, Principal principal, HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        return sessions.newOwnerChoices(sessionId, userService.approvedUsers(),
                users.currentUserId(request).orElse(null));
    }

    /** Admin: renames the campaign for everybody in it, and returns the name as stored. */
    @PutMapping("/{sessionId}/name")
    public SessionNameDto rename(@PathVariable UUID sessionId, @RequestBody SessionNameDto body,
                                 Principal principal) {
        authorization.requireServerAdmin(principal);
        BoardEvent event = sessions.rename(sessionId, body.name());
        publisher.publish(sessionId, event);
        return new SessionNameDto(event.sessionName());
    }

    /**
     * Admin: gives the campaign to the approved user, who becomes one of its game masters (see
     * AccessControl.md). Its players see the change at once; a player made GM reconnects as one.
     */
    @PutMapping("/{sessionId}/owner")
    public void setOwner(@PathVariable UUID sessionId, @Valid @RequestBody SetOwnerRequest body,
                         Principal principal) {
        authorization.requireServerAdmin(principal);
        userService.requireApproved(body.userId());
        apply(sessionId, sessions.setOwner(sessionId, body.userId()));
    }

    /** Tells the campaign what changed, and sends a player made GM back in as one. */
    private SessionInfo apply(UUID sessionId, SessionService.OwnerChange change) {
        change.events().forEach(publisher.to(sessionId));
        if (change.promoted() != null) {
            sockets.close(change.promoted(), ParticipantSockets.ROLE_CHANGED);
        }
        return change.gameMaster();
    }

    /** Downloads the campaign as a ZIP archive: a campaign.json and every image. */
    @GetMapping("/{sessionId}/export")
    public void export(@PathVariable UUID sessionId, Principal principal, Optional<ParticipantPrincipal> login,
                       HttpServletRequest request, HttpServletResponse response) throws IOException {
        requireCanDownload(principal, login, request, sessionId);
        exports.send(request, response, ArchiveService.fileName(archives.exportName(sessionId)),
                out -> archives.export(sessionId, out),
                // Still one the caller may download: a campaign handed to another owner since is not sent on
                () -> requireCanDownload(principal, login, request, sessionId));
    }

    /**
     * Creates a new campaign from a file, with the caller as its game master (named as
     * {@link CampaignMembers#importerName} says): an exported campaign archive, or else a Universal VTT map file
     * ({@code .dd2vtt}, or a ZIP archive with one), which becomes the first map of a campaign named after the file. Like
     * creating a campaign, this needs an approved user when the hosting gate is on.
     */
    @FileImport
    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public SessionInfo importArchive(@RequestParam("file") MultipartFile file, Principal principal,
                                     Optional<ParticipantPrincipal> login, HttpServletRequest request)
            throws IOException {
        authorization.requireHost(principal);
        UUID userId = users.currentUserId(request).orElse(null);
        // Read before the import, in a transaction of its own: one transaction changes one campaign only
        String gmName = members.importerName(login.orElse(null), userId);
        boolean archive;
        try (InputStream in = file.getInputStream()) {
            archive = ArchiveService.isCampaignArchive(in);
        }
        try (InputStream in = file.getInputStream()) {
            return archive ? archives.importArchive(in, gmName, userId)
                    : vttCampaigns.create(file.getOriginalFilename(), in, gmName, userId);
        }
    }

    @GetMapping("/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId, Principal principal,
                                 Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return images.list(sessionId);
    }

    /**
     * The campaign's pictures for its Pictures page: each with its width and height and what of the campaign shows it,
     * and the campaign's name.
     */
    @GetMapping("/{sessionId}/pictures")
    public CampaignPicturesDto pictures(@PathVariable UUID sessionId, Principal principal,
                                        Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return pictures.pictures(sessionId);
    }

    /** How many pictures the campaign has, how many nothing shows, and the bytes they take up, for the Campaign page. */
    @GetMapping("/{sessionId}/pictures/summary")
    public PicturesSummary picturesSummary(@PathVariable UUID sessionId, Principal principal,
                                           Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return pictures.summary(sessionId);
    }

    /**
     * Deletes those of the pictures that nothing of the campaign shows, and says which went and which were kept (as
     * something shows them by now, or they come with the app).
     */
    @PostMapping("/{sessionId}/images/delete-unused")
    public ImagesDeleted deleteUnusedImages(@PathVariable UUID sessionId, @Valid @RequestBody DeleteImagesRequest body,
                                            Principal principal, Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return images.deleteAllUnused(sessionId, body.ids());
    }

    /** Adds every image in a ZIP archive to the campaign, keeping the archive's folders as the images' folders. */
    @FileImport
    @PostMapping(value = "/{sessionId}/images/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImageImportResult importImages(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                          @RequestParam(defaultValue = "TOKEN") ImageType type, Principal principal,
                                          Optional<ParticipantPrincipal> login) throws IOException {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        try (InputStream in = file.getInputStream()) {
            return images.importLibrary(sessionId, in, type);
        }
    }

    @PatchMapping("/{sessionId}/images/{imageId}")
    public ImageDto renameImage(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                @Valid @RequestBody RenameImageRequest request, Principal principal,
                                Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return images.rename(sessionId, imageId, request.name());
    }

    /**
     * Deletes a picture of the campaign: refused while anything of it shows the picture (409, saying what), and for
     * the textures that come with the app. Its bytes go with it unless another picture shows them.
     */
    @DeleteMapping("/{sessionId}/images/{imageId}")
    public void deleteImage(@PathVariable UUID sessionId, @PathVariable UUID imageId, Principal principal,
                            Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        images.delete(sessionId, imageId);
    }

    /**
     * Merges the campaign's pictures that are the same picture more than once (the same bytes, name and type) into
     * one each; whoever has the board open is sent what showed one of the others, as it is now.
     */
    @PostMapping("/{sessionId}/images/merge-duplicates")
    public @NonNull ImagesMerged mergeDuplicateImages(@PathVariable UUID sessionId, Principal principal,
                                                      Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        ImageService.MergedImages merged = images.mergeDuplicates(sessionId);
        merged.events().forEach(publisher.to(sessionId));
        return new ImagesMerged(merged.merged());
    }

    /**
     * Puts a smaller file of a picture in its place: everything that showed the picture shows that, and the original
     * stays under a name that says so (see {@link ImageService#makeSmaller}).
     */
    @PostMapping(value = "/{sessionId}/images/{imageId}/smaller", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull ImageMadeSmaller makeImageSmaller(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                                      @RequestParam("file") MultipartFile file, Principal principal,
                                                      Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        ImageService.MadeSmaller made = images.makeSmaller(sessionId, imageId, file);
        made.events().forEach(publisher.to(sessionId));
        return new ImageMadeSmaller(made.imageId(), made.originalId());
    }

    /** Takes that back: the original ({@code originalId}) in the smaller picture's place, which goes. */
    @PostMapping("/{sessionId}/images/{imageId}/original/{originalId}")
    public void putOriginalImageBack(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                     @PathVariable UUID originalId, Principal principal,
                                     Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        images.putOriginalBack(sessionId, originalId, imageId).forEach(publisher.to(sessionId));
    }

    @GetMapping("/{sessionId}/images/{imageId}/data")
    public ResponseEntity<InputStreamResource> imageData(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                                         @RequestParam(required = false) Integer size,
                                                         Principal principal, Optional<ParticipantPrincipal> login) {
        authorization.requireAdminOf(principal, login.orElse(null), sessionId);
        return imageResponses.ofCampaign(sessionId, imageId, images.contentTypeForAdmin(sessionId, imageId),
                () -> images.bytesForAdmin(sessionId, imageId), size);
    }

    private void requireCanOpen(Principal principal, Optional<ParticipantPrincipal> login, HttpServletRequest request,
                                UUID sessionId) {
        Optional<UUID> user = users.currentUserId(request);
        ownerOnceAllowed(sessionId, known -> authorization.requireCanOpen(principal, login, user, known, sessionId));
    }

    private void requireCanDownload(Principal principal, Optional<ParticipantPrincipal> login,
                                    HttpServletRequest request, UUID sessionId) {
        Optional<UUID> user = users.currentUserId(request);
        ownerOnceAllowed(sessionId,
                known -> authorization.requireCanDownload(principal, login, user, known, sessionId));
    }

    /**
     * The campaign's owner (null for nobody), once {@code allowed} has not refused the caller with it. To somebody who
     * may not, a campaign there is none of is refused as one nobody owns (403), as an existing one is, so they cannot
     * tell which ids are campaigns; only to somebody who may it is not found (404).
     */
    private UUID ownerOnceAllowed(UUID sessionId, Consumer<UUID> allowed) {
        boolean exists = sessions.exists(sessionId);
        UUID owner = exists ? sessions.ownerOf(sessionId) : null;
        allowed.accept(owner);
        if (!exists) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found");
        }
        return owner;
    }
}
