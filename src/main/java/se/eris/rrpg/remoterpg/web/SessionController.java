package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageUploaded;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetMapRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.security.Principal;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class SessionController {

    private final SessionService sessions;
    private final MapService maps;
    private final ImageService images;
    private final SessionLogin login;
    private final BoardEventPublisher publisher;

    public SessionController(SessionService sessions, MapService maps, ImageService images, SessionLogin login,
                             BoardEventPublisher publisher) {
        this.sessions = sessions;
        this.maps = maps;
        this.images = images;
        this.login = login;
        this.publisher = publisher;
    }

    /** Creates a session; the caller becomes its game master and is logged in. */
    @PostMapping("/sessions")
    public SessionInfo create(@Valid @RequestBody CreateSessionRequest request, HttpServletRequest httpRequest,
                              HttpServletResponse httpResponse) {
        SessionInfo info = sessions.create(request);
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()),
                httpRequest, httpResponse);
        return info;
    }

    /** Joins a session as a player using the GM's join code. */
    @PostMapping("/sessions/join")
    public SessionInfo join(@Valid @RequestBody JoinSessionRequest request, HttpServletRequest httpRequest,
                            HttpServletResponse httpResponse) {
        SessionService.JoinResult result = sessions.join(request);
        SessionInfo info = result.info();
        login.login(new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role()),
                httpRequest, httpResponse);
        publisher.publish(info.sessionId(), BoardEvent.participantJoined(result.participant()));
        return info;
    }

    /** Who am I? Lets the SPA resume after a page reload. */
    @GetMapping("/me")
    public SessionInfo me(Principal principal) {
        return sessions.me(Principals.from(principal));
    }

    @GetMapping("/sessions/{sessionId}/board")
    public BoardSnapshot board(@PathVariable UUID sessionId, Principal principal) {
        return sessions.snapshot(Principals.from(principal), sessionId);
    }

    /**
     * The link secret for a participant, with the join code, so a rejoin link can be built. A participant may ask for
     * their own; the game master may ask for any participant's (to hand a player a link that restores their identity).
     */
    @GetMapping("/sessions/{sessionId}/participants/{participantId}/rejoin-key")
    public RejoinKeyResponse rejoinKey(@PathVariable UUID sessionId, @PathVariable UUID participantId,
                                       Principal principal) {
        return sessions.rejoinKeyOf(Principals.from(principal), sessionId, participantId);
    }

    @PutMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void setMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                            @Valid @RequestBody SetMapRequest request, Principal principal) {
        BoardEvent event = maps.setImage(Principals.from(principal), sessionId, mapId, request.imageId(),
                request.width(), request.height());
        publisher.publish(sessionId, event);
    }

    @DeleteMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void clearMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId, Principal principal) {
        publisher.publish(sessionId, maps.clearImage(Principals.from(principal), sessionId, mapId));
    }

    @PostMapping(value = "/sessions/{sessionId}/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImageUploaded upload(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                @RequestParam(value = "type", defaultValue = "TOKEN") ImageType type,
                                Principal principal) {
        return new ImageUploaded(images.store(Principals.from(principal), sessionId, file, type));
    }

    /** The campaign's images of one type, for a game master reusing an existing background or token picture. */
    @GetMapping("/sessions/{sessionId}/images")
    public List<ImageDto> images(@PathVariable UUID sessionId,
                                 @RequestParam(value = "type", defaultValue = "BACKGROUND") ImageType type,
                                 Principal principal) {
        return images.listByType(Principals.from(principal), sessionId, type);
    }

    @GetMapping("/sessions/{sessionId}/images/{imageId}")
    public ResponseEntity<byte[]> image(@PathVariable UUID sessionId, @PathVariable UUID imageId,
                                        Principal principal) {
        StoredImage image = images.get(Principals.from(principal), sessionId, imageId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(image.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate().immutable())
                .body(image.getData());
    }
}
