package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.JsonNode;

import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.UUID;

/**
 * The background designs of a campaign's maps, for its GM: what the background generator made each map's picture from,
 * kept so it can be opened, changed and generated again. The design is the page's own JSON; the server checks only that
 * it is a design at all and not too large, and keeps it as it came.
 */
@Service
@Transactional
public class BackgroundDesignService {

    /** The most a design may take, as JSON: room for a hundred features of many points each. */
    static final int MAX_BYTES = 256 * 1024;

    private final BoardAccess access;
    private final BackgroundDesignStore store;

    public BackgroundDesignService(BoardAccess access, BackgroundDesignStore store) {
        this.access = access;
        this.store = store;
    }

    /** GM only: the map's background design; none until one is saved. */
    @Transactional(readOnly = true)
    public Optional<BackgroundDesignDto> design(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        access.gmMap(actor, sessionId, mapId);
        return store.find(mapId);
    }

    /**
     * GM only: keeps a background design as the map's, with the picture made from it (one of the campaign's images, or
     * none). A design is a JSON object with a whole-number version, of at most {@link #MAX_BYTES}.
     */
    public void save(ParticipantPrincipal actor, UUID sessionId, UUID mapId, BackgroundDesignDto dto) {
        access.gmMap(actor, sessionId, mapId);
        JsonNode design = dto == null ? null : dto.design();
        if (design == null || !design.isObject() || !design.path("version").isIntegralNumber()) {
            throw Errors.badRequest("A background design is an object with a version");
        }
        if (design.toString().getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw Errors.badRequest("The background design is too large");
        }
        access.requireImageOrNone(sessionId, dto.imageId());
        store.save(mapId, new BackgroundDesignDto(dto.imageId(), design.deepCopy()));
    }
}
