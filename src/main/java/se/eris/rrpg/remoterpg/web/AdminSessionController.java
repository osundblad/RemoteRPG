package se.eris.rrpg.remoterpg.web;

import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.security.Principal;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

/** Administration of all campaigns. Every operation is restricted to authenticated game masters. */
@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {

    private final SessionService sessions;
    private final ImageService images;

    public AdminSessionController(SessionService sessions, ImageService images) {
        this.sessions = sessions;
        this.images = images;
    }

    @GetMapping
    public List<AdminSessionDto> list(Principal principal) {
        return sessions.listAll(Principals.from(principal));
    }

    @DeleteMapping("/{sessionId}")
    public void delete(@PathVariable UUID sessionId, Principal principal) {
        sessions.delete(Principals.from(principal), sessionId);
    }

    @GetMapping("/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId, Principal principal) {
        return images.list(Principals.from(principal), sessionId);
    }

    @PatchMapping("/{sessionId}/images/{imageId}")
    public ImageDto renameImage(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                @Valid @RequestBody RenameImageRequest request, Principal principal) {
        return images.rename(Principals.from(principal), sessionId, imageId, request.name());
    }

    @GetMapping("/{sessionId}/images/{imageId}/data")
    public ResponseEntity<byte[]> imageData(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                            Principal principal) {
        StoredImage image = images.getForAdmin(Principals.from(principal), sessionId, imageId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(image.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate().immutable())
                .body(image.getData());
    }
}
