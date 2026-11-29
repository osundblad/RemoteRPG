package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BackgroundDesignService;

import java.util.UUID;

/** A map's background design, for its GM: what the background generator made its picture from. */
@RestController
@RequestMapping("/api")
public class BackgroundDesignController {

    private final BackgroundDesignService designs;

    public BackgroundDesignController(BackgroundDesignService designs) {
        this.designs = designs;
    }

    /** The map's design (200), or none yet (204). */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/background-design")
    public ResponseEntity<BackgroundDesignDto> design(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                                      ParticipantPrincipal actor) {
        return designs.design(actor, sessionId, mapId)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** Keeps the design as the map's. */
    @PutMapping("/sessions/{sessionId}/maps/{mapId}/background-design")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void save(@PathVariable UUID sessionId, @PathVariable UUID mapId, @RequestBody BackgroundDesignDto body,
                     ParticipantPrincipal actor) {
        designs.save(actor, sessionId, mapId, body);
    }
}
