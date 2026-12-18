package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BackgroundDesign;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The background designs of a campaign's maps, for its GM: what the background generator made each map's picture from,
 * kept so it can be opened, changed and generated again. The design is the page's own JSON; the server checks only that
 * it is a design at all and not too large, and keeps it as it came. A design goes with its map (the database's
 * cascade), and travels with it in campaign archives and map files.
 */
@Service
@Transactional
public class BackgroundDesignService {

    /** The most a design may take, as JSON: room for a hundred features of many points each. */
    static final int MAX_BYTES = 256 * 1024;

    private final BoardAccess access;
    private final BackgroundDesignRepository designs;
    private final JsonMapper json;

    public BackgroundDesignService(BoardAccess access, BackgroundDesignRepository designs, JsonMapper json) {
        this.access = access;
        this.designs = designs;
        this.json = json;
    }

    /** GM only: the map's background design; none until one is saved. */
    @Transactional(readOnly = true)
    public Optional<BackgroundDesignDto> design(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        access.gmMap(actor, sessionId, mapId);
        return designs.findById(mapId).map(this::dto);
    }

    /**
     * GM only: keeps a background design as the map's, with the picture made from it (one of the campaign's images, or
     * none). A design is a JSON object with a whole-number version, of at most {@link #MAX_BYTES}.
     */
    public void save(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable BackgroundDesignDto dto) {
        access.gmMap(actor, sessionId, mapId);
        JsonNode design = dto == null ? null : dto.design();
        if (!isDesign(design)) {
            throw Errors.badRequest("A background design is an object with a version");
        }
        if (!fits(design)) {
            throw Errors.badRequest("The background design is too large");
        }
        access.requireImageOrNone(sessionId, dto.imageId());
        keep(mapId, dto.imageId(), design);
    }

    /** The map's design, for an archive or map file of it; none when it has none. */
    Optional<BackgroundDesignDto> forArchive(UUID mapId) {
        return designs.findById(mapId).map(this::dto);
    }

    /**
     * Keeps the design of a map brought in from an archive or map file, its picture by its new id ({@code imageIds},
     * none when the picture did not come with it). One that is no design, or too large, is left out: the map comes in
     * without it rather than not at all.
     */
    void importDesign(UUID mapId, @Nullable BackgroundDesignDto archived, Map<UUID, UUID> imageIds) {
        if (archived == null || !isDesign(archived.design()) || !fits(archived.design())) {
            return;
        }
        UUID imageId = archived.imageId() == null ? null : imageIds.get(archived.imageId());
        keep(mapId, imageId, archived.design());
    }

    private static boolean isDesign(@Nullable JsonNode design) {
        return design != null && design.isObject() && design.path("version").isIntegralNumber();
    }

    private static boolean fits(JsonNode design) {
        return design.toString().getBytes(StandardCharsets.UTF_8).length <= MAX_BYTES;
    }

    private void keep(UUID mapId, UUID imageId, JsonNode design) {
        BackgroundDesign row = designs.findById(mapId).orElseGet(() -> new BackgroundDesign(mapId));
        row.setImageId(imageId);
        row.setDesign(json.writeValueAsString(design));
        row.setUpdatedAt(Instant.now());
        designs.save(row);
    }

    private @NonNull BackgroundDesignDto dto(BackgroundDesign row) {
        return new BackgroundDesignDto(row.getImageId(), json.readTree(row.getDesign()));
    }
}
