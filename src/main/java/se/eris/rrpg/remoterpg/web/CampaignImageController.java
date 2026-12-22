package se.eris.rrpg.remoterpg.web;

import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.FromLibraryRequest;
import se.eris.rrpg.remoterpg.dto.FromSampleRequest;
import se.eris.rrpg.remoterpg.dto.ImageUploaded;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SamplePictures;

import java.util.List;
import java.util.UUID;

/**
 * A campaign's pictures: uploading them, floor textures, copies from the library and of the sample pictures, and
 * serving them (or a small copy).
 */
@RestController
@RequestMapping("/api")
public class CampaignImageController {

    private final ImageService images;
    private final ImageResponses imageResponses;
    private final LibraryService library;
    private final FloorCommands floorCommands;
    private final SamplePictures samples;

    public CampaignImageController(ImageService images, ImageResponses imageResponses, LibraryService library,
                                   FloorCommands floorCommands, SamplePictures samples) {
        this.images = images;
        this.imageResponses = imageResponses;
        this.library = library;
        this.floorCommands = floorCommands;
        this.samples = samples;
    }

    @PostMapping(value = "/sessions/{sessionId}/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull ImageUploaded upload(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                         @RequestParam(value = "type", defaultValue = "TOKEN") ImageType type,
                                         ParticipantPrincipal actor) {
        return new ImageUploaded(images.store(actor, sessionId, file, type));
    }

    /**
     * GM only: the campaign's picture of a floor texture that comes with the app; see
     * {@link ImageService#storeBuiltin}.
     */
    @PostMapping(value = "/sessions/{sessionId}/images/floor-texture", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull ImageUploaded uploadFloorTexture(@PathVariable UUID sessionId,
                                                     @RequestParam("file") MultipartFile file,
                                                     @RequestParam("builtin") String builtin,
                                                     ParticipantPrincipal actor) {
        return new ImageUploaded(images.storeBuiltin(actor, sessionId, file, builtin));
    }

    /**
     * GM only: deletes one of the campaign's own floor textures, when no floor has it; see
     * {@link FloorCommands#deleteTexture}.
     */
    @DeleteMapping("/sessions/{sessionId}/floor-textures/{imageId}")
    public void deleteFloorTexture(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                   ParticipantPrincipal actor) {
        floorCommands.deleteTexture(actor, sessionId, imageId);
    }

    /**
     * Uses a picture from the image library in the campaign, for an object, a token or a background: the campaign's
     * copy of it, made the first time. A player may only use one for a token.
     */
    @PostMapping("/sessions/{sessionId}/images/from-library")
    public @NonNull ImageUploaded fromLibrary(@PathVariable UUID sessionId, @Valid @RequestBody FromLibraryRequest body,
                                              ParticipantPrincipal actor) {
        return new ImageUploaded(library.copyToCampaign(actor, sessionId, body.libraryImageId(), body.type()));
    }

    /**
     * Uses a sample picture that comes with the app in the campaign, for an object, a token or a background: the
     * campaign's copy of it, made the first time. A player may only use one for a token.
     */
    @PostMapping("/sessions/{sessionId}/images/from-sample")
    public @NonNull ImageUploaded fromSample(@PathVariable UUID sessionId, @Valid @RequestBody FromSampleRequest body,
                                             ParticipantPrincipal actor) {
        return new ImageUploaded(samples.copyToCampaign(actor, sessionId, body.key(), body.type()));
    }

    /** The campaign's images of one type, for a game master reusing an existing background or token picture. */
    @GetMapping("/sessions/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId,
                                 @RequestParam(value = "type", defaultValue = "BACKGROUND") ImageType type,
                                 ParticipantPrincipal actor) {
        return images.listByType(actor, sessionId, type);
    }

    /** An image's bytes; with {@code size}, a small copy for lists (its shorter side about that many pixels). */
    @GetMapping("/sessions/{sessionId}/images/{imageId}")
    public ResponseEntity<InputStreamResource> image(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                                     @RequestParam(required = false) Integer size,
                                                     ParticipantPrincipal actor) {
        return imageResponses.ofCampaign(sessionId, imageId, images.contentType(actor, sessionId, imageId),
                () -> images.bytes(actor, sessionId, imageId), size);
    }
}
